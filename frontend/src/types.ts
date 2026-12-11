import type { RichDoc } from './rich/doc'

export interface Tribe { id: number; name: string }
export interface Department { id: number; name: string }
export interface Gem { id: number; name: string; tribe_id?: number }

export interface GemAdminItem {
  id: number
  name: string
  tribe_id: number
  tribe: string | null
  leader_user_id: number | null
  leader: string | null
  members_count: number
}

export interface Profile {
  id: number
  matricule: string | null
  first_name: string | null
  last_name: string | null
  birth_date: string | null
  birth_day: number | null
  birth_month: number | null
  gender: string | null
  email: string | null
  facebook: string | null
  marital_status: string | null
  spouse_name: string | null
  wedding_day: number | null
  wedding_month: number | null
  has_children: boolean | null
  completion: number
  civility: string | null
  children_count: number | null
  tshirt_size: string | null
  year_verse: string | null
  photo_url: string | null
  photo_path: string | null
  tribe_id: number | null
  gem_id: number | null
  is_completed: boolean
  full_name: string
  tribe?: Tribe | null
  gem?: Gem | null
  departments?: Department[]
}

export interface SpiritualProfileData {
  conversion_year: number | null
  conversion_verse: string | null
  baptism_immersion_date: string | null
  baptism_holy_spirit: string | null
  speaks_tongues: boolean | null
  tongues_since_year: number | null
  active_member: boolean | null
  prayer_frequency: string | null
  gifts_known: boolean | null
  gifts_detail: string | null
  last_prayer_subject: string | null
  joyful_service: string | null
  focus_effort: string | null
}

export interface User {
  id: number
  phone: string
  /** Visite precedente (avant celle-ci) */
  last_seen_at?: string | null
  /** Derniere presentation des nouveautes vue (accueil) */
  whats_new_seen?: string | null
}

export type Activity = 'active' | 'inactive'

export interface UserRole {
  key: string
  name: string
  scope_kind: string | null
  scope_id: number | null
  scope_name?: string | null
}

export interface Membership {
  status: 'approved' | 'pending' | 'rejected'
  /** Profil envoye au pasteur. */
  submitted: boolean
}

/** Modules activables dans Gestion > Reglages. */
export type ModuleName = 'vertumetre' | 'resolutions' | 'assignments' | 'exercises' | 'appointments' | 'spiritual'
  | 'meditation' | 'contact' | 'verse' | 'guide' | 'gem_reports' | 'leader_reports' | 'chat' | 'cultes' | 'formations'
export interface AppSettings { modules: Partial<Record<ModuleName, boolean>>; push_prompt_snooze_days: number }

/** GEM du membre et son Garde (nom et photo seulement). */
export interface MyGem {
  id: number
  name: string
  /** « GEM Béthel » (sans doubler un nom qui commence deja par GEM). */
  label: string
  garde: { name: string; photo_url: string | null; is_me: boolean } | null
}

/** Page « Mon GEM » : qui compose son GEM (nom et photo seulement, aucun identifiant), le Garde en tete. */
export interface MyGemMember { name: string; photo_url: string | null; is_garde: boolean; is_me: boolean; /** Cle opaque pour lui ecrire dans le chat (absente pour soi, ou si le chat est coupe). */ chat_key: string | null }
export interface MyGemData { gem: { label: string; tribe: string | null; members: MyGemMember[] } | null }

export interface AuthPayload {
  user: User
  profile: Profile | null
  /** Son GEM (absent pour le compte de gestion). */
  gem?: MyGem | null
  profile_completed: boolean
  /** Notifications non lues (lecture du compte /me seulement). */
  unread?: number
  /** Reglages utiles a l'application : modules actifs, delai avant une nouvelle invitation aux notifications. */
  settings?: AppSettings
  /** Inscription : tribu obligatoire (sauf pasteurs, AP, administrateur) ; membre deja inscrit a qui il manque la tribu. */
  registration?: { tribe_required: boolean; reopened: boolean }
  completion: ProfileCompletion | null
  /** Validation du compte par le pasteur (nouveaux comptes). */
  membership?: Membership
  is_super_admin: boolean
  /** Compte de gestion principal : permissions de gestion seulement, sans espace membre. */
  is_platform_manager?: boolean
  roles: UserRole[]
  permissions: string[]
}

export interface MemberListItem {
  user_id: number
  full_name: string
  phone: string | null
  photo_url: string | null
  tribe: string | null
  departments: string[]
  is_completed: boolean
  completion: number
  activity: Activity
  last_seen: string | null
  /** Plus d'une semaine sans connexion : nombre de jours. */
  absent_days?: number | null
  roles: string[]
  can_manage: boolean
  /** null : cet utilisateur ne voit pas les FISS de ce membre (Garde, responsable de departement...) */
  fiss_current: boolean | null
}

export interface RoleOption {
  key: string
  name: string
  description: string | null
  scope_kind: 'none' | 'tribe' | 'gem' | 'department' | 'member'
  /** Attribution permise a l'utilisateur connecte (rang, acces confidentiels). */
  can_assign?: boolean
}

export interface ManagedRole extends RoleOption {
  id: number
  is_system: boolean
  permission_keys: string[]
  users_count?: number
  rank?: number
  /** Actions permises a l'utilisateur connecte (memes regles que le serveur). */
  can_edit?: boolean
  can_assign?: boolean
}

export interface PermissionItem {
  key: string
  name: string
  kind?: string
  kind_label?: string
  /** Donne acces aux donnees personnelles des fideles. */
  confidential?: boolean
  /** L'utilisateur connecte peut-il la donner ? */
  grantable?: boolean
}

export interface PermissionGroup {
  key?: string
  group: string
  permissions: PermissionItem[]
}

