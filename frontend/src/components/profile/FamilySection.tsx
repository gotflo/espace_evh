import { useCallback, useEffect, useState } from 'react'
import { api } from '../../api/client'
import type { FamilyOverview, FamilyPerson } from '../../types'
import { Icon } from '../Icon'
import { useDirty } from '../../utils/dirty'
import { useLatestRequest } from '../../utils/latestRequest'
import { MARITAL_LABEL } from '../../utils/french'

const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']
const MARITAL = Object.entries(MARITAL_LABEL)

/** Recherche d'un membre inscrit (nom, tribu, mois de naissance pour distinguer les homonymes). */
function PersonSearch({ onPick, placeholder, excludeMarried, spouseId }: {
  onPick: (p: FamilyPerson) => void
  placeholder: string
  excludeMarried?: boolean
  /** Son conjoint(e) : jamais choisi comme enfant. */
  spouseId?: number | null
}) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<FamilyPerson[] | null>(null)
  const [failed, setFailed] = useState(false)
  const { begin } = useLatestRequest()

  useEffect(() => {
    const isLatest = begin()
    setFailed(false)
    if (q.trim().length < 3) { setResults(null); return }
    const t = window.setTimeout(() => {
      api<{ results: FamilyPerson[] }>(`/me/family/search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => { if (isLatest()) setResults(r.results) })
        .catch(() => { if (isLatest()) { setResults(null); setFailed(true) } })
    }, 300)
    return () => window.clearTimeout(t)
  }, [q, begin])

  return (
    <div className="person-search">
      <input className="input" type="search" aria-label={placeholder} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
      {failed && <p className="helper">Recherche impossible pour le moment. Vérifiez votre réseau puis réessayez.</p>}
      {results && (
        <ul className="person-results">
          {results.map((p) => {
            const isSpouse = !!spouseId && p.user_id === spouseId
            const blocked = (excludeMarried && p.has_spouse) || isSpouse
            return (
              <li key={p.user_id}>
                <button type="button" disabled={blocked} onClick={() => { onPick(p); setQ(''); setResults(null) }}>
                  {p.photo_url ? <img src={p.photo_url} alt="" width={34} height={34} loading="lazy" decoding="async" /> : <span className="mini-avatar">{p.full_name[0]}</span>}
                  <span className="person-text">
                    <strong>{p.full_name}</strong>
                    <small>
                      {p.tribe ? `Tribu ${p.tribe}` : 'Sans tribu'}
                      {p.birth_month ? ` · né(e) en ${MONTHS[p.birth_month - 1].toLowerCase()}` : ''}
                      {isSpouse ? ' · votre conjoint(e)' : blocked ? ' · déjà lié(e) à un conjoint' : ''}
                    </small>
                  </span>
                </button>
              </li>
            )
          })}
          {results.length === 0 && <li className="person-empty">Aucun membre trouvé : il/elle n'est peut-être pas encore inscrit(e).</li>}
        </ul>
      )}
    </div>
  )
}

/** Enfant : nom et age en annees (texte du champ, 0 pour moins d'un an). */
interface ChildRow { name: string; age: string; user_id: number | null; linked?: string }

/** Age valable : un nombre entier de 0 a 99. */
const badAge = (a: string) => !/^\d{1,2}$/.test(a.trim())

/**
 * Famille : situation matrimoniale, conjoint(e) (lie seulement apres sa confirmation),
 * date de mariage (ajoutee au calendrier), enfants (lignes generees selon le nombre).
 */
export function FamilySection({ marital, onMarital, weddingDay, weddingMonth, onWedding, onSaveProfile, busy, changed, hasChildrenInitial, onFamilySaved }: {
  marital: string
  onMarital: (v: string) => void
  weddingDay: string
  weddingMonth: string
  onWedding: (day: string, month: string) => void
  onSaveProfile: () => Promise<void>
  busy: boolean
  /** Situation modifiee depuis le dernier enregistrement (active le bouton). */
  changed: boolean
  hasChildrenInitial?: boolean | null
  /** Enfants ou conjoint enregistres : la carte « Completez votre profil » se met a jour. */
  onFamilySaved?: () => void
}) {
  const [family, setFamily] = useState<FamilyOverview | null>(null)
  const [pick, setPick] = useState<FamilyPerson | null>(null)
  const [nameOnly, setNameOnly] = useState(false)
  const [spouseName, setSpouseName] = useState('')
  const [hasChildren, setHasChildren] = useState<boolean | null>(null)
  const [rows, setRows] = useState<ChildRow[]>([])
  const [working, setWorking] = useState(false)
  const kids = useDirty({ hasChildren, rows })
  const resetKids = kids.reset

  const apply = useCallback((f: FamilyOverview) => {
    setFamily(f)
    setSpouseName(f.spouse_name ?? '')
    setRows(f.children.map((c) => ({ name: c.name, age: c.age == null ? '' : String(c.age), user_id: c.user_id, linked: c.user_id ? c.name : undefined })))
    setHasChildren(f.children.length > 0 ? true : (hasChildrenInitial ?? null))
    resetKids()
  }, [hasChildrenInitial, resetKids])
  const load = useCallback(() => { api<FamilyOverview>('/me/family').then(apply).catch(() => {}) }, [apply])
  useEffect(() => { load() }, [load])

  /** Vrai si l'enregistrement a reussi (en cas d'echec, le toast d'erreur est deja affiche). */
  async function run(fn: () => Promise<{ family?: FamilyOverview } | unknown>): Promise<boolean> {
    setWorking(true)
    try {
      const r = await fn() as { family?: FamilyOverview }
      if (r?.family) apply(r.family); else load()
      onFamilySaved?.()
      return true
    } catch { return false /* toast */ } finally { setWorking(false) }
  }

  // Echec : le formulaire du conjoint reste ouvert, la saisie n'est pas perdue.
  const designate = (p: FamilyPerson) => run(() => api('/me/family/spouse', { method: 'PUT', body: { user_id: p.user_id } })).then((ok) => { if (ok) setPick(null) })
  const saveName = () => run(() => api('/me/family/spouse', { method: 'PUT', body: { name: spouseName.trim() || null } })).then((ok) => { if (ok) setNameOnly(false) })
  const removeSpouse = () => { if (confirm('Retirer ce lien conjugal ? Il sera retiré des deux côtés.')) run(() => api('/me/family/spouse', { method: 'PUT', body: {} })) }
  const respond = (id: number, ok: boolean) => run(() => api(ok ? `/me/family/links/${id}/confirm` : `/me/family/links/${id}/decline`, { method: 'POST' }))
  // Indique comme « enfant » par son conjoint (erreur de saisie) : le lien devient conjugal. La situation « Marié(e) »
  // enregistree par le serveur revient par onFamilySaved (l'ecran du profil se met a jour).
  const claimSpouse = (id: number) => run(() => api(`/me/family/links/${id}/spouse`, { method: 'POST' }))

  function setCount(n: number) {
    setRows((prev) => Array.from({ length: n }, (_, i) => prev[i] ?? { name: '', age: '', user_id: null }))
  }
  const saveChildren = () => run(() => api('/me/family/children', {
    method: 'PUT',
    body: {
      has_children: !!hasChildren,
      children: hasChildren ? rows.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), age: Number(r.age.trim()), user_id: r.user_id })) : [],
    },
  }))

  const spouse = family?.spouse

  return (
    <div className="family">
      {family && family.incoming.length > 0 && (
        <div className="family-incoming">
          {family.incoming.map((l) => (
            <div key={l.id} className="lock-card open">
              <span className="lock-icon"><Icon name={l.relation === 'spouse' ? 'spiritual' : 'members'} size={20} /></span>
              <div className="lock-text">
                <strong>{l.from} vous a indiqué comme {l.relation === 'spouse' ? 'conjoint(e)' : 'son enfant'}</strong>
                <span>{l.relation === 'spouse'
                  ? 'Confirmez seulement s’il s’agit bien de vous.'
                  : 'Confirmez seulement si vous êtes bien son enfant. Si vous êtes son conjoint(e), touchez « Je suis son conjoint(e) ».'}</span>
              </div>
              <div className="decision-actions family-incoming-actions">
                <button className="btn btn-ghost small" disabled={working} onClick={() => respond(l.id, false)}>Ce n'est pas moi</button>
                {l.relation === 'child' && (
                  <button className="btn btn-ghost small" disabled={working} onClick={() => claimSpouse(l.id)}>Je suis son conjoint(e)</button>
                )}
                <button className="btn btn-primary small" disabled={working} onClick={() => respond(l.id, true)}>{l.relation === 'child' ? 'Je suis son enfant' : 'Confirmer'}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="field"><label>Situation matrimoniale</label>
        <select aria-label="Situation matrimoniale" className="select" value={marital} onChange={(e) => onMarital(e.target.value)}>
          <option value="">Non précisé</option>{MARITAL.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>

      {marital === 'marie' && (
        <div className="family-block">
          <div className="field">
            <label>Date de mariage <span className="helper" style={{ display: 'inline' }}>(ajoutée au calendrier)</span></label>
            <div className="field-row" style={{ gap: '0.5rem' }}>
              <select aria-label="Jour du mariage" className="select" value={weddingDay} onChange={(e) => onWedding(e.target.value, weddingMonth)}>
                <option value="">Jour</option>{Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select aria-label="Mois du mariage" className="select" value={weddingMonth} onChange={(e) => onWedding(weddingDay, e.target.value)}>
                <option value="">Mois</option>{MONTHS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
              </select>
            </div>
          </div>

          <div className="field">
            <label>Conjoint(e)</label>
            {spouse ? (
              <div className="spouse-card">
                {spouse.photo_url ? <img src={spouse.photo_url} alt="" width={34} height={34} loading="lazy" decoding="async" /> : <span className="mini-avatar">{(spouse.name ?? '?')[0]}</span>}
                <div className="person-text">
                  <strong>{spouse.name}</strong>
                  <small>{spouse.tribe ? `Tribu ${spouse.tribe} · ` : ''}{spouse.status === 'confirmed' ? 'Lien confirmé ✓' : spouse.status === 'pending' ? 'En attente de sa confirmation' : 'Non confirmé'}</small>
                </div>
                <button type="button" className="btn-link" onClick={removeSpouse}>Retirer</button>
              </div>
            ) : pick ? (
              <div className="spouse-card">
                <span className="mini-avatar">{pick.full_name[0]}</span>
                <div className="person-text">
                  <strong>{pick.full_name}</strong>
                  <small>{pick.tribe ? `Tribu ${pick.tribe}` : ''} · il/elle devra confirmer ce lien</small>
                </div>
                <div className="decision-actions">
                  <button type="button" className="btn btn-ghost small" onClick={() => setPick(null)}>Annuler</button>
                  <button type="button" className="btn btn-primary small" disabled={working} onClick={() => designate(pick)}>Confirmer mon choix</button>
                </div>
              </div>
            ) : nameOnly ? (
              <div className="field-row">
                <input className="input" aria-label="Nom complet de votre conjoint(e)" value={spouseName} onChange={(e) => setSpouseName(e.target.value)} placeholder="Nom complet de votre conjoint(e)" />
                <div className="decision-actions">
                  <button type="button" className="btn btn-ghost small" onClick={() => setNameOnly(false)}>Retour</button>
                  <button type="button" className="btn btn-primary small" disabled={working || spouseName.trim().length < 3} onClick={saveName}>Enregistrer</button>
                </div>
              </div>
            ) : (
              <>
                <PersonSearch placeholder="Rechercher votre conjoint(e) parmi les membres…" onPick={setPick} excludeMarried />
                {family?.suggestions && family.suggestions.length > 0 && (
                  <div className="suggestions">
                    <span className="helper">Est-ce votre conjoint(e) ?</span>
                    {family.suggestions.map((s) => (
                      <button key={s.user_id} type="button" className="chip-toggle" onClick={() => setPick(s)}>{s.full_name}{s.tribe ? ` · ${s.tribe}` : ''}</button>
                    ))}
                  </div>
                )}
                <button type="button" className="btn-link mt-sm" onClick={() => setNameOnly(true)}>
                  {family?.spouse_name ? `Non inscrit : ${family.spouse_name} (modifier)` : "Mon conjoint(e) n'est pas encore inscrit(e)"}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <button className="btn btn-primary" disabled={busy || !changed} onClick={() => onSaveProfile()}>
        {busy ? <span className="spinner" /> : 'Enregistrer la situation'}
      </button>

      <div className="family-block mt">
        <div className="field">
          <label>Avez-vous des enfants ?</label>
          <div className="pill-choices">
            <button type="button" className={`pill-choice ${hasChildren === true ? 'on' : ''}`} onClick={() => { setHasChildren(true); if (rows.length === 0) setCount(1) }}>Oui</button>
            <button type="button" className={`pill-choice ${hasChildren === false ? 'on' : ''}`} onClick={() => setHasChildren(false)}>Non</button>
          </div>
        </div>
        {hasChildren && (
          <>
            <div className="field"><label>Combien ?</label>
              <select aria-label="Nombre d'enfants" className="select" value={rows.length} onChange={(e) => setCount(Number(e.target.value))}>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className="children-rows">
              {rows.map((r, i) => (
                <div key={i} className="child-row">
                  <span className="child-index">{i + 1}</span>
                  <input aria-label="Nom de l'enfant" className="input" value={r.name} placeholder="Nom de l'enfant"
                    onChange={(e) => setRows((p) => p.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  <label className="child-age">
                    <input aria-label={`Âge de ${r.name.trim() || 'l\'enfant'} (en années)`} className="input" type="text" inputMode="numeric" maxLength={2}
                      placeholder="Âge" value={r.age}
                      onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 2); setRows((p) => p.map((x, j) => j === i ? { ...x, age: v } : x)) }} />
                    <span aria-hidden>ans</span>
                  </label>
                  {r.user_id
                    ? <button type="button" className="chip-toggle on" title="Lien avec son profil" onClick={() => setRows((p) => p.map((x, j) => j === i ? { ...x, user_id: null, linked: undefined } : x))}><Icon name="link" size={14} /> {r.linked ?? 'Lié'} ×</button>
                    : <details className="child-link"><summary>Lier à un membre</summary>
                        <p className="helper">Seulement si l’enfant a son propre compte dans l’application.</p>
                        <PersonSearch placeholder="Son nom dans l'application…" spouseId={spouse?.user_id ?? null} onPick={(p) => setRows((prev) => prev.map((x, j) => j === i ? { ...x, user_id: p.user_id, linked: p.full_name, name: x.name || p.full_name } : x))} />
                      </details>}
                </div>
              ))}
            </div>
          </>
        )}
        {hasChildren !== null && (
          <>
            {hasChildren && rows.some((r) => badAge(r.age)) && (
              <p className="helper">Indiquez le nom et l’âge de chaque enfant (0 pour moins d’un an).</p>
            )}
            <button className="btn btn-ghost" disabled={working || !kids.dirty || (!!hasChildren && rows.some((r) => !r.name.trim() || badAge(r.age)))} onClick={saveChildren}>
              {working ? <span className="spinner" /> : 'Enregistrer les enfants'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
