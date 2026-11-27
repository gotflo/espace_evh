import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, peek } from '../../api/client'
import { AppLayout } from '../../components/AppLayout'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Icon } from '../../components/Icon'
import { LoadError } from '../../components/LoadError'
import { MembershipCard } from '../../components/MembershipCard'
import { SkeletonCard } from '../../components/Skeleton'
import { usePulse } from '../../pulse'
import type { MembershipRequest } from '../../types'
import { refreshValidationsCount } from '../../utils/validationsCount'

interface HeldData { memberships: MembershipRequest[] }

/**
 * Inscriptions mises en attente par le pasteur (bouton « En attente » de Validations). Elles se valident ou se
 * rejettent ici, plus tard, avec les memes effets que dans Validations. La personne n'en sait rien : elle voit
 * toujours que son inscription est en cours de validation.
 */
export default function HeldMemberships() {
  const [data, setData] = useState<HeldData | null>(() => peek<HeldData>('/admin/memberships/on-hold') ?? null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState<number | null>(null)
  const [leaving, setLeaving] = useState<number | null>(null)
  const [rejecting, setRejecting] = useState<MembershipRequest | null>(null)
  const deciding = useRef(false)

  const load = useCallback(() => {
    setLoadError('')
    api<HeldData>('/admin/memberships/on-hold').then(setData)
      .catch((err) => setLoadError(err instanceof ApiError ? err.firstMessage : 'Erreur.'))
  }, [])
  useEffect(() => { load() }, [load])
  // Un autre pasteur met en attente ou decide : la liste suit (sauf pendant sa propre decision).
  usePulse('validations', () => { if (!deciding.current) load() })

  /** Decision envoyee, puis la carte s'efface doucement et la liste a jour s'affiche (meme en cas d'erreur). */
  async function decide(m: MembershipRequest, approve: boolean) {
    setBusy(m.user_id)
    deciding.current = true
    let failure: unknown = null
    try {
      await api(`/admin/validations/memberships/${m.user_id}`, { method: 'POST', body: { decision: approve ? 'approved' : 'rejected' } })
    } catch (e) { failure = e }
    try {
      const fresh = await api<HeldData>('/admin/memberships/on-hold')
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (!reduce && !fresh.memberships.some((x) => x.user_id === m.user_id)) {
        setLeaving(m.user_id)
        await new Promise((r) => setTimeout(r, 260))
      }
      setData(fresh)
      setLoadError('')
      void refreshValidationsCount()
    } catch { load() } finally { setLeaving(null); setBusy(null); deciding.current = false }
    if (failure) throw failure
  }

  const count = data?.memberships.length ?? 0
  return (
    <AppLayout title="Inscriptions en attente" subtitle={data ? `${count} inscription(s) mise(s) en attente` : 'Inscriptions mises de côté'}>
      <p className="helper mb">Les inscriptions que vous avez mises en attente depuis Validations. Validez-les ou rejetez-les quand vous le souhaitez :
        la personne n’est pas prévenue de la mise en attente et voit toujours son inscription en cours de validation.</p>
      {data === null ? (
        loadError ? <LoadError message={loadError} onRetry={load} /> : <div className="validation-grid"><SkeletonCard /><SkeletonCard /></div>
      ) : count === 0 ? (
        <div className="empty-state">
          <Icon name="pause" size={28} />
          <h3>Aucune inscription en attente</h3>
          <p>Dans Validations, « En attente » met une inscription de côté ici.</p>
        </div>
      ) : (
        <div className="validation-grid">
          {data.memberships.map((m) => (
            <MembershipCard key={m.user_id} m={m} busy={busy === m.user_id} leaving={leaving === m.user_id}
              onDecide={(approve) => (approve ? void decide(m, true).catch(() => {}) : setRejecting(m))} />
          ))}
        </div>
      )}
      {rejecting && (
        <ConfirmDialog title={`Rejeter l’inscription de ${rejecting.name} ?`} danger confirmLabel="Rejeter"
          text="La personne n’aura pas accès à la plateforme. Vous pourrez encore la valider plus tard, depuis Validations."
          onConfirm={() => decide(rejecting, false)} onClose={() => setRejecting(null)} />
      )}
    </AppLayout>
  )
}
