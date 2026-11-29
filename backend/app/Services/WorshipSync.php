<?php

namespace App\Services;

use App\Models\WorshipNote;
use App\Models\WorshipVideo;
use App\Support\ImageOptimizer;
use App\Support\PlatformSettings;
use App\Support\WorshipTitle;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

/**
 * « Mes cultes » : les videos de la chaine YouTube de l'eglise, lues par l'API YouTube Data v3.
 *
 * Regle automatique : un culte est un DIRECT qui a commence un DIMANCHE a l'heure de Chicoutimi (la date du
 * titre n'est jamais utilisee : elle est parfois fausse). Les autres videos sont gardees, « ecartees », et le
 * compte de gestion peut en ajouter une, masquer un culte, ou coller une video a la main.
 *
 * Cout : 1 unite par page de 50 videos de la liste + 1 unite par lot de 50 videos detaillees, soit ~2 unites
 * par verification (10 000 par jour offertes). Le dimanche de 8 h a 14 h et pendant un direct : toutes les
 * 5 minutes (le bandeau « En direct » apparait vite) ; le reste du temps : toutes les heures ; une fois par
 * jour, toute la chaine est relue (titres corriges, videos retirees de YouTube).
 */
class WorshipSync
{
    public const TZ = 'America/Toronto';

    /** Dernier passage (heure, resultat, erreur eventuelle) pour la page du compte de gestion. */
    public const STATUS_KEY = 'cultes:status';

    private const LAST_RUN_KEY = 'cultes:last-run';

    private const LAST_FULL_KEY = 'cultes:last-full';

    private const API = 'https://www.googleapis.com/youtube/v3/';

    /** Un direct plus court est un faux depart (secondes). */
    public const MIN_LIVE_SECONDS = 180;

    /** Miniatures telechargees par passage automatique (le reste suit aux passages suivants). */
    private const THUMBS_PER_RUN = 30;

    /** Pages de 50 videos lues au plus lors d'un parcours complet (2 500 videos). */
    private const MAX_PAGES = 50;

    public const SUNDAY_FROM = 8;

    public const SUNDAY_UNTIL = 14;

    private int $units = 0;

    public static function configured(): bool
    {
        return filled(config('services.youtube.key'));
    }

    public static function channel(): string
    {
        return (string) config('services.youtube.channel', '@vasesdhonneurchicoutimi');
    }

    /** Secondes entre deux verifications a ce moment. */
    public static function interval(?Carbon $now = null): int
    {
        $local = ($now ?? now())->copy()->setTimezone(self::TZ);
        $sundayMorning = $local->isSunday() && $local->hour >= self::SUNDAY_FROM && $local->hour < self::SUNDAY_UNTIL;

        return $sundayMorning || WorshipVideo::where('live_status', 'live')->exists() ? 300 : 3600;
    }

    /** Etape « cultes » de app:tick : verifie la chaine si c'est le moment. */
    public static function tick(): int
    {
        if (! self::configured() || ! PlatformSettings::module('cultes')) {
            return 0;
        }
        $last = (int) Cache::get(self::LAST_RUN_KEY, 0);
        // Marge de 30 s : le passage de app:tick n'arrive pas a la seconde pres.
        if ($last && now()->getTimestamp() - $last < self::interval() - 30) {
            return 0;
        }
        $full = Cache::get(self::LAST_FULL_KEY) !== now()->setTimezone(self::TZ)->toDateString()
            || ! WorshipVideo::query()->exists();

        return (new self)->run($full, self::THUMBS_PER_RUN)['changed'];
    }

