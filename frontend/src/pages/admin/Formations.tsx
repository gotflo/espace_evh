import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, peek } from '../../api/client'
import { AppLayout } from '../../components/AppLayout'
import { Icon } from '../../components/Icon'
import { LoadError } from '../../components/LoadError'
import { SkeletonCard } from '../../components/Skeleton'
import { usePulse } from '../../pulse'
import type { AdminFormationsData, FormationMember, FormationSchool } from '../../types'
import { fold, initials, sinceLabel } from '../../utils/formations'
import '../../formations.css'

const OTHER: FormationSchool = 'autres'

/**
 * Écoles de formation (gestion) : combien de membres suivent chaque ecole, et qui. Pasteurs : toute l'eglise ;
 * patriarche et AP : leur(s) tribu(s). Le serveur ne renvoie que la portee de celui qui regarde.
 */
export default function AdminFormations() {
  const [data, setData] = useState<AdminFormationsData | null>(() => peek<AdminFormationsData>('/admin/formations') ?? null)
  const [loadError, setLoadError] = useState('')
  const [school, setSchool] = useState<FormationSchool>('eden')
  const [query, setQuery] = useState('')
  const [tribe, setTribe] = useState<number | 0>(0)
  const [label, setLabel] = useState<string | null>(null)

  const load = useCallback(() => {
    api<AdminFormationsData>('/admin/formations').then((d) => { setData(d); setLoadError('') })
      .catch((err) => setLoadError(err instanceof ApiError ? err.firstMessage : 'Erreur.'))
  }, [])
  useEffect(() => { load() }, [load])
  // Un membre s'inscrit ou se retire : le tableau se met a jour seul.
  usePulse('formations', load)

  const selected = data?.schools.find((s) => s.key === school) ?? null
  // Ordre alphabetique francais (« Élisabeth » avec les E), quel que soit le classement de la base.
  const inSchool = useMemo(() => (data?.members ?? []).filter((m) => m.entries.some((e) => e.school === school))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })), [data, school])
  const shown = useMemo(() => {
    const q = fold(query.trim())
    return inSchool.filter((m) => (!tribe || m.tribe?.id === tribe)
      && (!label || fold(m.entries.find((e) => e.school === OTHER)?.label ?? '') === fold(label))
      && (!q || q.split(/\s+/).every((w) => fold(`${m.name} ${m.tribe?.name ?? ''} ${m.gem ?? ''} ${m.entries.map((e) => e.label ?? '').join(' ')}`).includes(w))))
  }, [inSchool, query, tribe, label])

  const pick = (key: FormationSchool) => { setSchool(key); setLabel(null) }
  const percent = data && data.in_scope > 0 ? Math.round((data.enrolled / data.in_scope) * 100) : 0
  const subtitle = data ? (data.scope === null ? 'Toute l’église' : `${data.scope.length > 1 ? 'Tribus' : 'Tribu'} ${data.scope.join(', ')}`) : undefined
  const perTribe = data && data.tribes.length > 1
    ? data.tribes.map((t) => ({ ...t, count: inSchool.filter((m) => m.tribe?.id === t.id).length })).filter((t) => t.members > 0)
    : []
  const maxTribe = Math.max(1, ...perTribe.map((t) => t.count))

  return (
    <AppLayout title="Écoles de formation" subtitle={subtitle}>
      {data === null ? (
        loadError ? <LoadError message={loadError} onRetry={() => { setLoadError(''); load() }} /> : <SkeletonCard />
      ) : (
        <div className="fo-dash">
          <section className="panel fo-summary" aria-label="En résumé">
            <div className="fo-summary-main">
              <span className="fo-big">{data.enrolled}</span>
              <span className="fo-summary-text">membre{data.enrolled > 1 ? 's' : ''} inscrit{data.enrolled > 1 ? 's' : ''} à au moins une école
                <small>sur {data.in_scope} membre{data.in_scope > 1 ? 's' : ''} {data.scope === null ? 'de l’église' : data.scope.length > 1 ? 'de vos tribus' : 'de votre tribu'}</small></span>
            </div>
            <div className="fo-bar" role="img" aria-label={`${percent} % des membres`}><i style={{ width: `${percent}%` }} /></div>
            <span className="fo-percent">{percent} %</span>
          </section>

          <h3 className="fo-section">Écoles de formation</h3>
          <div className="fo-grid fo-grid-dash" role="tablist" aria-label="Écoles de formation">
            {data.schools.map((s) => (
              <button key={s.key} type="button" role="tab" aria-selected={s.key === school} className={`fo-card fo-stat${s.key === school ? ' is-on' : ''}`}
                onClick={() => pick(s.key)}>
                <span className="fo-name">{s.label}</span>
                <span className="fo-count">{s.count}</span>
                <span className="fo-count-label">inscrit{s.count > 1 ? 's' : ''}</span>
              </button>
            ))}
          </div>

          <section className="panel fo-list-panel" aria-label={selected ? `Inscrits : ${selected.label}` : 'Inscrits'}>
            <div className="panel-head">
              <h3 className="fo-title">{selected?.label}<span className="fo-title-count">{inSchool.length}</span></h3>
            </div>

            {inSchool.length > 0 && (
              <div className="fo-filters">
                <div className="fo-search" role="search">
                  <Icon name="search" size={17} />
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher un membre…" aria-label="Rechercher un membre" maxLength={80} />
                </div>
                {data.tribes.length > 1 && (
                  <select className="select fo-select" value={tribe} onChange={(e) => setTribe(Number(e.target.value))} aria-label="Tribu">
                    <option value={0}>Toutes les tribus</option>
                    {data.tribes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                )}
              </div>
            )}

            {school === OTHER && data.others.length > 0 && (
              <div className="fo-labels" role="group" aria-label="Intitulés des autres formations">
                <button type="button" className={`fo-chip${label === null ? ' is-on' : ''}`} onClick={() => setLabel(null)}>Toutes</button>
                {data.others.map((o) => (
                  <button key={o.label} type="button" className={`fo-chip${label === o.label ? ' is-on' : ''}`} onClick={() => setLabel(label === o.label ? null : o.label)}>
                    <span>{o.label}</span><b>{o.count}</b>
                  </button>
                ))}
              </div>
            )}

            {inSchool.length === 0 ? (
              <p className="fo-empty"><Icon name="school" size={18} />Aucun membre inscrit à {selected?.label} pour le moment.</p>
            ) : shown.length === 0 ? (
              <p className="fo-empty"><Icon name="search" size={18} />Aucun membre ne correspond à ce filtre.</p>
            ) : (
              <ul className="fo-members">
                {shown.map((m) => <li key={m.user_id}><MemberRow member={m} school={school} /></li>)}
              </ul>
            )}
          </section>

          {perTribe.length > 0 && (
            <section className="panel" aria-label="Répartition par tribu">
              <div className="panel-head"><h3 className="fo-title">{selected?.label} · par tribu</h3></div>
              <div className="fo-tribes">
                {perTribe.map((t) => (
                  <div key={t.id} className="fo-tribe">
                    <span className="fo-tribe-name">{t.name}</span>
                    <span className="fo-tribe-bar"><i style={{ width: `${(t.count / maxTribe) * 100}%` }} /></span>
                    <span className="fo-tribe-value">{t.count}<small> / {t.members}</small></span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </AppLayout>
  )
}

function MemberRow({ member: m, school }: { member: FormationMember; school: FormationSchool }) {
  const entry = m.entries.find((e) => e.school === school)
  const also = m.entries.filter((e) => e.school !== school)
  const body = (
    <>
      {m.photo_url
        ? <img className="fo-avatar" src={m.photo_url} alt="" width={42} height={42} loading="lazy" decoding="async" />
        : <span className="fo-avatar" aria-hidden="true">{initials(m.name)}</span>}
      <span className="fo-member-text">
        <span className="fo-member-name">{m.name}</span>
        <span className="fo-member-sub">{[m.tribe && `Tribu ${m.tribe.name}`, m.gem].filter(Boolean).join(' · ')}</span>
        {entry?.label && <span className="fo-member-label">{entry.label}</span>}
        {also.length > 0 && (
          <span className="fo-also">{also.map((e) => <span key={e.school} className="fo-tag">{e.school === OTHER && e.label ? e.label : e.name}</span>)}</span>
        )}
      </span>
      <span className="fo-member-since">{sinceLabel(entry?.since)}</span>
      {m.can_open && <Icon name="chevron" size={16} className="fo-member-go" />}
    </>
  )
  return m.can_open
    ? <Link to={`/admin/membres/${m.user_id}`} className="fo-member">{body}</Link>
    : <div className="fo-member">{body}</div>
}
