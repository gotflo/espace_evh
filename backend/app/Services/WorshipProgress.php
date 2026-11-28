<?php

namespace App\Services;

use App\Models\User;
use App\Models\WorshipVideo;
use App\Models\WorshipView;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * Lecture des cultes dans l'application : memes regles que les exercices video, les devoirs et les ressources
 * des RM (ExerciseProgress::apply : passages reellement lus, avances rapides non comptees, plausibilite par
 * rapport au temps ecoule, « vu » a 95 %), et reprise la ou le membre s'etait arrete.
 */
class WorshipProgress
{
    /** Signal du lecteur pour une partie d'un culte. */
    public static function record(WorshipVideo $video, User $user, array $data): WorshipView
    {
        // Duree donnee par le lecteur de ce membre (celle de YouTube reste la reference commune).
        $duration = ExerciseProgress::memberDuration($video, 'duration_seconds', $data);

        return DB::transaction(fn () => ExerciseProgress::apply(self::lockedView($video, $user), $duration, $data));
    }

    private static function lockedView(WorshipVideo $video, User $user): WorshipView
    {
        $query = fn () => WorshipView::where('worship_video_id', $video->id)->where('user_id', $user->id)->lockForUpdate()->first();
        $view = $query();
        if ($view) {
            return $view;
        }
        try {
            WorshipView::create(['worship_video_id' => $video->id, 'user_id' => $user->id, 'started_at' => now(), 'segments' => []]);
        } catch (UniqueConstraintViolationException) {
            // Deux signaux simultanes : l'autre vient de creer la ligne.
        }

        return $query();
    }
}