    /**
     * Une verification. $full : toute la chaine (sinon les 50 dernieres videos).
     *
     * @return array<string, mixed> etat enregistre (voir STATUS_KEY)
     */
    public function run(bool $full = false, ?int $thumbs = null): array
    {
        $now = now();
        Cache::put(self::LAST_RUN_KEY, $now->getTimestamp(), 86400);
        $status = ['at' => $now->toIso8601String(), 'ok' => false, 'error' => null, 'full' => $full, 'changed' => 0, 'videos' => 0, 'units' => 0, 'thumbs' => 0];
        if (! self::configured()) {
            $status['error'] = 'Aucune clé YouTube n’est enregistrée sur le serveur.';
            Cache::forever(self::STATUS_KEY, $status);

            return $status;
        }
        $lock = Cache::lock('cultes:sync', 300);
        if (! $lock->get()) {
            return ['busy' => true] + (Cache::get(self::STATUS_KEY) ?: $status);
        }
        try {
            $uploads = $this->uploadsPlaylist();
            [$ids, $complete] = $this->playlistIds($uploads, $full ? self::MAX_PAGES : 1);
            $items = $this->videos($ids);
            $seen = [];
            foreach ($items as $item) {
                $seen[] = $item['id'];
                $status['changed'] += $this->upsert($item) ? 1 : 0;
            }
            // Direct en cours qui ne serait plus dans les 50 dernieres : son etat est relu aussi.
            $live = WorshipVideo::where('live_status', '!=', 'none')->whereNotIn('youtube_id', $seen)->pluck('youtube_id')->all();
            if ($live) {
                $found = [];
                foreach ($this->videos($live) as $item) {
                    $seen[] = $found[] = $item['id'];
                    $status['changed'] += $this->upsert($item) ? 1 : 0;
                }
                // Direct programme puis supprime (ou rendu prive) : il n'est plus relu a chaque passage.
                $status['changed'] += WorshipVideo::whereIn('youtube_id', array_diff($live, $found))
                    ->update(['available' => false, 'live_status' => 'none']);
            }
            if ($full && $complete) {
                // Toute la chaine a ete lue : une video de la chaine absente a ete retiree de YouTube (privee, supprimee).
                $status['changed'] += WorshipVideo::where('source', 'channel')->where('available', true)
                    ->whereNotIn('youtube_id', $seen)->update(['available' => false]);
                // Videos ajoutees a la main : verifiees a part.
                $manual = WorshipVideo::where('source', 'manual')->pluck('youtube_id')->all();
                if ($manual) {
                    $found = [];
                    foreach ($this->videos($manual) as $item) {
                        $found[] = $item['id'];
                        $status['changed'] += $this->upsert($item, 'manual') ? 1 : 0;
                    }
                    $status['changed'] += WorshipVideo::where('source', 'manual')->where('available', true)
                        ->whereNotIn('youtube_id', $found)->update(['available' => false]);
                }
                Cache::put(self::LAST_FULL_KEY, now()->setTimezone(self::TZ)->toDateString(), 2 * 86400);
            }
            self::regroup();
            $status['thumbs'] = $this->fetchThumbnails($thumbs);
            $status['videos'] = count($seen);
            $status['ok'] = true;
        } catch (YouTubeError $e) {
            $status['error'] = $e->getMessage();
        } catch (\Throwable $e) {
            report(new \RuntimeException(self::hideKey($e->getMessage())));
            $status['error'] = 'YouTube n’a pas pu être joint. Nouvel essai au prochain passage.';
        } finally {
            $lock->release();
        }
        $status['units'] = $this->units;
        if ($status['changed'] || $status['thumbs']) {
            WorshipLibrary::touch();
        }
        Cache::forever(self::STATUS_KEY, $status);

        return $status;
    }

