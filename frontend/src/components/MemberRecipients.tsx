import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { ExerciseRecipient } from '../types'
import { useLatestRequest } from '../utils/latestRequest'

/** Au-dela : choisir plutot un groupe (meme limite que le serveur). */
export const MAX_RECIPIENTS = 30

/**
 * Exercice individuel : membres choisis un par un (recherche par nom). Seuls ceux que le serveur accepterait sont
 * proposes : la tribu du patriarche ou de l'AP, toute l'eglise pour les pasteurs.
 */
export function MemberRecipients({ value, onChange, churchWide }: {
  value: ExerciseRecipient[]
  onChange: (v: ExerciseRecipient[]) => void
  churchWide: boolean
}) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<ExerciseRecipient[] | null>(null)
  const [failed, setFailed] = useState(false)
  const { begin } = useLatestRequest()
  const full = value.length >= MAX_RECIPIENTS

  useEffect(() => {
    const isLatest = begin()
    setFailed(false)
    if (q.trim().length < 2) { setResults(null); return }
    const t = window.setTimeout(() => {
      api<{ results: ExerciseRecipient[] }>(`/admin/exercises/recipients?q=${encodeURIComponent(q.trim())}`, { toast: false })
        .then((r) => { if (isLatest()) setResults(r.results) })
        .catch(() => { if (isLatest()) { setResults(null); setFailed(true) } })
    }, 250)
    return () => window.clearTimeout(t)
  }, [q, begin])

  const chosen = new Set(value.map((m) => m.user_id))
  const pick = (m: ExerciseRecipient) => {
    if (chosen.has(m.user_id) || full) return
    onChange([...value, m])
    setQ(''); setResults(null)
  }
  const where = (m: ExerciseRecipient) => [m.tribe ? `Tribu ${m.tribe}` : 'Sans tribu', m.gem].filter(Boolean).join(' · ')

  return (
    <div className="member-recipients">
      {value.length > 0 && (
        <ul className="recipient-chips" aria-label="Membres choisis">
          {value.map((m) => (
            <li key={m.user_id} className="recipient-chip">
              {m.photo_url ? <img src={m.photo_url} alt="" width={26} height={26} loading="lazy" decoding="async" /> : <span className="mini-avatar">{m.full_name[0]}</span>}
              <span className="recipient-name">{m.full_name}</span>
              <button type="button" aria-label={`Retirer ${m.full_name}`} onClick={() => onChange(value.filter((x) => x.user_id !== m.user_id))}>×</button>
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="helper">{MAX_RECIPIENTS} membres au plus : pour davantage, choisissez plutôt un groupe.</p>
      ) : (
        <div className="person-search">
          <input className="input" type="search" aria-label="Rechercher un membre" placeholder={value.length ? 'Ajouter un autre membre…' : 'Nom du membre…'}
            value={q} onChange={(e) => setQ(e.target.value)} />
          {failed && <p className="helper">Recherche impossible pour le moment. Vérifiez votre réseau puis réessayez.</p>}
          {results && (
            <ul className="person-results">
              {results.map((m) => (
                <li key={m.user_id}>
                  <button type="button" disabled={chosen.has(m.user_id)} onClick={() => pick(m)}>
                    {m.photo_url ? <img src={m.photo_url} alt="" width={34} height={34} loading="lazy" decoding="async" /> : <span className="mini-avatar">{m.full_name[0]}</span>}
                    <span className="person-text">
                      <strong>{m.full_name}</strong>
                      <small>{where(m)}{chosen.has(m.user_id) ? ' · déjà choisi(e)' : ''}</small>
                    </span>
                  </button>
                </li>
              ))}
              {results.length === 0 && <li className="person-empty">Aucun membre trouvé{churchWide ? '.' : ' dans votre tribu.'}</li>}
            </ul>
          )}
        </div>
      )}
      <p className="helper">
        {churchWide ? 'Tous les membres de l’église peuvent être choisis.' : 'Seuls les membres de votre tribu sont proposés.'}
        {' '}L’exercice ne sera visible que par {value.length > 1 ? 'eux' : 'lui ou elle'}.
      </p>
    </div>
  )
}
