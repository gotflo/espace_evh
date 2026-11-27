<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Inscription mise en attente par le pasteur : elle quitte « Validations » pour « Inscriptions en attente », d'ou il
 * la valide ou la rejette plus tard. Rien ne change pour la personne (approval_status reste « pending », aucun
 * message) : seules ces deux colonnes, lues par le pasteur, le savent. Additif et reversible.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->timestamp('approval_held_at')->nullable()->after('approval_decided_by');
            $table->unsignedBigInteger('approval_held_by')->nullable()->after('approval_held_at');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['approval_held_at', 'approval_held_by']);
        });
    }
};