    /**
     * Ajout a la main par le compte de gestion (lien ou identifiant deja verifies) : la video est lue sur YouTube
     * puis affichee, meme hors de la regle du dimanche.
     *
     * @throws YouTubeError
     */
    public function addManual(string $youtubeId): WorshipVideo
    {
        if (! self::configured()) {
            throw new YouTubeError('Aucune clé YouTube n’est enregistrée sur le serveur.');
        }
        $items = $this->videos([$youtubeId]);
        if ($items === []) {
            throw new YouTubeError('Cette vidéo est introuvable sur YouTube (privée ou supprimée).');
        }
        $existing = WorshipVideo::where('youtube_id', $youtubeId)->first();
        $this->upsert($items[0], $existing?->source ?? 'manual');
        $video = WorshipVideo::where('youtube_id', $youtubeId)->firstOrFail();
        $video->update(['decision' => 'added']);
        self::regroup();
        $this->fetchThumbnails(3);

        return $video->refresh();
    }

    // ---------------------------------------------------------------- API YouTube

    private function uploadsPlaylist(): string
    {
        $key = 'cultes:uploads:'.md5(self::channel());
        $cached = Cache::get($key);
        if (is_string($cached) && $cached !== '') {
            return $cached;
        }
        $handle = self::channel();
        $params = str_starts_with($handle, 'UC') ? ['id' => $handle] : ['forHandle' => $handle];
        $json = $this->get('channels', ['part' => 'contentDetails'] + $params);
        $uploads = $json['items'][0]['contentDetails']['relatedPlaylists']['uploads'] ?? null;
        if (! is_string($uploads) || $uploads === '') {
            throw new YouTubeError('La chaîne '.$handle.' est introuvable sur YouTube.');
        }
        Cache::put($key, $uploads, 30 * 86400);

        return $uploads;
    }

    /**
     * Identifiants des videos de la chaine, les plus recentes d'abord.
     *
     * @return array{0: list<string>, 1: bool} identifiants, liste lue jusqu'au bout
     */
    private function playlistIds(string $playlist, int $pages): array
    {
        $ids = [];
        $token = null;
        for ($page = 0; $page < $pages; $page++) {
            $json = $this->get('playlistItems', array_filter([
                'part' => 'contentDetails', 'playlistId' => $playlist, 'maxResults' => 50, 'pageToken' => $token,
            ]));
            foreach ($json['items'] ?? [] as $item) {
                $id = $item['contentDetails']['videoId'] ?? null;
                if (is_string($id) && preg_match('/^[A-Za-z0-9_-]{11}$/', $id)) {
                    $ids[] = $id;
                }
            }
            $token = $json['nextPageToken'] ?? null;
            if (! $token) {
                return [array_values(array_unique($ids)), true];
            }
        }

        return [array_values(array_unique($ids)), false];
    }

    /**
     * Details des videos, par lots de 50.
     *
     * @param  list<string>  $ids
     * @return list<array<string, mixed>>
     */
    private function videos(array $ids): array
    {
        $out = [];
        foreach (array_chunk(array_values(array_unique($ids)), 50) as $chunk) {
            $json = $this->get('videos', ['part' => 'snippet,liveStreamingDetails,contentDetails,status', 'id' => implode(',', $chunk), 'maxResults' => 50]);
            foreach ($json['items'] ?? [] as $item) {
                if (is_array($item) && isset($item['id'], $item['snippet']) && is_string($item['id'])) {
                    $out[] = $item;
                }
            }
        }

        return $out;
    }

    /** @return array<string, mixed> */
    private function get(string $path, array $params): array
    {
        $this->units++;
        $response = Http::timeout(10)->connectTimeout(5)->acceptJson()
            ->get(self::API.$path, $params + ['key' => (string) config('services.youtube.key')]);
        if ($response->successful()) {
            return (array) $response->json();
        }
        $reason = (string) ($response->json('error.errors.0.reason') ?? $response->json('error.status') ?? '');
        $message = match (true) {
            str_contains($reason, 'quota') => 'Le quota du jour de la clé YouTube est épuisé. Reprise automatique demain.',
            $reason === 'keyInvalid' || str_contains(strtolower((string) $response->json('error.message')), 'api key not valid') => 'La clé YouTube est refusée par Google (clé invalide ou supprimée).',
            $reason === 'accessNotConfigured' || str_contains($reason, 'SERVICE_DISABLED') => 'L’API YouTube Data v3 n’est pas activée pour cette clé.',
            $response->status() === 403 => 'Google refuse cette clé YouTube (restriction ou droits). Vérifiez ses réglages dans Google Cloud.',
            default => 'YouTube a répondu par une erreur ('.$response->status().'). Nouvel essai au prochain passage.',
        };
        throw new YouTubeError($message);
    }

