<?php

namespace App\Services;

use App\Models\Role;
use App\Models\User;
use App\Support\Audit;
use App\Support\LocalTestMode;
use App\Support\PlatformSettings;
use App\Support\ProfileCompletion;
use App\Support\Recipients;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\URL;

/**
 * Validation des nouveaux comptes par le pasteur.
 *
 * Un nouveau compte remplit son profil, puis attend : il voit un accueil (verset du jour) et peut laisser son
 * adresse courriel. Le pasteur (PR, ou un role avec members.approve) recoit le profil complet par courriel avec
 * « Valider » et « Rejeter » (un appui suffit), et dans Validations. La decision s'applique aussitot au compte et
 * la personne est prevenue (courriel, notification) ; le patriarche de sa tribu recoit une notification et un courriel
 * avec son profil complet. Tant qu'il n'est pas valide, le profil reste « non termine »
 * (is_completed = false) : le compte n'apparait dans aucune liste, statistique, audience ni relance.
 * Le pasteur peut aussi mettre une inscription en attente (voir hold) et la valider ou la rejeter plus tard.
 */
class MembershipService
{
    /** Validite des boutons du courriel (jours). */
    public const MAIL_LINK_DAYS = 30;

    /** @return array<int> PR et roles ayant members.approve. */
    public static function approverIds(): array
    {
        $superAdmin = Role::where('key', User::SUPER_ADMIN)->value('id');
        $byPermission = DB::table('role_user')
            ->join('permission_role', 'permission_role.role_id', '=', 'role_user.role_id')
            ->join('permissions', 'permissions.id', '=', 'permission_role.permission_id')
            ->where('permissions.key', 'members.approve')->pluck('role_user.user_id');

        return DB::table('role_user')->where('role_id', $superAdmin)->pluck('user_id')->merge($byPermission)
            ->map(fn ($id) => (int) $id)->unique()->sort()->values()->all();
    }

    public static function canApprove(User $user): bool
    {
        return $user->hasPermission('members.approve');
    }

    /**
     * Inscriptions envoyees et a valider (liste et pastille de « Validations ») : sans celles que le pasteur a mises
     * en attente, qui ne sont plus que dans « Inscriptions en attente ».
     */
    public static function awaiting(): Builder
    {
        return User::where('approval_status', User::PENDING)->whereNotNull('approval_requested_at')->whereNull('approval_held_at');
    }

    /** Inscriptions mises en attente par le pasteur (toujours « pending » pour la personne). */
    public static function onHold(): Builder
    {
        return User::where('approval_status', User::PENDING)->whereNotNull('approval_requested_at')->whereNotNull('approval_held_at');
    }

    /**
     * Mettre une inscription en attente : elle quitte « Validations » pour « Inscriptions en attente ». Tout se joue
     * chez le pasteur : la personne n'est ni prevenue ni changee (toujours « en attente de validation », memes acces),
     * et la decision se prend plus tard, de la meme facon (application ou boutons du courriel).
     */
    public static function hold(User $by, User $member): void
    {
        abort_unless(self::canApprove($by), 403, 'Seul le pasteur valide les nouvelles inscriptions.');
        abort_if($member->approval_requested_at === null && $member->approval_status === User::PENDING, 409, 'Cette personne n\'a pas encore envoyé son profil.');
        $now = now();
        $claimed = self::awaiting()->where('id', $member->id)
            ->update(['approval_held_at' => $now, 'approval_held_by' => $by->id, 'updated_at' => $now]);
        if ($claimed !== 1) {
            $fresh = $member->fresh();
            abort_if($fresh?->approval_status === User::PENDING && $fresh->approval_held_at !== null, 409, 'Cette inscription est déjà en attente.');
            abort(409, 'Cette demande a déjà été traitée.');
        }
        Audit::log('member.held', $member->profile, $member->id, ['approval_held' => false], ['approval_held' => true], [], $by);
    }

