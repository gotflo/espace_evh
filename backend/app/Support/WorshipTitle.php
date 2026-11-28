<?php

namespace App\Support;

use Illuminate\Support\Str;

/**
 * Titres des videos de la chaine (« THEME | Pasteur X | 22/11/2026 », « THEME l APOTRE X l 11-10-2026 »,
 * « THEME I Apotre X ») : le theme et le predicateur sont seulement DECOUPES du titre publie, jamais inventes
 * ni recrits. La date du titre est ignoree (elle est parfois fausse : seule compte la date reelle du direct).
 */
class WorshipTitle
{
    /** Mots qui annoncent un predicateur. */
    private const TITLES = '(?:pasteur|pasteure|pst|pastor|ap[ôo]tre|apotre|fr[èe]re|s(?:œ|oe)ur|r[ée]v[ée]rend|r[ée]v|proph[èe]te|[ée]vang[ée]liste|docteur|dr|bishop|[ée]v[êe]que|ancien|diacre)\b';

    /** Une date seule (22/11/2026, 11-10-2026, 05.04.26). */
    private const DATE = '\d{1,2}\s*[-\/.]\s*\d{1,2}\s*[-\/.]\s*\d{2,4}';

    /**
     * @return array{theme: string, preacher: ?string}
     */
    public static function parse(string $title): array
    {
        $title = trim((string) preg_replace('/\s+/u', ' ', $title));
        $parts = preg_split('/\s*[|｜]\s*/u', $title) ?: [$title];
        if (count($parts) === 1) {
            // Sans barre verticale : la chaine separe parfois avec un « l » ou un « I » isole.
            $parts = preg_split('/\s+[lI]\s+/u', $title) ?: [$title];
        } else {
            // « Pasteur Abraham Andebi I 05/04/2026 » : la date collee par un « I » est retiree.
            $parts = array_map(fn ($p) => (string) preg_replace('/\s+[lI]\s+'.self::DATE.'$/u', '', $p), $parts);
        }
        // Bords nettoyes caractere par caractere (trim() couperait un caractere accentue ou un emoji en deux).
        $parts = array_values(array_filter(
            array_map(fn ($p) => (string) preg_replace('/^[\s\-–—·:,]+|[\s\-–—·:,]+$/u', '', $p), $parts),
            fn ($p) => $p !== '' && ! preg_match('/^'.self::DATE.'$/u', $p),
        ));
        if ($parts === []) {
            return ['theme' => $title !== '' ? $title : 'Culte', 'preacher' => null];
        }

        // Rediffusion du message seul : « Message - THEME ».
        $theme = (string) preg_replace('/^message\s*[-–:]\s*/iu', '', $parts[0]);
        $theme = $theme !== '' ? $theme : $parts[0];

        $preacher = null;
        $rest = array_slice($parts, 1);
        foreach ($rest as $p) {
            if (preg_match('/^'.self::TITLES.'/iu', $p)) {
                $preacher = $p;
                break;
            }
        }
        if ($preacher === null && $rest !== []) {
            $preacher = end($rest);
        }
        if ($preacher !== null && mb_strlen($preacher) > 80) {
            $preacher = null; // une phrase, pas un nom
        }

        return ['theme' => Str::limit($theme, 297), 'preacher' => $preacher !== null ? Str::limit($preacher, 157) : null];
    }

    /**
     * Cle de serie : le theme sans accents, ponctuation ni numero de partie. Deux dimanches au meme theme
     * (« L'ART DE … », « L'ART DE … (PART 2) ») ont la meme cle.
     */
    public static function seriesKey(string $theme): ?string
    {
        $key = Str::lower(Str::ascii($theme));
        $key = (string) preg_replace('/\(?\b(?:part(?:ie)?|pt)\.?\s*\d+\s*\)?/u', ' ', $key);
        $key = (string) preg_replace('/\b\d+\s*(?:e|eme|er|ere)\s+partie\b/u', ' ', $key);
        $key = (string) preg_replace('/\(\s*suite\s*\)/u', ' ', $key);
        $key = trim((string) preg_replace('/[^a-z0-9]+/', ' ', $key));

        return mb_strlen($key) >= 4 ? mb_substr($key, 0, 191) : null;
    }
}