    // ---------------------------------------------------------------- regles

    /**
     * Ce que la plateforme retient d'une video de l'API.
     *
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    public static function attributes(array $item): array
    {
        $snippet = (array) ($item['snippet'] ?? []);
        $live = (array) ($item['liveStreamingDetails'] ?? []);
        $title = trim((string) ($snippet['title'] ?? ''));
        $title = mb_substr($title !== '' ? $title : 'Vidéo', 0, 300);
        $parsed = WorshipTitle::parse($title);

        $broadcast = (string) ($snippet['liveBroadcastContent'] ?? 'none');
        $liveStatus = in_array($broadcast, ['live', 'upcoming'], true) ? $broadcast : 'none';
        $actual = $live['actualStartTime'] ?? null;
        $wasLive = is_string($actual) && $actual !== '';
        $when = $wasLive ? $actual : ($liveStatus === 'upcoming' ? ($live['scheduledStartTime'] ?? null) : null);
        $when = is_string($when) && $when !== '' ? $when : (string) ($snippet['publishedAt'] ?? 'now');
        $started = Carbon::parse($when)->setTimezone(config('app.timezone'));
        $local = $started->copy()->setTimezone(self::TZ);
        $duration = self::seconds((string) ($item['contentDetails']['duration'] ?? ''));

        $reason = match (true) {
            ! $local->isSunday() => 'not_sunday',
            ! $wasLive => 'not_live',
            $liveStatus === 'none' && $duration !== null && $duration < self::MIN_LIVE_SECONDS => 'too_short',
            default => null,
        };

        return [
            'title' => $title,
            'theme' => $parsed['theme'],
            'preacher' => $parsed['preacher'],
            'series_key' => WorshipTitle::seriesKey($parsed['theme']),
            'started_at' => $started,
            'service_date' => $local->toDateString(),
            'duration_seconds' => $duration,
            'was_live' => $wasLive,
            'live_status' => $liveStatus,
            'embeddable' => (bool) ($item['status']['embeddable'] ?? true),
            'auto_reason' => $reason,
            'thumb_source' => self::bestThumbnail((array) ($snippet['thumbnails'] ?? [])),
        ];
    }

    /** Duree ISO 8601 (PT2H48M41S) en secondes ; null pour un direct en cours (P0D). */
    public static function seconds(string $iso): ?int
    {
        if (! preg_match('/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/', $iso, $m)) {
            return null;
        }
        $total = (int) ($m[1] ?? 0) * 86400 + (int) ($m[2] ?? 0) * 3600 + (int) ($m[3] ?? 0) * 60 + (int) ($m[4] ?? 0);

        return $total > 0 ? $total : null;
    }

    /** @param array<string, mixed> $thumbnails */
    private static function bestThumbnail(array $thumbnails): ?string
    {
        foreach (['maxres', 'standard', 'high', 'medium', 'default'] as $size) {
            $url = $thumbnails[$size]['url'] ?? null;
            if (is_string($url) && preg_match('#^https://i\d?\.ytimg\.com/#', $url)) {
                return mb_substr($url, 0, 255);
            }
        }

        return null;
    }

