<?php

namespace App\Console\Commands;

use App\Services\WorshipSync;
use Illuminate\Console\Command;

/**
 * Verification de la chaine YouTube a la demande (mise en ligne, essai). En temps normal, l'etape « cultes »
 * de app:tick s'en charge seule. --all : toute la chaine et toutes les miniatures manquantes.
 */
class CultesSync extends Command
{
    protected $signature = 'app:cultes-sync {--all : Relire toute la chaîne et télécharger toutes les miniatures manquantes}';

    protected $description = 'Mes cultes : relit la chaîne YouTube de l’église (cultes du dimanche).';

    public function handle(): int
    {
        if (! WorshipSync::configured()) {
            $this->error('Aucune clé YouTube (YOUTUBE_API_KEY) dans le .env.');

            return self::FAILURE;
        }
        $all = (bool) $this->option('all');
        $status = (new WorshipSync)->run($all, $all ? null : 30);
        if (! empty($status['busy'])) {
            $this->warn('Une vérification est déjà en cours.');

            return self::FAILURE;
        }
        if (! $status['ok']) {
            $this->error((string) $status['error']);

            return self::FAILURE;
        }
        $this->info("Chaîne vérifiée : {$status['videos']} vidéo(s) lue(s), {$status['changed']} changement(s), {$status['thumbs']} miniature(s), {$status['units']} unité(s) du quota.");

        return self::SUCCESS;
    }
}
