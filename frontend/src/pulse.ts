// « Pouls » de l'application : un seul appel leger (/me/pulse) toutes les ~45 s quand
// l'application est visible. Chaque écran s'abonne aux données qui l'intéressent et ne se
// recharge que si elles ont change. Remplace les rafraichissements periodiques de chaque
// composant (qui multipliaient les requetes par le nombre de membres connectes).
import { useEffect, useRef } from 'react'
import { api, auth, markStale, onDataChanged } from './api/client'
import { setUnread } from './notifications'
import { setChatUnread } from './chat/chat'
import { accountOpen } from './utils/accountOpen'

export type PulseKey = 'announcements' | 'events' | 'exercises' | 'requests' | 'members' | 'validations' | 'fiss' | 'attendance' | 'leader_reports' | 'gem_reports' | 'resolutions' | 'assignments' | 'appointments' | 'services' | 'verses' | 'settings' | 'cultes' | 'formations' | 'unread' | 'mine'

type Versions = Partial<Record<PulseKey, string>>
type Listener = (v: Versions) => void

const BASE_INTERVAL = 45000
let versions: Versions = {}
let lastPoll = 0
let inflight: Promise<void> | null = null
let timer: number | undefined
const listeners = new Set<Listener>()

export function pollNow(): Promise<void> {
  // Compte en attente de validation : le serveur refuserait (rien a suivre avant l'ouverture du compte).
  if (!auth.get() || !accountOpen()) return Promise.resolve()
  if (inflight) return inflight
  lastPoll = Date.now()
  inflight = api<{ unread: number; chat?: number; versions: Versions }>('/me/pulse')
    .then((r) => {
      setUnread(r.unread)
      setChatUnread(r.chat ?? 0)
      const next = { ...r.versions, unread: String(r.unread) }
      // Quelque chose a change sur le serveur : aucune lecture recente n'est reutilisee.
      if (JSON.stringify(next) !== JSON.stringify(versions)) markStale()
      versions = next
      listeners.forEach((l) => l(versions))
    })
    .catch(() => { /* hors ligne ou serveur occupe : on reessaiera au prochain passage */ })
    .finally(() => { inflight = null })
  return inflight
}

function schedule() {
  window.clearTimeout(timer)
  // Etalement aleatoire : les appareils ne se synchronisent pas tous a la meme seconde.
  const delay = BASE_INTERVAL + Math.round((Math.random() - 0.5) * 20000)
  timer = window.setTimeout(() => {
    if (document.visibilityState === 'visible') void pollNow()
    schedule()
  }, delay)
}

let started = false
/** Demarre le pouls (une fois, apres connexion). */
export function startPulse() {
  if (started) return
  started = true
  // Premier passage un peu apres l'ouverture : les donnees de la page partent d'abord
  // (le nombre de notifications non lues arrive deja avec le compte).
  window.setTimeout(() => void pollNow(), 2000)
  schedule()
  const onVisible = () => {
    if (document.visibilityState === 'visible' && Date.now() - lastPoll > 15000) void pollNow()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)
  window.addEventListener('online', () => void pollNow())
  // Action de l'utilisateur enregistree (publication, validation, reponse...) : les autres blocs
  // et pages concernes se mettent a jour tout de suite, sans attendre le prochain passage.
  let soon: number | undefined
  onDataChanged(() => {
    window.clearTimeout(soon)
    soon = window.setTimeout(() => void pollNow(), 400)
  })
  // Push recu : mise a jour rapide, etalee sur 20 s (une diffusion arrive en meme temps sur tous les
  // appareils ; le message s'affiche dès l'arrivée du push, seul le rafraichissement est etale).
  let afterPush: number | undefined
  navigator.serviceWorker?.addEventListener('message', (e: MessageEvent) => {
    if (e.data?.type !== 'evh-push') return
    window.clearTimeout(afterPush)
    afterPush = window.setTimeout(() => void pollNow(), Math.round(Math.random() * 20000))
  })
}

/**
 * Recharge `reload` quand l'une des donnees `keys` change sur le serveur.
 * Le composant garde la main sur son chargement initial.
 */
export function usePulse(keys: PulseKey | PulseKey[], reload: () => void, enabled = true) {
  const cb = useRef(reload)
  cb.current = reload
  const list = Array.isArray(keys) ? keys : [keys]
  const signature = list.join(',')

  useEffect(() => {
    if (!enabled) return
    const watched = signature.split(',') as PulseKey[]
    const snapshot = (v: Versions) => watched.map((k) => v[k] ?? '').join('|')
    let seen = snapshot(versions)
    const listener: Listener = (v) => {
      const now = snapshot(v)
      if (now !== seen) {
        const first = seen.replace(/\|/g, '') === ''
        seen = now
        if (!first) cb.current()
      }
    }
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }, [signature, enabled])
}
