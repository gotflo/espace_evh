import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, auth as tokenStore, onForbidden, onSessionExpired } from '../api/client'
import { forgetPushOnThisDevice } from '../push'
import { forgetChatPhotos, setChatUnread } from '../chat/chat'
import { setUnread } from '../notifications'
import { rememberPreviousVisit } from '../utils/visit'
import { clearAccountDrafts, setDraftAccount } from '../utils/drafts'
import { setAccountWaiting } from '../utils/accountOpen'
import type { AppSettings, AuthPayload, Membership, ModuleName, MyGem, Profile, User, UserRole } from '../types'

interface AuthState {
  user: User | null
  profile: Profile | null
  /** Son GEM et son Garde (null : dans aucun GEM). */
  myGem: MyGem | null
  roles: UserRole[]
  permissions: string[]
  isSuperAdmin: boolean
  /** Compte de gestion principal (numero reserve) : gestion seulement, pas d'espace membre. */
  isPlatformManager: boolean
  loading: boolean
  /** Ouverture avec une session, mais serveur injoignable (mise a jour en cours, reseau coupe) : nouvel essai automatique. */
  unreachable: boolean
  /** Relance tout de suite l'essai de connexion au serveur (bouton « Réessayer »). */
  retryNow: () => void
  isAuthenticated: boolean
  profileCompleted: boolean
  /** Tribu obligatoire pour terminer l'inscription ; membre deja inscrit a qui il manque une information. */
  registration: { tribe_required: boolean; reopened: boolean }
  /** Nouveau compte : en attente de la validation du pasteur (ou rejete). */
  membership: Membership
  setMembership: (m: Membership) => void
  login: (token: string, payload: AuthPayload) => void
  logout: () => Promise<void>
  refresh: () => Promise<void>
  setProfile: (p: Profile) => void
  hasPermission: (key: string) => boolean
  /** Reglages de la plateforme utiles a l'application. */
  settings: AppSettings
  /** Module active dans les reglages (actif par defaut si inconnu). */
  moduleOn: (name: ModuleName) => boolean
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfileState] = useState<Profile | null>(null)
  const [myGem, setMyGem] = useState<MyGem | null>(null)
  const [roles, setRoles] = useState<UserRole[]>([])
  const [permissions, setPermissions] = useState<string[]>([])
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [isPlatformManager, setIsPlatformManager] = useState(false)
  const [registration, setRegistration] = useState({ tribe_required: true, reopened: false })
  const [membership, setMembership] = useState<Membership>({ status: 'approved', submitted: true })
  const [loading, setLoading] = useState(true)
  const [unreachable, setUnreachable] = useState(false)
  // Compte deja charge : une relecture qui echoue (coupure) garde l'etat actuel.
  const signedIn = useRef(false)
  // Attentes en cours entre deux essais : reveillees par « Réessayer », le retour du reseau ou de l'application.
  const wakers = useRef(new Set<() => void>())
  const [settings, setSettings] = useState<AppSettings>({ modules: {}, push_prompt_snooze_days: 3 })

  const apply = useCallback((p: AuthPayload, resumed = false) => {
    signedIn.current = !!p.user
    setDraftAccount(p.user?.id ?? null, resumed)
    rememberPreviousVisit(p.user?.last_seen_at)
    setUser(p.user)
    setProfileState(p.profile)
    setMyGem(p.gem ?? null)
    setRoles(p.roles ?? [])
    setPermissions(p.permissions ?? [])
    setIsSuperAdmin(!!p.is_super_admin)
    setIsPlatformManager(!!p.is_platform_manager)
    setRegistration({ tribe_required: p.registration?.tribe_required ?? false, reopened: p.registration?.reopened ?? false })
    setMembership(p.membership ?? { status: 'approved', submitted: true })
    setAccountWaiting(!!p.membership && p.membership.status !== 'approved')
    if (p.settings) setSettings(p.settings)
  }, [])

  const reset = useCallback(() => {
    signedIn.current = false
    setDraftAccount(null)
    setUser(null); setProfileState(null); setMyGem(null); setRoles([]); setPermissions([]); setIsSuperAdmin(false); setIsPlatformManager(false)
    setMembership({ status: 'approved', submitted: true })
    setAccountWaiting(false)
  }, [])

  // Session expiree pendant l'utilisation (401) : deconnecte ; la page protegee renvoie vers
  // /connexion en retenant la page demandee (ouverte de nouveau juste apres la connexion).
  useEffect(() => {
    onSessionExpired(() => { setUnread(0); reset() })
    return () => onSessionExpired(null)
  }, [reset])

  const pause = useCallback((ms: number) => new Promise<void>((resolve) => {
    const done = () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', done)
      document.removeEventListener('visibilitychange', onVisible)
      wakers.current.delete(done)
      resolve()
    }
    const onVisible = () => { if (document.visibilityState === 'visible') done() }
    const timer = window.setTimeout(done, ms)
    window.addEventListener('online', done)
    document.addEventListener('visibilitychange', onVisible)
    wakers.current.add(done)
  }), [])
  const retryNow = useCallback(() => { [...wakers.current].forEach((wake) => wake()) }, [])

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) { setLoading(false); return }
    // Seule une session refusee par le serveur (401) deconnecte. Une coupure reseau, une mise a jour
    // en cours (503) ou une limite de requetes (429) ne deconnectent jamais : le jeton est garde et,
    // a l'ouverture, l'essai est repete jusqu'a ce que le serveur reponde (jamais la page de connexion).
    for (let attempt = 0; ; attempt++) {
      try {
        const me = await api<AuthPayload>('/me')
        apply(me, true)
        if (typeof me.unread === 'number') setUnread(me.unread)
        break
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) { tokenStore.clear(); reset(); break }
        if (!tokenStore.get()) { reset(); break }
        // Compte deja affiche (relecture des droits, attente de validation) : on garde l'etat actuel.
        if (signedIn.current) break
        setUnreachable(true)
        await pause(Math.min(30000, 2000 * (attempt + 1)))
      }
    }
    setUnreachable(false)
    setLoading(false)
  }, [apply, reset, pause])

  useEffect(() => { refresh() }, [refresh])
  // Un refus du serveur : les droits ont pu changer (role retire ou ajoute) ; le compte est relu, menus a jour.
  useEffect(() => {
    onForbidden(() => { if (signedIn.current) void refresh() })
    return () => onForbidden(null)
  }, [refresh])

  const login = (token: string, payload: AuthPayload) => {
    tokenStore.set(token)
    apply(payload)
  }

  const logout = async () => {
    // Cet appareil ne recoit plus les notifications de ce compte.
    await forgetPushOnThisDevice()
    forgetChatPhotos(); setChatUnread(0)
    setUnread(0)
    try { await api('/auth/logout', { method: 'POST', toast: false }) } catch { /* ignore */ }
    // Deconnexion volontaire : ses brouillons ne restent pas lisibles sur l'appareil.
    clearAccountDrafts(user?.id ?? null)
    tokenStore.clear()
    reset()
  }

  const hasPermission = (key: string) => isSuperAdmin || permissions.includes(key)

  const value: AuthState = {
    user, profile, roles, permissions, isSuperAdmin, isPlatformManager,
    myGem,
    loading,
    unreachable,
    retryNow,
    isAuthenticated: !!user,
    // Meme regle que le serveur : inscription terminee ET tribu choisie (si elle est requise).
    // Un compte en attente du pasteur n'a pas terminé son inscription (l'écran d'attente remplace le reste).
    // Compte de gestion : pas de fiche de membre a remplir (le serveur le considere comme inscrit).
    profileCompleted: isPlatformManager
      || (membership.status === 'approved' && !!profile?.is_completed && (!registration.tribe_required || !!profile?.tribe_id)),
    registration,
    membership,
    setMembership: (m: Membership) => { setMembership(m); setAccountWaiting(m.status !== 'approved') },
    login, logout, refresh,
    setProfile: setProfileState,
    hasPermission,
    settings,
    moduleOn: (name: ModuleName) => settings.modules[name] !== false,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth doit être utilise dans AuthProvider')
  return ctx
}
