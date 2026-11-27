<?php

namespace Tests\Feature;

use App\Mail\NotificationMail;
use App\Models\OutboundMessage;
use App\Models\Profile;
use App\Models\Role;
use App\Models\Tribe;
use App\Models\User;
use App\Models\UserNotification;
use App\Support\Audience;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\URL;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Nouveau compte valide par le pasteur : ecran d'attente (seul l'essentiel repond), profil complet envoye au
 * pasteur par courriel avec « Valider / Rejeter » (un appui suffit), decision appliquee aussitot au compte,
 * la personne prevenue par courriel. Tant qu'il n'est pas valide, le compte n'apparait nulle part.
 */
class MembershipApprovalTest extends TestCase
{
    use RefreshDatabase;

    private Tribe $juda;

    private User $pr;

    private User $patriarch;

    private const PHONE = '+14185593001';

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-10-12 10:00:00'));
        Http::preventStrayRequests();
        $this->withoutDefer();
        $this->seed(RolesAndPermissionsSeeder::class);
        config(['app.url' => 'https://espace.vasesdhonneurchicoutimi.org', 'mail.test_to' => null,
            'services.sms.driver' => 'log', 'app.expose_otp' => true]);

        $this->juda = Tribe::create(['name' => 'Juda', 'slug' => 'juda']);
        $this->pr = $this->member('+14185593010', 'Abraham', 'Andebi', 'pasteur@exemple.test');
        $this->pr->roles()->attach(Role::where('key', 'super_admin')->value('id'));
        $this->patriarch = $this->member('+14185593011', 'Paul', 'Patriarche', null);
        $this->patriarch->roles()->attach(Role::where('key', 'patriarche')->value('id'), ['scope_kind' => 'tribe', 'scope_id' => $this->juda->id]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function member(string $phone, string $first, string $last, ?string $email): User
    {
        $user = User::create(['phone' => $phone, 'last_login_at' => now(), 'activity_status' => 'active']);
        Profile::create(['user_id' => $user->id, 'first_name' => $first, 'last_name' => $last, 'gender' => 'homme', 'email' => $email,
            'is_completed' => true, 'tribe_id' => $this->juda->id, 'matricule' => 'VHC'.substr($phone, -4)]);
        $user->roles()->attach(Role::where('key', 'fidele')->value('id'));

        return $user;
    }

    /** Inscription complete d'un nouveau compte (code par SMS, puis profil). */
    private function signUp(?string $email = null): User
    {
        // Code affiche a l'ecran : seulement sur une adresse locale (jamais sur le vrai domaine, voir LocalTestMode).
        config(['app.url' => 'http://localhost']);
        $code = $this->postJson('/api/auth/request-otp', ['phone' => self::PHONE])->assertOk()->json('dev_code');
        config(['app.url' => 'https://espace.vasesdhonneurchicoutimi.org']);
        $login = $this->postJson('/api/auth/verify-otp', ['phone' => self::PHONE, 'code' => $code])->assertOk()
            ->assertJsonPath('is_new_account', true)->assertJsonPath('membership.status', 'pending')
            ->assertJsonPath('membership.submitted', false)->assertJsonPath('profile_completed', false);
        $user = User::where('phone', self::PHONE)->sole();
        Sanctum::actingAs($user);
        if ($email) {
            $this->putJson('/api/me/email', ['email' => $email])->assertOk();
        }
        $this->postJson('/api/profile', ['first_name' => 'Degaulle', 'last_name' => 'Kaswende', 'gender' => 'homme', 'tribe_id' => $this->juda->id,
            'birth_day' => 15, 'birth_month' => 5])->assertOk()
            ->assertJsonPath('message', 'Inscription envoyée au pasteur.')->assertJsonPath('membership.submitted', true);
        $this->assertNotEmpty($login->json('token'));

        return $user->fresh();
    }

    public function test_a_new_account_waits_for_the_pastor_and_reaches_only_the_waiting_screen(): void
    {
        $user = $this->signUp('degaulle@exemple.test');
        $this->assertSame(User::PENDING, $user->approval_status);
        $this->assertFalse((bool) $user->profile->is_completed);

        // Ecran d'attente : compte, verset du jour, adresse courriel. Tout le reste est refuse.
        Sanctum::actingAs($user);
        $this->getJson('/api/me')->assertOk()->assertJsonPath('membership.status', 'pending')->assertJsonPath('membership.submitted', true);
        $this->getJson('/api/dashboard/verse')->assertOk();
        $this->putJson('/api/me/email', ['email' => 'degaulle@exemple.test'])->assertOk();
        foreach (['/api/me/home', '/api/me/fiss', '/api/me/appointments', '/api/admin/members', '/api/me/notifications', '/api/calendar'] as $url) {
            $this->getJson($url)->assertForbidden()->assertJsonPath('membership', 'pending');
        }
        $this->postJson('/api/me/requests', ['subject' => 'x', 'message' => 'y'])->assertForbidden();

        // Le pasteur est prevenu (application + courriel) ; une seule fois, meme si le profil est renvoye.
        $this->assertSame(1, UserNotification::where('user_id', $this->pr->id)->where('title', 'Nouvelle inscription : Degaulle Kaswende')->count());
        $this->postJson('/api/profile', ['first_name' => 'Degaulle', 'last_name' => 'Kaswende', 'gender' => 'homme'])->assertOk();
        $mail = OutboundMessage::where('kind', 'membership_request')->sole();
        $this->assertSame('pasteur@exemple.test', $mail->recipient);
        $this->assertSame('Nouveau membre à valider : Degaulle Kaswende', $mail->subject);
        $html = (new NotificationMail($mail->subject, $mail->view, $mail->payload))->render();
        $this->assertStringContainsString('Un nouveau Membre souhaite rejoindre la plateforme “My vasesdhonneur”', $html);
        $this->assertStringContainsString('Cher Pasteur Abraham Andebi, un nouveau Membre, <strong>Degaulle Kaswende</strong>, a soumis une demande pour rejoindre “My vasesdhonneur”.', $html);
        foreach (['Prénoms', 'Degaulle', 'Kaswende', 'Juda', '15 mai', self::PHONE, 'degaulle@exemple.test', 'Valider', 'Rejeter'] as $text) {
            $this->assertStringContainsString($text, $html);
        }

        // Invisible ailleurs tant qu'il n'est pas valide : listes, audiences, responsables.
        Sanctum::actingAs($this->pr->fresh());
        $this->assertNotContains($user->id, array_column($this->getJson('/api/admin/members')->assertOk()->json('members'), 'user_id'));
        $this->getJson("/api/admin/members/{$user->id}")->assertNotFound();
        $this->assertNotContains($user->id, Audience::userIds([['type' => 'church', 'id' => null]]));
        $this->assertSame(0, UserNotification::where('user_id', $this->patriarch->id)->where('title', 'like', 'Nouveau membre%')->count());
        $this->getJson('/api/admin/validations')->assertOk()->assertJsonPath('memberships.0.name', 'Degaulle Kaswende')->assertJsonPath('count', 1);
    }

    public function test_the_pastor_validates_from_the_email_in_one_tap_and_the_person_is_told(): void
    {
        $user = $this->signUp('degaulle@exemple.test');
        $mail = OutboundMessage::where('kind', 'membership_request')->sole();
        $app = 'https://espace.vasesdhonneurchicoutimi.org/admin/validations?inscription='.$user->id;
        auth()->forgetGuards();

        // Un antivirus qui « ouvre » le lien ne decide rien ; un vrai appui valide aussitot.
        // Jamais de decision a l'ouverture du lien (antivirus de messagerie) : une page avec un bouton, sans envoi automatique.
        $this->get($mail->payload['approveUrl'])->assertOk()->assertSee('Valider l&#039;inscription', false)->assertDontSee('f.submit()', false);
        $this->assertSame(User::PENDING, $user->fresh()->approval_status);
        $this->get($mail->payload['approveUrl'], ['Sec-Fetch-User' => '?1'])->assertOk()->assertSee('Valider l&#039;inscription', false);
        $this->assertSame(User::PENDING, $user->fresh()->approval_status, 'rien n\'est decide sans le bouton');
        $this->post($mail->payload['approveUrl'])->assertStatus(303)->assertRedirect($app.'&resultat=validee');
        $user->refresh();
        $this->assertSame(User::APPROVED, $user->approval_status);
        $this->assertTrue((bool) $user->profile->is_completed);
        $this->assertSame($this->pr->id, (int) $user->approval_decided_by);

        // Rien n'est refait (second appui, autre bouton).
        $this->post($mail->payload['approveUrl'])->assertRedirect($app.'&resultat=deja');
        $this->post($mail->payload['rejectUrl'])->assertRedirect($app.'&resultat=deja');

        // La personne est prevenue (courriel + notification) ; ses responsables peuvent l'accueillir.
        $welcome = OutboundMessage::where('kind', 'membership_approved')->sole();
        $this->assertSame('degaulle@exemple.test', $welcome->recipient);
        $html = (new NotificationMail($welcome->subject, $welcome->view, $welcome->payload))->render();
        $this->assertStringContainsString('Le pasteur a validé votre compte', $html);
        // La video du guide de l'application part avec le courriel de bienvenue ; la notification ouvre le Guide.
        $this->assertStringContainsString('https://youtu.be/vYO2_5nEEx8', $html);
        $this->assertStringContainsString('Regarder la vidéo', $html);
        $this->assertSame(1, UserNotification::where('user_id', $user->id)->where('title', 'Votre compte est validé')->count());
        $this->assertSame('/guide', UserNotification::where('user_id', $user->id)->where('title', 'Le guide de l’application en vidéo')->sole()->url);
        $this->assertSame(1, UserNotification::where('user_id', $this->patriarch->id)->where('title', 'Nouveau membre : Degaulle Kaswende')->count());

        // Acces complet, et l'application confirme la decision au pasteur.
        Sanctum::actingAs($user->fresh());
        $this->getJson('/api/me/notifications')->assertOk();
        $this->getJson('/api/me')->assertJsonPath('profile_completed', true)->assertJsonPath('membership.status', 'approved');
        Sanctum::actingAs($this->pr->fresh());
        $this->getJson("/api/admin/membership-requests/{$user->id}")->assertOk()
            ->assertJsonPath('status', 'approved')->assertJsonPath('decided_by', 'Abraham Andebi')->assertJsonPath('name', 'Degaulle Kaswende');
        $this->assertContains($user->id, array_column($this->getJson('/api/admin/members')->json('members'), 'user_id'));
    }

    public function test_the_patriarch_of_the_tribe_receives_the_notification_and_the_full_profile_by_email(): void
    {
        $this->patriarch->profile->update(['email' => 'patriarche@exemple.test']);
        // Ni le patriarche d'une autre tribu ni l'AP de la tribu ne recoivent ce courriel.
        $levi = Tribe::create(['name' => 'Lévi', 'slug' => 'levi']);
        $other = $this->member('+14185593012', 'Pierre', 'Autre', 'autre@exemple.test');
        $other->roles()->attach(Role::where('key', 'patriarche')->value('id'), ['scope_kind' => 'tribe', 'scope_id' => $levi->id]);
        $ap = $this->member('+14185593013', 'Aaron', 'Assistant', 'ap@exemple.test');
        $ap->roles()->attach(Role::where('key', 'assistant_pasteur')->value('id'), ['scope_kind' => 'tribe', 'scope_id' => $this->juda->id]);

        $user = $this->signUp('degaulle@exemple.test');
        $this->assertSame(0, OutboundMessage::where('kind', 'membership_patriarch')->count());
        Sanctum::actingAs($this->pr->fresh());
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertOk();

        $this->assertSame(1, UserNotification::where('user_id', $this->patriarch->id)->where('title', 'Nouveau membre : Degaulle Kaswende')->count());
        $mail = OutboundMessage::where('kind', 'membership_patriarch')->sole();
        $this->assertSame('patriarche@exemple.test', $mail->recipient);
        $this->assertSame($this->patriarch->id, (int) $mail->user_id);
        $this->assertSame('Nouveau membre dans votre tribu : Degaulle Kaswende', $mail->subject);
        $html = (new NotificationMail($mail->subject, $mail->view, $mail->payload))->render();
        $this->assertStringContainsString('Un nouveau membre a rejoint votre tribu', $html);
        $this->assertStringContainsString("Bonjour Paul Patriarche, le compte de <strong>Degaulle Kaswende</strong> vient d'être validé par Abraham Andebi le lundi 12 octobre à 10h00.", $html);
        foreach (['Prénoms', 'Degaulle', 'Kaswende', 'Homme', '15 mai', self::PHONE, 'degaulle@exemple.test', 'Juda', 'Matricule', 'Voir sa fiche',
            'https://espace.vasesdhonneurchicoutimi.org/admin/membres/'.$user->id, 'Pensez à lui souhaiter la bienvenue.'] as $text) {
            $this->assertStringContainsString($text, $html);
        }

        // Une seule fois : un second envoi de la decision ne renvoie rien.
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertStatus(409);
        $this->assertSame(1, OutboundMessage::where('kind', 'membership_patriarch')->count());
    }

    public function test_the_patriarch_is_told_even_without_follow_up_rights_and_his_email_preferences_are_respected(): void
    {
        // Patriarche sans email accepte (canal courriel coupe dans ses preferences) : notification seulement.
        $this->patriarch->profile->update(['email' => 'patriarche@exemple.test']);
        $this->patriarch->forceFill(['notification_prefs' => ['channel_email' => false]])->save();
        // Meme si son role ne lui donnait plus le suivi des membres (reglage de l'ecran Roles), il est prevenu de l'arrivee.
        DB::table('permission_role')->where('role_id', Role::where('key', 'patriarche')->value('id'))
            ->whereIn('permission_id', DB::table('permissions')->whereIn('key', ['members.view_scope', 'members.view_all'])->pluck('id'))->delete();

        $user = $this->signUp('degaulle@exemple.test');
        Sanctum::actingAs($this->pr->fresh());
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertOk();

        $this->assertSame(1, UserNotification::where('user_id', $this->patriarch->id)->where('title', 'Nouveau membre : Degaulle Kaswende')->count());
        $this->assertSame(0, OutboundMessage::where('kind', 'membership_patriarch')->count());
    }

    public function test_a_rejection_closes_access_and_can_still_be_corrected_in_the_app(): void
    {
        $user = $this->signUp('degaulle@exemple.test');
        $reject = OutboundMessage::where('kind', 'membership_request')->sole()->payload['rejectUrl'];
        auth()->forgetGuards();
        // Messagerie sans en-tete de clic : la page envoie la decision elle-meme.
        $this->get($reject)->assertOk()->assertSee('Refuser l&#039;inscription', false);
        $this->post($reject)->assertStatus(303)->assertRedirect('https://espace.vasesdhonneurchicoutimi.org/admin/validations?inscription='.$user->id.'&resultat=refusee');
        $this->assertSame(User::REJECTED, $user->fresh()->approval_status);
        $this->assertSame('Votre demande d\'inscription à My vasesdhonneur', OutboundMessage::where('kind', 'membership_rejected')->sole()->subject);

        // Compte rejete : il voit la reponse, rien d'autre (pas meme son profil).
        Sanctum::actingAs($user->fresh());
        $this->getJson('/api/me')->assertOk()->assertJsonPath('membership.status', 'rejected');
        $this->getJson('/api/profile')->assertForbidden()->assertJsonPath('membership', 'rejected');
        $this->postJson('/api/profile', ['first_name' => 'X', 'last_name' => 'Y', 'gender' => 'homme'])->assertForbidden();

        // Erreur corrigee par le pasteur dans l'application.
        Sanctum::actingAs($this->pr->fresh());
        $this->getJson('/api/admin/validations')->assertJsonPath('memberships_rejected.0.user_id', $user->id)->assertJsonPath('count', 0);
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'rejected'])->assertStatus(409);
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertOk();
        Sanctum::actingAs($user->fresh());
        $this->getJson('/api/me/notifications')->assertOk();
    }

    public function test_only_the_pastor_decides_and_tampered_or_expired_links_do_nothing(): void
    {
        $user = $this->signUp();
        // Sans adresse courriel : pas de courriel de resultat, mais la notification dans l'application.
        $approve = OutboundMessage::where('kind', 'membership_request')->sole()->payload['approveUrl'];
        $app = 'https://espace.vasesdhonneurchicoutimi.org/admin/validations?inscription='.$user->id;

        // Ni un responsable, ni la personne elle-meme.
        Sanctum::actingAs($this->patriarch->fresh());
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertForbidden();
        $this->getJson("/api/admin/membership-requests/{$user->id}")->assertForbidden();
        $this->getJson('/api/admin/validations')->assertJsonPath('memberships', []);
        Sanctum::actingAs($user->fresh());
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertForbidden();

        auth()->forgetGuards();
        $this->get(str_replace('/approve/', '/reject/', $approve), ['Sec-Fetch-User' => '?1'])->assertRedirect($app.'&resultat=expire');
        $foreign = URL::temporarySignedRoute('email.membership', now()->addDay(), ['member' => $user->id, 'decision' => 'approve', 'pastor' => $this->patriarch->id]);
        $this->get($foreign, ['Sec-Fetch-User' => '?1'])->assertRedirect($app.'&resultat=refuse');
        Carbon::setTestNow(now()->addDays(31));
        $this->post($approve)->assertRedirect($app.'&resultat=expire');
        $this->assertSame(User::PENDING, $user->fresh()->approval_status);

        // Le pasteur valide dans l'application : la personne est prevenue dans l'application.
        Sanctum::actingAs($this->pr->fresh());
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertOk();
        $this->assertSame(0, OutboundMessage::whereIn('kind', ['membership_approved', 'membership_rejected'])->count());
        $this->assertSame(1, UserNotification::where('user_id', $user->id)->where('title', 'Votre compte est validé')->count());
    }

    public function test_a_late_validation_counts_as_the_arrival_no_absence_mail_no_overdue_welcome(): void
    {
        $user = $this->signUp('degaulle@exemple.test');
        // Le pasteur valide 12 jours plus tard ; la personne n'a pas rouvert l'application entre-temps.
        Carbon::setTestNow(Carbon::parse('2026-10-24 10:05:00'));
        Sanctum::actingAs($this->pr->fresh());
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertOk();

        // Le patriarche la voit parmi les nouveaux a accueillir, arrivee aujourd'hui.
        Sanctum::actingAs($this->patriarch->fresh());
        $row = collect($this->getJson('/api/admin/new-members')->assertOk()->json('members'))->firstWhere('user_id', $user->id);
        $this->assertNotNull($row);
        $this->assertSame(0, $row['days_ago']);

        // Pas de relance « a accueillir » ni de courriel d'absence des le lendemain.
        Carbon::setTestNow(Carbon::parse('2026-10-25 10:05:00'));
        $this->artisan('app:tick', ['--only' => 'followups'])->assertSuccessful();
        $this->artisan('app:tick', ['--only' => 'absences'])->assertSuccessful();
        $this->assertSame(0, UserNotification::where('user_id', $this->patriarch->id)->where('title', 'À accueillir : Degaulle Kaswende')->count());
        $this->assertSame(0, OutboundMessage::where('kind', 'absence')->where('recipient', 'degaulle@exemple.test')->count());

        // Trois jours apres la validation, toujours pas accueillie : le patriarche est relance.
        Carbon::setTestNow(Carbon::parse('2026-10-27 10:05:00'));
        $this->artisan('app:tick', ['--only' => 'followups'])->assertSuccessful();
        $this->assertSame(1, UserNotification::where('user_id', $this->patriarch->id)->where('title', 'À accueillir : Degaulle Kaswende')->count());
    }

    public function test_existing_members_and_predefined_accounts_are_never_put_on_hold(): void
    {
        $marie = $this->member('+14185593020', 'Marie', 'Test', null);
        Sanctum::actingAs($marie);
        $this->getJson('/api/me/notifications')->assertOk();
        $this->getJson('/api/me')->assertJsonPath('membership.status', 'approved');

        // Compte predefini du Pasteur Resident : jamais en attente.
        config(['app.url' => 'http://localhost']); // code a l'ecran : adresse locale seulement
        $code = $this->postJson('/api/auth/request-otp', ['phone' => '+14185500785'])->assertOk()->json('dev_code');
        $this->postJson('/api/auth/verify-otp', ['phone' => '+14185500785', 'code' => $code])->assertOk()->assertJsonPath('membership.status', 'approved');
    }

    public function test_the_pastor_puts_a_signup_on_hold_it_leaves_validations_and_the_person_knows_nothing(): void
    {
        $user = $this->signUp('degaulle@exemple.test');
        $mailsBefore = OutboundMessage::where('recipient', 'degaulle@exemple.test')->count();
        Sanctum::actingAs($this->pr->fresh());
        $this->getJson('/api/admin/validations/count')->assertOk()->assertJsonPath('by.memberships', 1)->assertJsonPath('count', 1);
        $pulse = $this->getJson('/api/me/pulse')->assertOk()->json('versions.validations');

        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'on_hold'])->assertOk()
            ->assertJsonPath('message', 'Inscription mise en attente : retrouvez-la dans « Inscriptions en attente ».');

        // Elle quitte Validations (liste, pastille, bandeau de l'accueil) et va dans « Inscriptions en attente ».
        $this->getJson('/api/admin/validations')->assertOk()->assertJsonPath('memberships', [])->assertJsonPath('count', 0);
        $this->getJson('/api/admin/validations/count')->assertOk()->assertJsonPath('by.memberships', 0)->assertJsonPath('count', 0);
        $held = $this->getJson('/api/admin/memberships/on-hold')->assertOk()
            ->assertJsonCount(1, 'memberships')->assertJsonPath('memberships.0.user_id', $user->id)
            ->assertJsonPath('memberships.0.name', 'Degaulle Kaswende')->assertJsonPath('memberships.0.status', 'pending')
            ->assertJsonPath('memberships.0.on_hold', true)->assertJsonPath('memberships.0.held_by', 'Abraham Andebi')
            ->assertJsonPath('memberships.0.held_at', now()->toIso8601String());
        $this->assertContains('Demande envoyée', array_column($held->json('memberships.0.details'), 'label'));
        // Les ecrans des autres pasteurs suivent (pouls « validations »).
        $this->assertNotSame($pulse, $this->getJson('/api/me/pulse')->json('versions.validations'));
        // Deja en attente : rien n'est refait.
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'on_hold'])->assertStatus(409)
            ->assertJsonPath('message', 'Cette inscription est déjà en attente.');
        $this->assertSame(1, DB::table('audit_logs')->where('action', 'member.held')->where('user_id', $this->pr->id)->count());

        // Pour la personne, rien ne change : meme ecran d'attente, memes acces, aucun message, aucune trace.
        $user->refresh();
        $this->assertSame(User::PENDING, $user->approval_status);
        $this->assertFalse((bool) $user->profile->is_completed);
        Sanctum::actingAs($user);
        $me = $this->getJson('/api/me')->assertOk()->assertJsonPath('membership', ['status' => 'pending', 'submitted' => true]);
        foreach (['held', 'on_hold', 'attente'] as $word) {
            $this->assertStringNotContainsString($word, $me->getContent());
        }
        $this->assertArrayNotHasKey('approval_held_at', $user->toArray());
        foreach (['/api/me/home', '/api/me/fiss', '/api/me/notifications', '/api/calendar'] as $url) {
            $this->getJson($url)->assertForbidden()->assertJsonPath('membership', 'pending');
        }
        $this->getJson('/api/dashboard/verse')->assertOk();
        $this->assertSame(0, UserNotification::where('user_id', $user->id)->count());
        $this->assertSame($mailsBefore, OutboundMessage::where('recipient', 'degaulle@exemple.test')->count());

        // Plus tard, le pasteur la valide depuis « Inscriptions en attente » : memes effets qu'une validation.
        Carbon::setTestNow(now()->addDays(5));
        Sanctum::actingAs($this->pr->fresh());
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertOk()
            ->assertJsonPath('message', 'Compte validé : la personne est prévenue.');
        $user->refresh();
        $this->assertSame(User::APPROVED, $user->approval_status);
        $this->assertNull($user->approval_held_at);
        $this->assertTrue((bool) $user->profile->is_completed);
        $this->getJson('/api/admin/memberships/on-hold')->assertOk()->assertJsonPath('memberships', []);
        $this->assertSame(1, OutboundMessage::where('kind', 'membership_approved')->where('recipient', 'degaulle@exemple.test')->count());
        $this->assertSame(1, UserNotification::where('user_id', $user->id)->where('title', 'Votre compte est validé')->count());
        $this->assertSame(1, UserNotification::where('user_id', $this->patriarch->id)->where('title', 'Nouveau membre : Degaulle Kaswende')->count());
        $this->assertContains($user->id, array_column($this->getJson('/api/admin/members')->json('members'), 'user_id'));
        Sanctum::actingAs($user->fresh());
        $this->getJson('/api/me/notifications')->assertOk();
    }

    public function test_a_signup_on_hold_can_be_rejected_later_or_decided_with_the_email_buttons(): void
    {
        $user = $this->signUp('degaulle@exemple.test');
        $mail = OutboundMessage::where('kind', 'membership_request')->sole();
        Sanctum::actingAs($this->pr->fresh());
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'on_hold'])->assertOk();

        // Rejet depuis « Inscriptions en attente » : la personne recoit la reponse habituelle, l'erreur reste corrigeable.
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'rejected'])->assertOk();
        $this->assertSame(User::REJECTED, $user->fresh()->approval_status);
        $this->assertNull($user->fresh()->approval_held_at);
        $this->assertSame(1, OutboundMessage::where('kind', 'membership_rejected')->count());
        $this->getJson('/api/admin/memberships/on-hold')->assertJsonPath('memberships', []);
        $this->getJson('/api/admin/validations')->assertJsonPath('memberships_rejected.0.user_id', $user->id)
            ->assertJsonPath('memberships_rejected.0.on_hold', false);
        // Une demande traitee ne se met plus en attente.
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'on_hold'])->assertStatus(409)
            ->assertJsonPath('message', 'Cette demande a déjà été traitée.');
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'approved'])->assertOk();
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'on_hold'])->assertStatus(409);
        $this->postJson("/api/admin/validations/memberships/{$this->patriarch->id}", ['decision' => 'on_hold'])->assertStatus(409);
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'paused'])->assertUnprocessable();

        // Les boutons du courriel restent valables pour une inscription en attente.
        $user->refresh()->forceFill(['approval_status' => User::PENDING, 'approval_decided_at' => null, 'approval_decided_by' => null])->save();
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'on_hold'])->assertOk();
        auth()->forgetGuards();
        $this->post($mail->payload['approveUrl'])->assertStatus(303)
            ->assertRedirect('https://espace.vasesdhonneurchicoutimi.org/admin/validations?inscription='.$user->id.'&resultat=validee');
        $this->assertSame(User::APPROVED, $user->fresh()->approval_status);
        $this->assertNull($user->fresh()->approval_held_at);
    }

    public function test_only_the_pastor_puts_on_hold_and_sees_the_signups_on_hold(): void
    {
        // Profil pas encore envoye : rien a mettre en attente.
        $draft = User::create(['phone' => '+14185593030']);
        $draft->forceFill(['approval_status' => User::PENDING])->save();
        Sanctum::actingAs($this->pr->fresh());
        $this->postJson("/api/admin/validations/memberships/{$draft->id}", ['decision' => 'on_hold'])->assertStatus(409)
            ->assertJsonPath('message', 'Cette personne n\'a pas encore envoyé son profil.');

        $user = $this->signUp();
        foreach ([$this->patriarch->fresh(), $user->fresh()] as $other) {
            Sanctum::actingAs($other);
            $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'on_hold'])->assertForbidden();
            $this->getJson('/api/admin/memberships/on-hold')->assertForbidden();
        }
        $this->assertNull($user->fresh()->approval_held_at);

        // Un autre role a qui le pasteur confie members.approve : il met en attente et voit la liste.
        $role = Role::create(['key' => 'secretariat', 'name' => 'Secrétariat']);
        $role->permissions()->attach(DB::table('permissions')->where('key', 'members.approve')->value('id'));
        $secretary = $this->member('+14185593031', 'Sara', 'Secrétaire', null);
        $secretary->roles()->attach($role->id);
        Sanctum::actingAs($secretary->fresh());
        $this->postJson("/api/admin/validations/memberships/{$user->id}", ['decision' => 'on_hold'])->assertOk();
        Sanctum::actingAs($this->pr->fresh());
        $this->getJson('/api/admin/memberships/on-hold')->assertOk()->assertJsonPath('memberships.0.held_by', 'Sara Secrétaire');
    }
}
