import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { api, ApiError, peek } from '../../api/client'
import { AppLayout } from '../../components/AppLayout'
import { CulteImage } from '../../components/CulteParts'
import { Icon } from '../../components/Icon'
import { LoadError } from '../../components/LoadError'
import { SkeletonCard } from '../../components/Skeleton'
import type { CulteAdminStatus, CulteAdminVideo } from '../../types'
import { duration, fold, shortDate } from '../../utils/cultes'
import '../../cultes.css'

type Tab = 'shown' | 'set_aside' | 'hidden'
interface Data { status: CulteAdminStatus; videos: CulteAdminVideo[] }

const TABS: { key: Tab; label: string; help: string }[] = [
  { key: 'shown', label: 'Affichés', help: 'Ce que voient les membres : les directs du dimanche et les vidéos ajoutées.' },
  { key: 'set_aside', label: 'Écartés', help: 'Vidéos mises de côté par le tri (pas diffusées un dimanche, pas en direct, trop courtes). Ajoutez-en une si elle doit apparaître.' },
  { key: 'hidden', label: 'Masqués', help: 'Cultes retirés de la vue des membres. Leurs notes personnelles sont gardées.' },
]
const PAGE = 40

/** « Aujourd’hui à 14 h 05 », « 22 nov. à 9 h 30 ». */
function when(iso: string | null | undefined): string {
  if (!iso) return 'Jamais'
  const d = new Date(iso)
  const today = new Date()
  const time = `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === today.toDateString()) return `Aujourd’hui à ${time}`
  const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${shortDate(local).replace(/^\S+ /, '')} à ${time}`
}

/**
 * Cultes du dimanche (compte de gestion) : la chaine suivie et sa derniere verification, puis le controle du tri
 * automatique : afficher une video ecartee, masquer un culte, ajouter une video a la main. Les notes des membres
 * n'apparaissent jamais ici.
 */