export interface OrgItem {
  id: number
  name: string
  members_count: number
  tracks_rehearsal?: boolean
  description?: string | null
  leaders?: { user_id: number; name: string }[]
  /** Departements : actions permises a l'utilisateur connecte (calculees par le serveur). */
  can_edit?: boolean
  can_delete?: boolean
  can_appoint?: boolean
  appoint_refusal?: string | null
}

export interface JournalEntry {
  id: number
  type: string
  type_label: string
  entry_date: string
  note: string | null
  author: string | null
  /** Vue d'un responsable : effacement permis (son entree, ou pasteur). */
  can_delete?: boolean
}

export interface MilestoneItem {
  key: string
  label: string
  reached: boolean
  reached_at: string | null
  /** Vue d'un responsable : decocher permis (etape qu'il a notee, ou pasteur). */
  can_unset?: boolean
}

export interface SpiritualData {
  entries: JournalEntry[]
  milestones: MilestoneItem[]
  entry_types: { key: string; label: string }[]
  can_record?: boolean
}

export type AttendanceStatus = 'present' | 'retard' | 'absent_justifie' | 'absent'
export interface AttendanceMember {
  user_id: number
  full_name: string
  photo_url: string | null
  tribe: string | null
  present: boolean
  status: AttendanceStatus | null
}

export interface RosterData {
  date: string
  event: string
  members: AttendanceMember[]
  /** Fideles inactifs masques de la feuille (retrouvables par recherche) */
  inactive_hidden: number
}

export interface ExerciseVideo { id: string; duration: number | null; thumbnail: string; url: string }

export interface ExerciseListItem {
  id: number
  title: string
  content: string
  type: string
  type_label: string
  target: string
  scopes: AudienceScope[]
  /** Envoye a des membres precis (exercice individuel). */
  is_personal?: boolean
  video: ExerciseVideo | null
  requires_response: boolean
  due_date: string | null
  closes_at: string | null
  is_closed: boolean
  responses_count: number
  views_count: number
  views_completed_count: number
  created_at: string
  /** Auteur (nom, role le plus eleve). */
  author: ExerciseAuthor | null
  is_mine: boolean
  can_delete: boolean
  /** Avancement, limite aux membres que l'utilisateur suit. */
  audience_count: number
  done_count: number
  percent: number
}

export interface ExerciseAuthor { name: string; role: string | null }

export type ExerciseStatus = 'todo' | 'in_progress' | 'done'

/** Exercice adresse a un membre (historique sur sa fiche). */
export interface MemberExerciseItem {
  id: number
  title: string
  type_label: string
  is_personal?: boolean
  closes_at: string | null
  is_closed: boolean
  status: ExerciseStatus
  percent: number
  is_video: boolean
  response: string | null
  done_at: string | null
  created_at: string
}

export interface ExerciseTrackingRow {
  user_id: number
  name: string
  tribe: string | null
  active: boolean
  status: ExerciseStatus
  percent: number
  watched_seconds: number
  seek_count: number
  skipped_seconds: number
  max_rate: number | null
  video_completed_at: string | null
  last_activity: string | null
  response: string | null
  responded_at: string | null
}

export interface ExerciseTracking {
  exercise: {
    id: number; title: string; content: string; type_label: string; video: ExerciseVideo | null
    requires_response: boolean; closes_at: string | null; is_closed: boolean; target: string
    author: ExerciseAuthor | null
  }
  /** remindable : personnes que « Relancer » toucherait (absent sur un serveur plus ancien). */
  summary: { total: number; done: number; in_progress: number; todo: number; skipped: number; remindable?: number }
  members: ExerciseTrackingRow[]
}

export interface ExerciseResponseItem {
  user_id: number
  name: string
  response: string
  completed_at: string | null
}

export interface MyExercise {
  id: number
  title: string
  content: string
  type: string
  /** Nom du type (Réflexion, Prière, Action à poser...) ; absent sur un serveur plus ancien. */
  type_label?: string | null
  /** Envoye a lui seul (ou a quelques membres choisis) par un responsable : « Pour vous ». */
  is_personal?: boolean
  video: ExerciseVideo | null
  requires_response: boolean
  due_date: string | null
  closes_at: string | null
  is_closed: boolean
  status: ExerciseStatus
  percent: number
  video_completed: boolean
  seek_count: number
  my_response: string | null
  completed: boolean
  created_at: string | null
  /** Detail seulement : position de reprise (secondes) */
  resume_at?: number
}

export type AnnouncementCategory = 'info' | 'important' | 'evenement'

export interface AnnouncementAdminItem {
  id: number
  title: string | null
  category: AnnouncementCategory
  image_url: string | null
  target: string
  scopes: AudienceScope[]
  recipients_count: number
  created_at: string
  author: string | null
}

export interface MyAnnouncement {
  id: number
  title: string | null
  body: string | null
  image_url: string | null
  category: AnnouncementCategory
  created_at: string
  read: boolean
}

export type EventCategory = 'culte' | 'priere' | 'formation' | 'reunion' | 'sortie' | 'autre'

export interface EventAdminItem {
  id: number
  title: string
  description: string | null
  image_url: string | null
  category: EventCategory
  starts_at: string
  ends_at: string | null
  location: string | null
  all_day: boolean
  recurrence: Recurrence
  recurrence_label: string | null
  recurrence_until: string | null
  remind_all?: boolean
  next_occurrence: string | null
  scopes: AudienceScope[]
  target: string
  is_past: boolean
  author: string | null
  going_count: number
  volunteer_count: number
}

export interface MyEvent {
  id: number
  title: string
  description: string | null
  image_url: string | null
  category: EventCategory
  starts_at: string
  ends_at: string | null
  location: string | null
  going_count: number
  my_response: 'present' | 'absent' | null
  my_volunteer: boolean
}