    /** Enregistre la video ; vrai si quelque chose a change. */
    private function upsert(array $item, string $source = 'channel'): bool
    {
        $data = self::attributes($item);
        $video = WorshipVideo::firstOrNew(['youtube_id' => $item['id']]);
        if (! $video->exists) {
            $video->source = $source;
        }
        $wasLiveNow = $video->live_status === 'live';
        $video->fill($data);
        $video->available = true;
        // Nouvelle image, ou direct qui vient de se terminer (l'image definitive est souvent posee a ce moment) :
        // la miniature est telechargee a nouveau.
        if ($video->isDirty('thumb_source') || ($wasLiveNow && $video->live_status === 'none')) {
            $video->thumb_fetched_at = null;
        }
        $dirty = $video->isDirty();
        if ($dirty) {
            $video->save();
        }

        return $dirty;
    }

    /**
     * Cultes et parties : les videos affichees du meme jour et du meme theme forment un culte (direct coupe puis
     * relance), la premiere en est la tete. Si la tete change (premiere partie masquee...), les notes des membres
     * la suivent : aucune note ne disparait.
     */
    public static function regroup(): void
    {
        $visible = WorshipVideo::visible()->orderBy('started_at')->orderBy('id')
            ->get(['id', 'service_date', 'series_key', 'part_of_id', 'part_number', 'started_at']);
        $groups = $visible->groupBy(fn (WorshipVideo $v) => $v->service_date->toDateString().'|'.($v->series_key ?? '#'.$v->id));

        $heads = $groups->map(fn ($items) => (int) $items->first()->id)->values()->all();

        DB::transaction(function () use ($visible, $groups, $heads) {
            foreach ($groups as $items) {
                $items = $items->values();
                $head = $items->first();
                // Anciennes tetes des videos de ce culte qui ne sont plus la tete d'aucun culte : leurs notes suivent.
                $previous = $items->map(fn (WorshipVideo $v) => (int) ($v->part_of_id ?? $v->id))->unique();
                foreach ($previous as $old) {
                    if ($old !== (int) $head->id && ! in_array($old, $heads, true)) {
                        self::moveNotes($old, (int) $head->id);
                    }
                }
                foreach ($items as $i => $v) {
                    $partOf = $i === 0 ? null : (int) $head->id;
                    if ($v->part_of_id !== $partOf || (int) $v->part_number !== $i + 1) {
                        WorshipVideo::whereKey($v->id)->update(['part_of_id' => $partOf, 'part_number' => $i + 1]);
                    }
                }
            }
            // Plus affichee : elle n'est plus une partie d'un culte.
            WorshipVideo::whereNotIn('id', $visible->pluck('id'))
                ->where(fn ($q) => $q->whereNotNull('part_of_id')->orWhere('part_number', '!=', 1))
                ->update(['part_of_id' => null, 'part_number' => 1]);
        });
        WorshipLibrary::touch();
    }

    /** Notes rattachees a l'ancienne tete d'un culte : reportees sur la nouvelle (fusionnees si besoin). */
    private static function moveNotes(int $from, int $to): void
    {
        foreach (WorshipNote::where('worship_video_id', $from)->get() as $note) {
            $target = WorshipNote::where('worship_video_id', $to)->where('user_id', $note->user_id)->first();
            if (! $target) {
                $note->update(['worship_video_id' => $to]);

                continue;
            }
            $body = $target->body;
            $body['content'] = array_merge($body['content'] ?? [], [['type' => 'horizontalRule']], $note->body['content'] ?? []);
            $target->update(['body' => $body, 'body_text' => trim($target->body_text."\n\n".$note->body_text)]);
            $note->delete();
        }
    }

    // ---------------------------------------------------------------- miniatures

    /** Miniatures manquantes des cultes affiches, tout de suite (choix du compte de gestion). */
    public function thumbnailsNow(int $max = 3): int
    {
        $done = $this->fetchThumbnails($max);
        WorshipLibrary::touch();

        return $done;
    }

