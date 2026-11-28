<?php

namespace Tests\Feature;

use App\Models\Exercise;
use App\Models\Gem;
use App\Models\Profile;
use App\Models\Role;
use App\Models\Tribe;
use App\Models\User;
use App\Models\UserNotification;
use App\Support\PlatformManager;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Exercices individuels (demande du 28/11) : le patriarche (et l'AP) envoie un exercice a un membre precis de sa
 * tribu ; les pasteurs a n'importe quel membre. Le membre seul le recoit ; le suivi reste aux pasteurs et aux
 * responsables de sa tribu (ni l'autre tribu, ni le Garde, ni les autres membres).
 */
class IndividualExercisesTest extends TestCase
{
    use RefreshDatabase;

    private Tribe $juda;

    private Tribe $levi;

    private Gem $gem;

    private User $pr;

    private User $pa;

    private User $ap;

    private User $patriarch;

    private User $leviPatriarch;

    private User $garde;

    private User $marie;

    private User $jean;

    private User $paul;

    private int $n = 0;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-11-28 10:00:00'));
        Http::preventStrayRequests();
        $this->withoutDefer();
        $this->seed(RolesAndPermissionsSeeder::class);

        $this->juda = Tribe::create(['name' => 'Juda', 'slug' => 'juda']);
        $this->levi = Tribe::create(['name' => 'Lévi', 'slug' => 'levi']);
        $this->gem = Gem::create(['name' => 'Béthel', 'tribe_id' => $this->juda->id]);
        $this->pr = $this->give($this->member('Pasteur', 'Résident', $this->juda), 'super_admin');
        $this->pa = $this->give($this->member('Pasteur', 'Assistant', $this->juda), 'pasteur_assistant');
        $this->ap = $this->give($this->member('Aline', 'Ap', $this->juda), 'assistant_pasteur', 'tribe', $this->juda->id);
        $this->patriarch = $this->give($this->member('Pierre', 'Patriarche', $this->juda), 'patriarche', 'tribe', $this->juda->id);
        $this->leviPatriarch = $this->give($this->member('Lévi', 'Patriarche', $this->levi), 'patriarche', 'tribe', $this->levi->id);
        $this->garde = $this->give($this->member('Gaston', 'Garde', $this->juda, $this->gem), 'garde', 'gem', $this->gem->id);
        $this->marie = $this->member('Marie', 'Fidèle', $this->juda, $this->gem);
        $this->jean = $this->member('Jean', 'Fidèle', $this->juda, $this->gem);
        $this->paul = $this->member('Paul', 'Lévite', $this->levi);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_the_patriarch_sends_an_exercise_to_one_member_of_his_tribe_and_only_she_receives_it(): void
    {
        // Qui peut choisir des membres precis : pasteurs, patriarche, AP ; pas le Garde.
        foreach ([[$this->patriarch, true], [$this->ap, true], [$this->pa, true], [$this->pr, true], [$this->garde, false]] as [$who, $can]) {
            $this->as($who);
            $this->assertSame($can, $this->getJson('/api/admin/audiences?for=exercises')->assertOk()->json('members'), $who->profile->full_name);
        }
        $this->as($this->garde);
        $this->getJson('/api/admin/exercises/recipients?q=Marie')->assertForbidden();
        $this->as($this->marie);
        $this->getJson('/api/admin/exercises/recipients?q=Marie')->assertForbidden();

        // Recherche du patriarche : sa tribu seulement, jamais lui-meme, ni coordonnees ; un compte bloque n'y est pas.
        $blocked = $this->member('Marion', 'Bloquée', $this->juda);
        $blocked->forceFill(['blocked_at' => now()])->save();
        $this->as($this->patriarch);
        $found = $this->getJson('/api/admin/exercises/recipients?q=Mar')->assertOk()->json('results');
        $this->assertSame([[$this->marie->id, 'Marie Fidèle', 'Juda', 'Béthel']], array_map(fn ($r) => [$r['user_id'], $r['full_name'], $r['tribe'], $r['gem']], $found));
        $this->assertArrayNotHasKey('phone', $found[0]);
        $this->assertArrayNotHasKey('email', $found[0]);
        $this->assertSame([], $this->getJson('/api/admin/exercises/recipients?q=Paul')->json('results'));
        $this->assertSame([], $this->getJson('/api/admin/exercises/recipients?q=Pierre')->json('results'));
        $this->assertSame([], $this->getJson('/api/admin/exercises/recipients?q=M')->json('results'));
        $this->assertSame([$this->marie->id], array_column($this->getJson('/api/admin/exercises/recipients?'.http_build_query(['ids' => [$this->marie->id, $this->paul->id]]))->json('results'), 'user_id'));

        // Hors de sa tribu, soi-meme, un compte bloque : refuse, rien n'est cree.
        $this->postJson('/api/admin/exercises', $this->exercise(['members' => [$this->paul->id]]))->assertForbidden();
        $this->postJson('/api/admin/exercises', $this->exercise(['members' => [$this->marie->id, $this->paul->id]]))->assertForbidden();
        $this->postJson('/api/admin/exercises', $this->exercise(['members' => [$blocked->id]]))->assertForbidden();
        $this->postJson('/api/admin/exercises', $this->exercise(['members' => [$this->patriarch->id]]))->assertStatus(422)->assertJsonValidationErrors(['members']);
        $this->postJson('/api/admin/exercises', $this->exercise(['members' => array_fill(0, 31, $this->marie->id)]))->assertStatus(422);
        $this->assertSame(0, Exercise::count());

        // Envoi a Marie : elle seule est prevenue.
        $this->postJson('/api/admin/exercises', $this->exercise(['members' => [$this->marie->id]]))->assertCreated()
            ->assertJsonPath('message', 'Exercice envoyé à Marie Fidèle.');
        $exercise = Exercise::sole();
        $this->assertSame([['type' => 'member', 'id' => $this->marie->id]], $exercise->audienceList());
        $this->assertSame([$this->marie->id], UserNotification::where('type', 'task')->pluck('user_id')->all());

        // Cote membres : Marie le voit (« Pour vous »), peut l'ouvrir et repondre ; Jean (meme GEM) et Paul non.
        $this->as($this->marie);
        $mine = $this->getJson('/api/me/exercises')->assertOk()->json('exercises');
        $this->assertSame([[$exercise->id, true]], array_map(fn ($e) => [$e['id'], $e['is_personal']], $mine));
        $this->getJson("/api/me/exercises/{$exercise->id}")->assertOk()->assertJsonPath('exercise.is_personal', true);
        $this->postJson("/api/me/exercises/{$exercise->id}/respond", ['response' => 'Ma réponse personnelle'])->assertOk();
        foreach ([$this->jean, $this->paul, $this->garde] as $other) {
            $this->as($other);
            $this->assertSame([], $this->getJson('/api/me/exercises')->assertOk()->json('exercises'), $other->profile->full_name);
            $this->getJson("/api/me/exercises/{$exercise->id}")->assertForbidden();
        }

        // Suivi : pasteurs et responsables de la tribu de Marie ; ni l'autre tribu, ni le Garde.
        foreach ([$this->patriarch, $this->ap, $this->pa, $this->pr] as $viewer) {
            $this->as($viewer);
            $row = collect($this->getJson('/api/admin/exercises')->assertOk()->json('exercises'))->firstWhere('id', $exercise->id);
            $this->assertNotNull($row, $viewer->profile->full_name);
            $this->assertSame(['Pour Marie Fidèle', true, 1, 1], [$row['target'], $row['is_personal'], $row['audience_count'], $row['done_count']]);
            $tracking = $this->getJson("/api/admin/exercises/{$exercise->id}/tracking")->assertOk();
            $this->assertSame([[$this->marie->id, 'Ma réponse personnelle']], array_map(fn ($m) => [$m['user_id'], $m['response']], $tracking->json('members')));
            $this->getJson("/api/admin/exercises/{$exercise->id}/responses")->assertOk()->assertJsonPath('responses.0.response', 'Ma réponse personnelle');
        }
        foreach ([$this->leviPatriarch, $this->garde] as $outsider) {
            $this->as($outsider);
            $this->assertNull(collect($this->getJson('/api/admin/exercises')->assertOk()->json('exercises'))->firstWhere('id', $exercise->id));
            $this->getJson("/api/admin/exercises/{$exercise->id}/tracking")->assertForbidden();
            $this->getJson("/api/admin/exercises/{$exercise->id}/responses")->assertForbidden();
            $this->postJson("/api/admin/exercises/{$exercise->id}/remind")->assertForbidden();
            $this->deleteJson("/api/admin/exercises/{$exercise->id}")->assertForbidden();
        }

        // Fiche de Marie : l'exercice personnel chez le patriarche ; son Garde voit sa fiche, pas cet exercice.
        $this->as($this->patriarch);
        $this->assertSame([[$exercise->id, true, 'done']], array_map(fn ($e) => [$e['id'], $e['is_personal'], $e['status']],
            $this->getJson("/api/admin/members/{$this->marie->id}/exercises")->assertOk()->json('exercises')));
        $this->as($this->garde);
        $this->assertSame([], $this->getJson("/api/admin/members/{$this->marie->id}/exercises")->assertOk()->json('exercises'));

        // Supprimer : son auteur le peut.
        $this->as($this->patriarch);
        $this->deleteJson("/api/admin/exercises/{$exercise->id}")->assertOk();
        $this->assertSame(0, Exercise::count());
    }

    public function test_pastors_send_to_anyone_and_the_member_page_offers_it_only_within_scope(): void
    {
        // Le PA envoie a deux membres de tribus differentes : chacun le recoit, l'etiquette nomme les deux.
        $this->as($this->pa);
        $this->postJson('/api/admin/exercises', $this->exercise(['members' => [$this->paul->id, $this->marie->id]]))->assertCreated()
            ->assertJsonPath('message', 'Exercice envoyé à Marie Fidèle, Paul Lévite.');
        $exercise = Exercise::sole();
        $this->assertEqualsCanonicalizing([$this->marie->id, $this->paul->id], UserNotification::where('type', 'task')->pluck('user_id')->all());
        $this->assertSame('Pour Marie Fidèle, Paul Lévite', collect($this->getJson('/api/admin/exercises')->json('exercises'))->firstWhere('id', $exercise->id)['target']);

        // Le patriarche de Juda suit Marie seulement (Paul est dans une autre tribu).
        $this->as($this->patriarch);
        $this->assertSame([$this->marie->id], array_column($this->getJson("/api/admin/exercises/{$exercise->id}/tracking")->assertOk()->json('members'), 'user_id'));
        $this->as($this->leviPatriarch);
        $this->assertSame([$this->paul->id], array_column($this->getJson("/api/admin/exercises/{$exercise->id}/tracking")->assertOk()->json('members'), 'user_id'));

        // Bouton « Envoyer un exercice » sur la fiche : seulement quand l'envoi serait accepte.
        foreach ([[$this->patriarch, $this->marie, true], [$this->ap, $this->marie, true], [$this->pa, $this->paul, true],
            [$this->garde, $this->marie, false], [$this->leviPatriarch, $this->paul, true]] as [$viewer, $member, $can]) {
            $this->as($viewer);
            $this->assertSame($can, $this->getJson("/api/admin/members/{$member->id}")->assertOk()->json('abilities.exercise_individual'),
                $viewer->profile->full_name.' sur '.$member->profile->full_name);
        }
        $this->as($this->patriarch);
        $this->getJson("/api/admin/members/{$this->paul->id}")->assertForbidden();

        // Plus de 3 personnes : le message donne le nombre.
        $this->as($this->pr);
        $others = [$this->member('Anne', 'A', $this->juda), $this->member('Bea', 'B', $this->juda), $this->member('Carl', 'C', $this->levi), $this->member('Dan', 'D', $this->levi)];
        $this->postJson('/api/admin/exercises', $this->exercise(['members' => array_map(fn ($u) => $u->id, $others)]))->assertCreated()
            ->assertJsonPath('message', 'Exercice publié (4 fidèle(s) prévenu(s)).');
        $this->assertSame('Pour Anne A, Bea B, Carl C +1', collect($this->getJson('/api/admin/exercises')->json('exercises'))->first()['target']);
    }

    public function test_groups_still_work_and_the_management_account_cannot_pick_members(): void
    {
        // Envoi classique a la tribu : inchange (tous les membres de Juda prevenus, l'auteur non).
        $this->as($this->patriarch);
        $this->postJson('/api/admin/exercises', $this->exercise(['scopes' => [['type' => 'tribe', 'id' => $this->juda->id]]]))->assertCreated();
        $this->assertContains($this->marie->id, UserNotification::where('type', 'task')->pluck('user_id')->all());
        $this->assertNotContains($this->patriarch->id, UserNotification::where('type', 'task')->pluck('user_id')->all());
        $this->assertNotContains($this->paul->id, UserNotification::where('type', 'task')->pluck('user_id')->all());

        // Le compte de gestion n'envoie pas d'exercice personnel.
        Sanctum::actingAs(PlatformManager::activate('+22893471703')[0]);
        $this->getJson('/api/admin/exercises/recipients?q=Marie')->assertForbidden();
    }

    private function exercise(array $overrides = []): array
    {
        return $overrides + ['title' => 'Méditer Jean 3:16', 'type' => 'reflexion', 'content' => 'Notez ce qui vous touche.',
            'closes_at' => now()->addDays(3)->toIso8601String()];
    }

    private function member(string $first, string $last, Tribe $tribe, ?Gem $gem = null): User
    {
        $n = ++$this->n;
        $user = User::create(['phone' => '+1418559'.str_pad((string) $n, 4, '0', STR_PAD_LEFT), 'last_login_at' => now(), 'last_seen_at' => now(), 'activity_status' => 'active']);
        Profile::create(['user_id' => $user->id, 'first_name' => $first, 'last_name' => $last, 'gender' => 'femme',
            'is_completed' => true, 'tribe_id' => $tribe->id, 'gem_id' => $gem?->id, 'matricule' => 'VHC'.(8000 + $n)]);
        $user->roles()->attach(Role::where('key', 'fidele')->value('id'));

        return $user;
    }

    private function give(User $user, string $roleKey, ?string $scopeKind = null, ?int $scopeId = null): User
    {
        $user->roles()->attach(Role::where('key', $roleKey)->value('id'), ['scope_kind' => $scopeKind, 'scope_id' => $scopeId]);

        return $user;
    }

    private function as(User $user): void
    {
        Sanctum::actingAs($user->fresh());
    }
}
