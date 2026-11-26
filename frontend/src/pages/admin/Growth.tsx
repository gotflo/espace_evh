import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, ApiError, peek } from '../../api/client'
import { toast } from '../../toast'
import { useAuth } from '../../auth/AuthContext'
import { AppLayout } from '../../components/AppLayout'
import { SkeletonCard } from '../../components/Skeleton'
import { Icon } from '../../components/Icon'
import { usePulse } from '../../pulse'
import type { Assignment } from '../../types'
import { de } from '../../utils/french'
import { confirmDiscard, useDirty } from '../../utils/dirty'
import { LoadError } from '../../components/LoadError'
import { useYouTubePreview } from '../../utils/youtubePreview'
import { ModalLayer } from '../../components/ModalLayer'
import { RichText } from '../../rich/RichText'
import type { RichDoc } from '../../rich/doc'
import { LikeableBody, PastorFeedback } from '../../components/AssignmentFeedback'
import type { AssignmentFeedbackData } from '../../types'
import '../../feedback.css'


const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' }) : '')
const initial = (name: string) => name.trim()[0]?.toUpperCase() ?? '?'
/** « a » ou « ont » selon le nombre. */
const verb = (n: number) => (n > 1 ? 'ont' : 'a')
const duration = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`)

// ---------------------------------------------------------------- Devoirs

function AssignmentEditor({ item, maxMb, onClose, onSaved }: { item: Assignment | null; maxMb: number; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(item?.title ?? '')
  const [speaker, setSpeaker] = useState(item?.speaker ?? '')
  const [type, setType] = useState<'video' | 'audio'>(item?.media_type ?? 'video')
  const [url, setUrl] = useState(item?.media_url ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [keepAudio, setKeepAudio] = useState(!!item?.has_audio_file)
  const [instructions, setInstructions] = useState(item?.instructions ?? '')
  const [notify, setNotify] = useState(true)
  const [errors, setErrors] = useState<Record<string, string[]>>({})
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const { preview } = useYouTubePreview(type === 'video' ? url : '', (p) => {
    setTitle((t) => t || p.title || '')
    setSpeaker((s) => s || p.author || '')
  })

  const tooBig = !!file && file.size > maxMb * 1024 * 1024
  const hasMedia = type === 'video' ? !!url.trim() : !!file || keepAudio || !!url.trim()
  // Clic sur le fond : confirmation si quelque chose a ete saisi ou modifie.
  const changes = useDirty({ title, speaker, type, url, file: file?.name ?? null, keepAudio, instructions, notify })
  const requestClose = () => { if (confirmDiscard(changes.dirty)) onClose() }

  async function save() {
    setBusy(true); setErrors({})
    const fd = new FormData()
    fd.append('title', title.trim())
    fd.append('speaker', speaker.trim())
    fd.append('media_type', type)
    fd.append('url', url.trim())
    fd.append('instructions', instructions.trim())
    if (type === 'audio' && file) fd.append('audio', file)
    if (type === 'audio' && item?.has_audio_file && !keepAudio && !file) fd.append('remove_audio', '1')
    if (!item) fd.append('notify', notify ? '1' : '0')
    try {
      await api(item ? `/admin/assignments/${item.id}` : '/admin/assignments', { method: 'POST', body: fd })
      onSaved(); onClose()
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.errors)
    } finally { setBusy(false) }
  }
  const err = (k: string) => errors[k]?.[0] && <p className="helper editor-error">{errors[k][0]}</p>

  return (
    <ModalLayer className="modal-overlay" onMouseDown={requestClose}>
      <div className="modal-box gr-modal" role="dialog" aria-modal="true" aria-label={item ? 'Modifier le devoir' : 'Publier un devoir'} onMouseDown={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <h3>{item ? 'Modifier le devoir' : 'Publier un devoir'}</h3>
          <button className="btn-link" onClick={onClose}>Fermer</button>
        </div>
        <div className="seg" role="tablist" aria-label="Type de devoir">
          <button type="button" role="tab" aria-selected={type === 'video'} className={type === 'video' ? 'on' : ''} onClick={() => setType('video')}>Vidéo</button>
          <button type="button" role="tab" aria-selected={type === 'audio'} className={type === 'audio' ? 'on' : ''} onClick={() => setType('audio')}>Audio</button>
        </div>

        {type === 'video' ? (
          <div className="field">
            <label htmlFor="as-url">Lien de la vidéo</label>
            <input id="as-url" className="input" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
            <p className="helper">YouTube de préférence : la vidéo se lit dans l'application. Le titre et l'auteur se remplissent tout seuls.</p>
            {err('url')}
          </div>
        ) : (
          <div className="field">
            <label>Fichier audio</label>
            <div className="gr-file">
              <button type="button" className="btn btn-ghost small" onClick={() => fileRef.current?.click()}><Icon name="music" size={15} /> {file || keepAudio ? 'Remplacer le fichier' : 'Choisir un fichier'}</button>
              <span className="gr-file-name">{file ? file.name : keepAudio ? 'Fichier actuel conservé' : `MP3, M4A, WAV ou OGG · ${maxMb} Mo max.`}</span>
              {(file || keepAudio) && <button type="button" className="btn-link" onClick={() => { setFile(null); setKeepAudio(false); if (fileRef.current) fileRef.current.value = '' }}>Retirer</button>}
              <input ref={fileRef} type="file" accept="audio/*" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); setKeepAudio(false) }} />
            </div>
            {tooBig && <p className="helper editor-error">Ce fichier dépasse {maxMb} Mo.</p>}
            {err('audio')}
            <label htmlFor="as-audio-url" className="mt">…ou lien de l'audio <span className="helper" style={{ display: 'inline' }}>(si pas de fichier)</span></label>
            <input id="as-audio-url" className="input" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
            {err('url')}
          </div>
        )}

        {preview && (
          <div className="gr-yt-preview">
            <img src={preview.thumbnail} alt="" />
            <span>Vidéo trouvée{preview.title ? ` : ${preview.title}` : ''}</span>
          </div>
        )}

        <div className="field">
          <label htmlFor="as-title">Titre</label>
          <input id="as-title" className="input" maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. La foi qui agit" />
          {err('title')}
        </div>
        <div className="field">
          <label htmlFor="as-speaker">Orateur ou auteur <span className="helper" style={{ display: 'inline' }}>(facultatif)</span></label>
          <input id="as-speaker" className="input" maxLength={120} value={speaker} onChange={(e) => setSpeaker(e.target.value)} placeholder="Ex. Pst Abraham Andebi" />
        </div>
        <div className="field">
          <label htmlFor="as-instr">Consignes <span className="helper" style={{ display: 'inline' }}>(facultatif)</span></label>
          <textarea id="as-instr" className="input" rows={3} maxLength={3000} value={instructions} onChange={(e) => setInstructions(e.target.value)}
            placeholder="Ce sur quoi les membres doivent porter attention…" />
        </div>
        <p className="helper">Chaque membre écrira son <b>résumé</b> et ses <b>actions et résolutions</b>, avec le rappel de prier après le devoir.</p>
        {!item && (
          <label className="switch-line mt">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            <span>Prévenir tous les membres (notification) ; une relance part 3 jours après à ceux qui ne l'ont pas fait.</span>
          </label>
        )}
        <button className="btn btn-primary mt" disabled={busy || title.trim().length < 3 || !hasMedia || tooBig} onClick={save}>
          {busy ? <span className="spinner" /> : item ? 'Enregistrer' : 'Publier le devoir'}
        </button>
      </div>
    </ModalLayer>
  )
}

/** Suivi de lecture d'un membre (memes indicateurs que les exercices video). */
interface Tracked { percent: number | null; media_completed: boolean; seek_count: number; skipped_seconds: number; max_rate: number | null; status: 'todo' | 'in_progress' | 'done' }
interface ResponsesData {
  assignment: Assignment & { trackable: boolean }
  can_feedback?: boolean
  unread_total?: number
  tribes?: { id: number; name: string; members: number; responses: number }[]
  next_cursor?: string | null
  responses: ({
    id: number; user_id: number; name: string; tribe: string | null; photo_url: string | null
    summary: string; summary_doc?: RichDoc | null; actions: string; actions_doc?: RichDoc | null; submitted_at: string | null
    feedback?: AssignmentFeedbackData | null
  } & Tracked)[]
  missing: ({ user_id: number; name: string; tribe: string | null; photo_url: string | null } & Tracked)[]
  responses_total: number
  missing_total: number
  /** « Pas encore » : lecture terminee (resume a ecrire), commencee, pas commencee. */
  missing_breakdown?: { media_done: number; started: number; not_started: number }
  per_page: number
}

/** Lecture : pourcentage, avances rapides, vitesse. */
function TrackLine({ t, audio }: { t: Tracked; audio: boolean }) {
  if (t.percent === null) return null
  return (
    <div className="gr-track">
      <span className="watch-bar" aria-hidden><span style={{ width: `${t.percent}%` }} className={t.media_completed ? 'done' : ''} /></span>
      <span>{t.media_completed ? (audio ? 'Écouté en entier' : 'Regardée en entier') : `${audio ? 'Écouté' : 'Regardée'} à ${t.percent} %`}</span>
      {t.seek_count > 0 && <span className="gr-flag"><Icon name="forward" size={13} /> avancé {t.seek_count} fois ({duration(t.skipped_seconds)} sautées){t.media_completed ? ', puis tout lu' : ''}</span>}
      {t.max_rate && t.max_rate > 1 ? <span>vitesse ×{t.max_rate}</span> : null}
    </div>
  )
}

/**
 * Reponse d'un membre facon publication : en-tete (passe en enfant), resume et resolutions en texte enrichi, puis
 * pour le pasteur qui a le droit : double appui pour aimer, coeur, commentaires.
 */
function ResponsePost({ r, canFeedback, onFeedback, onSeen, children }: {
  r: ResponsesData['responses'][number]
  canFeedback: boolean
  onFeedback: (id: number, f: AssignmentFeedbackData) => void
  /** Reponse restee a l'ecran une seconde : lue par le pasteur. */
  onSeen?: (id: number) => void
  children: ReactNode
}) {
  const like = useRef<(() => void) | null>(null)
  const feedback = canFeedback ? r.feedback : null
  const card = useRef<HTMLElement>(null)
  const unread = !!feedback && !feedback.read
  useEffect(() => {
    const el = card.current
    if (!el || !unread || !onSeen || typeof IntersectionObserver === 'undefined') return
    let timer: number | undefined
    const io = new IntersectionObserver(([entry]) => {
      window.clearTimeout(timer)
      // Lue = au moins la moitie de la carte (ou 300 px pour une longue reponse) a l'ecran pendant une seconde.
      if (entry.isIntersecting && (entry.intersectionRatio >= 0.5 || entry.intersectionRect.height >= 300)) {
        timer = window.setTimeout(() => { if (document.visibilityState === 'visible') onSeen(r.id) }, 1000)
      }
    }, { threshold: [0, 0.25, 0.5, 0.75, 1] })
    io.observe(el)
    return () => { window.clearTimeout(timer); io.disconnect() }
  }, [unread, onSeen, r.id])
  return (
    <article ref={card} className={`gr-response ds-post${unread ? ' is-unread' : ''}`}>
      {children}
      <LikeableBody enabled={!!feedback} liked={!!feedback?.liked} onLike={() => like.current?.()}>
        <div className="gr-block"><span>Résumé</span><RichText doc={r.summary_doc} text={r.summary} /></div>
        <div className="gr-block"><span>Actions et résolutions</span><RichText doc={r.actions_doc} text={r.actions} /></div>
      </LikeableBody>
      {feedback && (
        <PastorFeedback responseId={r.id} memberFirstName={r.name.split(' ')[0] || r.name} feedback={feedback}
          onChange={(f) => onFeedback(r.id, f)} likeRef={like} />
      )}
    </article>
  )
}

function Responses({ id, onClose }: { id: number; onClose: () => void }) {
  const [data, setData] = useState<ResponsesData | null>(null)
  // Fil des resumes : tous, ou « a lire » (pasteur) ; une tribu ; un nom. « Pas encore » a part.
  const [view, setView] = useState<'done' | 'unread' | 'missing'>('done')
  const [tribe, setTribe] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [missingPage, setMissingPage] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unread, setUnread] = useState(0)
  const firstLoad = useRef(true)
  const dataRef = useRef(data)
  dataRef.current = data

  // Recherche : 300 ms apres la derniere frappe.
  useEffect(() => { const t = window.setTimeout(() => setSearch(query.trim()), 300); return () => window.clearTimeout(t) }, [query])

  const params = useCallback((extra: Record<string, string> = {}) => {
    const p = new URLSearchParams({ ...(view === 'missing' ? { view: 'missing' } : { view: 'done', filter: view === 'unread' ? 'unread' : 'all' }), ...extra })
    if (tribe) p.set('tribe', String(tribe))
    if (search) p.set('q', search)
    return p.toString()
  }, [view, tribe, search])

  useEffect(() => {
    let alive = true
    setLoading(true); setError('')
    api<ResponsesData>(`/admin/assignments/${id}/responses?${params()}`)
      .then((r) => {
        if (!alive) return
        // Premiere ouverture par un pasteur qui a des resumes a lire : le fil s'ouvre sur « À lire ».
        if (firstLoad.current && r.can_feedback && (r.unread_total ?? 0) > 0 && view === 'done') {
          firstLoad.current = false
          setView('unread')
          return
        }
        firstLoad.current = false
        setData(r); setUnread(r.unread_total ?? 0); setMissingPage(1)
      })
      .catch((err) => { if (alive) { if (!data) onClose(); else setError(err instanceof ApiError ? err.firstMessage : 'Erreur.') } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, params])

  // Suite de la liste affichee, ajoutee a ce qui est deja la (resumes : a partir du dernier affiche).
  async function more() {
    if (!data) return
    setLoadingMore(true)
    try {
      if (view === 'missing') {
        const page = missingPage + 1
        const r = await api<ResponsesData>(`/admin/assignments/${id}/responses?${params({ page: String(page) })}`)
        setData((d) => d && { ...d, missing: [...d.missing, ...r.missing] })
        setMissingPage(page)
      } else if (data.next_cursor) {
        const r = await api<ResponsesData>(`/admin/assignments/${id}/responses?${params({ cursor: data.next_cursor })}`)
        setData((d) => d && { ...d, responses: [...d.responses, ...r.responses.filter((x) => !d.responses.some((y) => y.id === x.id))], next_cursor: r.next_cursor })
      }
    } catch { toast.error('Impossible d’afficher la suite. Vérifiez votre réseau puis réessayez.') } finally { setLoadingMore(false) }
  }

  // Lu par le pasteur : les reponses restees a l'ecran plus d'une seconde sont envoyees par lots.
  const readQueue = useRef(new Set<number>())
  const readTimer = useRef<number | undefined>(undefined)
  const markSeen = useCallback((responseId: number) => {
    readQueue.current.add(responseId)
    window.clearTimeout(readTimer.current)
    readTimer.current = window.setTimeout(() => {
      const ids = [...readQueue.current]
      readQueue.current.clear()
      if (!ids.length) return
      api<{ read: number[] }>('/admin/assignment-responses/read', { method: 'POST', body: { ids }, toast: false })
        .then((r) => {
          const done = new Set(r.read)
          const fresh = (dataRef.current?.responses ?? []).filter((x) => done.has(x.id) && x.feedback && !x.feedback.read).length
          if (fresh) setUnread((n) => Math.max(0, n - fresh))
          setData((d) => d && { ...d, responses: d.responses.map((x) => (done.has(x.id) && x.feedback ? { ...x, feedback: { ...x.feedback, read: true, seenNow: !x.feedback.read || x.feedback.seenNow } } : x)) })
        })
        .catch(() => { ids.forEach((x) => readQueue.current.add(x)) })
    }, 800)
  }, [])
  useEffect(() => () => window.clearTimeout(readTimer.current), [])

  const audio = data?.assignment.media_type === 'audio'
  // « J'aime » ou commentaire : seule la reponse concernee change, le reste de la liste ne bouge pas.
  const setFeedback = useCallback((responseId: number, feedback: AssignmentFeedbackData) => {
    setData((d) => d && { ...d, responses: d.responses.map((r) => (r.id === responseId ? { ...r, feedback } : r)) })
  }, [])

  return (
    <ModalLayer className="modal-overlay" onMouseDown={onClose}>
      <div className="modal-box gr-modal" role="dialog" aria-modal="true" aria-label="Réponses au devoir" onMouseDown={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <h3>{data?.assignment.title ?? 'Réponses'}</h3>
          <button className="btn-link" onClick={onClose}>Fermer</button>
        </div>
        {!data ? <span className="spinner" /> : (
          <>
            <div className="seg gr-feed-tabs">
              <button className={view === 'done' ? 'on' : ''} onClick={() => setView('done')}>Résumés{view !== 'missing' && view === 'done' ? ` (${data.responses_total})` : ''}</button>
              {data.can_feedback && (
                <button className={view === 'unread' ? 'on' : ''} onClick={() => setView('unread')}>
                  À lire{unread > 0 && <span className="nav-badge" aria-label={`${unread} à lire`}>{unread > 99 ? '99+' : unread}</span>}
                </button>
              )}
              <button className={view === 'missing' ? 'on' : ''} onClick={() => setView('missing')}>Pas encore ({data.missing_total})</button>
            </div>
            <div className="gr-feed-filters">
              <input type="search" className="input gr-feed-search" value={query} maxLength={60} placeholder="Rechercher un membre"
                aria-label="Rechercher un membre" onChange={(e) => setQuery(e.target.value)} />
              {(data.tribes?.length ?? 0) > 1 && (
                <div className="gr-feed-chips" role="group" aria-label="Tribu">
                  <button type="button" className={`chip-btn${tribe === null ? ' on' : ''}`} aria-pressed={tribe === null} onClick={() => setTribe(null)}>Toutes</button>
                  {data.tribes!.map((t) => (
                    <button key={t.id} type="button" className={`chip-btn${tribe === t.id ? ' on' : ''}`} aria-pressed={tribe === t.id} onClick={() => setTribe(t.id)}>
                      {t.name} <small>{t.responses}/{t.members}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {error && <p className="alert alert-error" role="alert">{error}</p>}
            {loading && <div className="center"><span className="spinner" /></div>}
            {view !== 'missing' ? (
              data.responses.length === 0
                ? <p className="helper gr-feed-empty">{view === 'unread' ? 'Tout est lu. Merci !' : search || tribe ? 'Aucun résumé ne correspond.' : 'Personne n’a encore répondu.'}</p>
                : data.responses.map((r) => (
                <ResponsePost key={r.user_id} r={r} canFeedback={!!data.can_feedback} onFeedback={setFeedback} onSeen={markSeen}>
                  <div className="gr-response-head">
                    {r.photo_url ? <img className="mini-avatar" src={r.photo_url} alt="" /> : <span className="mini-avatar">{initial(r.name)}</span>}
                    <div className="gr-member-text">
                      <Link to={`/admin/membres/${r.user_id}`}>{r.name}</Link>
                      <small>{r.tribe ? `Tribu ${r.tribe} · ` : ''}{fmt(r.submitted_at)}</small>
                    </div>
                    {data.can_feedback && r.feedback && (!r.feedback.read || r.feedback.seenNow) && (
                      <span className="gr-pill gr-new">{r.feedback.changed_since_read ? 'Modifié' : 'Nouveau'}</span>
                    )}
                    <span className={`gr-pill ${r.status === 'done' ? 'ok' : ''}`}>{r.status === 'done' ? 'Fait' : data.assignment.media_type === 'audio' ? 'Écoute à terminer' : 'Vidéo à terminer'}</span>
                  </div>
                  <TrackLine t={r} audio={data.assignment.media_type === 'audio'} />
                </ResponsePost>
              ))
            ) : (
              <>
                {data.missing_breakdown && data.assignment.trackable && data.missing_total > 0 && (
                  <p className="helper gr-breakdown">
                    {[
                      data.missing_breakdown.media_done > 0 && `${data.missing_breakdown.media_done} ${verb(data.missing_breakdown.media_done)} ${audio ? 'tout écouté' : 'vu toute la vidéo'} (résumé à écrire)`,
                      data.missing_breakdown.started > 0 && `${data.missing_breakdown.started} ${verb(data.missing_breakdown.started)} ${audio ? 'commencé l’écoute' : 'commencé la vidéo'}`,
                      data.missing_breakdown.not_started > 0 && `${data.missing_breakdown.not_started} n’${verb(data.missing_breakdown.not_started)} pas encore commencé`,
                    ].filter(Boolean).join(' · ')}
                  </p>
                )}
                <ul className="gr-member-list">
                  {data.missing.map((m) => (
                    <li key={m.user_id}>
                      <Link className="gr-member" to={`/admin/membres/${m.user_id}`}>
                        {m.photo_url ? <img className="mini-avatar" src={m.photo_url} alt="" /> : <span className="mini-avatar">{initial(m.name)}</span>}
                        <span className="gr-member-text">
                          <strong>{m.name}</strong>
                          <small>
                            {m.tribe ? `Tribu ${m.tribe}` : 'Sans tribu'}
                            {m.media_completed ? ` · ${audio ? 'tout écouté' : 'vidéo vue en entier'}, résumé à écrire`
                              : m.status === 'in_progress' && m.percent != null ? ` · commencé (${m.percent} %)` : ''}
                          </small>
                        </span>
                      </Link>
                    </li>
                  ))}
                  {data.missing.length === 0 && <p className="helper">Tout le monde a fait ce devoir.</p>}
                </ul>
              </>
            )}
            {(view !== 'missing' ? !!data.next_cursor : data.missing.length < data.missing_total) && (
              <div className="center mt"><button className="btn btn-ghost" disabled={loadingMore} onClick={() => void more()}>{loadingMore ? <span className="spinner" /> : 'Voir plus'}</button></div>
            )}
          </>
        )}
      </div>
    </ModalLayer>
  )
}

type AssignmentsPayload = { assignments: Assignment[]; can_manage: boolean; can_delete?: boolean; can_track?: boolean; audio_max_mb: number }

function AssignmentsTab() {
  // Onglet deja ouvert : affiche tout de suite (derniere lecture), puis mis a jour en silence.
  const [known] = useState(() => peek<AssignmentsPayload>('/admin/assignments'))
  const [items, setItems] = useState<Assignment[] | null>(known?.assignments ?? null)
  const [canManage, setCanManage] = useState(known?.can_manage ?? false)
  const [canDelete, setCanDelete] = useState(!!known?.can_delete)
  const [canTrack, setCanTrack] = useState(known?.can_track !== false)
  const [maxMb, setMaxMb] = useState(known?.audio_max_mb ?? 40)
  const [editing, setEditing] = useState<Assignment | null | 'new'>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const load = useCallback(() => {
    api<AssignmentsPayload>('/admin/assignments')
      .then((r) => { setItems(r.assignments); setCanManage(r.can_manage); setCanDelete(!!r.can_delete); setCanTrack(r.can_track !== false); setMaxMb(r.audio_max_mb) })
      .catch(() => setItems((p) => p ?? []))
  }, [])
  useEffect(() => { load() }, [load])
  usePulse('assignments', load)
  const closeViewing = useCallback(() => setViewing(null), [])

  async function remove(a: Assignment) {
    if (!confirm(`Retirer « ${a.title} » ? Les membres ne le verront plus ; leurs réponses restent dans leur historique.`)) return
    try { await api(`/admin/assignments/${a.id}`, { method: 'DELETE' }); load() } catch { /* toast */ }
  }

  if (!items) return <SkeletonCard />
  return (
    <>
      {canManage && (
        <button className="btn btn-primary small gr-new" onClick={() => setEditing('new')}><Icon name="plus" size={16} /> Publier un devoir</button>
      )}
      <ul className="gr-list mt">
        {items.map((a) => {
          // « Fait » = resume envoye ET video ou audio lu en entier (memes regles que les exercices).
          const pct = a.members_count ? Math.round(((a.done_count ?? 0) / a.members_count) * 100) : 0
          return (
            <li key={a.id} className="panel gr-card">
              <span className="gr-thumb">{a.thumbnail ? <img src={a.thumbnail} alt="" /> : <Icon name={a.media_type === 'audio' ? 'headphones' : 'play'} size={28} />}</span>
              <div className="gr-main">
                <span className={`ds-type ds-type-${a.media_type}`}>{a.media_type === 'audio' ? 'Audio' : 'Vidéo'}</span>
                <h3>{a.title}</h3>
                <span className="gr-meta">{a.speaker ? `${a.speaker} · ` : ''}publié le {fmt(a.published_at)}</span>
                {canTrack && <span className="gr-progress">
                  <span className="bar-track"><span className="bar-fill" style={{ width: `${pct}%`, display: 'block' }} /></span>
                  {a.done_count}/{a.members_count} fait{(a.done_count ?? 0) > 1 ? 's' : ''}{(a.responses_count ?? 0) > (a.done_count ?? 0) ? ` · ${(a.responses_count ?? 0) - (a.done_count ?? 0)} en cours` : ''}
                </span>}
                <div className="gr-actions">
                  {canTrack && <button className="btn btn-ghost small" onClick={() => setViewing(a.id)}><Icon name="eye" size={15} /> Réponses</button>}
                  {canManage && <button className="icon-btn" aria-label={`Modifier ${a.title}`} onClick={() => setEditing(a)}><Icon name="edit" size={17} /></button>}
                  {canDelete && <button className="icon-btn danger" aria-label={`Retirer ${a.title}`} onClick={() => remove(a)}><Icon name="trash" size={17} /></button>}
                </div>
              </div>
            </li>
          )
        })}
        {items.length === 0 && (
          <li className="panel empty-state"><span><Icon name="devoir" size={32} /></span><h3>Aucun devoir publié</h3>
            <p>{canManage ? 'Publiez une vidéo ou un audio : chaque membre écrira son résumé et ses résolutions.' : 'Le pasteur n’a pas encore publié de devoir.'}</p></li>
        )}
      </ul>
      {editing && <AssignmentEditor item={editing === 'new' ? null : editing} maxMb={maxMb} onClose={() => setEditing(null)} onSaved={load} />}
      {viewing && <Responses id={viewing} onClose={closeViewing} />}
    </>
  )
}

// ---------------------------------------------------------------- Suivi des RM

interface RmMember { user_id: number; name: string; tribe: string | null; photo_url: string | null; taken: boolean; count: number; renewed: number; previous: { count: number; achieved: number; reviewed: boolean } | null }
interface RmData { period: string; period_label: string; members: RmMember[]; taken: number; total: number; per_page: number }

function ResolutionsTab() {
  const now = new Date()
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const [period, setPeriod] = useState(thisMonth)
  const [filter, setFilter] = useState<'all' | 'taken' | 'missing'>('all')
  const [data, setData] = useState<RmData | null>(() => peek<RmData>(`/admin/resolutions?period=${thisMonth}`) ?? null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const path = `/admin/resolutions?period=${period}${filter === 'all' ? '' : `&filter=${filter}`}`
  const load = useCallback(() => {
    setError('')
    setPage(1)
    api<RmData>(path).then(setData)
      .catch((err) => { setData(null); setError(err instanceof ApiError ? err.firstMessage : 'Erreur.') })
  }, [path])
  useEffect(() => { load() }, [load])
  usePulse('resolutions', load)
  async function more() {
    setLoadingMore(true)
    try {
      const r = await api<RmData>(`${path}&page=${page + 1}`)
      setData((d) => d && { ...d, members: [...d.members, ...r.members] })
      setPage(page + 1)
    } catch { toast.error('Impossible d’afficher la suite. Vérifiez votre réseau puis réessayez.') } finally { setLoadingMore(false) }
  }

  // Echec de lecture : message et « Réessayer » (et non un squelette sans fin).
  if (!data) return error ? <LoadError message={error} onRetry={load} /> : <SkeletonCard />
  // Cible de la liste affichee : elle vient du serveur, page par page.
  const list = data.members
  const expected = filter === 'all' ? data.total : filter === 'taken' ? data.taken : data.total - data.taken
  const pct = data.total ? Math.round((data.taken / data.total) * 100) : 0

  return (
    <section className="panel">
      <div className="gr-summary">
        <span className="gr-big">{pct} %</span>
        <span className="helper" style={{ margin: 0, flex: 1 }}>{data.taken} membre{data.taken > 1 ? 's' : ''} sur {data.total} {data.taken > 1 ? 'ont' : 'a'} pris {data.taken > 1 ? 'leurs' : 'ses'} résolutions {de(data.period_label)}.</span>
        <input className="input" type="month" aria-label="Mois" max={thisMonth} value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} style={{ width: 'auto' }} />
      </div>
      <div className="seg">
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Tous</button>
        <button className={filter === 'taken' ? 'on' : ''} onClick={() => setFilter('taken')}>Prises ({data.taken})</button>
        <button className={filter === 'missing' ? 'on' : ''} onClick={() => setFilter('missing')}>Pas encore ({data.total - data.taken})</button>
      </div>
      <ul className="gr-member-list">
        {list.map((m) => (
          <li key={m.user_id}>
            <Link className="gr-member" to={`/admin/membres/${m.user_id}#resolutions`}>
              {m.photo_url ? <img className="mini-avatar" src={m.photo_url} alt="" /> : <span className="mini-avatar">{initial(m.name)}</span>}
              <span className="gr-member-text">
                <strong>{m.name}</strong>
                <small>
                  {m.tribe ? `Tribu ${m.tribe}` : 'Sans tribu'}
                  {m.taken ? ` · ${m.count} résolution${m.count > 1 ? 's' : ''}${m.renewed ? `, ${m.renewed} renouvelée${m.renewed > 1 ? 's' : ''}` : ''}` : ''}
                  {m.previous?.reviewed ? ` · bilan du mois d'avant : ${m.previous.achieved}/${m.previous.count}` : ''}
                </small>
              </span>
              <span className={`gr-pill ${m.taken ? 'ok' : ''}`}>{m.taken ? 'Prises' : 'Pas encore'}</span>
            </Link>
          </li>
        ))}
        {list.length === 0 && <p className="helper">Aucun membre dans cette liste.</p>}
      </ul>
      {list.length < expected && (
        <div className="center mt"><button className="btn btn-ghost" disabled={loadingMore} onClick={() => void more()}>{loadingMore ? <span className="spinner" /> : `Voir plus (${list.length} sur ${expected})`}</button></div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- Suivi du Vertumetre

interface VtMember { user_id: number; name: string; tribe: string | null; photo_url: string | null; filled: boolean }
interface VtData { period: string; period_label: string; members: VtMember[]; filled: number; total: number; per_page: number }

function VertumetreTab() {
  const now = new Date()
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const [period, setPeriod] = useState(thisMonth)
  const [filter, setFilter] = useState<'all' | 'filled' | 'missing'>('all')
  const [data, setData] = useState<VtData | null>(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const path = `/admin/vertumetre?period=${period}${filter === 'all' ? '' : `&filter=${filter}`}`
  const load = useCallback(() => {
    setError('')
    setPage(1)
    api<VtData>(path).then(setData)
      .catch((err) => { setData(null); setError(err instanceof ApiError ? err.firstMessage : 'Erreur.') })
  }, [path])
  useEffect(() => { load() }, [load])
  async function more() {
    setLoadingMore(true)
    try {
      const r = await api<VtData>(`${path}&page=${page + 1}`)
      setData((d) => d && { ...d, members: [...d.members, ...r.members] })
      setPage(page + 1)
    } catch { toast.error('Impossible d’afficher la suite. Vérifiez votre réseau puis réessayez.') } finally { setLoadingMore(false) }
  }

  if (!data) return error ? <LoadError message={error} onRetry={load} /> : <SkeletonCard />
  const list = data.members
  const expected = filter === 'all' ? data.total : filter === 'filled' ? data.filled : data.total - data.filled
  const pct = data.total ? Math.round((data.filled / data.total) * 100) : 0

  return (
    <section className="panel">
      <div className="gr-summary">
        <span className="gr-big">{pct} %</span>
        <span className="helper" style={{ margin: 0, flex: 1 }}>{data.filled} membre{data.filled > 1 ? 's' : ''} sur {data.total} {data.filled > 1 ? 'ont' : 'a'} rempli le Vertumètre {de(data.period_label)}.</span>
        <input className="input" type="month" aria-label="Mois" max={thisMonth} value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} style={{ width: 'auto' }} />
      </div>
      <div className="seg">
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Tous</button>
        <button className={filter === 'filled' ? 'on' : ''} onClick={() => setFilter('filled')}>Remplis ({data.filled})</button>
        <button className={filter === 'missing' ? 'on' : ''} onClick={() => setFilter('missing')}>Pas encore ({data.total - data.filled})</button>
      </div>
      <ul className="gr-member-list">
        {list.map((m) => (
          <li key={m.user_id}>
            <Link className="gr-member" to={`/admin/membres/${m.user_id}#vertumetre`}>
              {m.photo_url ? <img className="mini-avatar" src={m.photo_url} alt="" /> : <span className="mini-avatar">{initial(m.name)}</span>}
              <span className="gr-member-text"><strong>{m.name}</strong><small>{m.tribe ? `Tribu ${m.tribe}` : 'Sans tribu'}</small></span>
              <span className={`gr-pill ${m.filled ? 'ok' : ''}`}>{m.filled ? 'Rempli' : 'Pas encore'}</span>
            </Link>
          </li>
        ))}
        {list.length === 0 && <p className="helper">Aucun membre dans cette liste.</p>}
      </ul>
      {list.length < expected && (
        <div className="center mt"><button className="btn btn-ghost" disabled={loadingMore} onClick={() => void more()}>{loadingMore ? <span className="spinner" /> : `Voir plus (${list.length} sur ${expected})`}</button></div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- Page

/** Devoirs (DS) et Résolutions du mois (RM) : publication (PR, PA) et suivi (pasteurs, patriarches, AP). */
export default function Growth() {
  // Suivi (pasteurs, patriarches, AP) : devoirs, RM et Vertumetre ; publication seule (compte de gestion) : devoirs.
  const { hasPermission, roles, moduleOn } = useAuth()
  const canTrack = hasPermission('spiritual.view') && (hasPermission('members.view_all') || roles.some((r) => r.scope_kind === 'tribe'))
  const canResources = hasPermission('resources.view') && moduleOn('resolutions')
  const [params, setParams] = useSearchParams()
  // Onglets des modules actives seulement (Gestion > Reglages).
  const all: [string, string, boolean][] = [
    ['devoirs', 'Devoirs (DS)', moduleOn('assignments')],
    ['rm', 'Résolutions (RM)', canTrack && moduleOn('resolutions')],
    ['vertumetre', 'Vertumètre', canTrack && moduleOn('vertumetre')],
  ]
  const tabs: [string, string][] = all.filter(([, , on]) => on).map(([k, l]) => [k, l])
  const tab = tabs.some(([k]) => k === params.get('onglet')) ? params.get('onglet')! : (tabs[0]?.[0] ?? 'devoirs')

  return (
    <AppLayout title={canTrack ? 'Suivi du mois' : 'Devoirs (DS)'} subtitle={canTrack ? 'Devoirs, résolutions et Vertumètre des membres' : 'Publier les devoirs des membres'}
      actions={canResources ? <Link className="btn btn-ghost small" to="/admin/ressources"><Icon name="link" size={15} /> Ressources</Link> : undefined}>
      {tabs.length > 1 && <div className="seg gr-tabs" role="tablist">
        {tabs.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setParams({ onglet: k }, { replace: true })}>{l}</button>
        ))}
      </div>}
      {tab === 'devoirs' && <AssignmentsTab />}
      {tab === 'rm' && <ResolutionsTab />}
      {tab === 'vertumetre' && <VertumetreTab />}
    </AppLayout>
  )
}
