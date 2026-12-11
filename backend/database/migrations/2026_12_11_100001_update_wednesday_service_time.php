<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Mercredi de l'intercession : de 18 h 45 a 20 h 30 (au lieu de 19 h 30, sans heure de fin), comme sur le
 * site de l'eglise et le site de la Nuit de Gloire.
 * Seul le rendez-vous d'origine encore a 19 h 30 est modifie : un horaire deja change par un pasteur n'est
 * jamais ecrase. Retour arriere possible (memes conditions). Migration autonome : aucune classe de l'application.
 */
return new class extends Migration
{
    private const WEDNESDAY = "Mercredi de l'intercession";

    public function up(): void
    {
        $this->move('19:30', null, '18:45', '20:30');
    }

    public function down(): void
    {
        $this->move('18:45', '20:30', '19:30', null);
    }

    /** Debut et fin (meme jour) du rendez-vous hebdomadaire encore a [$fromStart, $fromEnd]. */
    private function move(string $fromStart, ?string $fromEnd, string $toStart, ?string $toEnd): void
    {
        DB::table('events')->where('title', self::WEDNESDAY)->where('recurrence', 'weekly')->where('remind_all', true)
            ->get(['id', 'starts_at', 'ends_at'])
            ->each(function ($e) use ($fromStart, $fromEnd, $toStart, $toEnd) {
                $start = substr((string) $e->starts_at, 11, 5);
                $end = $e->ends_at ? substr((string) $e->ends_at, 11, 5) : null;
                if ($start !== $fromStart || $end !== $fromEnd) {
                    return;
                }
                $day = substr((string) $e->starts_at, 0, 10);
                DB::table('events')->where('id', $e->id)->update([
                    'starts_at' => $day.' '.$toStart.':00',
                    'ends_at' => $toEnd ? $day.' '.$toEnd.':00' : null,
                    'updated_at' => now(),
                ]);
            });
    }
};
