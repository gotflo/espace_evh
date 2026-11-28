import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, peek } from '../api/client'
import { AppLayout } from '../components/AppLayout'
import { Icon } from '../components/Icon'
import { LoadError } from '../components/LoadError'
import { SkeletonCard } from '../components/Skeleton'
import type { FormationSchool, MyFormationsData } from '../types'
import { useDirty } from '../utils/dirty'
import { sinceLabel } from '../utils/formations'
import '../formations.css'

const OTHER: FormationSchool = 'autres'
const LABEL_MAX = 120

/**
 * Formation : le membre coche les écoles de formation qu'il suit (une ou plusieurs) ; « Autres » demande
 * l'intitule de la formation. Ses pasteurs, son patriarche et l'AP de sa tribu le voient.
 */
export default function MyFormation() {
  const [data, setData] = useState<MyFormationsData | null>(() => peek<MyFormationsData>('/me/formations') ?? null)
  const [loadError, setLoadError] = useState('')
  const [chosen, setChosen] = useState<FormationSchool[]>(() => data?.mine.map((m) => m.school) ?? [])
  const [other, setOther] = useState(() => data?.mine.find((m) => m.school === OTHER)?.label ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [labelError, setLabelError] = useState('')
  const hasOther = chosen.includes(OTHER)
  const form = useDirty({ chosen: [...chosen].sort(), other: hasOther ? other.trim() : '' })

  const apply = useCallback((d: MyFormationsData) => {
    setData(d)
    setChosen(d.mine.map((m) => m.school))
    setOther(d.mine.find((m) => m.school === OTHER)?.label ?? '')
  }, [])
  const load = useCallback(() => {
    api<MyFormationsData>('/me/formations').then((d) => { apply(d); form.reset(); setLoadError('') })
      .catch((err) => setLoadError(err instanceof ApiError ? err.firstMessage : 'Erreur.'))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lecture a l'ouverture seulement
  }, [apply])
  useEffect(() => { load() }, [load])

  const toggle = (key: FormationSchool) => {
    setError('')
    setChosen((c) => (c.includes(key) ? c.filter((k) => k !== key) : [...c, key]))
    if (key === OTHER) setLabelError('')
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (hasOther && !other.trim()) {
      setLabelError('Écrivez l’intitulé de votre formation.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const r = await api<{ mine: MyFormationsData['mine']; message: string }>('/me/formations', {
        method: 'PUT', body: { schools: chosen, other_label: hasOther ? other.trim() : null },
      })
      if (data) apply({ ...data, mine: r.mine })
      form.reset()
    } catch (err) {
      if (err instanceof ApiError && err.errors.other_label) setLabelError(err.errors.other_label[0])
      else setError(err instanceof ApiError ? err.firstMessage : 'Enregistrement impossible. Réessayez.')
    } finally { setSaving(false) }
  }

  const since = (key: FormationSchool) => data?.mine.find((m) => m.school === key)?.since ?? null

  return (
    <AppLayout title="Formation" subtitle="Les écoles que vous suivez">
      {data === null ? (
        loadError ? <LoadError message={loadError} onRetry={() => { setLoadError(''); load() }} /> : <SkeletonCard />
      ) : (
        <form className="panel fo-page" onSubmit={save} noValidate>
          <div className="panel-head"><h3 className="fo-title">Écoles de formation</h3></div>
          <p className="helper fo-help">Touchez les écoles que vous suivez : une ou plusieurs.</p>

          <div className="fo-grid" role="group" aria-label="Écoles de formation">
            {data.schools.map((s) => {
              const on = chosen.includes(s.key)
              const from = on ? since(s.key) : null
              return (
                <button key={s.key} type="button" className={`fo-card${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => toggle(s.key)}>
                  <span className="fo-check" aria-hidden="true">{on && <Icon name="check" size={14} />}</span>
                  <span className="fo-name">{s.label}</span>
                  {from && <span className="fo-since">{sinceLabel(from)}</span>}
                </button>
              )
            })}
          </div>

          {hasOther && (
            <div className="field fo-other">
              <label htmlFor="fo-other">Intitulé de la formation</label>
              <input id="fo-other" className="input" type="text" value={other} maxLength={LABEL_MAX} autoComplete="off" enterKeyHint="done"
                placeholder="Nom de la formation ou de l’école" aria-invalid={!!labelError} aria-describedby="fo-other-help"
                onChange={(e) => { setOther(e.target.value); setLabelError('') }} />
              <span id="fo-other-help" className={labelError ? 'fo-error' : 'helper'}>{labelError || `${other.trim().length} / ${LABEL_MAX}`}</span>
            </div>
          )}

          <p className="fo-privacy"><Icon name="lock" size={15} /><span>Vos pasteurs, ainsi que le patriarche et l’AP de votre tribu, voient les formations que vous suivez.</span></p>
          {error && <p className="alert alert-error">{error}</p>}
          <div className="editor-actions">
            <button type="submit" className="btn btn-primary" disabled={!form.dirty || saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
          </div>
        </form>
      )}
    </AppLayout>
  )
}
