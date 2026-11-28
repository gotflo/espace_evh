import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, ApiError, auth, peek } from '../api/client'
import { AppLayout } from '../components/AppLayout'
import { CulteImage, PlayIcon, YouTubeIcon } from '../components/CulteParts'
import { Icon } from '../components/Icon'
import { LoadError } from '../components/LoadError'
import { SkeletonCard } from '../components/Skeleton'
import { YouTubePlayer } from '../components/YouTubePlayer'
import { usePulse } from '../pulse'
import { LazyRichEditor } from '../rich/LazyRichEditor'
import { RichText } from '../rich/RichText'
import type { RichDoc } from '../rich/doc'
import type { CulteDetailData, CulteNote } from '../types'
import { at, culteLabel, duration, hasWriting, longDate, noteTemplate, shortDate, withoutEmptySections, youtubeUrl } from '../utils/cultes'
import { clearDraft, readDraftEntry, useDraft } from '../utils/drafts'
import '../cultes.css'

/** Longueur maximale d'une note (comme le serveur). */
const NOTE_MAX = 20000
/** Delai apres la derniere frappe avant l'enregistrement automatique. */
const SAVE_DELAY = 1200

type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

/**
 * Un culte : le regarder dans l'application (reprise la ou l'on s'etait arrete, parties d'un direct coupe) ou sur
 * YouTube, et ecrire ses notes dessous, pendant la lecture. Les notes s'enregistrent seules et ne sont lues par
 * personne d'autre.
 */