export default function AdminCultes() {
  const [data, setData] = useState<Data | null>(() => peek<Data>('/admin/cultes') ?? null)
  const [loadError, setLoadError] = useState('')
  const [tab, setTab] = useState<Tab>('shown')
  const [limit, setLimit] = useState(PAGE)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<number | 'sync' | 'add' | null>(null)
  const [url, setUrl] = useState('')
  const [urlError, setUrlError] = useState('')

  const load = useCallback(() => {
    api<Data>('/admin/cultes').then((d) => { setData(d); setLoadError('') })
      .catch((err) => setLoadError(err instanceof ApiError ? err.firstMessage : 'Erreur.'))
  }, [])
  useEffect(() => { load() }, [load])

  const counts = useMemo(() => {
    const c: Record<Tab, number> = { shown: 0, set_aside: 0, hidden: 0 }
    for (const v of data?.videos ?? []) c[v.state] += 1
    return c
  }, [data])
  const list = useMemo(() => {
    const q = fold(query.trim())
    return (data?.videos ?? []).filter((v) => v.state === tab && (!q || fold(`${v.title} ${v.date}`).includes(q)))
  }, [data, tab, query])

  async function sync() {
    setBusy('sync')
    try {
      const d = await api<Data & { message: string }>('/admin/cultes/sync', { method: 'POST' })
      setData(d)
    } catch (err) {
      // Refus de YouTube : la page montre le message dans l'etat de la chaine.
      if (err instanceof ApiError && err.status === 422) load()
    } finally { setBusy(null) }
  }

  async function decide(v: CulteAdminVideo, decision: 'added' | 'hidden' | null) {
    setBusy(v.id)
    try {
      const r = await api<{ video: CulteAdminVideo }>(`/admin/cultes/${v.id}`, { method: 'PUT', body: { decision } })
      setData((d) => (d ? { ...d, videos: d.videos.map((x) => (x.id === v.id ? r.video : x)) } : d))
      load() // les parties d'un direct coupe peuvent changer avec elle
    } catch { /* message affiche par le client */ } finally { setBusy(null) }
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    setUrlError('')
    setBusy('add')
    try {
      await api('/admin/cultes', { method: 'POST', body: { url } })
      setUrl('')
      setTab('shown')
      load()
    } catch (err) {
      setUrlError(err instanceof ApiError ? err.firstMessage : 'Ajout impossible. Réessayez.')
    } finally { setBusy(null) }
  }

  const status = data?.status
  const last = status?.last
  const active = !!status?.configured && (last?.ok ?? true)

  return (
    <AppLayout title="Cultes du dimanche" subtitle="Gestion · récupérés sur YouTube">
      {data === null || !status ? (
        loadError ? <LoadError message={loadError} onRetry={() => { setLoadError(''); load() }} /> : <SkeletonCard />
      ) : (
        <div className="cu cu-wide">
          <section className="cu-panel" aria-label="Chaîne suivie">
            <div className="cu-panel-head">
              <h3>Chaîne suivie</h3>
              <span className={`cu-status${active ? '' : ' is-off'}`}><i aria-hidden="true" />{!status.configured ? 'Clé absente' : active ? 'Active' : 'En erreur'}</span>
            </div>
            <p className="cu-kv"><span>Chaîne</span><b>{status.channel}</b></p>
            <p className="cu-kv"><span>Dernière vérification</span><b>{when(last?.at)}</b></p>
            <p className="cu-kv"><span>Le dimanche</span><b>{status.sunday}</b></p>
            <p className="cu-kv"><span>Les autres jours</span><b>{status.other}</b></p>
            {!status.configured && <p className="alert alert-error">Aucune clé YouTube n’est enregistrée sur le serveur : rien n’est récupéré.</p>}
            {status.configured && last && !last.ok && last.error && <p className="alert alert-error">{last.error}</p>}
            <button type="button" className="cu-btn is-ghost" onClick={sync} disabled={busy !== null || !status.configured}>
              <Icon name="refresh" size={16} /><span>{busy === 'sync' ? 'Vérification…' : 'Vérifier maintenant'}</span>
            </button>
          </section>

          <div className="cu-seg" role="tablist" aria-label="Vidéos">
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'is-on' : ''}
                onClick={() => { setTab(t.key); setLimit(PAGE) }}>
                {t.label}<b>{counts[t.key]}</b>
              </button>
            ))}
          </div>
          <p className="cu-hint"><Icon name={tab === 'hidden' ? 'eyeoff' : tab === 'set_aside' ? 'layers' : 'culte'} size={15} />{TABS.find((t) => t.key === tab)!.help}</p>
          {data.videos.length > 12 && (
            <div className="cu-search" role="search">
              <Icon name="search" size={18} />
              <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE) }} placeholder="Titre ou date (2026-11)…"
                aria-label="Rechercher une vidéo" maxLength={100} />
            </div>
          )}

          {list.length === 0 ? (
            <p className="cu-hint">{query.trim() ? 'Aucune vidéo ne correspond.' : tab === 'shown' ? 'Aucun culte affiché pour le moment.' : tab === 'hidden' ? 'Aucun culte masqué.' : 'Aucune vidéo écartée.'}</p>
          ) : (
            <ul className="cu-list">
              {list.slice(0, limit).map((v) => (
                <li key={v.id} className="cu-grow">
                  <span className="cu-thumb" aria-hidden="true"><CulteImage src={v.thumb} /></span>
                  <div className="cu-grow-text">
                    <p className="cu-theme">{v.theme}</p>
                    <p className="cu-gmeta">
                      <span>{shortDate(v.date)}</span>
                      {v.duration ? <span>· {duration(v.duration)}</span> : null}
                      {v.live && <span className="cu-chip is-red">En direct</span>}
                      {v.upcoming && <span className="cu-chip">Programmé</span>}
                      {!v.available && <span className="cu-chip is-red">Retirée de YouTube</span>}
                      {v.part && <span className="cu-chip">Partie {v.part}</span>}
                      {v.source === 'manual' && <span className="cu-chip is-teal">Ajoutée à la main</span>}
                      {v.decision === 'added' && v.source !== 'manual' && <span className="cu-chip is-teal">Ajoutée</span>}
                      {v.state !== 'shown' && v.reason && <span className="cu-chip">{v.reason}</span>}
                    </p>
                    {v.preacher && <p className="cu-gmeta">{v.preacher}</p>}
                  </div>
                  <div className="cu-grow-actions">
                    {v.state === 'set_aside' && v.available && !v.upcoming && (
                      <button type="button" className="cu-btn is-small" disabled={busy !== null} onClick={() => decide(v, 'added')}><Icon name="plus" size={14} />Ajouter</button>
                    )}
                    {v.state === 'shown' && (
                      <button type="button" className="cu-btn is-small is-danger" disabled={busy !== null} onClick={() => decide(v, 'hidden')}><Icon name="eyeoff" size={14} />Masquer</button>
                    )}
                    {v.state === 'shown' && v.decision === 'added' && (
                      <button type="button" className="cu-btn is-small" disabled={busy !== null} onClick={() => decide(v, null)}>Retirer</button>
                    )}
                    {v.state === 'hidden' && (
                      <button type="button" className="cu-btn is-small" disabled={busy !== null} onClick={() => decide(v, null)}><Icon name="eye" size={14} />Réafficher</button>
                    )}
                    <a className="cu-btn is-small" href={`https://www.youtube.com/watch?v=${v.youtube_id}`} target="_blank" rel="noopener noreferrer" aria-label="Voir sur YouTube">
                      <Icon name="external" size={14} />YouTube
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {list.length > limit && (
            <button type="button" className="cu-btn is-ghost cu-more" onClick={() => setLimit((l) => l + PAGE)}><span>Afficher plus ({list.length - limit})</span></button>
          )}

          <section className="cu-panel" aria-labelledby="cu-add-title">
            <div className="cu-panel-head"><h3 id="cu-add-title">Ajouter une vidéo à la main</h3></div>
            <p className="cu-hint" style={{ padding: 0 }}>Un culte diffusé un autre jour, ou publié sans direct : collez son lien YouTube.</p>
            <form className="cu-add" onSubmit={add}>
              <input type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Collez le lien YouTube…"
                aria-label="Lien YouTube" aria-invalid={!!urlError} maxLength={500} required />
              <button type="submit" className="cu-btn is-gold" style={{ flex: 'none' }} disabled={busy !== null || !url.trim() || !status.configured}>
                <Icon name="plus" size={16} /><span>{busy === 'add' ? 'Ajout…' : 'Ajouter'}</span>
              </button>
            </form>
            {urlError && <p className="alert alert-error">{urlError}</p>}
          </section>
        </div>
      )}
    </AppLayout>
  )
}
