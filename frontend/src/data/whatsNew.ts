// Presentation des nouveautes (accueil), montree UNE fois par compte apres une mise en ligne. Pour la prochaine :
// changer RELEASE (ex. '2.14') et les diapositives ; ceux qui ont vu '2.13' verront alors la nouvelle.
import type { ModuleName } from '../types'

export const WHATS_NEW_RELEASE = '2.13'

export interface WhatsNewSlide {
  key: string
  /** Module dont depend la diapositive (coupe : elle n'apparait pas). */
  module?: ModuleName
  title: string
  text: string
  points?: string[]
  /** Ligne en plus pour ceux qui ont l'une de ces permissions (ex. le tableau de bord des formations). */
  leader?: { perms: string[]; text: string }
  action?: { label: string; to: string }
}

export const WHATS_NEW_SLIDES: WhatsNewSlide[] = [
  {
    key: 'cultes', module: 'cultes',
    title: 'Mes cultes',
    text: 'Les cultes du dimanche de l’église, en vidéo, du plus récent au plus ancien.',
    points: ['Regardez-les ici et reprenez là où vous vous étiez arrêté.', 'Prenez vos notes pendant le culte : vous seul les lisez.'],
    action: { label: 'Voir les cultes', to: '/mes-cultes' },
  },
  {
    key: 'formation', module: 'formations',
    title: 'Formation',
    text: 'Indiquez les écoles de formation que vous suivez : Eden, Académie, Porteur de vie, ou une autre.',
    leader: { perms: ['formations.view'], text: 'Pour vous : dans Gestion › Formations, les membres inscrits par école.' },
    action: { label: 'Indiquer mes formations', to: '/formation' },
  },
]
