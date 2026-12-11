<?php

namespace Tests\Feature;

use App\Models\Exercise;
use App\Models\Profile;
use App\Models\Role;
use App\Models\Tribe;
use App\Models\User;
use App\Models\UserNotification;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Types d'exercice ecrit « Prière » et « Action à poser » (demande du 11/12) : acceptes a la publication (groupe ou
 * membre precis), nommes partout ou le type s'affiche (liste, suivi, fiche du membre, notification), et le fidele
 * y repond comme a une reflexion. Un type inconnu reste refuse.
 */
class ExerciseTypesTest extends TestCase
{
    use RefreshDatabase;

    private Tribe $juda;

    private User $patriarch;

    private User $marie;

    private User $jean;

    private int $n = 0;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-11 10:00:00'));
        Http::preventStrayRequests();
        $this->withoutDefer();
        $this->seed(RolesAndPermissionsSeeder::class);

        $this->juda = Tribe::create(['name' => 'Juda', 'slug' => 'juda']);
        $this->patriarch = $this->member('Pierre', 'Patriarche');
        $this->patriarch->roles()->attach(Role::where('key', 'patriarche')->value('id'), ['scope_kind' => 'tribe', 'scope_id' => $this->juda->id]);
        $this->marie = $this->member('Marie', 'Fidèle');
        $this->jean = $this->member('Jean', 'Fidèle');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_prayer_and_action_exercises_are_published_named_and_answered(): void
    {
        // Liste des types renvoyee par le serveur : les deux nouveaux a la suite des anciens.
        $this->as($this->patriarch);
        $types = $this->getJson('/api/admin/exercises')->assertOk()->json('types');
        $this->assertSame(['video', 'verset', 'quiz', 'reflexion', 'lecture', 'priere', 'action'], array_column($types, 'key'));
        $this->assertSame(['Prière', 'Action à poser'], array_slice(array_column($types, 'label'), -2));

        // « Prière » a toute la tribu ; « Action à poser » a Marie seule.
        $prayer = $this->postJson('/api/admin/exercises', $this->exercise('priere', 'Prier pour sa famille',
            ['scopes' => [['type' => 'tribe', 'id' => $this->juda->id]]]))->assertCreated()->json('id');
        $action = $this->postJson('/api/admin/exercises', $this->exercise('action', 'Inviter un voisin',
            ['members' => [$this->marie->id]]))->assertCreated()->json('id');
        $this->assertSame(['priere', 'action'], Exercise::orderBy('id')->pluck('type')->all());

        // Notification : le type en toutes lettres, avant la date limite.
        $bodies = UserNotification::where('user_id', $this->marie->id)->where('type', 'task')->orderBy('id')->pluck('body')->all();
        $this->assertCount(2, $bodies);
        $this->assertStringStartsWith('Prière avant le ', $bodies[0]);
        $this->assertStringStartsWith('Action à poser avant le ', $bodies[1]);
        // Jean n'est prevenu que de la priere (l'action est pour Marie seule).
        $this->assertSame(['Nouvel exercice : Prier pour sa famille'], UserNotification::where('user_id', $this->jean->id)->pluck('title')->all());

        // Liste, suivi et fiche du membre : le libelle du type.
        $rows = collect($this->getJson('/api/admin/exercises')->assertOk()->json('exercises'))->keyBy('id');
        $this->assertSame(['priere', 'Prière'], [$rows[$prayer]['type'], $rows[$prayer]['type_label']]);
        $this->assertSame(['action', 'Action à poser'], [$rows[$action]['type'], $rows[$action]['type_label']]);
        $this->getJson("/api/admin/exercises/{$prayer}/tracking")->assertOk()->assertJsonPath('exercise.type_label', 'Prière');
        $this->getJson("/api/admin/exercises/{$action}/tracking")->assertOk()->assertJsonPath('exercise.type_label', 'Action à poser');
        $this->assertEqualsCanonicalizing(['Prière', 'Action à poser'],
            array_column($this->getJson("/api/admin/members/{$this->marie->id}/exercises")->assertOk()->json('exercises'), 'type_label'));

        // Le fidele les voit, y repond (reponse ecrite demandee) et l'exercice passe a « Terminé ».
        $this->as($this->marie);
        $mine = collect($this->getJson('/api/me/exercises')->assertOk()->json('exercises'))->keyBy('id');
        $this->assertSame([true, true], [$mine[$prayer]['requires_response'], $mine[$action]['requires_response']]);
        // Son etiquette nomme le type (et non « Lecture » pour tout exercice ecrit).
        $this->assertSame(['Prière', 'Action à poser'], [$mine[$prayer]['type_label'], $mine[$action]['type_label']]);
        $this->getJson("/api/me/exercises/{$action}")->assertOk()->assertJsonPath('exercise.type_label', 'Action à poser');
        $this->postJson("/api/me/exercises/{$action}/respond", ['response' => 'Fait samedi.'])->assertOk();
        $this->as($this->patriarch);
        $this->assertSame('done', collect($this->getJson("/api/admin/exercises/{$action}/tracking")->json('members'))->firstWhere('user_id', $this->marie->id)['status']);
    }

    public function test_an_unknown_type_is_still_refused(): void
    {
        $this->as($this->patriarch);
        foreach (['jeune', 'Prière', 'action_a_poser', ''] as $type) {
            $this->postJson('/api/admin/exercises', $this->exercise($type, 'Essai', ['scopes' => [['type' => 'tribe', 'id' => $this->juda->id]]]))
                ->assertStatus(422)->assertJsonValidationErrors(['type']);
        }
        $this->assertSame(0, Exercise::count());
    }

    private function exercise(string $type, string $title, array $overrides): array
    {
        return $overrides + ['title' => $title, 'type' => $type, 'content' => 'Notez ce que vous avez fait.',
            'closes_at' => now()->addDays(3)->toIso8601String()];
    }

    private function member(string $first, string $last): User
    {
        $n = ++$this->n;
        $user = User::create(['phone' => '+1418558'.str_pad((string) $n, 4, '0', STR_PAD_LEFT), 'last_login_at' => now(), 'last_seen_at' => now(), 'activity_status' => 'active']);
        Profile::create(['user_id' => $user->id, 'first_name' => $first, 'last_name' => $last, 'gender' => 'femme',
            'is_completed' => true, 'tribe_id' => $this->juda->id, 'matricule' => 'VHC'.(8100 + $n)]);
        $user->roles()->attach(Role::where('key', 'fidele')->value('id'));

        return $user;
    }

    private function as(User $user): void
    {
        Sanctum::actingAs($user->fresh());
    }
}
