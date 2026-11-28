import type { ReactNode } from 'react'
import { Icon } from './Icon'
import type { Culte } from '../types'
import { duration, longDate, shortDate, sinceStart, youtubeUrl } from '../utils/cultes'
import '../cultes.css'

/** Triangle plein (bouton lecture). */
export function PlayIcon({ className = 'cu-play-ic' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor" />
    </svg>
  )
}

/** Logo YouTube (bouton « Ouvrir sur YouTube »). */
export function YouTubeIcon() {
  return (
    <svg width="22" height="16" viewBox="0 0 28 20" aria-hidden="true" focusable="false">
      <rect rx="5" width="28" height="20" fill="#FF0000" /><path d="M11 5.8l7.4 4.2-7.4 4.2z" fill="#fff" />
    </svg>
  )
}

/** Miniature hebergee sur la plateforme (fond teal si elle n'est pas encore la). */
export function CulteImage({ src, large = false }: { src: string | null; large?: boolean }) {
  return src
    ? <img src={src} alt="" loading={large ? 'eager' : 'lazy'} decoding="async" />
    : <span className="cu-media-empty"><Icon name="culte" size={large ? 40 : 22} /></span>
}

/** Petite vignette d'une ligne : remplit toute la hauteur de la ligne. */
export function CulteThumb({ culte, showNew = false }: { culte: Culte; showNew?: boolean }) {
  const started = !culte.watch.completed && culte.watch.percent > 0
  return (
    <span className="cu-thumb" aria-hidden="true">
      <CulteImage src={culte.thumb} />
      {showNew && culte.new && <span className="cu-pill is-sm">Nouveau</span>}
      {culte.duration ? <span className="cu-dur">{duration(culte.duration)}</span> : null}
      {started && <span className="cu-prog"><i style={{ width: `${culte.watch.percent}%` }} /></span>}
    </span>
  )
}

/** Ce que le membre a deja fait de ce culte (vu, en cours, note, serie, parties). */
export function CulteFlags({ culte, long = false }: { culte: Culte; long?: boolean }) {
  const started = !culte.watch.completed && culte.watch.percent > 0
  return (
    <span className="cu-flags">
      {culte.live && <span className="cu-chip is-red">En direct</span>}
      {culte.watch.completed && <span className="cu-chip is-ok"><Icon name="check" size={12} />Vu</span>}
      {started && <span className="cu-chip is-gold">{culte.watch.percent} %</span>}
      {culte.has_note && <span className="cu-chip is-teal"><Icon name="edit" size={12} />Note</span>}
      {culte.series && <span className={`cu-chip${long ? ' is-teal' : ''}`}><Icon name="layers" size={12} />{long ? `Série · ${culte.series.size} dimanches` : 'Série'}</span>}
      {culte.parts > 1 && <span className="cu-chip">{culte.parts} parties</span>}
    </span>
  )
}

/** Ligne d'un culte dans les listes. */
export function CulteRow({ culte, onOpen }: { culte: Culte; onOpen: () => void }) {
  return (
    <button type="button" className="cu-row" onClick={onOpen}
      aria-label={`${longDate(culte.date)} : ${culte.theme}${culte.preacher ? `, ${culte.preacher}` : ''}${culte.new ? ', nouveau' : ''}${culte.watch.completed ? ', vu' : ''}${culte.has_note ? ', avec mes notes' : ''}`}>
      <CulteThumb culte={culte} />
      <span className="cu-meta">
        <span className="cu-date">{shortDate(culte.date)}{culte.new && <span className="cu-pill is-sm">Nouveau</span>}</span>
        <span className="cu-theme">{culte.theme}</span>
        {culte.preacher && <span className="cu-who">{culte.preacher}</span>}
        <CulteFlags culte={culte} />
      </span>
    </button>
  )
}

/** Bandeau discret pendant le direct du dimanche (aucune notification). */
export function LiveBanner({ culte, onNotes, footer }: { culte: Culte; onNotes: () => void; footer?: ReactNode }) {
  return (
    <section className="cu-live" aria-label="Culte en direct">
      <div className="cu-live-head">
        <span className="cu-onair"><i aria-hidden="true" />En direct</span>
        <span className="cu-live-now">{sinceStart(culte.started_at)}</span>
      </div>
      <h2>Culte du dimanche</h2>
      <p className="cu-live-sub">{longDate(culte.date)} · en ce moment sur YouTube</p>
      <div className="cu-btns">
        <a className="cu-btn is-gold" href={youtubeUrl(culte.youtube_id)} target="_blank" rel="noopener noreferrer"><YouTubeIcon /><span>Rejoindre le direct</span></a>
      </div>
      <button type="button" className="cu-live-foot" onClick={onNotes}>
        <Icon name="edit" size={14} /><span><u>Vos notes de ce culte</u> vous attendent ici, même pendant le direct.</span>
      </button>
      {footer}
    </section>
  )
}
