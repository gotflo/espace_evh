// Formation : petites mises en forme communes (page du membre, tableau de bord, fiche du membre).

const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

/** « Depuis le 28 nov. 2026 » (date d'inscription a l'ecole). */
export function sinceLabel(date: string | null | undefined): string {
  if (!date) return ''
  const [y, m, d] = date.split('-').map(Number)
  return `Depuis le ${d === 1 ? '1er' : d} ${MONTHS_SHORT[(m || 1) - 1]} ${y}`
}

/** Initiales d'un nom (avatar sans photo). */
export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
}

/** Texte compare sans accents ni majuscules. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}
