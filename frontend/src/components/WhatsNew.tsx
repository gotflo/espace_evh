import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, peek } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { WHATS_NEW_RELEASE, WHATS_NEW_SLIDES, type WhatsNewSlide } from '../data/whatsNew'
import type { Culte } from '../types'
import { Icon } from './Icon'
import { ModalLayer } from './ModalLayer'
import '../whatsnew.css'

/** Deja montree pendant cette ouverture de l'application (l'accueil peut etre rouvert plusieurs fois). */
let shownThisSession = false

const storageKey = (userId: number) => `evh_whats_new:u${userId}`
function seenOnThisDevice(userId: number): boolean {
  try { return localStorage.getItem(storageKey(userId)) === WHATS_NEW_RELEASE } catch { return false }
}

/**
 * Presentation des nouveautes, sur l'accueil, une seule fois par compte apres une mise en ligne : quelques
 * diapositives (glisser, fleches, « Suivant »), puis plus jamais. Marquee « vue » des son affichage (sur
 * l'appareil et sur le serveur) : fermer l'application pendant la presentation ne la fait pas revenir.
 */
export function WhatsNew() {
  const { user, isPlatformManager, moduleOn, hasPermission } = useAuth()
  const navigate = useNavigate()
  const slides = useMemo(() => WHATS_NEW_SLIDES.filter((s) => !s.module || moduleOn(s.module)), [moduleOn])
  const due = !!user && !isPlatformManager && slides.length > 0 && user.whats_new_seen !== WHATS_NEW_RELEASE
    && !shownThisSession && !seenOnThisDevice(user.id)
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const touch = useRef<{ x: number; y: number } | null>(null)
  // Miniature du dernier culte (illustration de « Mes cultes ») : deja lue par l'accueil, sinon demandee ici.
  const [thumb, setThumb] = useState<string | null>(() => peek<{ culte: Culte | null }>('/me/cultes/latest')?.culte?.thumb_large ?? null)
  const wantsThumb = open && !thumb && slides.some((s) => s.key === 'cultes')
  useEffect(() => {
    if (!wantsThumb) return
    let alive = true
    api<{ culte: Culte | null }>('/me/cultes/latest', { toast: false }).then((d) => { if (alive) setThumb(d.culte?.thumb_large ?? null) }).catch(() => {})
    return () => { alive = false }
  }, [wantsThumb])

  useEffect(() => {
    if (!due || !user) return
    // Un court instant apres l'arrivee sur l'accueil : la page s'affiche d'abord.
    const t = window.setTimeout(() => {
      shownThisSession = true
      try { localStorage.setItem(storageKey(user.id), WHATS_NEW_RELEASE) } catch { /* stockage indisponible */ }
      api('/me/whats-new', { method: 'PUT', body: { release: WHATS_NEW_RELEASE }, toast: false }).catch(() => { /* deja note sur l'appareil */ })
      setOpen(true)
    }, 700)
    return () => window.clearTimeout(t)
  }, [due, user])

  // Fleches du clavier (ordinateur).
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(slides.length - 1, i + 1))
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1))
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, slides.length])

  if (!open) return null
  const slide = slides[Math.min(index, slides.length - 1)]
  const last = index >= slides.length - 1
  const close = () => setOpen(false)
  const go = (to: string) => { close(); navigate(to) }
  const onTouchStart = (e: TouchEvent) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }
  const onTouchEnd = (e: TouchEvent) => {
    const start = touch.current
    touch.current = null
    if (!start) return
    const dx = e.changedTouches[0].clientX - start.x
    const dy = e.changedTouches[0].clientY - start.y
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return
    setIndex((i) => (dx < 0 ? Math.min(slides.length - 1, i + 1) : Math.max(0, i - 1)))
  }
  const count = slides.length === 1 ? 'Nouveauté' : `${['', 'Une', 'Deux', 'Trois', 'Quatre'][slides.length] ?? slides.length} nouveautés`

  return (
    <ModalLayer className="modal-overlay wn-overlay" onClick={close}>
      <div className="modal-box wn-box" aria-labelledby="wn-title" aria-describedby="wn-text" onClick={(e) => e.stopPropagation()}
        onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="wn-top">
          <span className="wn-eyebrow"><Icon name="spark" size={14} />{count}</span>
          <button type="button" className="wn-skip" onClick={close}>{last ? 'Fermer' : 'Passer'}</button>
        </div>

        <div className="wn-slide" key={slide.key} role="group" aria-roledescription="diapositive" aria-label={`${index + 1} sur ${slides.length}`}>
          <Visual slide={slide} thumb={thumb} />
          <h2 id="wn-title" className="wn-title">{slide.title}<span className="wn-new">Nouveau</span></h2>
          <p id="wn-text" className="wn-text">{slide.text}</p>
          {slide.points && (
            <ul className="wn-points">
              {slide.points.map((p) => <li key={p}><Icon name="check" size={15} />{p}</li>)}
            </ul>
          )}
          {slide.leader && slide.leader.perms.some((k) => hasPermission(k)) && (
            <p className="wn-leader"><Icon name="roles" size={15} />{slide.leader.text}</p>
          )}
          {slide.action && (
            <button type="button" className="wn-action" onClick={() => go(slide.action!.to)}>
              {slide.action.label}<Icon name="chevron" size={15} />
            </button>
          )}
        </div>

        <div className="wn-foot">
          {slides.length > 1 ? (
            <div className="wn-dots" role="tablist" aria-label="Nouveautés">
              {slides.map((s, i) => (
                <button key={s.key} type="button" role="tab" aria-selected={i === index} aria-label={`${s.title} (${i + 1} sur ${slides.length})`}
                  className={`wn-dot${i === index ? ' is-on' : ''}`} onClick={() => setIndex(i)} />
              ))}
            </div>
          ) : <span />}
          <button type="button" className="btn btn-primary wn-next" onClick={() => (last ? close() : setIndex(index + 1))}>
            {last ? 'C’est parti' : 'Suivant'}
          </button>
        </div>
      </div>
    </ModalLayer>
  )
}

/** Image de chaque nouveaute : la vraie miniature du dernier culte si elle est la, les écoles pour Formation. */
function Visual({ slide, thumb }: { slide: WhatsNewSlide; thumb: string | null }) {
  if (slide.key === 'cultes') {
    return (
      <div className="wn-visual is-cultes" aria-hidden="true">
        {thumb ? <img src={thumb} alt="" /> : <Icon name="culte" size={58} />}
        {thumb && <span className="wn-play"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor" /></svg></span>}
      </div>
    )
  }
  if (slide.key === 'formation') {
    return (
      <div className="wn-visual is-formation" aria-hidden="true">
        {['Eden', 'Académie', 'Porteur de vie', 'Autres'].map((name, i) => (
          <span key={name} className={`wn-school${i === 0 || i === 2 ? ' is-on' : ''}`}>
            <i>{(i === 0 || i === 2) && <Icon name="check" size={11} />}</i>{name}
          </span>
        ))}
      </div>
    )
  }
  return <div className="wn-visual" aria-hidden="true"><Icon name="spark" size={54} /></div>
}