export interface EventParticipant {
  user_id: number
  name: string
  volunteer: boolean
}
export interface EventParticipants {
  title: string
  going: EventParticipant[]
  volunteers: EventParticipant[]
  absent_count: number
}

export type RequestCategory = 'rendez-vous' | 'aide' | 'priere' | 'question' | 'autre'
export type RequestStatus = 'nouvelle' | 'en_cours' | 'traitee'

export interface MyRequest {
  id: number
  category: RequestCategory
  category_label: string
  subject: string | null
  message: string
  status: RequestStatus
  status_label: string
  reply: string | null
  replied_at: string | null
  created_at: string
}
export interface AdminRequest extends MyRequest {
  replied_by: string | null
  sender: string
  sender_phone: string | null
  handler: string | null
}

export interface MySpiritualEntry {
  id: number
  type: string
  type_label: string
  entry_date: string
  note: string | null
  author: string | null
  mine: boolean
}
export interface MySpiritualData {
  entries: MySpiritualEntry[]
  milestones: MilestoneItem[]
  entry_types: { key: string; label: string }[]
}

export interface MyOverviewData {
  assiduite: number
  attendance: { present: number; sessions: number; rate: number | null; recent: { date: string; event: string; kind: string; status: string }[] }
  fiss: { filled: boolean; period_label: string; score: number | null; trend: { period: string; label: string; score: number | null }[] }
  note_moyenne: number | null
  parcours: number
  rehearsal: {
    total: number
    present: number
    retard: number
    absent_justifie: number
    absent: number
    punctuality_rate: number | null
  } | null
}

export interface FissIndexLevel { range: string; label: string }
export interface FissIndex { title: string; scale: string; levels: FissIndexLevel[] }
export interface FissForm {
  id?: number
  period?: string
  period_label?: string
  meditation: number | null
  priere: number | null
  jeune: number | null
  sanctification_corps: string | null
  sanctification_ame: string | null
  sanctification_esprit: string | null
  situation_financiere: number | null
  situation_familiale: number | null
  situation_conjugale: number | null
  comment: string | null
  addiction?: string | null
  addiction_victory?: string | null
  companions?: string | null
  inner_wound?: string | null
  difficult_situations?: string | null
  discouragement?: string | null
  vie_spirituelle_total?: number
  vie_sociale_total?: number
  spiritual_score?: number | null
  social_score?: number | null
  submitted_at?: string | null
  locked?: boolean
  editable?: boolean
  can_edit_until?: string | null
  edit_count?: number
  requests_used?: number
  requests_left?: number
  pending_request?: { id: number; reason: string; created_at: string } | null
  last_decision?: { status: string; comment: string | null; decided_at: string | null } | null
}
export type FissReminderLevel = 'none' | 'info' | 'advance' | 'urgent'
export interface FissData {
  period: string
  period_label: string
  filled: boolean
  reminder: { level: FissReminderLevel; days_left: number | null }
  current: FissForm | null
  history: FissForm[]
  indices: Record<string, FissIndex>
  inner_life: Record<InnerLifeKey, InnerLifeQuestion>
  max_requests: number
}
export type InnerLifeKey = 'addiction' | 'addiction_victory' | 'companions' | 'inner_wound' | 'difficult_situations' | 'discouragement'
export interface InnerLifeQuestion { label: string; question: string; placeholder: string; verse: string | null; reference: string | null }

export interface EvaluationItem {
  id: number
  type: string
  type_label: string
  title: string | null
  score: number
  max_score: number
  stars: number
  evaluated_on: string
  comment: string | null
  author?: string | null
  /** Vue d'un responsable : suppression permise (sa note, ou pasteur). */
  can_delete?: boolean
}
export interface EvalTypeAverage { type: string; type_label: string; average: number; count: number }
export interface MyEvaluations {
  evaluations: EvaluationItem[]
  average: number | null
  by_type: EvalTypeAverage[]
}

export interface RoleAssignment {
  assignment_id: number
  key: string
  name: string
  scope_kind: string | null
  scope_id: number | null
  scope_name: string | null
  /** Retrait permis a ce responsable (rang, soi-meme, role de Protocole lie). */
  can_remove?: boolean
}

export interface MemberDetailData {
  user: {
    id: number
    phone: string
    activity: Activity
    activity_override: string | null
    activity_changed_at: string | null
    last_seen: string | null
    last_login_at: string | null
  }
  profile: Profile | null
  spiritual_profile: SpiritualProfileData | null
  completion: ProfileCompletion | null
  family: FamilyOverview
  can_manage: boolean
  /** Ce qui est modifiable chez ce membre, chaque droit a sa source : statut et departements (members.edit sur ce
   *  membre), tribu (pasteurs), GEM (patriarche ou AP de sa tribu, pasteurs). */
  belonging_edit?: { status: boolean; tribe: boolean; departments: boolean; department_ids?: number[] | null; gem: boolean } | null
  /** Ce que ce responsable peut faire sur CE membre (portees comprises), calcule par le serveur. */
  abilities?: {
    evaluations_view: boolean; evaluations_manage: boolean; spiritual_record: boolean; exercises_view: boolean
    deletion: boolean; assign_roles: boolean
    /** « Envoyer un exercice » a ce membre seul (pasteurs, patriarche et AP de sa tribu). */
    exercise_individual?: boolean
  }
  can_view_fiss: boolean
  /** Fiches de meditation lisibles (patriarche de sa tribu, pasteurs). */
  can_view_meditations: boolean
  /** Ecoles de formation suivies (null : pas visibles pour ce responsable, ou module coupe). */
  formations?: FormationEntry[] | null
  led_departments: { id: number; name: string }[]
  roles: RoleAssignment[]
}

