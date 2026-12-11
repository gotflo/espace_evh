import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import logo from '../assets/nuit-de-gloire-logo.webp'
import '../nuitdegloire.css'

/**
 * Nuit de Gloire 26-27 (demande du 11/12) : la soiree du 31 decembre mise en avant sur l'accueil de tous, avec un
 * petit compte a rebours, jusqu'a la fin de la soiree ; ensuite plus rien. Textes et liens repris tels quels du site
 * de la soiree (nuitdegloire.vasesdhonneurchicoutimi.org), rien d'ajoute.
 * Leger : un logo de 29 Ko (dans le build, demande seulement quand la carte s'affiche), pas d'appel au serveur, et
 * le compte a rebours ne tourne que lorsque la page est visible.
 * « × » : masquee jusqu'au jour meme (elle revient une fois le 31 decembre), puis pour de bon (jamais insistante).
 * Animations fines (nuitdegloire.css) : entree en cascade, lueur du logo, etincelles, reflet du bouton, chiffres qui
 * remontent, fermeture en fondu ; opacite et petits deplacements seulement, rien pour qui reduit les animations.
 */
const SITE = 'https://nuitdegloire.vasesdhonneurchicoutimi.org'
/** Heure de Chicoutimi (heure normale de l'Est, UTC-5), comme sur le site de la soiree. */
const START = Date.parse('2026-12-31T21:00:00-05:00')
const END = Date.parse('2027-01-01T04:00:00-05:00')
const DAY_OF = Date.parse('2026-12-31T00:00:00-05:00')
const DIRECTIONS = 'https://www.google.com/maps/dir/?api=1&destination=70+Rue+Racine+Est%2C+Chicoutimi%2C+QC+G7H+1P6'
const STORAGE_KEY = 'evh_nuit_de_gloire_2627'

function closedFor(now: number): boolean {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === 'done' || (v === 'later' && now < DAY_OF)
  } catch { return false }
}

const external = { target: '_blank', rel: 'noopener noreferrer' } as const

/** Entree en cascade une seule fois par ouverture de l'application (pas a chaque retour sur l'accueil). */
let entered = false
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

