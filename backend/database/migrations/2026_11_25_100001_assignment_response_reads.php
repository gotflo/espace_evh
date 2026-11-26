<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Devoir (DS) : « Lu par le pasteur ». Quand le pasteur (droit assignments.feedback) a affiche la reponse d'un membre,
 * le membre le voit sous son devoir ; une reponse modifiee depuis redevient « a lire » pour le pasteur.
 * Additif et reversible.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('assignment_response_reads', function (Blueprint $table) {
            $table->id();
            $table->foreignId('response_id')->constrained('assignment_responses')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            // Auteur de la reponse : sa page se met a jour (pouls personnel) et tout part avec son compte.
            $table->foreignId('member_id')->constrained('users')->cascadeOnDelete();
            $table->timestamp('read_at');
            $table->timestamps();

            $table->unique(['response_id', 'user_id']);
            $table->index('member_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('assignment_response_reads');
    }
};