    /** Profil envoye : le pasteur est prevenu (une seule fois par inscription). */
    public static function submitted(User $member): void
    {
        $claimed = User::where('id', $member->id)->where('approval_status', User::PENDING)->whereNull('approval_requested_at')
            ->update(['approval_requested_at' => now()]);
        if ($claimed !== 1) {
            return;
        }
        $member->refresh()->load('profile.tribe', 'profile.departments');
        $name = $member->profile?->full_name ?: $member->phone;
        Audit::log('member.signup_requested', $member->profile, $member->id, [], ['tribe' => $member->profile?->tribe?->name], [], $member);
        Notifier::send(self::approverIds(), 'member', 'Nouvelle inscription : '.$name,
            ($member->profile?->tribe ? 'Tribu '.$member->profile->tribe->name.' · ' : '').'En attente de votre validation.',
            '/admin/validations', ['user_id' => $member->id], 'high');
        self::mailApprovers($member);

        // Essais locaux : validee aussitot (meme traitement que la validation du pasteur).
        if (LocalTestMode::active()) {
            self::approveForLocalTests($member);
        }
    }

    /**
     * Mode d'essai local seulement : validation automatique, par le premier pasteur, avec exactement les
     * memes effets que sa validation (profil termine, responsables prevenus, courriel de bienvenue).
     */
    public static function approveForLocalTests(User $member): void
    {
        if (! LocalTestMode::active()) {
            return;
        }
        $pastor = User::whereIn('id', self::approverIds())->get()->first(fn (User $u) => self::canApprove($u));
        if ($pastor) {
            self::decide($pastor, $member->fresh(), true);
        }
    }

    /** Courriel au(x) pasteur(s) : profil complet, boutons « Valider » et « Rejeter ». */
    public static function mailApprovers(User $member): int
    {
        $queued = 0;
        foreach (User::with('profile')->whereIn('id', self::approverIds())->get() as $pastor) {
            $email = Messenger::emailOf($pastor);
            if (! $email) {
                continue;
            }
            $link = fn (string $decision) => URL::temporarySignedRoute('email.membership', now()->addDays(self::MAIL_LINK_DAYS),
                ['member' => $member->id, 'decision' => $decision, 'pastor' => $pastor->id]);
            $name = $member->profile?->full_name ?: (string) $member->phone;
            $queued += Messenger::queueEmail($email, $pastor->id, 'membership_request', 'Nouveau membre à valider : '.$name,
                'membership-request', [
                    'pastorName' => $pastor->profile?->full_name ?: '',
                    'memberName' => $name,
                    'details' => self::details($member),
                    'photoUrl' => $member->profile?->photo_path ? rtrim((string) config('app.url'), '/').$member->profile->photo_url : null,
                    'initials' => mb_strtoupper(mb_substr((string) $member->profile?->first_name, 0, 1).mb_substr((string) $member->profile?->last_name, 0, 1)),
                    'approveUrl' => $link('approve'),
                    'rejectUrl' => $link('reject'),
                    'days' => self::MAIL_LINK_DAYS,
                ], "membership-request:{$member->id}:{$pastor->id}") ? 1 : 0;
        }

        return $queued;
    }

