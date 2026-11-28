import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, peek } from '../api/client'
import { AppLayout } from '../components/AppLayout'
import { CulteFlags, CulteImage, CulteRow, CulteThumb, LiveBanner, PlayIcon } from '../components/CulteParts'
import { Icon } from '../components/Icon'
import { LoadError } from '../components/LoadError'
import { SkeletonCard } from '../components/Skeleton'
import { usePulse } from '../pulse'
import type { Culte, CulteNoteEntry, CultesData } from '../types'
import { duration, excerpt, fold, longDate, matches, monthLabel, rangeLabel, shortDate } from '../utils/cultes'
import '../cultes.css'

type View = 'tous' | 'series' | 'notes'

/** Cultes affiches d'un coup ; les plus anciens suivent quand on arrive en bas (liste fluide meme apres des annees). */
const PAGE = 40

/**
 * Mes cultes : les cultes du dimanche de la chaine YouTube de l'eglise, du plus recent au plus ancien (le dernier en
 * grand), la recherche, les series (meme theme sur plusieurs dimanches) et le carnet de ses notes, prive.
 */
export default function MyCultes() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const view: View = params.get('vue') === 'series' ? 'series' : params.get('vue') === 'notes' ? 'notes' : 'tous'
  const [query, setQuery] = useState('')
  const [data, setData] = useState<CultesData | null>(() => peek<CultesData>('/me/cultes') ?? null)
  const [loadError, setLoadError] = useState('')
  const [notes, setNotes] = useState<CulteNoteEntry[] | null>(() => peek<{ notes: CulteNoteEntry[] }>('/me/cultes/notes')?.notes ?? null)
  const [notesError, setNotesError] = useState('')
  const [openSeries, setOpenSeries] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const moreRef = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    api<CultesData>('/me/cultes').then((d) => { setData(d); setLoadError('') })
      .catch((err) => setLoadError(err instanceof ApiError ? err.firstMessage : 'Erreur.'))
  }, [])
  useEffect(() => { load() }, [load])
  // Nouveau culte, direct qui commence ou se termine : la page se met a jour seule (aucune notification).
  usePulse('cultes', load)

  const loadNotes = useCallback(() => {
    api<{ notes: CulteNoteEntry[] }>('/me/cultes/notes').then((d) => { setNotes(d.notes); setNotesError('') })
      .catch((err) => setNotesError(err instanceof ApiError ? err.firstMessage : 'Erreur.'))
  }, [])
  useEffect(() => { if (view === 'notes') loadNotes() }, [view, loadNotes])

  const setView = (v: View) => {
    setQuery('')
    setParams(v === 'tous' ? {} : { vue: v }, { replace: true })
  }
  const open = (c: { id: number }, extra = '') => navigate(`/mes-cultes/${c.id}${extra}`)

  const cultes = useMemo(() => data?.cultes ?? [], [data])
  const live = data?.live ?? null
  const searching = query.trim() !== ''
  const found = useMemo(() => (searching ? cultes.filter((c) => matches(c, query)) : cultes), [cultes, query, searching])

  // Series : les cultes d'un meme theme, du plus recent au plus ancien, avec ce qui a deja ete vu.
  const series = useMemo(() => {
    const by = new Map<string, Culte[]>()
    for (const c of found) if (c.series) by.set(c.series.key, [...(by.get(c.series.key) ?? []), c])
    return [...by.values()].map((items) => ({ key: items[0].series!.key, items, seen: items.filter((c) => c.watch.completed).length }))
  }, [found])

  const foundNotes = useMemo(() => {
    const q = fold(query.trim())
    if (!notes || !q) return notes ?? []
    return notes.filter((n) => q.split(/\s+/).every((w) => fold(`${n.text} ${n.culte.theme} ${n.culte.preacher ?? ''} ${longDate(n.culte.date)}`).includes(w)))
  }, [notes, query])

  // Liste « Tous » : sans recherche, le dernier culte est en grand (ou le bandeau du direct), le reste par mois.
  const hero = !searching && !live ? cultes[0] ?? null : null
  const rows = searching ? found : cultes.filter((c) => c.id !== hero?.id && c.id !== live?.id)
  const more = rows.length - limit
  const months: { label: string; items: Culte[] }[] = []
  for (const c of rows.slice(0, limit)) {
    const label = monthLabel(c.date)
    if (months[months.length - 1]?.label !== label) months.push({ label, items: [] })
    months[months.length - 1].items.push(c)
  }

  // Nouvelle recherche ou autre onglet : on repart des premiers ; en bas de la liste, les suivants arrivent seuls.
  useEffect(() => { setLimit(PAGE) }, [query, view])
  useEffect(() => {
    const el = moreRef.current
    if (!el || more <= 0 || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setLimit((l) => l + PAGE) }, { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [more, view])

  const notesCount = notes ? notes.length : data?.notes_count ?? 0
  // Petit telephone (320 px) : texte d'aide plus court, lu en entier.
  const narrow = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 429px)').matches
  const placeholder = view === 'notes' ? 'Rechercher dans mes notes…' : narrow ? 'Thème, prédicateur…' : 'Rechercher un thème, un prédicateur…'

  return (
    <AppLayout title="Mes cultes" subtitle="Du plus récent au plus ancien">
      {data === null ? (
        loadError ? <LoadError message={loadError} onRetry={() => { setLoadError(''); load() }} /> : <SkeletonCard />
      ) : (
        <div className="cu">
          {live && view === 'tous' && !searching && <LiveBanner culte={live} onNotes={() => open(live, '?notes=1')} />}

          {hero && view === 'tous' && (
            <article className="cu-hero">
              <button type="button" className="cu-media cu-hero-media" onClick={() => open(hero, '?lecture=1')} aria-label={`Regarder : ${hero.theme}`}>
                <CulteImage src={hero.thumb_large} large />
                <span className="cu-shade" />
                {hero.new && <span className="cu-pill">Nouveau</span>}
                {hero.duration ? <span className="cu-dur">{duration(hero.duration)}</span> : null}
                <span className="cu-playbtn" aria-hidden="true"><PlayIcon className="" /></span>
                {!hero.watch.completed && hero.watch.percent > 0 && <span className="cu-prog"><i style={{ width: `${hero.watch.percent}%` }} /></span>}
              </button>
              <div className="cu-hero-body">
                <p className="cu-eyebrow">Dernier culte · {longDate(hero.date, false)}</p>
                <h2 className="cu-theme is-lg">{hero.theme}</h2>
                {hero.preacher && <p className="cu-who"><Icon name="profile" size={15} /><span>{hero.preacher}</span></p>}
                <CulteFlags culte={hero} long />
                <div className="cu-btns">
                  <button type="button" className="cu-btn is-gold" onClick={() => open(hero, '?lecture=1')}>
                    <PlayIcon /><span>{hero.watch.resume ? 'Reprendre' : 'Regarder'}</span>
                  </button>
                  <button type="button" className="cu-btn is-ghost" onClick={() => open(hero, '?notes=1')}>
                    <Icon name="edit" size={17} /><span>Mes notes</span>
                  </button>
                </div>
              </div>
            </article>
          )}

          {cultes.length > 0 && (
            <>
              <div className="cu-search" role="search">
                <Icon name="search" size={18} />
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder}
                  aria-label={placeholder.replace('…', '')} enterKeyHint="search" maxLength={100} />
                {searching && (
                  <button type="button" className="cu-search-clear" onClick={() => setQuery('')} aria-label="Effacer la recherche"><Icon name="close" size={16} /></button>
                )}
              </div>
              <div className="cu-seg" role="tablist" aria-label="Affichage">
                <button type="button" role="tab" aria-selected={view === 'tous'} className={view === 'tous' ? 'is-on' : ''} onClick={() => setView('tous')}>Tous</button>
                <button type="button" role="tab" aria-selected={view === 'series'} className={view === 'series' ? 'is-on' : ''} onClick={() => setView('series')}>Séries</button>
                <button type="button" role="tab" aria-selected={view === 'notes'} className={view === 'notes' ? 'is-on' : ''} onClick={() => setView('notes')}>
                  Mes notes{notesCount > 0 && <b>{notesCount}</b>}
                </button>
              </div>
            </>
          )}

          {cultes.length === 0 && !live && (
            <div className="empty-state">
              <Icon name="culte" size={28} />
              <h3>Les cultes arrivent bientôt</h3>
              <p>Les cultes du dimanche de la chaîne YouTube de l’église apparaîtront ici, du plus récent au plus ancien.</p>
            </div>
          )}

          {view === 'tous' && cultes.length > 0 && (
            searching && found.length === 0 ? (
              <p className="cu-hint"><Icon name="search" size={15} />Aucun culte ne correspond à « {query.trim()} ».</p>
            ) : (
              months.map((m) => (
                <section key={m.label} aria-label={m.label}>
                  <h3 className="cu-month"><span>{m.label}</span></h3>
                  <ul className="cu-list" style={{ marginTop: 10 }}>
                    {m.items.map((c) => <li key={c.id}><CulteRow culte={c} onOpen={() => open(c)} /></li>)}
                  </ul>
                </section>
              ))
            )
          )}
          {view === 'tous' && more > 0 && (
            <div ref={moreRef} className="cu-more-wrap">
              <button type="button" className="cu-btn is-ghost cu-more" onClick={() => setLimit((l) => l + PAGE)}>
                <span>Cultes plus anciens ({more})</span>
              </button>
            </div>
          )}

          {view === 'series' && (
            <>
              <p className="cu-hint"><Icon name="layers" size={15} />Plusieurs dimanches sur le même thème sont regroupés automatiquement.</p>
              {series.length === 0 && <p className="cu-hint">{searching ? `Aucune série ne correspond à « ${query.trim()} ».` : 'Aucune série pour le moment.'}</p>}
              {series.map((s) => {
                const first = s.items[s.items.length - 1]
                const last = s.items[0]
                const isOpen = openSeries === s.key
                return (
                  <article key={s.key} className="cu-scard">
                    <button type="button" className="cu-scard-btn" aria-expanded={isOpen} onClick={() => setOpenSeries(isOpen ? null : s.key)}>
                      <span className="cu-stack" aria-hidden="true">
                        {s.items.slice(0, 3).map((c, k) => (c.thumb ? <img key={c.id} src={c.thumb} alt="" loading="lazy" style={{ ['--k' as string]: k }} /> : null))}
                        <span className="cu-scount"><Icon name="layers" size={13} />{s.items.length} dimanches</span>
                      </span>
                      <span className="cu-sbody">
                        <span className="cu-eyebrow">{rangeLabel(first.date, last.date)}</span>
                        <span className="cu-theme">{last.theme}</span>
                        {last.preacher && <span className="cu-who"><span>{last.preacher}</span></span>}
                        <span className="cu-track">
                          <span className="cu-bar"><i className={s.seen === s.items.length ? 'is-done' : ''} style={{ width: `${(s.seen / s.items.length) * 100}%` }} /></span>
                          {s.seen} sur {s.items.length} vus
                        </span>
                      </span>
                    </button>
                    {isOpen && (
                      <ul className="cu-sitems">
                        {[...s.items].reverse().map((c) => <li key={c.id}><CulteRow culte={c} onOpen={() => open(c)} /></li>)}
                      </ul>
                    )}
                  </article>
                )
              })}
            </>
          )}

          {view === 'notes' && (
            <>
              <p className="cu-privacy"><Icon name="lock" size={15} /><span>Vos notes sont privées : ni les pasteurs ni les responsables ne les voient.</span></p>
              {notes === null ? (
                notesError ? <LoadError message={notesError} onRetry={() => { setNotesError(''); loadNotes() }} compact /> : <SkeletonCard />
              ) : foundNotes.length === 0 ? (
                <p className="cu-hint"><Icon name="edit" size={15} />
                  {searching ? `Aucune note ne contient « ${query.trim()} ».` : 'Pas encore de notes. Ouvrez un culte et touchez « Mes notes » pour écrire ce que vous en retenez.'}
                </p>
              ) : (
                <ul className="cu-list">
                  {foundNotes.map((n) => (
                    <li key={n.culte.id}>
                      <button type="button" className="cu-ncard" onClick={() => open(n.culte, '?notes=1')}>
                        <span className="cu-nhead">
                          <CulteThumb culte={{ ...n.culte, duration: null, watch: { percent: 0, completed: false, resume: null }, new: false } as unknown as Culte} />
                          <span>
                            <span className="cu-date">{shortDate(n.culte.date)}{n.culte.withdrawn && <span className="cu-chip">Vidéo retirée</span>}</span>
                            <span className="cu-theme">{n.culte.theme}</span>
                          </span>
                        </span>
                        <span className="cu-excerpt">
                          {excerpt(n.doc, n.text).map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}
                        </span>
                        <span className="cu-nfoot">
                          <span><Icon name="edit" size={13} />{n.updated_at ? `Modifiée le ${shortDate(n.updated_at.slice(0, 10)).replace(/^\S+ /, '')}` : 'Note'}</span>
                          <Icon name="chevron" size={16} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </AppLayout>
  )
}
