<?php

namespace Tests\Feature;

use App\Models\FamilyLink;
use App\Models\Profile;
use App\Models\Role;
use App\Models\Tribe;
use App\Models\User;
use App\Models\UserNotification;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Conjoint indique par erreur comme « enfant » (signale le 28/11) : on ne peut plus lier son conjoint comme enfant,
 * le conjoint ne peut pas confirmer un tel lien, et il peut corriger d'un geste (« Je suis son conjoint(e) »).
 */
class FamilySpouseChildTest extends TestCase
{
    use RefreshDatabase;

    private Tribe $tribe;

    private int $n = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->tribe = Tribe::create(['name' => 'Juda', 'slug' => 'juda']);
    }

    public function test_a_husband_wrongly_listed_as_her_child_corrects_it_and_becomes_her_spouse(): void
    {
        $wife = $this->person('Nita', 'Bayiha', 'femme');
        $husband = $this->person('Paul', 'Bayiha');
        $son = $this->person('Samuel', 'Bayiha');

        // Elle lie son mari dans « Enfants » (l'erreur d'origine), avec un vrai enfant.
        $this->as($wife);
        $this->putJson('/api/me/family/children', ['has_children' => true, 'children' => [
            ['name' => 'Paul Bayiha', 'user_id' => $husband->id, 'age' => 40],
            ['name' => 'Samuel Bayiha', 'user_id' => $son->id, 'age' => 12],
        ]])->assertOk();
        $wrong = FamilyLink::where('user_id', $wife->id)->where('relative_user_id', $husband->id)->sole();

        // Lui voit la demande ; un tiers ne peut pas la corriger ; un lien « conjoint » ne se corrige pas ainsi.
        $this->as($husband);
        $this->assertSame([['child', 'Nita Bayiha']], array_map(fn ($i) => [$i['relation'], $i['from']], $this->getJson('/api/me/family')->json('incoming')));
        $this->as($son);
        $this->postJson("/api/me/family/links/{$wrong->id}/spouse")->assertNotFound();

        // « Je suis son conjoint(e) » : le lien enfant disparait, il la designe comme conjointe (a confirmer par elle).
        $this->as($husband);
        $this->postJson("/api/me/family/links/{$wrong->id}/spouse")->assertOk()
            ->assertJsonPath('message', 'C’est corrigé : vous l’avez indiqué(e) comme conjoint(e), en attente de sa confirmation.')
            ->assertJsonPath('family.spouse.name', 'Nita Bayiha')->assertJsonPath('family.spouse.status', 'pending')
            ->assertJsonPath('family.incoming', []);
        $this->assertModelMissing($wrong);
        $this->assertSame('marie', $husband->profile->fresh()->marital_status);
        $this->assertSame([1, true], [$wife->profile->fresh()->children_count, (bool) $wife->profile->fresh()->has_children]);
        $this->assertSame(1, UserNotification::where('user_id', $wife->id)->where('title', 'Paul Bayiha vous a indiqué comme conjoint(e)')->count());
        $this->postJson("/api/me/family/links/{$wrong->id}/spouse")->assertNotFound();

        // Elle confirme : conjoints des deux cotes ; ses enfants ne comptent plus que Samuel.
        $this->as($wife);
        $family = $this->getJson('/api/me/family')->assertOk()->json();
        $this->assertSame([['spouse', 'Paul Bayiha']], array_map(fn ($i) => [$i['relation'], $i['from']], $family['incoming']));
        $this->assertSame(['Samuel Bayiha'], array_column($family['children'], 'name'));
        $this->postJson("/api/me/family/links/{$family['incoming'][0]['id']}/confirm")->assertOk()
            ->assertJsonPath('family.spouse.name', 'Paul Bayiha')->assertJsonPath('family.spouse.status', 'confirmed');
        $this->assertSame(2, FamilyLink::where('relation', 'spouse')->where('status', 'confirmed')->count());
        $this->assertSame(['marie', 'Paul Bayiha'], [$wife->profile->fresh()->marital_status, $wife->profile->fresh()->spouse_name]);

        // Desormais conjoints : elle ne peut plus le remettre dans ses enfants.
        $this->putJson('/api/me/family/children', ['has_children' => true, 'children' => [
            ['name' => 'Paul Bayiha', 'user_id' => $husband->id, 'age' => 40],
        ]])->assertStatus(422);
        $this->assertSame(['Samuel Bayiha'], FamilyLink::where('user_id', $wife->id)->where('relation', 'child')->pluck('relative_name')->all());
    }

    public function test_old_data_with_both_links_is_fixed_in_one_tap_and_the_child_link_cannot_be_confirmed(): void
    {
        $wife = $this->person('Nita', 'Bayiha', 'femme');
        $husband = $this->person('Paul', 'Bayiha');
        // Donnees d'avant le correctif : elle l'a designe comme conjoint ET comme enfant (tous deux en attente).
        $spouse = FamilyLink::create(['user_id' => $wife->id, 'relation' => 'spouse', 'relative_user_id' => $husband->id, 'relative_name' => 'Paul Bayiha', 'status' => 'pending']);
        $child = FamilyLink::create(['user_id' => $wife->id, 'relation' => 'child', 'relative_user_id' => $husband->id, 'relative_name' => 'Paul Bayiha', 'status' => 'pending']);
        $wife->profile->forceFill(['has_children' => true, 'children_count' => 1])->save();

        $this->as($husband);
        $this->postJson("/api/me/family/links/{$child->id}/confirm")->assertStatus(422);
        $this->assertSame('pending', $child->fresh()->status);

        // Correction : elle l'avait deja designe, donc le lien conjugal est confirme tout de suite.
        $this->postJson("/api/me/family/links/{$child->id}/spouse")->assertOk()
            ->assertJsonPath('message', 'C’est corrigé : vous êtes liés comme conjoints.')
            ->assertJsonPath('family.spouse.status', 'confirmed')->assertJsonPath('family.incoming', []);
        $this->assertModelMissing($child);
        $this->assertSame('confirmed', $spouse->fresh()->status);
        $this->assertSame([0, false], [$wife->profile->fresh()->children_count, (bool) $wife->profile->fresh()->has_children]);
        $this->assertSame(['marie', 'marie'], [$wife->profile->fresh()->marital_status, $husband->profile->fresh()->marital_status]);
        $this->assertSame(1, UserNotification::where('user_id', $wife->id)->where('title', 'Lien conjugal confirmé')->count());
    }

    public function test_designating_the_spouse_removes_a_pending_child_link_but_a_confirmed_one_blocks(): void
    {
        $wife = $this->person('Nita', 'Bayiha', 'femme');
        $husband = $this->person('Paul', 'Bayiha');

        // Lien enfant en attente (erreur), puis elle le choisit comme conjoint : le lien enfant est retire.
        $this->as($wife);
        $this->putJson('/api/me/family/children', ['has_children' => true, 'children' => [['name' => 'Paul Bayiha', 'user_id' => $husband->id]]])->assertOk();
        $this->putJson('/api/me/family/spouse', ['user_id' => $husband->id])->assertOk()->assertJsonPath('family.spouse.status', 'pending')
            ->assertJsonPath('family.children', []);
        $this->assertSame(0, FamilyLink::where('relation', 'child')->count());
        $this->assertSame([0, false], [$wife->profile->fresh()->children_count, (bool) $wife->profile->fresh()->has_children]);
        $this->as($husband);
        $this->assertSame(['spouse'], array_column($this->getJson('/api/me/family')->json('incoming'), 'relation'));

        // Lien enfant CONFIRME (vrai parent/enfant) : impossible de le designer aussi comme conjoint, rien ne change.
        $mother = $this->person('Ruth', 'Mbarga', 'femme');
        $grown = $this->person('Jean', 'Mbarga');
        FamilyLink::create(['user_id' => $mother->id, 'relation' => 'child', 'relative_user_id' => $grown->id, 'relative_name' => 'Jean Mbarga', 'status' => 'confirmed', 'confirmed_at' => now()]);
        foreach ([[$mother, $grown], [$grown, $mother]] as [$from, $to]) {
            $this->as($from);
            $this->putJson('/api/me/family/spouse', ['user_id' => $to->id])->assertStatus(422);
        }
        $this->assertSame(0, FamilyLink::where('relation', 'spouse')->whereIn('user_id', [$mother->id, $grown->id])->count());
        $this->assertSame(1, FamilyLink::where('relation', 'child')->where('user_id', $mother->id)->count());
    }

    public function test_the_correction_is_refused_when_already_married_to_someone_else(): void
    {
        $nita = $this->person('Nita', 'Bayiha', 'femme');
        $paul = $this->person('Paul', 'Bayiha');
        $ruth = $this->person('Ruth', 'Mbarga', 'femme');
        foreach ([[$paul, $ruth], [$ruth, $paul]] as [$a, $b]) {
            FamilyLink::create(['user_id' => $a->id, 'relation' => 'spouse', 'relative_user_id' => $b->id, 'relative_name' => 'x', 'status' => 'confirmed', 'confirmed_at' => now()]);
        }
        $child = FamilyLink::create(['user_id' => $nita->id, 'relation' => 'child', 'relative_user_id' => $paul->id, 'relative_name' => 'Paul Bayiha', 'status' => 'pending']);

        $this->as($paul);
        $this->postJson("/api/me/family/links/{$child->id}/spouse")->assertStatus(422);
        $this->assertSame('pending', $child->fresh()->status);
        $this->assertSame(0, FamilyLink::where('user_id', $paul->id)->where('relative_user_id', $nita->id)->count());
        // Un lien conjugal en attente ne se « corrige » pas par cette route.
        $spouse = FamilyLink::create(['user_id' => $nita->id, 'relation' => 'spouse', 'relative_user_id' => $paul->id, 'relative_name' => 'Paul Bayiha', 'status' => 'pending']);
        $this->postJson("/api/me/family/links/{$spouse->id}/spouse")->assertNotFound();
    }

    private function person(string $first, string $last, string $gender = 'homme'): User
    {
        $n = ++$this->n;
        $user = User::create(['phone' => '+1418558'.str_pad((string) $n, 4, '0', STR_PAD_LEFT), 'last_login_at' => now(), 'approval_status' => User::APPROVED]);
        Profile::create(['user_id' => $user->id, 'first_name' => $first, 'last_name' => $last, 'gender' => $gender,
            'is_completed' => true, 'tribe_id' => $this->tribe->id]);
        $user->roles()->attach(Role::where('key', 'fidele')->value('id'));

        return $user;
    }

    private function as(User $user): void
    {
        Sanctum::actingAs($user->fresh());
    }
}
