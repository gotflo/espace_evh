<?php

namespace App\Services;

use App\Models\User;
use App\Models\WorshipNote;
use App\Models\WorshipVideo;
use App\Models\WorshipView;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

/**
 * « Mes cultes » cote membre : les cultes affiches (une tete et ses parties), leurs series, et l'etat propre
 * a chaque membre (vu, en cours, reprise, note, nouveau). Le catalogue commun est garde en cache tant que la
 * table ne change pas : quand toute l'eglise ouvre l'application apres le culte, il n'est calcule qu'une fois.
 */
class WorshipLibrary
{
    private const VERSION_KEY = 'cultes:catalog-version';

    /** Les videos viennent de changer : le catalogue sera recalcule a la prochaine lecture. */
    public static function touch(): void
    {
        Cache::forever(self::VERSION_KEY, (string) microtime(true));
    }

    /** Un culte de moins de 7 jours, ni ouvert ni annote, porte la pastille « Nouveau ». */
    private const NEW_DAYS = 7;

    /**
     * Catalogue commun : cultes du plus recent au plus ancien.
     *
     * @return list<array{head: WorshipVideo, parts: list<WorshipVideo>, series: ?array{key: string, size: int, index: int}}>
     */
    public static function catalog(): array
    {
        // Version posee a chaque ecriture de la synchronisation (deux changements dans la meme seconde ne
        // laissent pas un catalogue perime), et etat de la table pour toute autre ecriture.
        $version = WorshipVideo::query()->selectRaw('count(*) as c, max(updated_at) as u')->first();
        $key = 'cultes:catalog:'.md5(Cache::get(self::VERSION_KEY, '').'|'.($version->c ?? 0).'|'.($version->u ?? ''));
        // Le cache ne garde que des valeurs simples (le serveur refuse de recreer des objets lus dans le cache) :
        // les lignes de la table, remises en modeles a chaque lecture.
        $rows = Cache::remember($key, 600, fn () => WorshipVideo::visible()->orderByDesc('started_at')->orderByDesc('id')->get()
            ->map(fn (WorshipVideo $v) => $v->getAttributes())->all());

        return self::build(WorshipVideo::hydrate($rows));
    }

    /**
     * @param  Collection<int, WorshipVideo>  $videos
     * @return list<array{head: WorshipVideo, parts: list<WorshipVideo>, series: ?array{key: string, size: int, index: int}}>
     */
    private static function build(Collection $videos): array
    {
        $parts = $videos->whereNotNull('part_of_id')->groupBy('part_of_id');
        $heads = $videos->whereNull('part_of_id')->values();

        // Series : meme theme sur au moins deux dimanches differents.
        $series = [];
        foreach ($heads->whereNotNull('series_key')->groupBy('series_key') as $seriesKey => $items) {
            $dates = $items->sortBy('started_at')->values();
            if ($dates->pluck('service_date')->map(fn ($d) => $d->toDateString())->unique()->count() < 2) {
                continue;
            }
            foreach ($dates as $i => $h) {
                $series[$h->id] = ['key' => (string) $seriesKey, 'size' => $dates->count(), 'index' => $i + 1];
            }
        }

        return $heads->map(fn (WorshipVideo $h) => [
            'head' => $h,
            'parts' => collect([$h])->merge(($parts[$h->id] ?? collect())->sortBy('part_number'))->values()->all(),
            'series' => $series[$h->id] ?? null,
        ])->all();
    }

    /**
     * Les cultes pour ce membre.
     *
     * @return list<array<string, mixed>>
     */
    public static function forUser(User $user): array
    {
        $catalog = self::catalog();
        $ids = collect($catalog)->flatMap(fn ($c) => array_map(fn ($p) => $p->id, $c['parts']))->all();
        $views = self::views($user, $ids);
        $notes = WorshipNote::where('user_id', $user->id)->pluck('updated_at', 'worship_video_id');

        return array_map(fn ($c) => self::summary($c, $views, $notes->has($c['head']->id)), $catalog);
    }

    /**
     * Le culte dont $id est la tete (ou une partie), tel que le membre le voit ; null s'il n'est pas affiche.
     *
     * @param  list<array<string, mixed>>|null  $catalog  catalogue deja lu pendant cette requete
     */
    public static function find(int $id, ?array $catalog = null): ?array
    {
        foreach ($catalog ?? self::catalog() as $c) {
            foreach ($c['parts'] as $p) {
                if ($p->id === $id) {
                    return $c;
                }
            }
        }

        return null;
    }

