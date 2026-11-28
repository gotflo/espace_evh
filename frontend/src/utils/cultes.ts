// « Mes cultes » : dates, durees, recherche et modele de notes, communs a la liste, au detail, a l'accueil et a la gestion.
import type { RichDoc, RichNode } from '../rich/doc'
import { docText } from '../rich/doc'
import type { Culte } from '../types'

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
const DAYS_SHORT = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.']
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

/** « 2026-11-22 » en date locale (sans decalage de fuseau). */
export function dayOf(date: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

const dayNumber = (d: Date) => (d.getDate() === 1 ? '1er' : String(d.getDate()))

/** « Dim. 22 nov. » */
export function shortDate(date: string): string {
  const d = dayOf(date)
  return `${DAYS_SHORT[d.getDay()]} ${dayNumber(d)} ${MONTHS_SHORT[d.getMonth()]}`
}

/** « Dimanche 22 novembre 2026 » (année omise si c'est l'année en cours et `year` est false). */
export function longDate(date: string, year = true): string {
  const d = dayOf(date)
  const day = DAYS[d.getDay()]
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${dayNumber(d)} ${MONTHS[d.getMonth()]}${year ? ` ${d.getFullYear()}` : ''}`
}

/** « Culte du dimanche » (ou du jour de la video ajoutee a la main). */
export function culteLabel(date: string): string {
  return `Culte du ${DAYS[dayOf(date).getDay()]}`
}

/** « Novembre 2026 » */
export function monthLabel(date: string): string {
  const d = dayOf(date)
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** « 8 → 22 novembre 2026 », « 27 sept. → 4 oct. 2026 » */
export function rangeLabel(from: string, to: string): string {
  const a = dayOf(from)
  const b = dayOf(to)
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) return `${dayNumber(a)} → ${dayNumber(b)} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`
  if (a.getFullYear() === b.getFullYear()) return `${dayNumber(a)} ${MONTHS_SHORT[a.getMonth()]} → ${dayNumber(b)} ${MONTHS_SHORT[b.getMonth()]} ${b.getFullYear()}`
  return `${dayNumber(a)} ${MONTHS_SHORT[a.getMonth()]} ${a.getFullYear()} → ${dayNumber(b)} ${MONTHS_SHORT[b.getMonth()]} ${b.getFullYear()}`
}

/** « 2 h 48 », « 14 min » */
export function duration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return ''
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${Math.max(1, m)} min`
}

/** « 48 min », « 1 h 12 » : endroit ou reprendre. */
export function at(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`
}

/** « il y a 12 min » depuis le debut du direct. */
export function sinceStart(iso: string | null): string {
  if (!iso) return ''
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000))
  if (min < 1) return 'Commence à l’instant'
  if (min < 60) return `Commencé il y a ${min} min`
  const h = Math.floor(min / 60)
  return `Commencé il y a ${h} h ${String(min % 60).padStart(2, '0')}`
}

/** Texte compare sans accents ni majuscules (« priere » trouve « PRIÈRE »). */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").toLowerCase()
}

export function matches(c: Culte, query: string): boolean {
  const q = fold(query.trim())
  if (!q) return true
  const hay = fold([c.theme, c.preacher ?? '', c.title, longDate(c.date), shortDate(c.date), monthLabel(c.date)].join(' '))
  return q.split(/\s+/).every((word) => hay.includes(word))
}

/** YouTube, a l'endroit ou reprendre. */
export function youtubeUrl(id: string, seconds = 0): string {
  return `https://www.youtube.com/watch?v=${id}${seconds > 5 ? `&t=${Math.floor(seconds)}s` : ''}`
}

// ---------------------------------------------------------------- modele de notes

/** Rubriques du modele (bouton « Modèle ») : une aide a structurer, jamais enregistree seule. */
export const NOTE_SECTIONS = ['Ce que je retiens', 'Versets notés', 'À mettre en pratique']

export function noteTemplate(): RichDoc {
  const content: RichNode[] = []
  for (const title of NOTE_SECTIONS) {
    content.push({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: title }] })
    content.push({ type: 'paragraph' })
  }
  return { type: 'doc', content }
}

/** Vrai si le document contient autre chose que les titres du modele. */
export function hasWriting(doc: RichDoc | null | undefined): boolean {
  return docText(doc).split('\n').some((line) => line.trim() !== '' && !NOTE_SECTIONS.includes(line.trim()))
}

/** Extrait d'une note : les titres en gras suivis d'un tiret, le reste a la suite. */
export function excerpt(doc: RichDoc | null | undefined, text: string): { bold: boolean; text: string }[] {
  if (!doc?.content?.length) return [{ bold: false, text }]
  const out: { bold: boolean; text: string }[] = []
  const flat = (nodes?: RichNode[]): string => (nodes ?? []).map((n) => (n.text ?? '') + (n.content ? ` ${flat(n.content)}` : '')).join('').trim()
  const blocks = doc.content.map((node) => ({ heading: node.type === 'heading', text: flat(node.content) })).filter((b) => b.text)
  blocks.forEach((b, i) => {
    if (!b.heading) out.push({ bold: false, text: `${b.text} ` })
    // Un titre sans rien d'ecrit dessous (rubrique du modele laissee vide) n'apparait pas dans l'extrait.
    else if (blocks[i + 1] && !blocks[i + 1].heading) out.push({ bold: true, text: `${b.text} — ` })
  })
  return out.length ? out : [{ bold: false, text }]
}

/** Note a afficher : les rubriques laissees vides (titres du modele sans rien dessous) n'apparaissent pas. */
export function withoutEmptySections(doc: RichDoc | null | undefined): RichDoc | null {
  if (!doc?.content?.length) return doc ?? null
  const isEmpty = (n: RichNode) => n.type === 'paragraph' && !docText({ type: 'doc', content: [n] })
  const blocks = doc.content.filter((n) => !isEmpty(n))
  const content = blocks.filter((n, i) => n.type !== 'heading' || (blocks[i + 1] !== undefined && blocks[i + 1].type !== 'heading'))
  return { type: 'doc', content }
}