    /**
     * Decision du pasteur (application ou courriel). Une demande en attente est validee ou rejetee ; un compte
     * rejete peut encore etre valide depuis l'application (erreur corrigee). Jamais deux fois la meme decision.
     */
    public static function decide(User $by, User $member, bool $approve): void
    {
        abort_unless(self::canApprove($by), 403, 'Seul le pasteur valide les nouvelles inscriptions.');
        $from = $approve ? [User::PENDING, User::REJECTED] : [User::PENDING];
        abort_if($member->approval_requested_at === null && $member->approval_status === User::PENDING, 409, 'Cette personne n\'a pas encore envoyé son profil.');
        $now = now();
        // Decision prise (meme depuis « Inscriptions en attente ») : l'inscription n'est plus en attente.
        $claimed = User::where('id', $member->id)->whereIn('approval_status', $from)->update([
            'approval_status' => $approve ? User::APPROVED : User::REJECTED,
            'approval_decided_at' => $now, 'approval_decided_by' => $by->id,
            'approval_held_at' => null, 'approval_held_by' => null, 'updated_at' => $now,
        ]);
        abort_unless($claimed === 1, 409, 'Cette demande a déjà été traitée.');
        $member->refresh()->load('profile.tribe');
        $profile = $member->profile;
        $name = $profile?->full_name ?: $member->phone;

        if ($approve) {
            // Profil « termine » : le membre apparait chez ses responsables et recoit ce qui lui est adresse.
            $profile?->forceFill(['is_completed' => true])->save();
            if ($profile) {
                ProfileCompletion::refresh($profile->fresh());
            }
            Audit::log('member.approved', $profile, $member->id, ['approval_status' => 'pending'], ['approval_status' => 'approved'], [], $by);
            // Le patriarche de sa tribu est toujours prevenu (notification et courriel avec le profil complet),
            // en plus des responsables qui suivent deja ce membre.
            $patriarchs = array_values(array_diff(self::patriarchIds($member), [$by->id]));
            Notifier::send(array_diff(array_unique(array_merge(Recipients::watchersOf($member), $patriarchs)), [$by->id]), 'member', 'Nouveau membre : '.$name,
                ($profile?->tribe ? 'Tribu '.$profile->tribe->name.' · ' : '').'Pensez à lui souhaiter la bienvenue.',
                '/admin/membres/'.$member->id, ['user_id' => $member->id]);
            Notifier::send([$member->id], 'system', 'Votre compte est validé',
                'Bienvenue sur My vasesdhonneur ! Votre espace est ouvert.', '/tableau-de-bord', [], 'high');
            // Video du guide de l'application : dans le courriel de bienvenue (lien de la video), et ici une
            // notification qui ouvre le Guide (la meme presentation, dans l'application).
            if (PlatformSettings::module('guide')) {
                Notifier::send([$member->id], 'system', 'Le guide de l’application en vidéo',
                    'Regardez la présentation de l’application pour bien commencer.', '/guide');
            }
            self::mailPatriarchs($member, $by, $patriarchs);
        } else {
            Audit::log('member.rejected', $profile, $member->id, ['approval_status' => 'pending'], ['approval_status' => 'rejected'], [], $by);
        }
        // Les autres pasteurs ne voient plus la demande ; la personne recoit un courriel du resultat.
        self::mailDecision($member, $approve);
    }

    /** @return array<int> Patriarche(s) de la tribu du membre (titulaires du role sur cette tribu). */
    public static function patriarchIds(User $member): array
    {
        $tribeId = $member->profile?->tribe_id;

        return $tribeId ? Recipients::tribeRoleHolders((int) $tribeId, ['patriarche']) : [];
    }

    /**
     * Courriel au(x) patriarche(s) de la tribu une fois le compte valide : le nouveau membre et son profil complet,
     * avec un lien vers sa fiche. Une seule fois par membre et par patriarche ; preferences de courriel respectees.
     *
     * @param  array<int>  $patriarchIds
     */
    public static function mailPatriarchs(User $member, User $by, array $patriarchIds): int
    {
        if (! $patriarchIds) {
            return 0;
        }
        $member->loadMissing('profile.tribe');
        $profile = $member->profile;
        $name = $profile?->full_name ?: (string) $member->phone;
        $details = self::details($member);
        $queued = 0;
        foreach (User::with('profile')->whereIn('id', $patriarchIds)->get() as $patriarch) {
            $email = Messenger::emailOf($patriarch);
            if (! $email || ! Messenger::wants($patriarch, 'email', 'followup')) {
                continue;
            }
            $queued += Messenger::queueEmail($email, $patriarch->id, 'membership_patriarch', 'Nouveau membre dans votre tribu : '.$name,
                'membership-patriarch', [
                    'patriarchName' => $patriarch->profile?->full_name ?: '',
                    'memberName' => $name,
                    'tribe' => $profile?->tribe?->name,
                    'validatedBy' => $by->profile?->full_name,
                    'validatedOn' => $member->approval_decided_at ? self::when($member->approval_decided_at) : null,
                    'details' => $details,
                    'photoUrl' => $profile?->photo_path ? rtrim((string) config('app.url'), '/').$profile->photo_url : null,
                    'initials' => mb_strtoupper(mb_substr((string) $profile?->first_name, 0, 1).mb_substr((string) $profile?->last_name, 0, 1)),
                    'url' => rtrim((string) config('app.url'), '/').'/admin/membres/'.$member->id,
                ], "membership-patriarch:{$member->id}:{$patriarch->id}") ? 1 : 0;
        }

        return $queued;
    }