export interface Stats {
  total: number
  active: number
  inactive: number
  completed: number
  incomplete_profiles: number
  /** null : FISS non visibles pour cet utilisateur */
  fiss_filled: number | null
  fiss_rate: number | null
  by_tribe: { name: string; total: number }[]
  /** Plusieurs groupes suivis (tribu, GEM, departements) : les chiffres de chacun (vide sinon). */
  groups?: { type: 'tribe' | 'gem' | 'department'; id: number; name: string; total: number; active: number }[]
  recent: NewMember[]
  new_members: NewMemberCounts
}

// ---------------------------------------------------------------- Nouveaux inscrits
export interface NewMember {
  user_id: number
  full_name: string
  photo_url: string | null
  phone: string | null
  tribe: string | null
  /** Ses services (departements) */
  departments?: string[]
  is_completed: boolean
  registered_at: string | null
  days_ago: number | null
  welcomed: boolean
  welcomed_at: string | null
  welcomed_by: string | null
}
export interface NewMemberCounts { to_welcome: number; recent: number }

// ---------------------------------------------------------------- Evenements / calendrier
export type Recurrence = 'none' | 'daily' | 'weekly' | 'biweekly' | 'monthly'

/** Une occurrence d'evenement (les evenements recurrents en ont plusieurs). */
export interface EventOccurrence {
  key: string
  kind: 'event'
  event_id: number
  occurs_on: string
  title: string
  description: string | null
  image_url: string | null
  category: EventCategory
  location: string | null
  starts_at: string
  ends_at: string | null
  all_day: boolean
  recurring: boolean
  recurrence: Recurrence
  recurrence_label: string | null
  target: string
  scopes: AudienceScope[]
  recurrence_until: string | null
  series_starts_at: string
  series_ends_at: string | null
  /** Rendez-vous regulier (culte) : rappel a toute l'audience */
  remind_all?: boolean
  /** Agenda personnel (visible par soi seul) */
  personal: boolean
  /** Peut modifier / supprimer (auteur, ou responsable de la portee) */
  can_edit: boolean
  going_count: number
  my_response: 'present' | 'absent' | null
  my_volunteer: boolean
}
export interface CalendarBirthday {
  key: string
  kind: 'birthday'
  title: string
  date: string
  all_day: true
  people: { user_id: number; name: string }[]
}
export interface CalendarHoliday {
  key: string
  kind: 'holiday'
  holiday_kind: 'ferie' | 'fete' | 'chretien'
  title: string
  date: string
  all_day: true
}
export interface CalendarTask {
  key: string
  kind: 'task'
  title: string
  date: string
  all_day: true
  done: boolean
  url: string
}
export interface CalendarWedding {
  key: string
  kind: 'wedding'
  title: string
  date: string
  all_day: true
  people: { user_id: number; name: string }[]
}
export type CalendarItem = EventOccurrence | CalendarBirthday | CalendarHoliday | CalendarTask | CalendarWedding
export interface CalendarData {
  from: string
  to: string
  events: EventOccurrence[]
  birthdays: CalendarBirthday[]
  weddings: CalendarWedding[]
  holidays: CalendarHoliday[]
  tasks: CalendarTask[]
}

// ---------------------------------------------------------------- Notifications
export interface AppNotification {
  id: number
  type: string
  type_label: string
  title: string
  body: string | null
  url: string | null
  read: boolean
  created_at: string | null
}
export interface NotificationPage {
  notifications: AppNotification[]
  has_more: boolean
  unread: number
}

// ---------------------------------------------------------------- Services (departements)
export interface ServiceItem {
  id: number
  name: string
  description: string | null
  members_count: number
  leader: string | null
  leader_photo_url: string | null
  joined: boolean
  joined_at: string | null
  /** Il en est responsable */
  i_lead?: boolean
  /** Demande envoyee, en attente du responsable du service. */
  pending?: boolean
  next_event: { title: string; starts_at: string } | null
}

// ---------------------------------------------------------------- Portee de publication
export type AudienceType = 'church' | 'tribe' | 'gem' | 'department' | 'member'
export interface AudienceScope { type: AudienceType; id: number | null }
export interface AudienceOptions {
  church: boolean
  tribes: { id: number; name: string }[]
  gems: { id: number; name: string; tribe_id: number }[]
  departments: { id: number; name: string }[]
  /** Exercices : peut aussi les envoyer a des membres precis (pasteurs, patriarche, AP). */
  members?: boolean
}
/** Membre qu'on peut viser seul (exercice individuel), sans coordonnees. */
export interface ExerciseRecipient { user_id: number; full_name: string; tribe: string | null; gem: string | null; photo_url: string | null }

// ---------------------------------------------------------------- Profil : completion et famille
export interface ProfileCompletion {
  percent: number
  missing: { key: string; label: string }[]
  recommended: { key: string; label: string }[]
}
export interface FamilyPerson { user_id: number; full_name: string; tribe: string | null; photo_url: string | null; birth_month: number | null; has_spouse: boolean }
export interface FamilyOverview {
  /** can_open (vue d'un responsable) : la fiche du proche s'ouvrira pour lui. */
  spouse: { id: number; user_id: number | null; name: string | null; tribe: string | null; photo_url: string | null; status: 'pending' | 'confirmed' | 'declined'; can_open?: boolean } | null
  spouse_name: string | null
  /** age : en annees (il avance d'un an chaque annee depuis le jour ou il a ete donne). */
  children: { id: number; name: string; age: number | null; user_id: number | null; status: string; can_open?: boolean }[]
  incoming: { id: number; relation: 'spouse' | 'child'; from: string; from_user_id: number }[]
  suggestions: FamilyPerson[]
}

