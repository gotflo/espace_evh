<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Formation : les écoles de formation que chaque membre declare suivre (une ou plusieurs ; « Autres » avec son
 * intitule). Lues par les pasteurs (toute l'eglise), le patriarche et l'AP de la tribu du membre : permission
 * confidentielle formations.view donnee a pasteur_assistant, assistant_pasteur et patriarche (le Pasteur Resident
 * a toutes les permissions). Additif et reversible.
 */
return new class extends Migration
{
    private const PERMISSION = 'formations.view';

    private const ROLES = ['super_admin', 'pasteur_assistant', 'assistant_pasteur', 'patriarche'];

    /**
     * Libelles ecrits ici (memes que PermissionCatalog) : la migration passe AVANT le nouveau code en production,
     * elle ne doit dependre d'aucune classe de l'application (echec du 28/11 : catalogue encore ancien).
     */
    private const NAME = 'Voir les membres inscrits dans chaque école de formation (sa tribu ; toute l’église pour les pasteurs)';

    private const GROUP = 'Écoles de formation';

    public function up(): void
    {
        // Reprise possible : table deja creee par un premier passage interrompu.
        if (! Schema::hasTable('member_formations')) {
            Schema::create('member_formations', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->string('school', 20);
                // Intitule ecrit par le membre (ecole « Autres » seulement).
                $table->string('label', 120)->nullable();
                $table->timestamps();

                $table->unique(['user_id', 'school']);
                $table->index('school');
            });
        }

        $now = now();
        DB::table('permissions')->insertOrIgnore([
            'key' => self::PERMISSION, 'name' => self::NAME, 'group' => self::GROUP, 'created_at' => $now, 'updated_at' => $now,
        ]);
        $permission = DB::table('permissions')->where('key', self::PERMISSION)->value('id');
        foreach (DB::table('roles')->whereIn('key', self::ROLES)->pluck('id') as $roleId) {
            DB::table('permission_role')->insertOrIgnore(['role_id' => $roleId, 'permission_id' => $permission]);
        }
    }

    public function down(): void
    {
        if ($permission = DB::table('permissions')->where('key', self::PERMISSION)->value('id')) {
            DB::table('permission_role')->where('permission_id', $permission)->delete();
            DB::table('permissions')->where('id', $permission)->delete();
        }
        Schema::dropIfExists('member_formations');
    }
};