export function NuitDeGloire() {
  const [now, setNow] = useState(() => Date.now())
  const [closed, setClosed] = useState(() => closedFor(Date.now()))
  const refresh = useCallback(() => setNow(Date.now()), [])
  const ref = useRef<HTMLElement>(null)
  const [entering] = useState(() => !entered)
  // Animations continues (lueur du logo, etincelles, reflet du bouton) : seulement quand la carte est a l'ecran.
  const [live, setLive] = useState(() => typeof IntersectionObserver === 'undefined')
  const [leaving, setLeaving] = useState(false)
  const shown = now < END && !closed

  useEffect(() => { entered = true }, [])
  useEffect(() => {
    const el = ref.current
    if (!shown || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setLive(e.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [shown])

  // Retour sur l'application (mise en veille, autre onglet) : phase et « masquée jusqu'au 31 » recalculées.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') { setNow(Date.now()); setClosed(closedFor(Date.now())) } }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  // Pendant la soiree, la carte s'efface d'elle-meme a la fin, meme si l'accueil reste ouvert.
  useEffect(() => {
    if (now < START || now >= END) return
    const t = window.setTimeout(refresh, END - now + 50)
    return () => window.clearTimeout(t)
  }, [now, refresh])

  if (!shown) return null
  const tonight = now >= START
  const close = () => {
    try { localStorage.setItem(STORAGE_KEY, Date.now() < DAY_OF ? 'later' : 'done') } catch { /* stockage indisponible : masquee pour cette visite */ }
    const el = ref.current
    if (!el || reducedMotion()) { setClosed(true); return }
    // Fondu puis repli en douceur : le reste de l'accueil remonte sans saut.
    el.style.height = `${el.offsetHeight}px`
    void el.offsetHeight
    setLeaving(true)
    window.setTimeout(() => setClosed(true), 460)
  }
  const classes = ['ndg', entering && 'is-entering', live && 'is-live', leaving && 'is-leaving'].filter(Boolean).join(' ')

  return (
    <section ref={ref} className={classes} aria-labelledby="ndg-title">
      {/* Quelques etincelles qui scintillent lentement (decor). */}
      <span className="ndg-sparks" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      <button type="button" className="ndg-close" onClick={close} aria-label="Masquer la Nuit de Gloire" disabled={leaving}>
        <Icon name="close" size={18} />
      </button>
      <p className="ndg-eyebrow">L'Église Vases d'Honneur Chicoutimi t'invite</p>
      <a className="ndg-logo" href={`${SITE}/`} {...external}>
        <img src={logo} width={400} height={232} decoding="async" alt="Nuit de Gloire 26-27, le 31 décembre : la Traversée des Églises VH" />
      </a>
      <h3 id="ndg-title" className="ndg-title">Une famille qui veille, et une place pour toi.</h3>

      {tonight ? (
        <>
          <p className="ndg-text">C'est ce soir. Les portes sont ouvertes depuis 21 h, au 70, rue Racine Est. Il reste de la place, viens comme tu es.</p>
          <div className="ndg-btns">
            <a className="ndg-btn is-gold" href={DIRECTIONS} {...external}><Icon name="pin" size={17} /><span>Itinéraire jusqu'à l'église</span></a>
            <a className="ndg-btn is-ghost" href={`${SITE}/mon-verset`} {...external}><span>Un verset pour 2027</span></a>
          </div>
        </>
      ) : (
        <>
          <Countdown to={START} onDone={refresh} />
          <dl className="ndg-facts">
            <div><Icon name="calendar" size={16} /><dt>Quand</dt><dd>Jeudi 31 décembre 2026</dd></div>
            <div><Icon name="clock" size={16} /><dt>Accueil</dt><dd>Dès 21 h</dd></div>
            <div><Icon name="pin" size={16} /><dt>Où</dt><dd>70, rue Racine Est, Chicoutimi</dd></div>
            <div><Icon name="gift" size={16} /><dt>Entrée</dt><dd>Libre, sans billet ni inscription</dd></div>
          </dl>
          <div className="ndg-btns">
            <a className="ndg-btn is-gold" href={`${SITE}/infos-pratiques`} {...external}><span>Préparer ma venue</span></a>
            <a className="ndg-btn is-ghost" href={`${SITE}/inviter`} {...external}><span>Inviter quelqu'un</span></a>
          </div>
          <a className="ndg-link" href={`${SITE}/nuit-de-gloire-chicoutimi.ics`} {...external}><Icon name="calendar" size={15} />Ajouter à mon agenda</a>
        </>
      )}
    </section>
  )
}

const two = (n: number) => String(n).padStart(2, '0')
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

/**
 * Petit compte a rebours (jours, heures, minutes, secondes) jusqu'a 21 h le 31. Un tour juste apres chaque changement
 * de seconde, recale sur l'heure de l'appareil (jamais de retard apres une mise en veille) ; arrete quand la page est
 * cachee. Les lecteurs d'ecran lisent la phrase (a la minute), pas chaque seconde.
 */
function Countdown({ to, onDone }: { to: number; onDone: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, to - Date.now()))
  useEffect(() => {
    let timer = 0
    const tick = () => {
      window.clearTimeout(timer)
      const rest = to - Date.now()
      setLeft(Math.max(0, rest))
      if (rest <= 0) { onDone(); return }
      if (document.visibilityState !== 'hidden') timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 15)
    }
    const onVisible = () => { if (document.visibilityState === 'visible') tick() }
    tick()
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [to, onDone])

  const s = Math.floor(left / 1000)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const units: [string, string, string?][] = [
    ...(d > 0 ? [[String(d), d > 1 ? 'jours' : 'jour'] as [string, string]] : []),
    [two(h), 'h'], [two(m), 'min'], [two(s % 60), 's', 'is-sec'],
  ]
  const label = `Encore ${d > 0 ? `${plural(d, 'jour')}, ` : ''}${plural(h, 'heure')} et ${plural(m, 'minute')}`

  return (
    <p className="ndg-count" role="timer" aria-label={label}>
      {units.map(([n, unit, cls]) => (
        // Cle = valeur : le chiffre qui change remonte en douceur (seul lui, les autres ne bougent pas).
        <span key={unit} className={`ndg-unit${cls ? ` ${cls}` : ''}`} aria-hidden="true"><b key={n}>{n}</b><small>{unit}</small></span>
      ))}
    </p>
  )
}
