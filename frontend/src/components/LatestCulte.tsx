import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, peek } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { usePulse } from '../pulse'
import type { Culte } from '../types'
import { duration, longDate } from '../utils/cultes'
import { CulteFlags, CulteImage, LiveBanner, PlayIcon } from './CulteParts'
import { Icon } from './Icon'
import '../cultes.css'

/**
 * Accueil : le dernier culte du dimanche (regarder, prendre ses notes), ou le direct pendant qu'il a lieu. Discret :
 * rien ne s'affiche tant qu'aucun culte n'est arrive, et aucune notification n'est envoyee.
 */
export function LatestCulte() {
  const { moduleOn, isPlatformManager } = useAuth()
  const on = moduleOn('cultes') && !isPlatformManager
  const navigate = useNavigate()
  const [culte, setCulte] = useState<Culte | null>(() => peek<{ culte: Culte | null }>('/me/cultes/latest')?.culte ?? null)

  const load = useCallback(() => {
    if (!on) return
    api<{ culte: Culte | null }>('/me/cultes/latest', { toast: false }).then((d) => setCulte(d.culte)).catch(() => { /* carte simplement absente */ })
  }, [on])
  useEffect(() => { load() }, [load])
  usePulse('cultes', load, on)

  if (!on || !culte) return null
  const open = (extra = '') => navigate(`/mes-cultes/${culte.id}${extra}`)

  if (culte.live) {
    return (
      <div className="cu" style={{ maxWidth: 'none' }}>
        <LiveBanner culte={culte} onNotes={() => open('?notes=1')} />
      </div>
    )
  }

  return (
    <section className="panel cu cu-home" style={{ maxWidth: 'none' }} aria-label="Dernier culte">
      <div className="cu-home-head">
        <div>
          <p className="cu-eyebrow is-gold">Dernier culte</p>
          <h3>{longDate(culte.date, false)}</h3>
        </div>
        {culte.new && <span className="cu-pill">Nouveau</span>}
      </div>
      <button type="button" className="cu-media" onClick={() => open('?lecture=1')} aria-label={`Regarder : ${culte.theme}`}>
        <CulteImage src={culte.thumb_large} large />
        <span className="cu-shade" />
        {culte.duration ? <span className="cu-dur">{duration(culte.duration)}</span> : null}
        <span className="cu-playbtn" aria-hidden="true"><PlayIcon className="" /></span>
        {!culte.watch.completed && culte.watch.percent > 0 && <span className="cu-prog"><i style={{ width: `${culte.watch.percent}%` }} /></span>}
      </button>
      <h4 className="cu-theme is-lg">{culte.theme}</h4>
      {culte.preacher && <p className="cu-who"><Icon name="profile" size={15} /><span>{culte.preacher}</span></p>}
      <CulteFlags culte={culte} long />
      <div className="cu-btns">
        <button type="button" className="cu-btn is-gold" onClick={() => open('?lecture=1')}><PlayIcon /><span>{culte.watch.resume ? 'Reprendre' : 'Regarder'}</span></button>
        <button type="button" className="cu-btn is-ghost" onClick={() => open('?notes=1')}><Icon name="edit" size={17} /><span>Mes notes</span></button>
      </div>
      <Link className="cu-link" to="/mes-cultes">Tous mes cultes <Icon name="chevron" size={15} /></Link>
    </section>
  )
}