// ---------------------------------------------------------------- Demandes (changement de tribu, FISS)
export interface TribeApproval { side: 'from' | 'to' | 'both'; decision: 'approved' | 'rejected'; comment: string | null; by: string | null; at: string | null }
export interface MyTribeRequest {
  id: number
  from: string | null
  to: string
  reason: string | null
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  required_sides: string[]
  approved_sides: string[]
  approvals: TribeApproval[]
  created_at: string
  completed_at: string | null
}
export interface ValidationFissItem {
  id: number
  member: { user_id: number; name: string; tribe: string | null }
  period: string | null
  period_label: string | null
  reason: string
  request_number: number
  created_at: string
}
export interface ValidationTribeItem {
  id: number
  member: { user_id: number; name: string }
  from: string | null
  to: string
  reason: string | null
  my_sides: string[]
  required_sides: string[]
  approvals: TribeApproval[]
  created_at: string
}
export interface ValidationVertumetreItem { id: number; member: { user_id: number; name: string; tribe: string | null }; period_label: string | null; reason: string; request_number: number; created_at: string }
export interface ValidationDeletionItem { id: number; member: { user_id: number | null; name: string; tribe: string | null }; requested_by: string | null; reason: string; created_at: string }
/** Nouvelle inscription a valider par le pasteur (profil complet). */
export interface MembershipRequest {
  user_id: number
  name: string
  first_name: string | null
  last_name: string | null
  photo_url: string | null
  tribe: string | null
  status: 'pending' | 'rejected' | 'approved'
  details: { label: string; value: string }[]
  requested_at: string | null
  decided_at: string | null
  decided_by?: string | null
  /** Mise en attente par le pasteur (« Inscriptions en attente ») : la personne n'en sait rien. */
  on_hold?: boolean
  held_at?: string | null
  held_by?: string | null
}

export interface ValidationsData {
  fiss: ValidationFissItem[]
  tribes: ValidationTribeItem[]
  vertumetre?: ValidationVertumetreItem[]
  deletions?: ValidationDeletionItem[]
  memberships?: MembershipRequest[]
  memberships_rejected?: MembershipRequest[]
  /** Inscriptions aux services (departements) a valider par leur responsable. */
  services?: ServiceJoinRequest[]
  count: number
}
export interface ServiceJoinRequest {
  id: number
  /** Sa fiche peut s'ouvrir (sinon le nom reste du texte) */
  can_open?: boolean
  department: { id: number; name: string | null }
  member: { user_id: number; name: string | null; tribe: string | null; photo_url: string | null }
  created_at: string | null
}

// ---------------------------------------------------------------- Rapports
export interface ReportOptions { church: boolean; mine: boolean; tribes: { id: number; name: string }[] }
export interface ReportMonth {
  month: string
  label: string
  members: number
  new_members: number
  fiss_filled: number
  fiss_rate: number | null
  spiritual_score: number | null
  social_score: number | null
  vertumetre: number | null
  attendance_sessions: number
  attendance_present: number
  attendance_rate: number | null
  events: number
  participations: number
}
export interface ReportTribe {
  id: number
  name: string
  members: number
  active: number
  inactive: number
  fiss_rate: number | null
  spiritual_score: number | null
  spiritual_score_previous: number | null
  fiss_count: number
  completion_avg: number | null
}
export interface ReportPerson { user_id: number; name: string; tribe: string | null; since?: string | null; date?: string }
export interface ReportData {
  scope: { key: string; label: string }
  generated_at: string
  period: { from: string; to: string; months: number }
  kpis: {
    members: number
    active: number
    inactive: number
    new_members: number
    profile_completion_avg: number | null
    incomplete_profiles: number
    fiss_rate: number | null
    fiss_missing: number
    spiritual_score: number | null
    social_score: number | null
    vertumetre: number | null
    attendance_rate: number | null
    events: number
    participations: number
  }
  monthly: ReportMonth[]
  missing_fiss: ReportPerson[]
  inactive_members: ReportPerson[]
  new_members_list: ReportPerson[]
  tribes: ReportTribe[]
}
export interface ReportMemberRow {
  user_id: number
  name: string
  phone: string | null
  tribe: string | null
  gem: string | null
  status: Activity
  last_seen: string | null
  completion: number
  last_fiss: string | null
  fiss_current: boolean
  fiss_score: number | null
  attendance_3m: number
  vertumetre: number | null
}

// ---------------------------------------------------------------- Journal d'audit
export interface AuditEntry {
  id: number
  action: string
  label: string
  actor: string
  member?: string | null
  member_user_id?: number | null
  subject?: string | null
  period?: string | null
  old: Record<string, unknown> | null
  new: Record<string, unknown> | null
  context: Record<string, unknown> | null
  ip?: string | null
  created_at: string | null
}

