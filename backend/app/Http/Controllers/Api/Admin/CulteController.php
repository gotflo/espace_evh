<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\WorshipVideo;
use App\Services\WorshipSync;
use App\Services\YouTubeError;
use App\Support\Audit;
use App\Support\YouTube;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\ValidationException;

/**
 * Cultes du dimanche, pour le compte de gestion seulement (middleware platform.manager) : etat de la chaine
 * suivie, verification immediate, et controle du tri automatique (ajouter une video ecartee, masquer un culte,
 * ajouter une video a la main). Les notes des membres n'y apparaissent jamais.
 */
class CulteController extends Controller
{
    public function index(): JsonResponse
    {
        $videos = WorshipVideo::orderByDesc('started_at')->orderByDesc('id')->get();

        return response()->json([
            'status' => self::status(),
            'videos' => $videos->map(fn (WorshipVideo $v) => self::present($v))->values(),
        ]);
    }

    /** « Vérifier maintenant ». */
    public function sync(): JsonResponse
    {
        $result = (new WorshipSync)->run(! WorshipVideo::query()->exists(), 10);
        if (! empty($result['busy'])) {
            return response()->json(['message' => 'Une vérification est déjà en cours. Réessayez dans un instant.'], 409);
        }

        return response()->json(['message' => $result['ok'] ? 'Chaîne vérifiée.' : (string) $result['error']] + $this->index()->getData(true), $result['ok'] ? 200 : 422);
    }

    /** Ajouter (video ecartee), masquer (culte affiche) ou revenir a la regle automatique. */
    public function decide(Request $request, WorshipVideo $video): JsonResponse
    {
        $data = $request->validate(['decision' => ['present', 'nullable', 'in:added,hidden']], [
            'decision.in' => 'Choix inconnu.',
        ]);
        $old = $video->decision;
        $video->decision = $data['decision'];
        // Culte qui (re)devient visible sans grande image : elle est telechargee tout de suite.
        if ($video->isVisible() && ! $video->thumb_large) {
            $video->thumb_fetched_at = null;
        }
        $video->save();
        WorshipSync::regroup();
        if ($video->isVisible() && WorshipSync::configured()) {
            (new WorshipSync)->thumbnailsNow();
        }
        Audit::log('cultes.decision', $video, null, ['decision' => $old], ['decision' => $video->decision], ['youtube_id' => $video->youtube_id]);

        return response()->json([
            'message' => match ($video->managerState()) {
                'shown' => 'Le culte est affiché aux membres.',
                'hidden' => 'Le culte est masqué aux membres.',
                default => 'La vidéo suit de nouveau le tri automatique.',
            },
            'video' => self::present($video->refresh()),
        ]);
    }

    /** Ajouter une video a la main (lien YouTube colle). */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate(['url' => ['required', 'string', 'max:500']], [
            'url.required' => 'Collez le lien de la vidéo YouTube.',
        ]);
        $id = YouTube::videoId($data['url']);
        if (! $id) {
            throw ValidationException::withMessages(['url' => 'Ce lien n’est pas celui d’une vidéo YouTube.']);
        }
        try {
            $video = (new WorshipSync)->addManual($id);
        } catch (YouTubeError $e) {
            throw ValidationException::withMessages(['url' => $e->getMessage()]);
        }
        Audit::log('cultes.manual_added', $video, null, [], ['decision' => 'added'], ['youtube_id' => $id]);

        return response()->json(['message' => 'Vidéo ajoutée : elle est affichée aux membres.', 'video' => self::present($video)], 201);
    }

    /** @return array<string, mixed> */
    public static function status(): array
    {
        $last = Cache::get(WorshipSync::STATUS_KEY);

        return [
            'configured' => WorshipSync::configured(),
            'channel' => WorshipSync::channel(),
            'last' => is_array($last) ? [
                'at' => $last['at'] ?? null,
                'ok' => (bool) ($last['ok'] ?? false),
                'error' => $last['error'] ?? null,
            ] : null,
            'sunday' => 'Toutes les 5 minutes de '.WorshipSync::SUNDAY_FROM.' h à '.WorshipSync::SUNDAY_UNTIL.' h',
            'other' => 'Toutes les heures',
        ];
    }

    /** @return array<string, mixed> */
    private static function present(WorshipVideo $v): array
    {
        return [
            'id' => $v->id,
            'youtube_id' => $v->youtube_id,
            'title' => $v->title,
            'theme' => $v->theme,
            'preacher' => $v->preacher,
            'date' => $v->service_date->toDateString(),
            'started_at' => $v->started_at?->toIso8601String(),
            'duration' => $v->duration_seconds,
            'live' => $v->live_status === 'live',
            'upcoming' => $v->live_status === 'upcoming',
            'was_live' => $v->was_live,
            'available' => $v->available,
            'source' => $v->source,
            'decision' => $v->decision,
            'state' => $v->managerState(),
            'reason' => $v->auto_reason ? (WorshipVideo::REASONS[$v->auto_reason] ?? null) : null,
            'part' => $v->part_of_id ? $v->part_number : null,
            'thumb' => WorshipVideo::storageUrl($v->thumb_small),
        ];
    }
}