    /**
     * @param  array{head: WorshipVideo, parts: list<WorshipVideo>, series: ?array}  $c
     * @param  Collection<int, WorshipView>  $views
     * @return array<string, mixed>
     */
    public static function summary(array $c, Collection $views, bool $hasNote): array
    {
        $head = $c['head'];
        $parts = $c['parts'];
        $live = collect($parts)->contains(fn ($p) => $p->live_status === 'live');
        $durations = array_map(fn ($p) => (int) $p->duration_seconds, $parts);
        $watch = self::watch($parts, $views);
        $touched = collect($parts)->contains(fn ($p) => $views->has($p->id));
        $today = now()->setTimezone(WorshipSync::TZ)->startOfDay();

        return [
            'id' => $head->id,
            'youtube_id' => $head->youtube_id,
            'date' => $head->service_date->toDateString(),
            'started_at' => $head->started_at?->toIso8601String(),
            'theme' => $head->theme,
            'preacher' => $head->preacher,
            'title' => $head->title,
            'duration' => in_array(0, $durations, true) ? null : array_sum($durations),
            'parts' => count($parts),
            'thumb' => WorshipVideo::storageUrl($head->thumb_small),
            'thumb_large' => WorshipVideo::storageUrl($head->thumb_large ?? $head->thumb_small),
            'live' => $live,
            'embeddable' => collect($parts)->every(fn ($p) => $p->embeddable),
            'series' => $c['series'],
            'watch' => $watch,
            'has_note' => $hasNote,
            'new' => ! $live && ! $touched && ! $hasNote
                && Carbon::parse($head->service_date->toDateString(), WorshipSync::TZ)->greaterThan($today->copy()->subDays(self::NEW_DAYS)),
        ];
    }

    /**
     * Avancement sur l'ensemble du culte (toutes ses parties) et endroit ou reprendre.
     *
     * @param  list<WorshipVideo>  $parts
     * @param  Collection<int, WorshipView>  $views
     * @return array{percent: int, completed: bool, resume: ?array{part: int, at: int}}
     */
    public static function watch(array $parts, Collection $views): array
    {
        $total = 0;
        $seen = 0;
        $completed = true;
        $resume = null;
        $before = false; // une partie precedente a deja ete regardee
        foreach ($parts as $p) {
            $duration = (int) $p->duration_seconds;
            $view = $views->get($p->id);
            $done = (bool) $view?->completed_at;
            $total += $duration;
            $seen += $done ? $duration : min($duration, (int) ($view?->watched_seconds ?? 0));
            $completed = $completed && $done;
            if ($resume === null && ! $done && ($view?->last_position > 10 || $before)) {
                $resume = ['part' => $p->id, 'at' => (int) ($view?->last_position ?? 0)];
            }
            $before = $before || ($view !== null && ($done || $view->last_position > 10));
        }
        if ($total === 0 || $parts === []) {
            $completed = false;
        }
        $percent = $completed ? 100 : ($total > 0 ? (int) min(99, floor($seen / $total * 100)) : 0);

        return ['percent' => $percent, 'completed' => $completed, 'resume' => $resume];
    }

    /**
     * @param  list<int>  $ids
     * @return Collection<int, WorshipView>
     */
    public static function views(User $user, array $ids): Collection
    {
        return $ids === [] ? collect() : WorshipView::where('user_id', $user->id)->whereIn('worship_video_id', $ids)
            ->get(['worship_video_id', 'watched_seconds', 'last_position', 'completed_at'])->keyBy('worship_video_id');
    }

    /** Etat de lecture d'une partie (lecteur). @return array{percent: int, completed: bool, resume_at: int} */
    public static function partWatch(WorshipVideo $part, ?WorshipView $view): array
    {
        $duration = (int) $part->duration_seconds;
        $done = (bool) $view?->completed_at;

        return [
            'percent' => $done ? 100 : ($duration > 0 ? (int) min(99, floor(((int) $view?->watched_seconds) / $duration * 100)) : 0),
            'completed' => $done,
            'resume_at' => $view && ! $done ? (int) $view->last_position : 0,
        ];
    }
}
