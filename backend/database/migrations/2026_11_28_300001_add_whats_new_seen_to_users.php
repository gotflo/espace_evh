<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Presentation des nouveautes (accueil) : la derniere version que le membre a vue, pour qu'elle ne s'affiche qu'une
 * fois par compte, sur tous ses appareils. Additif et reversible.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('whats_new_seen', 20)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('whats_new_seen'));
    }
};
