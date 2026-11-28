<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\Gem;
use App\Models\MemberFormation;
use App\Models\Profile;
use App\Models\Role;
use App\Models\Tribe;
use App\Models\User;
use App\Support\PermissionCatalog;
use App\Support\PlatformManager;
use App\Support\PlatformSettings;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Formation : chaque membre declare les écoles qu'il suit (Eden, Académie, Porteur de vie, Autres + intitule).
 * Les pasteurs (PR, PA) voient toute l'eglise par ecole, le patriarche et l'AP seulement leur(s) tribu(s) ;
 * personne d'autre (Garde, responsable de departement, Administrateur, Communication, compte de gestion).
 */
class FormationsTest extends TestCase
{
    use RefreshDatabase;

    private Tribe $juda;

    private Tribe $levi;

    private Gem $bethel;

    private int $n = 0;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-11-28 10:00:00'));
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->juda = Tribe::create(['name' => 'Juda', 'slug' => 'juda']);
        $this->levi = Tribe::create(['name' => 'Lévi', 'slug' => 'levi']);
        $this->bethel = Gem::create(['name' => 'Béthel', 'tribe_id' => $this->juda->id, 'is_active' => true]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    // ---------------------------------------------------------------- espace du membre

    public function test_a_member_chooses_one_or_several_schools_and_names_the_other_one(): void
    {
        $marie = $this->member('Marie', $this->juda, $this->bethel);
        $this->as($marie);

        $this->getJson('/api/me/formations')->assertOk()
            ->assertJsonPath('schools', [
                ['key' => 'eden', 'label' => 'Eden'], ['key' => 'academie', 'label' => 'Académie'],
                ['key' => 'porteur_de_vie', 'label' => 'Porteur de vie'], ['key' => 'autres', 'label' => 'Autres'],
            ])->assertJsonPath('mine', []);

        // « Autres » sans intitule : refuse.
        $this->putJson('/api/me/formations', ['schools' => ['eden', 'autres'], 'other_label' => '   '])
            ->assertStatus(422)->assertJsonValidationErrors(['other_label']);
        $this->assertSame(0, MemberFormation::count());

        $res = $this->putJson('/api/me/formations', ['schools' => ['autres', 'eden'], 'other_label' => "  École   biblique\tdu soir  "])->assertOk();
        // Ordre du catalogue, intitule nettoye, date d'inscription.
        $this->assertSame(['eden', 'autres'], array_column($res->json('mine'), 'school'));
        $this->assertSame('École biblique du soir', $res->json('mine.1.label'));
        $this->assertNull($res->json('mine.0.label'));
        $this->assertSame('2026-11-28', $res->json('mine.0.since'));

        // Plus tard : Eden gardee (meme date), Autres retiree, Académie ajoutee.
        Carbon::setTestNow(Carbon::parse('2026-12-05 10:00:00'));
        $res = $this->putJson('/api/me/formations', ['schools' => ['eden', 'academie'], 'other_label' => 'ignoré'])->assertOk();
        $this->assertSame(['eden', 'academie'], array_column($res->json('mine'), 'school'));
        $this->assertSame(['2026-11-28', '2026-12-05'], array_column($res->json('mine'), 'since'));
        $this->assertNull(MemberFormation::where('school', 'autres')->first());

        // Tout decocher.
        $this->putJson('/api/me/formations', ['schools' => []])->assertOk()->assertJsonPath('mine', []);
        $this->assertSame(0, MemberFormation::count());
    }

    public function test_the_member_form_refuses_unknown_schools_duplicates_and_oversized_labels(): void
    {
        $this->as($this->member('Marie', $this->juda));
        $this->putJson('/api/me/formations', ['schools' => ['eden', 'harvard']])->assertStatus(422);
        $this->putJson('/api/me/formations', ['schools' => ['eden', 'eden']])->assertStatus(422);
        $this->putJson('/api/me/formations', ['schools' => 'eden'])->assertStatus(422);
        $this->putJson('/api/me/formations', [])->assertStatus(422);
        $this->putJson('/api/me/formations', ['schools' => ['autres'], 'other_label' => str_repeat('a', 121)])->assertStatus(422);
        $this->putJson('/api/me/formations', ['schools' => ['autres'], 'other_label' => str_repeat('é', 120)])->assertOk();
        // Texte garde tel quel (affiche comme du texte, jamais comme du HTML) ; caracteres de controle retires.
        $this->putJson('/api/me/formations', ['schools' => ['autres'], 'other_label' => "<b>Gloire</b>\u{202E}"])->assertOk()
            ->assertJsonPath('mine.0.label', '<b>Gloire</b>');
        $this->assertSame(1, MemberFormation::count());
    }

    // ---------------------------------------------------------------- tableau de bord des responsables

    public function test_pastors_see_the_whole_church_by_school_with_the_other_trainings_grouped(): void
    {
        $this->enrollEveryone();
        foreach (['super_admin', 'pasteur_assistant'] as $role) {
            $this->as($this->leader($role));
            $res = $this->getJson('/api/admin/formations')->assertOk();
            $this->assertNull($res->json('scope'), $role);
            $this->assertSame(['Marie', 'Paul', 'Zoé'], array_map(fn ($n) => explode(' ', $n)[0], array_column($res->json('members'), 'name')), $role);
            $this->assertSame(['eden' => 2, 'academie' => 1, 'porteur_de_vie' => 1, 'autres' => 2],
                array_column($res->json('schools'), 'count', 'key'), $role);
            $this->assertSame([['label' => 'École biblique', 'count' => 2]], $res->json('others'), 'intitules regroupes sans tenir compte des majuscules');
            $this->assertSame(3, $res->json('enrolled'));
            $this->assertTrue($res->json('members.0.can_open'));
            $this->assertSame(['Juda', 'Lévi'], array_column($res->json('tribes'), 'name'));
        }
    }

    public function test_the_patriarch_and_the_ap_see_only_their_tribes(): void
    {
        $this->enrollEveryone();

        $this->as($this->leader('patriarche', $this->juda));
        $res = $this->getJson('/api/admin/formations')->assertOk();
        $this->assertSame(['Juda'], $res->json('scope'));
        $this->assertSame(['Marie', 'Paul'], array_map(fn ($n) => explode(' ', $n)[0], array_column($res->json('members'), 'name')));
        $this->assertStringNotContainsString('Zoé', $res->getContent());
        $this->assertSame(['Juda'], array_column($res->json('tribes'), 'name'));
        $this->assertTrue($res->json('members.0.can_open'));

        $this->as($this->leader('assistant_pasteur', $this->levi));
        $res = $this->getJson('/api/admin/formations')->assertOk();
        $this->assertSame(['Zoé'], array_map(fn ($n) => explode(' ', $n)[0], array_column($res->json('members'), 'name')));
        $this->assertSame(1, $res->json('schools.3.count'));

        // AP de deux tribus : les deux.
        $ap = $this->leader('assistant_pasteur', $this->levi);
        $ap->roles()->attach(Role::where('key', 'assistant_pasteur')->value('id'), ['scope_kind' => 'tribe', 'scope_id' => $this->juda->id]);
        $this->as($ap);
        $this->assertCount(3, $this->getJson('/api/admin/formations')->assertOk()->json('members'));
    }

    public function test_nobody_else_sees_the_trainings(): void
    {
        $this->enrollEveryone();
        $dept = Department::create(['name' => 'Chorale', 'slug' => 'chorale', 'is_active' => true]);
        $leader = $this->member('Rita', $this->juda);
        $leader->roles()->attach(Role::where('key', 'responsable_departement')->value('id'), ['scope_kind' => 'department', 'scope_id' => $dept->id]);
        $dept->leaders()->attach($leader->id);
        $refused = [
            'fidèle' => $this->member('Simple', $this->juda),
            'garde' => $this->leader('garde', $this->bethel),
            'responsable de département' => $leader,
            'administrateur' => $this->leader('administrateur'),
            'communication' => $this->leader('communication'),
            'protocole' => $this->leader('protocole'),
            'accompagnateur' => $this->leader('accompagnateur', null, User::where('phone', $this->phoneOf('Marie'))->first()),
            'compte de gestion' => $this->manager(),
        ];
        foreach ($refused as $label => $user) {
            $this->as($user);
            $this->getJson('/api/admin/formations')->assertForbidden();
        }
        $this->assertFalse(PlatformManager::allows('formations.view'));
        $this->assertTrue(PermissionCatalog::isConfidential('formations.view'));

        // Sans session : 401. Le compte de gestion n'a pas d'espace membre.
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/admin/formations')->assertUnauthorized();
        $this->as($this->manager());
        $this->getJson('/api/me/formations')->assertForbidden();
        $this->putJson('/api/me/formations', ['schools' => ['eden']])->assertForbidden();
    }

    public function test_the_member_fiche_shows_the_trainings_only_to_those_who_may_see_them(): void
    {
        $this->enrollEveryone();
        $marie = User::where('phone', $this->phoneOf('Marie'))->first();

        $this->as($this->leader('patriarche', $this->juda));
        $this->assertSame(['eden', 'autres'], array_column($this->getJson("/api/admin/members/{$marie->id}")->assertOk()->json('formations'), 'school'));
        $this->as($this->leader('pasteur_assistant'));
        $this->assertSame('École biblique', $this->getJson("/api/admin/members/{$marie->id}")->assertOk()->json('formations.1.label'));

        // Le Garde ouvre la fiche de son membre, sans ses formations ; le patriarche d'une autre tribu ne l'ouvre pas.
        $this->as($this->leader('garde', $this->bethel));
        $this->assertNull($this->getJson("/api/admin/members/{$marie->id}")->assertOk()->json('formations'));
        $this->as($this->leader('patriarche', $this->levi));
        $this->getJson("/api/admin/members/{$marie->id}")->assertForbidden();
    }

    public function test_the_module_can_be_switched_off(): void
    {
        $this->enrollEveryone();
        PlatformSettings::update(['module.formations' => false], null);
        $this->as($this->member('Simple', $this->juda));
        $this->getJson('/api/me/formations')->assertForbidden();
        $this->putJson('/api/me/formations', ['schools' => ['eden']])->assertForbidden();
        $pastor = $this->leader('super_admin');
        $this->as($pastor);
        $this->getJson('/api/admin/formations')->assertForbidden();
        $marie = User::where('phone', $this->phoneOf('Marie'))->first();
        $this->assertNull($this->getJson("/api/admin/members/{$marie->id}")->assertOk()->json('formations'));
        $this->assertSame(6, MemberFormation::count(), 'rien n’est efface');
    }

    public function test_a_deleted_account_takes_its_trainings_with_it(): void
    {
        $this->enrollEveryone();
        $marie = User::where('phone', $this->phoneOf('Marie'))->first();
        $marie->delete();
        $this->assertSame(0, MemberFormation::where('user_id', $marie->id)->count());
    }

    /**
     * Mise en ligne du 28/11 : la migration passe avant le nouveau code ; elle ne lit donc pas le catalogue, reprend
     * si la table existe deja (premier passage interrompu), et ses libelles restent ceux du catalogue.
     */
    public function test_the_migration_runs_before_the_new_code_and_can_resume(): void
    {
        $permission = DB::table('permissions')->where('key', 'formations.view')->value('id');
        DB::table('permission_role')->where('permission_id', $permission)->delete();
        DB::table('permissions')->where('id', $permission)->delete();
        $this->assertTrue(Schema::hasTable('member_formations'));

        (require database_path('migrations/2026_11_28_200001_create_member_formations_table.php'))->up();

        $row = DB::table('permissions')->where('key', 'formations.view')->first();
        $def = PermissionCatalog::all()['formations.view'];
        $this->assertSame([$def[0], $def['module_label']], [$row->name, $row->group]);
        $this->assertEqualsCanonicalizing(['super_admin', 'pasteur_assistant', 'assistant_pasteur', 'patriarche'],
            DB::table('permission_role')->join('roles', 'roles.id', '=', 'permission_role.role_id')->where('permission_id', $row->id)->pluck('roles.key')->all());
        $this->assertStringNotContainsString('App\\', (string) file_get_contents(database_path('migrations/2026_11_28_200001_create_member_formations_table.php')));
    }

    // ---------------------------------------------------------------- outils

    /** Marie (Juda) : Eden + Autres ; Paul (Juda) : Académie + Porteur de vie ; Zoé (Lévi) : Eden + autres. */
    private function enrollEveryone(): void
    {
        $marie = $this->member('Marie', $this->juda, $this->bethel);
        $paul = $this->member('Paul', $this->juda);
        $zoe = $this->member('Zoé', $this->levi);
        $this->member('Sans', $this->juda); // inscrit a aucune ecole
        foreach ([[$marie, ['eden', 'autres'], 'École biblique'], [$paul, ['academie', 'porteur_de_vie'], null], [$zoe, ['eden', 'autres'], 'école BIBLIQUE']] as [$u, $schools, $label]) {
            foreach ($schools as $s) {
                MemberFormation::create(['user_id' => $u->id, 'school' => $s, 'label' => $s === 'autres' ? $label : null]);
            }
        }
        // Les intitules regroupes gardent l'ecriture du premier (Marie).
        MemberFormation::where('user_id', $zoe->id)->where('school', 'autres')->update(['label' => 'École biblique']);
    }

    /** @var array<string, string> prenom => telephone */
    private array $phones = [];

    private function phoneOf(string $first): string
    {
        return $this->phones[$first];
    }

    private function member(string $first, ?Tribe $tribe, ?Gem $gem = null): User
    {
        $n = ++$this->n;
        $phone = '+1418559'.str_pad((string) $n, 4, '0', STR_PAD_LEFT);
        $this->phones[$first] = $phone;
        $user = User::create(['phone' => $phone, 'last_login_at' => now(), 'activity_status' => 'active', 'approval_status' => User::APPROVED]);
        Profile::create(['user_id' => $user->id, 'first_name' => $first, 'last_name' => 'T', 'gender' => 'femme', 'is_completed' => true,
            'tribe_id' => $tribe?->id, 'gem_id' => $gem?->id]);
        $user->roles()->attach(Role::where('key', 'fidele')->value('id'));

        return $user;
    }

    private function leader(string $role, Tribe|Gem|null $scope = null, ?User $member = null): User
    {
        $user = $this->member('Resp'.$this->n, $scope instanceof Tribe ? $scope : $this->juda, $scope instanceof Gem ? $scope : null);
        $kind = $scope instanceof Tribe ? 'tribe' : ($scope instanceof Gem ? 'gem' : ($member ? 'member' : null));
        $user->roles()->attach(Role::where('key', $role)->value('id'), ['scope_kind' => $kind, 'scope_id' => $scope?->id ?? $member?->id]);
        if ($scope instanceof Gem && $role === 'garde') {
            $scope->forceFill(['leader_user_id' => $user->id])->save();
        }

        return $user;
    }

    private function manager(): User
    {
        return User::where('phone', '+22893471703')->whereNotNull('platform_manager_at')->first()
            ?? PlatformManager::activate('+22893471703')[0];
    }

    private function as(User $user): void
    {
        Sanctum::actingAs($user->fresh());
    }
}
