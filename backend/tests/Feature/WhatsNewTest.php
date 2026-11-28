<?php

namespace Tests\Feature;

use App\Models\Profile;
use App\Models\Role;
use App\Models\Tribe;
use App\Models\User;
use App\Support\PlatformManager;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Presentation des nouveautes : vue une seule fois par compte (memorisee sur le serveur, tous appareils). */
class WhatsNewTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_seen_release_is_remembered_once_per_account(): void
    {
        $this->seed(RolesAndPermissionsSeeder::class);
        $tribe = Tribe::create(['name' => 'Juda', 'slug' => 'juda']);
        $user = User::create(['phone' => '+14185551234', 'last_login_at' => now(), 'approval_status' => User::APPROVED]);
        Profile::create(['user_id' => $user->id, 'first_name' => 'Marie', 'last_name' => 'T', 'gender' => 'femme', 'is_completed' => true, 'tribe_id' => $tribe->id]);
        $user->roles()->attach(Role::where('key', 'fidele')->value('id'));
        Sanctum::actingAs($user);

        $this->getJson('/api/me')->assertOk()->assertJsonPath('user.whats_new_seen', null);
        $this->putJson('/api/me/whats-new', ['release' => '2.13'])->assertOk()->assertJsonPath('whats_new_seen', '2.13');
        $this->getJson('/api/me')->assertOk()->assertJsonPath('user.whats_new_seen', '2.13');
        // Deuxieme signal (autre appareil, double appui) : aucun changement.
        $before = $user->fresh()->updated_at;
        $this->putJson('/api/me/whats-new', ['release' => '2.13'])->assertOk();
        $this->assertEquals($before, $user->fresh()->updated_at);

        foreach (['', '<b>2.14</b>', str_repeat('9', 21), 'V2.14'] as $bad) {
            $this->putJson('/api/me/whats-new', ['release' => $bad])->assertStatus(422);
        }
        $this->assertSame('2.13', $user->fresh()->whats_new_seen);

        // Le compte de gestion n'a pas d'espace membre (pas de presentation).
        Sanctum::actingAs(PlatformManager::activate('+22893471703')[0]);
        $this->putJson('/api/me/whats-new', ['release' => '2.13'])->assertForbidden();
    }
}
