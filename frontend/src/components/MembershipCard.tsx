import type { MembershipRequest } from '../types'
import { ago } from '../utils/french'

/**
 * Nouvelle inscription : profil complet, puis « Valider » ou « Rejeter » (un compte refuse peut etre valide).
 * Dans Validations, « En attente » la range dans « Inscriptions en attente » (onHold) ; la personne n'en sait rien.
 */
export function MembershipCard({ m, busy, leaving = false, onDecide, onHold }: {
  m: MembershipRequest; busy: boolean; leaving?: boolean; onDecide: (approve: boolean) => void; onHold?: () => void
}) {
  const initials = `${m.first_name?.[0] ?? ''}${m.last_name?.[0] ?? ''}`.toUpperCase() || '?'
  const rejected = m.status === 'rejected'
  const held = !rejected && !!m.on_hold
  const status = rejected
    ? `Refusée ${m.decided_at ? ago(m.decided_at) : ''}`
    : held
      ? `Mise en attente ${m.held_at ? ago(m.held_at) : ''}${m.held_by ? ` par ${m.held_by}` : ''}`
      : `Nouvelle inscription · ${m.requested_at ? ago(m.requested_at) : ''}`
  // En attente : la date de la demande reste affichee (depuis quand la personne attend).
  const hidden = held ? ['Prénoms', 'Nom'] : ['Prénoms', 'Nom', 'Demande envoyée']
  return (
    <article className={`validation-card membership-card ${rejected ? 'is-rejected' : ''} ${held ? 'is-held' : ''} ${leaving ? 'is-leaving' : ''}`}>
      <div className="membership-head">
        {m.photo_url ? <img className="membership-photo" src={m.photo_url} alt="" width={52} height={52} loading="lazy" decoding="async" /> : <span className="membership-photo">{initials}</span>}
        <div className="membership-who">
          <strong>{m.name}</strong>
          <small>{status}</small>
        </div>
      </div>
      <dl className="membership-details">
        {m.details.filter((d) => !hidden.includes(d.label)).map((d) => (
          <div key={d.label}><dt>{d.label}</dt><dd>{d.label === 'Téléphone' ? <a href={`tel:${d.value}`}>{d.value}</a> : d.value}</dd></div>
        ))}
      </dl>
      <div className="decision-actions">
        {!rejected && <button className="btn btn-ghost small" disabled={busy} onClick={() => onDecide(false)}>Rejeter</button>}
        {!rejected && !held && onHold && <button className="btn btn-ghost small" disabled={busy} onClick={onHold}>En attente</button>}
        <button className="btn btn-primary small" disabled={busy} onClick={() => onDecide(true)}>{busy ? <span className="spinner" /> : 'Valider'}</button>
      </div>
    </article>
  )
}