    /** Miniatures hebergees sur la plateforme (les telephones des membres ne contactent pas YouTube pour les listes). */
    private function fetchThumbnails(?int $max): int
    {
        // Passage automatique : 25 s au plus, et arret apres 3 echecs de suite (reseau coupe) ; le reste suit.
        $budget = $max !== null ? 25.0 : null;
        $max ??= PHP_INT_MAX;
        $done = 0;
        $failures = 0;
        $started = microtime(true);
        // D'abord les cultes affiches (grande et petite image), puis les autres videos (petite image, pour la gestion).
        foreach ([true, false] as $shown) {
            // Jamais telechargee, ou echec precedent (culte affiche : grande image manquante) : nouvel essai le lendemain.
            $missing = fn ($m) => $shown ? $m->whereNull('thumb_small')->orWhereNull('thumb_large') : $m->whereNull('thumb_small');
            $query = WorshipVideo::whereNotNull('thumb_source')->where('available', true)
                ->where(fn ($q) => $q->whereNull('thumb_fetched_at')
                    ->orWhere(fn ($w) => $w->where('thumb_fetched_at', '<', now()->subDay())->where($missing)))
                ->orderByDesc('started_at');
            $shown ? $query->visible() : $query->whereNotIn('id', WorshipVideo::visible()->select('id'));
            foreach ($query->limit(max(0, $max - $done))->get() as $video) {
                if ($done >= $max || $failures >= 3 || ($budget && microtime(true) - $started > $budget)) {
                    return $done;
                }
                $ok = $this->fetchThumbnail($video, $shown);
                $done += $ok ? 1 : 0;
                $failures = $ok ? 0 : $failures + 1;
            }
        }

        return $done;
    }

    private function fetchThumbnail(WorshipVideo $video, bool $large): bool
    {
        $stored = null;
        foreach (self::thumbnailCandidates($video) as $url) {
            try {
                $response = Http::timeout(8)->connectTimeout(4)->get($url);
            } catch (\Throwable) {
                return false; // YouTube injoignable : nouvel essai au passage suivant
            }
            $stored = $response->successful() ? ImageOptimizer::storeVideoThumbnail($response->body(), 'cultes', $large) : null;
            // Image annoncee absente (404) ou illisible : version standard suivante. Autre erreur : on s'arrete la.
            if ($stored || ! ($response->successful() || in_array($response->status(), [404, 410], true))) {
                break;
            }
        }
        // Image absente ou illisible : pas de nouvel essai a chaque passage, mais le lendemain (voir fetchThumbnails).
        $old = [$video->thumb_large, $video->thumb_small];
        $video->forceFill([
            'thumb_fetched_at' => now(),
            'thumb_large' => $stored['large'] ?? ($stored ? null : $video->thumb_large),
            'thumb_small' => $stored['small'] ?? $video->thumb_small,
        ])->save();
        if ($stored) {
            Storage::disk('public')->delete(array_values(array_filter(array_diff($old, [$video->thumb_large, $video->thumb_small]))));
        }

        return $stored !== null;
    }

    /**
     * L'image annoncee par YouTube, puis les versions standard de la meme video : une image « maxres » annoncee
     * manque parfois (404, constate le 28/11 sur deux cultes de 2023 et 2024) alors que hqdefault existe toujours.
     *
     * @return array<int, string>
     */
    private static function thumbnailCandidates(WorshipVideo $video): array
    {
        $urls = [(string) $video->thumb_source];
        if (preg_match('/^[A-Za-z0-9_-]{11}$/', (string) $video->youtube_id)) {
            foreach (['sddefault', 'hqdefault'] as $name) {
                $urls[] = "https://i.ytimg.com/vi/{$video->youtube_id}/{$name}.jpg";
            }
        }

        return array_values(array_unique(array_filter($urls)));
    }

    /** Messages d'erreur : la cle n'y apparait jamais. */
    private static function hideKey(string $text): string
    {
        $key = (string) config('services.youtube.key');

        return $key !== '' ? str_replace($key, '***', $text) : $text;
    }
}