// ---------------------------------------------------------------- Rapports mensuels des responsables
export type LeaderReportKind = 'tribe' | 'department'
export type LeaderReportStatus = 'missing' | 'draft' | 'submitted'
/** Reponse : texte, choix, nombre, activites cochees (cle => precision) ou liste de noms. */
export type ReportAnswer = string | number | string[] | Record<string, string> | null
export type ReportAnswers = Record<string, ReportAnswer | undefined>
export interface ReportOption { key: string; label: string; placeholder?: string; exclusive?: boolean }
export interface ReportQuestion {
  key: string
  type: 'text' | 'choice' | 'number' | 'checks' | 'names'
  label: string
  required: boolean
  placeholder?: string
  min?: number
  max?: number
  options?: ReportOption[]
  show_if?: { key: string; in?: string[]; min?: number; max?: number }
}
export interface ReportStep {
  key: string
  title: string
  intro?: string
  context?: 'gems' | 'indicators' | 'souls'
  questions: ReportQuestion[]
}
export interface ReportSoul { user_id: number; name: string; date: string | null; integrated: boolean | null }
export interface LeaderReportContext {
  souls: ReportSoul[]
  gems: { id: number; name: string; leader: string | null; members_count: number }[]
  indicators: { label: string; value: string }[]
}
export interface LeaderReportScope { kind: LeaderReportKind; scope_id: number; scope_name: string }
export interface LeaderReportMine extends LeaderReportScope {
  periods: { period: string; label: string; status: LeaderReportStatus; report_id: number | null; submitted_at: string | null }[]
}
export interface LeaderReportReceived extends LeaderReportScope {
  leaders: string[]
  status: 'missing' | 'submitted'
  report_id: number | null
  submitted_at: string | null
  author: string | null
  souls_count: number | null
}
export interface LeaderReportsData {
  due_period: string
  due_label: string
  mine: LeaderReportMine[]
  can_review: boolean
  period: string
  period_label: string
  periods: { period: string; label: string }[]
  received: LeaderReportReceived[]
}
export interface LeaderReportForm extends LeaderReportScope {
  period: string
  period_label: string
  open: boolean
  closes_on: string
  status: LeaderReportStatus
  report_id: number | null
  answers: ReportAnswers
  steps: ReportStep[]
  context: LeaderReportContext
  /** Dernier enregistrement sur le serveur (ISO), null si jamais enregistre. */
  updated_at?: string | null
}
export interface LeaderReportDetail extends LeaderReportScope {
  id: number
  /** Export PDF permis (auteur, ou lecteur avec le droit d'exporter) ; verifie par le serveur. */
  can_export?: boolean
  period: string
  period_label: string
  status: LeaderReportStatus
  author: string | null
  submitted_at: string | null
  updated_at: string | null
  can_edit: boolean
  answers: ReportAnswers
  steps: ReportStep[]
  souls: ReportSoul[]
}

// ---------------------------------------------------------------- Rapport hebdomadaire des Gardes
export interface GemReportRow { user_id: number; name: string; culte: boolean; rencontre: boolean }
export interface GemWeekReport {
  id: number
  week_start: string
  label: string
  meeting_held: boolean
  attendance: GemReportRow[]
  members_count: number
  culte_count: number
  meeting_count: number
  comment: string | null
  submitted_at: string | null
}
export interface GemReportGem {
  gem_id: number
  name: string
  tribe: string | null
  members: { user_id: number; name: string; photo_url: string | null }[]
  current: GemWeekReport | null
  culte_prefill: number[]
  history: GemWeekReport[]
}
export interface GemReportsData { due_week: string; due_label: string; closes_on: string; gems: GemReportGem[] }

// ---------------------------------------------------------------- Annuaire des responsables
export interface LeaderPerson { user_id: number; name: string; photo_url: string | null; phone: string | null }
export interface LeaderGarde {
  gem_id: number
  gem: string
  tribe: string | null
  members_count: number
  garde: LeaderPerson | null
  week_report: 'submitted' | 'missing' | null
}
export interface LeadersData {
  scope: 'church' | 'tribes'
  tribes: { id: number; name: string }[]
  week_label: string
  assistants: (LeaderPerson & { tribes: string[] })[]
  patriarchs: (LeaderPerson & { tribes: string[] })[]
  tribes_without_patriarch: string[]
  department_leaders: (LeaderPerson & { departments: string[] })[]
  gardes: LeaderGarde[]
}
export type GardeWeek = (GemWeekReport & { status: 'submitted' }) | { week_start: string; label: string; status: 'missing' }
export interface GardePage {
  gem: { id: number; name: string; tribe: string | null }
  garde: (LeaderPerson & { since: string | null }) | null
  indicators: {
    members: number
    active: number
    reports_expected: number
    reports_sent: number
    culte_rate: number | null
    meetings_held: number
    meeting_rate: number | null
    fiss_filled: number | null
    fiss_previous: number | null
    activity_days: number
    followups: number
    evaluations: number
    attendance_sheets: number
    requests: number
    welcomed: number
  }
  members: { user_id: number; name: string; photo_url: string | null; phone: string | null; is_garde: boolean; status: Activity; fiss_current: boolean | null; culte: number; rencontre: number }[]
  reports_count: number
  weeks: GardeWeek[]
  timeline: { kind: string; at: string; label: string }[]
}

// ---------------------------------------------------------------- Mes RM (Résolutions du Mois)
export type ResolutionKey = 'meditation' | 'priere' | 'jeune' | 'sanctification' | 'assiduite' | 'autres'
export type ResolutionOutcome = 'atteinte' | 'en_partie' | 'non'
export interface ResolutionField { label: string; question: string; placeholder: string; fiss: string | null; theme: string | null }
export type MonthlyResolution = Record<ResolutionKey, string | null> & {
  id: number
  period: string
  period_label: string
  renewed: ResolutionKey[]
  outcome: Partial<Record<ResolutionKey, ResolutionOutcome>> | null
  outcome_at: string | null
  count: number
  achieved: number
  updated_at: string | null
}
export interface ResolutionResource {
  id: number; theme: string; title: string; author: string; url: string; youtube_id: string | null; note: string | null; position: number
  status?: 'draft' | 'published'
  kind?: 'youtube' | 'link'
  thumbnail?: string | null
  /** Membre : lecture de la video (pourcentage regarde, regardee en entier, reprise). */
  watch?: { percent: number; completed: boolean; resume_at: number }
}
export interface ResolutionResourceGroup { theme: string; label: string; items: ResolutionResource[] }
export interface ResolutionHint { value: string; level: 'bon' | 'moyen' | 'faible' }
export interface ResolutionsData {
  period: string
  period_label: string
  verse: { text: string; reference: string }
  renew_phrase: string
  fields: Record<ResolutionKey, ResolutionField>
  outcomes: Record<ResolutionOutcome, string>
  current: MonthlyResolution | null
  previous: MonthlyResolution | null
  review_needed: boolean
  hints: { fiss_period_label: string | null; items: Partial<Record<ResolutionKey, ResolutionHint>> }
  resources: ResolutionResourceGroup[]
  history: MonthlyResolution[]
}