    private static function mailDecision(User $member, bool $approve): void
    {
        $email = Messenger::emailOf($member);
        if (! $email) {
            return;
        }
        $url = rtrim((string) config('app.url'), '/').($approve ? '/tableau-de-bord' : '/');
        Messenger::queueEmail($email, $member->id, $approve ? 'membership_approved' : 'membership_rejected',
            $approve ? 'Votre compte My vasesdhonneur est validé' : 'Votre demande d\'inscription à My vasesdhonneur',
            $approve ? 'membership-approved' : 'membership-rejected',
            ['firstName' => $member->profile?->first_name ?: '', 'url' => $url]
                + ($approve && config('platform.guide_video_url') ? ['videoUrl' => (string) config('platform.guide_video_url')] : []),
            "membership-decision:{$member->id}:".($approve ? 'approved' : 'rejected').':'.$member->approval_decided_at?->timestamp);
    }

    /**
     * Profil complet, tel que montre au pasteur (courriel et application).
     *
     * @return list<array{label: string, value: string}>
     */
    public static function details(User $member): array
    {
        $p = $member->profile;
        $p?->loadMissing('tribe', 'departments', 'gem');
        $months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
        $date = fn (?int $d, ?int $m) => $d && $m ? $d.($d === 1 ? 'er' : '').' '.$months[$m - 1] : null;
        $rows = [
            'Civilité' => ['dr' => 'Dr', 'reverend' => 'Révérend', 'pasteur' => 'Pasteur', 'm' => 'M.', 'mme' => 'Mme', 'mlle' => 'Mlle'][$p?->civility] ?? null,
            'Prénoms' => $p?->first_name,
            'Nom' => $p?->last_name,
            'Genre' => ['homme' => 'Homme', 'femme' => 'Femme'][$p?->gender] ?? null,
            'Anniversaire' => $date($p?->birth_day, $p?->birth_month),
            'Téléphone' => $member->phone,
            'Courriel' => Messenger::emailOf($member),
            'Tribu' => $p?->tribe?->name,
            'GEM' => $p?->gem?->name,
            'Départements' => $p && $p->departments->isNotEmpty() ? $p->departments->pluck('name')->implode(', ') : null,
            'État civil' => ['celibataire' => 'Célibataire', 'marie' => 'Marié(e)', 'veuf' => 'Veuf / veuve', 'divorce' => 'Divorcé(e)',
                'fiance' => 'Fiancé(e)', 'concubinage' => 'En concubinage'][$p?->marital_status] ?? null,
            'Conjoint(e)' => $p?->spouse_name,
            'Mariage' => $date($p?->wedding_day, $p?->wedding_month),
            'Enfants' => $p?->has_children === null ? null : ($p->has_children ? 'Oui'.($p->children_count ? ' ('.$p->children_count.')' : '') : 'Non'),
            'Verset de l\'année' => $p?->year_verse,
            'Taille de t-shirt' => $p?->tshirt_size,
            'Facebook' => $p?->facebook,
            'Matricule' => $p?->matricule,
            'Demande envoyée' => $member->approval_requested_at ? self::when($member->approval_requested_at) : null,
        ];

        return collect($rows)->filter(fn ($v) => filled($v))->map(fn ($v, $k) => ['label' => $k, 'value' => (string) $v])->values()->all();
    }

    /** « jeudi 9 octobre à 14h05 » */
    public static function when(Carbon $at): string
    {
        return $at->copy()->locale('fr')->isoFormat('dddd D MMMM [à] H[h]mm');
    }

    /** Demande telle que listee dans Validations. */
    public static function present(User $member): array
    {
        $p = $member->profile;

        return [
            'user_id' => $member->id,
            'name' => $p?->full_name ?: $member->phone,
            'first_name' => $p?->first_name,
            'last_name' => $p?->last_name,
            'photo_url' => $p?->photo_url,
            'tribe' => $p?->tribe?->name,
            'status' => $member->approval_status,
            'details' => self::details($member),
            'requested_at' => $member->approval_requested_at?->toIso8601String(),
            'decided_at' => $member->approval_decided_at?->toIso8601String(),
            // Mise en attente par le pasteur (vue des pasteurs seulement) : la personne n'en sait rien.
            'on_hold' => $member->approval_status === User::PENDING && $member->approval_held_at !== null,
            'held_at' => $member->approval_held_at?->toIso8601String(),
        ];
    }
}