export default function CulteDetail() {
  const { id: rawId } = useParams()
  const id = Number(rawId)
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const path = `/me/cultes/${id}`
  const [data, setData] = useState<CulteDetailData | null>(() => peek<CulteDetailData>(path) ?? null)
  const [loadError, setLoadError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [watching, setWatching] = useState(params.get('lecture') === '1')
  const [partId, setPartId] = useState<number | null>(null)
  const [progress, setProgress] = useState<Record<number, { percent: number; completed: boolean }>>({})
  const notesRef = useRef<HTMLElement>(null)
  const playerRef = useRef<HTMLDivElement>(null)
  const [writing, setWriting] = useState(false)
  const frozen = useRef<Record<number, { at: number; track: boolean }>>({})
  const [top, setTop] = useState(70)

  // Hauteur de l'en-tete collant : la video, collee juste dessous pendant qu'on ecrit, ne passe pas derriere.
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>('.app .topbar')
    if (!bar || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setTop(Math.round(bar.getBoundingClientRect().height)))
    ro.observe(bar)
    return () => ro.disconnect()
  }, [])

  const load = useCallback(() => {
    api<CulteDetailData>(path).then((d) => {
      // Culte retire (ou reponse d'une version precedente du serveur) : jamais d'avancement manquant a l'ecran.
      d.culte.watch ??= { percent: 0, completed: false, resume: null }
      setData(d); setLoadError('')
      // Lien vers une partie : l'adresse devient celle du culte.
      if (d.culte.id !== id) navigate(`/mes-cultes/${d.culte.id}${window.location.search}`, { replace: true })
    }).catch((err) => {
      if (err instanceof ApiError && err.status === 404) setNotFound(true)
      else setLoadError(err instanceof ApiError ? err.firstMessage : 'Erreur.')
    })
  }, [path, id, navigate])
  useEffect(() => { load() }, [load])
  // Direct qui se termine, partie ajoutee, culte retire : la page se met a jour seule (les notes en cours restent).
  usePulse('cultes', load)

  const culte = data?.culte ?? null
  const parts = data?.parts ?? []
  const resumePart = culte?.watch?.resume?.part ?? null
  const part = parts.find((p) => p.id === partId) ?? parts.find((p) => p.id === resumePart) ?? parts[0] ?? null
  const canPlay = !!part && part.embeddable && !culte?.withdrawn

  // « ?notes=1 » : on arrive directement sur les notes.
  useEffect(() => {
    if (data && params.get('notes') === '1') window.setTimeout(() => notesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120)
  }, [data, params])

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/mes-cultes'))
  const backButton = <button type="button" className="btn btn-ghost small" onClick={back}><Icon name="chevron" size={15} className="flip" /> Mes cultes</button>

  if (!data || !culte) {
    return (
      <AppLayout title="Culte" actions={backButton}>
        {notFound ? (
          <section className="panel empty-state">
            <h3>Ce culte n’est plus disponible</h3>
            <p>Il a peut-être été retiré. Retrouvez les autres dans <Link to="/mes-cultes">Mes cultes</Link>.</p>
          </section>
        ) : loadError ? <LoadError message={loadError} onRetry={() => { setLoadError(''); load() }} /> : <SkeletonCard />}
      </AppLayout>
    )
  }

  const watch = part ? { ...part.watch, ...(progress[part.id] ?? {}) } : null
  const resumeAt = part && watch && !watch.completed && part.watch.resume_at > 10 ? part.watch.resume_at : 0
  // Reglages du lecteur figes au lancement de chaque partie : une mise a jour de la page (pouls) ne le relance jamais.
  const settings = part ? { at: resumeAt, track: !part.live && !part.watch.completed } : null
  const player = part && watching ? (frozen.current[part.id] ??= settings!) : settings
  const startWatching = () => {
    setWatching(true)
    if (params.get('lecture') !== '1') setParams((p) => { p.set('lecture', '1'); return p }, { replace: true })
    window.setTimeout(() => playerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80)
  }
  const percent = culte.watch.percent

  return (
    <AppLayout title={culteLabel(culte.date)} actions={backButton}>
      <div className="cu" style={{ ['--cu-top' as string]: `${top}px` }}>
        {culte.withdrawn ? (
          <p className="cu-privacy"><Icon name="alert" size={15} /><span>Cette vidéo n’est plus proposée. Vos notes restent ici, à vous seul.</span></p>
        ) : watching && canPlay && part ? (
          <div ref={playerRef} className={`cu-player${writing ? ' is-sticky' : ''}`}>
            <YouTubePlayer key={part.id} target={{ kind: 'culte', id: part.id }} videoId={part.youtube_id} resumeAt={player!.at} autoplay
              track={player!.track}
              onProgress={(r) => setProgress((p) => ({ ...p, [part.id]: { percent: r.percent, completed: r.video_completed } }))} />
          </div>
        ) : (
          <div className="cu-media cu-detail-media">
            <CulteImage src={culte.thumb_large} large />
            <span className="cu-shade" />
            {culte.live && <span className="cu-pill" style={{ background: '#d62828', color: '#fff' }}>En direct</span>}
            {culte.duration ? <span className="cu-dur">{duration(culte.duration)}</span> : null}
            {canPlay && (
              <button type="button" className="cu-playbtn" onClick={startWatching} aria-label="Regarder dans l’application"><PlayIcon className="" /></button>
            )}
            {percent > 0 && !culte.watch.completed && <span className="cu-prog"><i style={{ width: `${percent}%` }} /></span>}
          </div>
        )}

        {!culte.withdrawn && culte.watch.resume && !culte.watch.completed && culte.watch.resume.at > 60 && (
          <p className="cu-resume"><Icon name="clock" size={15} />
            {parts.length > 1 && part?.number ? `Reprendre la partie ${parts.find((p) => p.id === culte.watch.resume!.part)?.number ?? ''} à ${at(culte.watch.resume.at)}` : `Reprendre à ${at(culte.watch.resume.at)}`}
          </p>
        )}

        <div>
          <p className="cu-eyebrow">{longDate(culte.date)}</p>
          <h2 className="cu-theme is-xl">{culte.theme}</h2>
          {culte.preacher && <p className="cu-who"><Icon name="profile" size={15} /><span>{culte.preacher}</span></p>}
        </div>

        {!culte.withdrawn && (
          <div className="cu-btns" style={{ flexDirection: 'column' }}>
            {canPlay && !watching && (
              <button type="button" className="cu-btn is-gold" onClick={startWatching}><PlayIcon /><span>{culte.watch.resume ? 'Reprendre dans l’application' : 'Regarder dans l’application'}</span></button>
            )}
            {part && (
              <a className="cu-btn is-ghost" href={youtubeUrl(part.youtube_id, part.live ? 0 : resumeAt)} target="_blank" rel="noopener noreferrer">
                <YouTubeIcon /><span>{part.live ? 'Rejoindre le direct sur YouTube' : 'Ouvrir sur YouTube'}</span><Icon name="external" size={15} />
              </a>
            )}
          </div>
        )}

        {!culte.withdrawn && (percent > 0 || culte.watch.completed) && (
          <p className="cu-track">
            <span className="cu-bar"><i className={culte.watch.completed ? 'is-done' : ''} style={{ width: `${culte.watch.completed ? 100 : percent}%` }} /></span>
            {culte.watch.completed ? 'Vu en entier' : `Regardé à ${percent} %`}
          </p>
        )}

        {parts.length > 1 && (
          <section className="cu-panel" aria-label="Parties du culte">
            <div className="cu-panel-head"><h3>Les {parts.length} parties du direct</h3></div>
            <p className="cu-hint" style={{ padding: 0 }}>Le direct a été coupé puis relancé : voici les parties, dans l’ordre.</p>
            <div className="cu-parts">
              {parts.map((p) => {
                const w = { ...p.watch, ...(progress[p.id] ?? {}) }
                return (
                  <button key={p.id} type="button" className={`cu-part${p.id === part?.id ? ' is-on' : ''}`}
                    onClick={() => { delete frozen.current[p.id]; setPartId(p.id); if (p.embeddable) startWatching() }} aria-current={p.id === part?.id ? 'true' : undefined}>
                    <span className="cu-thumb" aria-hidden="true"><CulteImage src={p.thumb} /></span>
                    <span className="cu-part-text">
                      <b>Partie {p.number}</b>
                      <span>{[duration(p.duration), w.completed ? 'vue' : w.percent > 0 ? `${w.percent} %` : null, p.id === part?.id && watching ? 'en lecture' : null].filter(Boolean).join(' · ')}</span>
                    </span>
                    {w.completed && <Icon name="check" size={16} />}
                  </button>
                )
              })}
            </div>
          </section>
        )}

        <CulteNotes key={culte.id} culteId={culte.id} initial={data.note} sectionRef={notesRef} startOpen={params.get('notes') === '1'}
          onEditing={setWriting}
          onSaved={(note) => setData((d) => (d ? { ...d, note, culte: { ...d.culte, has_note: note !== null } } : d))} />

        {data.series.length > 1 && (
          <section className="cu-panel" aria-label="Série">
            <div className="cu-panel-head"><h3>La série</h3><span className="cu-chip"><Icon name="layers" size={12} />{data.series.length} dimanches</span></div>
            <ul className="cu-series-list">
              {data.series.map((s) => (
                <li key={s.id}>
                  <button type="button" className={`cu-part${s.current ? ' is-on' : ''}`} onClick={() => !s.current && navigate(`/mes-cultes/${s.id}`)}
                    aria-current={s.current ? 'true' : undefined}>
                    <span className="cu-thumb" aria-hidden="true"><CulteImage src={s.thumb} /></span>
                    <span className="cu-part-text">
                      <b>{shortDate(s.date)}</b>
                      <span>{s.current ? 'Ce culte' : s.completed ? 'Vu' : 'À regarder'}</span>
                    </span>
                    {s.completed && <Icon name="check" size={16} />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </AppLayout>
  )
}

/**
 * Notes du membre sur ce culte : texte enrichi, enregistrement automatique (et brouillon sur l'appareil si le
 * reseau manque), modele de rubriques pour bien commencer. Privees.
 */
function CulteNotes({ culteId, initial, sectionRef, startOpen, onSaved, onEditing }: {
  culteId: number
  initial: CulteNote | null
  sectionRef: RefObject<HTMLElement | null>
  startOpen: boolean
  onSaved: (note: CulteNote | null) => void
  /** L'editeur est ouvert : pendant la lecture, la video reste visible au-dessus. */
  onEditing: (open: boolean) => void
}) {
  const draftKey = `culte-note:${culteId}`
  const [saved, setSaved] = useState<CulteNote | null>(initial)
  const [doc, setDoc] = useState<RichDoc | null>(initial?.doc ?? null)
  const [editing, setEditing] = useState(startOpen)
  const [editorKey, setEditorKey] = useState(0)
  const [state, setState] = useState<SaveState>('idle')
  const [error, setError] = useState('')
  const rev = useRef(0)
  const savedRev = useRef(0)
  const docRef = useRef(doc)
  docRef.current = doc
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  useEffect(() => { onEditing(editing); return () => onEditing(false) }, [editing, onEditing])

  // Brouillon plus recent que la note du serveur (reseau coupe, page fermee) : on le reprend et on l'enregistre.
  useEffect(() => {
    const entry = readDraftEntry<RichDoc>(draftKey)
    if (entry && hasWriting(entry.v) && (!initial?.updated_at || entry.at > Date.parse(initial.updated_at) + 1000)) {
      setDoc(entry.v); setEditorKey((k) => k + 1); setEditing(true)
      rev.current += 1
      setState('pending')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois a l'ouverture du culte
  }, [])
  useDraft(editing && rev.current !== savedRev.current ? draftKey : null, doc, (d) => !hasWriting(d))

  const save = useCallback(async () => {
    const mine = rev.current
    if (mine <= savedRev.current) { setState('saved'); return } // deja parti (envoi de secours)
    setState('saving')
    const body = { doc: hasWriting(docRef.current) ? docRef.current : null }
    try {
      const r = await api<{ note: CulteNote | null }>(`/me/cultes/${culteId}/note`, { method: 'PUT', body, toast: false })
      savedRev.current = Math.max(savedRev.current, mine)
      setSaved(r.note)
      onSavedRef.current(r.note)
      setError('')
      if (rev.current === mine) { clearDraft(draftKey); setState('saved') } else setState('pending')
    } catch (err) {
      setState('error')
      setError(err instanceof ApiError && err.status === 422 ? err.firstMessage : '')
    }
  }, [culteId, draftKey])

  // Enregistrement automatique, un peu apres la derniere frappe ; nouvel essai toutes les 10 s apres un echec reseau.
  useEffect(() => {
    if (state !== 'pending' && state !== 'error') return
    const t = window.setTimeout(() => void save(), state === 'error' ? 10000 : SAVE_DELAY)
    return () => window.clearTimeout(t)
  }, [state, doc, save])

  // Page quittee ou application mise en arriere-plan pendant la saisie : dernier envoi.
  useEffect(() => {
    const flush = () => {
      // Ce qui est envoye maintenant : la frappe qui suivra pendant l'envoi reste a enregistrer.
      const mine = rev.current
      if (mine <= savedRev.current) return
      const token = auth.get()
      try {
        fetch(`/api/me/cultes/${culteId}/note`, {
          method: 'PUT', keepalive: true,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ doc: hasWriting(docRef.current) ? docRef.current : null }),
        }).then((r) => {
          if (!r.ok) return
          savedRev.current = Math.max(savedRev.current, mine)
          if (rev.current === mine) clearDraft(draftKey)
        }).catch(() => {})
      } catch { /* le brouillon reste sur l'appareil */ }
    }
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush); flush() }
  }, [culteId, draftKey])

  const change = (next: RichDoc | null) => {
    setDoc(next)
    rev.current += 1
    setState('pending')
  }
  const useTemplate = () => {
    setDoc(noteTemplate())
    setEditorKey((k) => k + 1)
  }

  const empty = !hasWriting(doc)
  return (
    <section className="cu-panel" ref={sectionRef} aria-labelledby={`notes-${culteId}`} style={{ scrollMarginTop: 90 }}>
      <div className="cu-panel-head">
        <h3 id={`notes-${culteId}`}>Mes notes</h3>
        <span className="cu-private"><Icon name="lock" size={12} />Privé</span>
      </div>

      {!editing ? (
        saved ? (
          <>
            <RichText doc={withoutEmptySections(saved.doc)} text={saved.text} className="cu-note-view" />
            <div className="cu-note-tools">
              <button type="button" className="cu-btn is-small" onClick={() => setEditing(true)}><Icon name="edit" size={14} />Modifier</button>
            </div>
          </>
        ) : (
          <>
            <p className="cu-hint" style={{ padding: 0 }}>Vous n’avez pas encore de notes pour ce culte. Écrivez ce que vous en retenez : vous seul pourrez les lire.</p>
            <button type="button" className="cu-btn is-soft" onClick={() => setEditing(true)}><Icon name="edit" size={16} /><span>Écrire mes notes</span></button>
          </>
        )
      ) : (
        <div className="cu-editor">
          {empty && (
            <div className="cu-note-tools">
              <button type="button" className="cu-btn is-small" onClick={useTemplate}><Icon name="spark" size={14} />Modèle</button>
            </div>
          )}
          <LazyRichEditor key={editorKey} value={doc} onChange={(d) => change(d)} max={NOTE_MAX} autoFocus={editorKey > 0 || startOpen}
            placeholder="Ce que je retiens, les versets lus, ce que je vais mettre en pratique…" labelledBy={`notes-${culteId}`} />
          <p className={`cu-save${state === 'error' ? ' is-error' : state === 'pending' || state === 'saving' ? ' is-wait' : ''}`} aria-live="polite">
            {state === 'error' ? (error || 'Pas de connexion : vos notes sont gardées sur ce téléphone et seront enregistrées dès le retour du réseau.')
              : state === 'pending' || state === 'saving' ? 'Enregistrement…'
                : <><Icon name="check" size={14} />Enregistré automatiquement</>}
            {state !== 'error' && <span className="cu-save-private"><Icon name="lock" size={12} />vous seul le lisez</span>}
          </p>
        </div>
      )}
    </section>
  )
}