// ---------------------------------------------------------------- Mon devoir (DS)
export interface AssignmentMedia { type: 'video' | 'audio'; youtube_id: string | null; audio_url: string | null; link: string | null }
export interface Assignment {
  id: number
  title: string
  instructions: string | null
  speaker: string | null
  media_type: 'video' | 'audio'
  media_url: string | null
  media: AssignmentMedia
  thumbnail: string | null
  published_at: string | null
  response?: {
    summary: string
    summary_doc?: RichDoc | null
    actions: string
    actions_doc?: RichDoc | null
    submitted_at: string | null
    /** « J'aime » et commentaires du pasteur (vus du membre et du pasteur seulement). */
    feedback?: AssignmentFeedbackData
  } | null
  // Suivi de lecture (memes regles que les exercices video) : null = lien externe, non mesurable
  trackable?: boolean
  percent?: number | null
  media_completed?: boolean
  resume_at?: number
  status?: 'todo' | 'in_progress' | 'done'
  done?: boolean
  // Cote responsables
  done_count?: number
  author?: string | null
  has_audio_file?: boolean
  responses_count?: number
  members_count?: number
}
export interface MyAssignmentsData { assignments: Assignment[]; pending: number; prayer_reminder: string }

/** Commentaire du pasteur sur la reponse d'un membre a son devoir. */
export interface AssignmentComment { id: number; author: string; photo_url: string | null; mine: boolean; body: string; body_doc: RichDoc | null; edited: boolean; at: string | null }
/** Retours sur une reponse : « j'aime » (le pasteur qui regarde aime-t-il ?) et commentaires. */
export interface AssignmentFeedbackData {
  /** Le pasteur qui regarde a deja lu cette version de la reponse. */
  read?: boolean
  /** Lue par lui, puis modifiee par le membre. */
  changed_since_read?: boolean
  /** Lue a l'instant (garde l'etiquette « Nouveau » jusqu'a la prochaine ouverture). */
  seenNow?: boolean
  /** Qui a lu la version actuelle (le membre voit « Lu par ... »). */
  seen?: { name: string; photo_url: string | null; is_me: boolean; at: string }[]
  liked?: boolean
  likes: { name: string; photo_url: string | null; is_me: boolean }[]
  comments: AssignmentComment[]
}

// ---------------------------------------------------------------- Mon mois (tableau de bord)
export interface MyMonthData {
  /** Rendez-vous avec le pasteur a venir ou demande en attente. */
  appointment?: { status: 'pending' | 'confirmed'; when: string | null; today: boolean } | null
  period: string
  period_label: string
  days_left: number
  steps: {
    fiss: { done: boolean }
    vertumetre?: { done: boolean }
    /** Absent quand le module est desactive dans les reglages. */
    resolutions?: { done: boolean; review_needed: boolean }
    assignment?: { done: boolean; available: boolean; id: number | null; title: string | null; media_type: 'video' | 'audio' | null }
  }
  done: number
  total: number
}

// ---------------------------------------------------------------- Horaires des cultes
export interface ServiceSlot { id: number; title: string; description: string | null; category: string; location: string | null; day: number; day_label: string; start: string; end: string | null }

// ---------------------------------------------------------------- Vertumètre mensuel
export interface VertumetreOption { value: string; label: string }
export interface VertumetreQuestion {
  key: string
  label: string
  hint?: string
  type: 'single' | 'multi' | 'text'
  options: VertumetreOption[]
  /** Texte qui accompagne un choix (« Autre (précisez) ») ; optional : facultatif. */
  other?: { choice: string | string[]; key: string; label: string; optional?: boolean }
  /** Texte qui suit la question (« Expliquez »). */
  details?: { key: string; label: string }
}
export interface VertumetreSection { key: string; title: string; intro: string | null; questions: VertumetreQuestion[] }
export type VertumetreAnswers = Record<string, string | string[] | null>
export interface VertumetreForm {
  id: number
  period: string
  period_label: string
  answers: VertumetreAnswers
  submitted_at: string | null
  locked: boolean
  edit_count: number
  editable?: boolean
  can_edit_until?: string | null
  requests_left?: number
  pending_request?: { id: number; reason: string; created_at: string } | null
  last_decision?: { status: string; comment: string | null } | null
}
export interface VertumetreData {
  sections: VertumetreSection[]
  periods: { period: string; label: string; filled: boolean }[]
  forms: VertumetreForm[]
  max_requests: number
}

