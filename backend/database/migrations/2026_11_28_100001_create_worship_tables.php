<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * « Mes cultes » : les cultes du dimanche recuperes sur la chaine YouTube de l'eglise, le suivi de lecture de
 * chaque membre (memes regles que les exercices video : passages reellement lus, reprise) et ses notes
 * personnelles (texte enrichi, lues par lui seul). Additif et reversible : aucune table existante n'est touchee.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('worship_videos', function (Blueprint $table) {
            $table->id();
            $table->string('youtube_id', 11)->unique();
            // Titre tel que publie sur YouTube ; theme et predicateur en sont tires (rien n'est invente).
            $table->string('title', 300);
            $table->string('theme', 300);
            $table->string('preacher', 160)->nullable();
            // Theme normalise : les dimanches au meme theme forment une serie.
            $table->string('series_key', 191)->nullable()->index();
            // Debut reel du direct (sinon date de publication) et jour du culte a l'heure de Chicoutimi.
            $table->timestamp('started_at')->nullable();
            $table->date('service_date')->index();
            $table->unsignedInteger('duration_seconds')->nullable();
            $table->boolean('was_live')->default(false);
            // live = en cours de diffusion, upcoming = programme (pas encore affiche), none = termine ou simple video.
            $table->string('live_status', 10)->default('none');
            $table->boolean('embeddable')->default(true);
            // Retiree de YouTube (privee, supprimee) : plus affichee.
            $table->boolean('available')->default(true);
            $table->string('source', 10)->default('channel'); // channel | manual
            // Pourquoi la regle automatique l'ecarte (null = c'est un culte du dimanche) : not_sunday, not_live, too_short.
            $table->string('auto_reason', 20)->nullable();
            // Choix du compte de gestion, prioritaire sur la regle : added (affichee) ou hidden (masquee).
            $table->string('decision', 10)->nullable();
            // Direct coupe puis relance le meme dimanche : les parties suivantes pointent vers la premiere.
            $table->foreignId('part_of_id')->nullable()->constrained('worship_videos')->nullOnDelete();
            $table->unsignedTinyInteger('part_number')->default(1);
            // Miniatures hebergees sur la plateforme (grande et petite) et l'adresse YouTube d'ou elles viennent.
            $table->string('thumb_large')->nullable();
            $table->string('thumb_small')->nullable();
            $table->string('thumb_source')->nullable();
            $table->timestamp('thumb_fetched_at')->nullable();
            $table->timestamps();

            $table->index(['decision', 'auto_reason']);
        });

        Schema::create('worship_views', function (Blueprint $table) {
            $table->id();
            $table->foreignId('worship_video_id')->constrained('worship_videos')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->json('segments')->nullable();
            $table->unsignedInteger('watched_seconds')->default(0);
            $table->unsignedInteger('last_position')->default(0);
            $table->unsignedInteger('max_position')->default(0);
            $table->unsignedSmallInteger('seek_count')->default(0);
            $table->unsignedInteger('skipped_seconds')->default(0);
            $table->decimal('max_rate', 3, 2)->default(1);
            $table->timestamp('started_at')->nullable();
            $table->timestamp('last_heartbeat_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();

            $table->unique(['worship_video_id', 'user_id']);
            $table->index('user_id');
        });

        Schema::create('worship_notes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            // Le culte (sa premiere partie).
            $table->foreignId('worship_video_id')->constrained('worship_videos')->cascadeOnDelete();
            $table->json('body');
            $table->text('body_text');
            $table->timestamps();

            $table->unique(['user_id', 'worship_video_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('worship_notes');
        Schema::dropIfExists('worship_views');
        Schema::dropIfExists('worship_videos');
    }
};