// ---------------------------------------------------------------- Rendez-vous avec le pasteur
export type AppointmentStatus = 'pending' | 'confirmed' | 'done' | 'no_show' | 'cancelled'
export type AppointmentUrgency = 'normal' | 'important' | 'urgent'
export interface AppointmentItem {
  id: number
  host_id: number
  status: AppointmentStatus
  status_label: string
  starts_at: string | null
  ends_at: string | null
  when: string | null
  /** « mercredi 14 octobre » et « 21h50 », a l'heure de l'eglise. */
  day: string | null
  time: string | null
  preference: 'slot' | 'session' | 'first'
  preferred_date: string | null
  preferred_label: string | null
  urgency: AppointmentUrgency
  urgency_label: string
  message: string | null
  has_message: boolean
  cancel_reason: string | null
  created_at: string | null
  member: { user_id: number; name: string; first_name: string | null; last_name: string | null; phone: string | null; tribe: string | null; photo_url: string | null } | null
  host?: string | null
  rank?: number
}
export interface AppointmentSlot {
  start: string
  end: string
  at: string
  state: 'free' | 'taken' | 'booked' | 'blocked' | 'past' | 'done'
  appointment_id?: number
  appointment?: AppointmentItem
  block_id?: number | null
  outside?: boolean
}
export interface AppointmentSession {
  date: string
  label: string
  range: string
  starts_at: string
  blocked: boolean
  block_id: number | null
  block_reason: string | null
  slots: AppointmentSlot[]
  free: number
  booked: number
  queued: number
  over: boolean
}
export interface AppointmentHost { id: number; name: string; photo_url: string | null; accepting: boolean }
export interface MyAppointmentsData {
  hosts: AppointmentHost[]
  host_id: number | null
  accepting: boolean
  slot_minutes: number
  sessions: AppointmentSession[]
  active: AppointmentItem | null
  history: AppointmentItem[]
  urgencies: Record<AppointmentUrgency, string>
}
export interface AppointmentWindowItem { id: number; weekday?: number; date?: string; label?: string; starts_at: string; ends_at: string }
export interface AppointmentBlockItem { id: number; date: string; label: string; starts_at: string | null; ends_at: string | null; reason: string | null }
export interface AdminAppointmentsData {
  hosts: AppointmentHost[]
  host_id: number | null
  is_host: boolean
  can_manage: boolean
  sessions: AppointmentSession[]
  /** Rendez-vous a venir par ordre de priorite (urgence, puis anciennete). */
  priority: AppointmentItem[]
  recent: AppointmentItem[]
  availability: { slot_minutes: number; accepting: boolean; weekly: AppointmentWindowItem[]; extra: AppointmentWindowItem[]; blocks: AppointmentBlockItem[] } | null
  urgencies: Record<AppointmentUrgency, string>
}

/** Fiche de meditation : ligne de l'historique (date d'envoi seulement, le contenu se lit en l'ouvrant). */
export interface MeditationSummary { id: number; submitted_at: string }
export type MeditationField = 'verse' | 'observation' | 'rhema' | 'action' | 'prayer'
export type MeditationSheet = MeditationSummary & Record<MeditationField, string>

// ---------------------------------------------------------------- Mes cultes

/** Avancement d'un membre sur un culte (toutes ses parties). */
export interface CulteWatch { percent: number; completed: boolean; resume: { part: number; at: number } | null }

/** Un culte (sa premiere video et le nombre de parties d'un direct coupe), tel que le membre le voit. */
export interface Culte {
  id: number
  youtube_id: string
  date: string
  started_at: string | null
  theme: string
  preacher: string | null
  title: string
  duration: number | null
  parts: number
  thumb: string | null
  thumb_large: string | null
  live: boolean
  embeddable: boolean
  series: { key: string; size: number; index: number } | null
  watch: CulteWatch
  has_note: boolean
  new: boolean
}

export interface CultesData { cultes: Culte[]; live: Culte | null; notes_count: number }

export interface CultePart {
  id: number
  youtube_id: string
  number: number | null
  duration: number | null
  started_at: string | null
  live: boolean
  embeddable: boolean
  thumb: string | null
  watch: { percent: number; completed: boolean; resume_at: number }
}

export interface CulteNote { doc: import('./rich/doc').RichDoc; text: string; updated_at: string | null }

export interface CulteDetailData {
  culte: Culte & { withdrawn?: boolean }
  parts: CultePart[]
  series: { id: number; date: string; theme: string; thumb: string | null; completed: boolean; current: boolean }[]
  note: CulteNote | null
}

export interface CulteNoteEntry extends CulteNote {
  culte: { id: number; date: string; theme: string; preacher: string | null; thumb: string | null; withdrawn: boolean }
}

/** Compte de gestion : une video de la chaine et ce qu'en fait le tri automatique. */
export interface CulteAdminVideo {
  id: number
  youtube_id: string
  title: string
  theme: string
  preacher: string | null
  date: string
  started_at: string | null
  duration: number | null
  live: boolean
  upcoming: boolean
  was_live: boolean
  available: boolean
  source: 'channel' | 'manual'
  decision: 'added' | 'hidden' | null
  state: 'shown' | 'set_aside' | 'hidden'
  reason: string | null
  part: number | null
  thumb: string | null
}

export interface CulteAdminStatus {
  configured: boolean
  channel: string
  last: { at: string | null; ok: boolean; error: string | null } | null
  sunday: string
  other: string
}

// ---------------------------------------------------------------- Formation

export type FormationSchool = 'eden' | 'academie' | 'porteur_de_vie' | 'autres'

/** Une ecole suivie par un membre (« Autres » : avec son intitule). */
export interface FormationEntry { school: FormationSchool; name: string; label: string | null; since: string | null }

export interface MyFormationsData { schools: { key: FormationSchool; label: string }[]; mine: FormationEntry[] }

export interface FormationMember {
  user_id: number
  name: string
  photo_url: string | null
  tribe: { id: number; name: string } | null
  gem: string | null
  entries: FormationEntry[]
  can_open: boolean
}

export interface AdminFormationsData {
  /** Tribus de la portee (patriarche, AP) ; null pour les pasteurs (toute l'eglise). */
  scope: string[] | null
  in_scope: number
  enrolled: number
  schools: { key: FormationSchool; label: string; count: number }[]
  others: { label: string; count: number }[]
  tribes: { id: number; name: string; members: number }[]
  members: FormationMember[]
}
