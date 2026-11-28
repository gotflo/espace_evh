<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\WorshipNote;
use App\Models\WorshipVideo;
use App\Services\WorshipLibrary;
use App\Services\WorshipProgress;
use App\Support\RichText;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * « Mes cultes » : les cultes du dimanche de la chaine de l'eglise et les notes personnelles du membre.
 * Les notes ne sont lues que par leur auteur : aucune autre route ne les montre.
 */
class MyCulteController extends Controller
{
    /** Longueur maximale d'une note (texte brut, comme sur le serveur des devoirs). */
    public const NOTE_MAX = 20000;

    /** Tous les cultes affiches, du plus recent au plus ancien, avec l'etat propre au membre. */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $cultes = WorshipLibrary::forUser($user);

        return response()->json([
            'cultes' => $cultes,
            'live' => collect($cultes)->firstWhere('live', true),
            'notes_count' => WorshipNote::where('user_id', $user->id)->count(),
        ]);
    }

    /** Carte de l'accueil : le direct en cours, sinon le dernier culte. */
    public function latest(Request $request): JsonResponse
    {
        $catalog = WorshipLibrary::catalog();
        $pick = collect($catalog)->first(fn ($c) => collect($c['parts'])->contains(fn ($p) => $p->live_status === 'live')) ?? ($catalog[0] ?? null);
        if (! $pick) {
            return response()->json(['culte' => null]);
        }
        $user = $request->user();
        $views = WorshipLibrary::views($user, array_map(fn ($p) => $p->id, $pick['parts']));
        $hasNote = WorshipNote::where('user_id', $user->id)->where('worship_video_id', $pick['head']->id)->exists();

        return response()->json(['culte' => WorshipLibrary::summary($pick, $views, $hasNote)]);
    }

    /**
     * Un culte : ses parties (lecture et reprise de chacune), sa serie et la note du membre. Un culte retire
     * (masque, supprime de YouTube) reste ouvert a qui y a ecrit une note, sans la video : la note n'est jamais perdue.
     */
    public function show(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $catalog = WorshipLibrary::catalog();
        $culte = WorshipLibrary::find($id, $catalog);
        if ($culte && $culte['head']->id !== $id) {
            // Lien vers une partie : on ouvre le culte entier.
            $id = $culte['head']->id;
        }
        $note = WorshipNote::where('user_id', $user->id)->where('worship_video_id', $id)->first();
        if (! $culte) {
            abort_unless($note, 404, 'Ce culte n’est plus disponible.');
            $video = WorshipVideo::findOrFail($id);

            // Meme forme qu'un culte affiche (l'ecran lit les memes champs), sans video a lire.
            return response()->json(['culte' => [
                'id' => $video->id, 'youtube_id' => $video->youtube_id, 'date' => $video->service_date->toDateString(),
                'started_at' => $video->started_at?->toIso8601String(), 'theme' => $video->theme, 'preacher' => $video->preacher,
                'title' => $video->title, 'duration' => null, 'parts' => 0, 'live' => false, 'embeddable' => false, 'series' => null,
                'watch' => ['percent' => 0, 'completed' => false, 'resume' => null], 'has_note' => true, 'new' => false, 'withdrawn' => true,
                'thumb' => WorshipVideo::storageUrl($video->thumb_small), 'thumb_large' => WorshipVideo::storageUrl($video->thumb_large ?? $video->thumb_small),
            ], 'parts' => [], 'series' => [], 'note' => self::presentNote($note)]);
        }

        $views = WorshipLibrary::views($user, array_map(fn ($p) => $p->id, $culte['parts']));
        $summary = WorshipLibrary::summary($culte, $views, $note !== null);
        $parts = array_map(fn (WorshipVideo $p) => [
            'id' => $p->id,
            'youtube_id' => $p->youtube_id,
            'number' => count($culte['parts']) > 1 ? $p->part_number : null,
            'duration' => $p->duration_seconds,
            'started_at' => $p->started_at?->toIso8601String(),
            'live' => $p->live_status === 'live',
            'embeddable' => $p->embeddable,
            'thumb' => WorshipVideo::storageUrl($p->thumb_small),
            'watch' => WorshipLibrary::partWatch($p, $views->get($p->id)),
        ], $culte['parts']);

        // Les autres dimanches de la serie, dans l'ordre.
        $series = [];
        if ($culte['series']) {
            $siblings = collect($catalog)->filter(fn ($c) => ($c['series']['key'] ?? null) === $culte['series']['key'])
                ->sortBy(fn ($c) => $c['head']->started_at)->values();
            $siblingViews = WorshipLibrary::views($user, $siblings->flatMap(fn ($c) => array_map(fn ($p) => $p->id, $c['parts']))->all());
            $series = $siblings->map(fn ($c) => [
                'id' => $c['head']->id,
                'date' => $c['head']->service_date->toDateString(),
                'theme' => $c['head']->theme,
                'thumb' => WorshipVideo::storageUrl($c['head']->thumb_small),
                'completed' => WorshipLibrary::watch($c['parts'], $siblingViews)['completed'],
                'current' => $c['head']->id === $id,
            ])->all();
        }

        return response()->json(['culte' => $summary, 'parts' => $parts, 'series' => $series, 'note' => self::presentNote($note)]);
    }

    /** Signal du lecteur integre (une partie d'un culte affiche, pas pendant le direct). */
    public function progress(Request $request, WorshipVideo $video): JsonResponse
    {
        abort_unless($video->isVisible(), 404, 'Ce culte n’est plus disponible.');
        abort_if($video->live_status === 'live', 422, 'Le direct est en cours : la lecture sera suivie une fois terminé.');
        $data = $request->validate([
            'segments' => ['nullable', 'array', 'max:500'],
            'segments.*' => ['array', 'size:2'],
            'segments.*.*' => ['numeric', 'min:0', 'max:43200'],
            'position' => ['nullable', 'numeric', 'min:0', 'max:43200'],
            'duration' => ['nullable', 'numeric', 'min:0', 'max:43200'],
            'seeks' => ['nullable', 'integer', 'min:0', 'max:1000'],
            'skipped' => ['nullable', 'numeric', 'min:0', 'max:43200'],
            'rate' => ['nullable', 'numeric', 'min:0.1', 'max:16'],
        ]);
        $view = WorshipProgress::record($video, $request->user(), $data);
        $state = WorshipLibrary::partWatch($video->refresh(), $view);

        return response()->json(['percent' => $state['percent'], 'video_completed' => $state['completed'], 'status' => $state['completed'] ? 'done' : 'in_progress']);
    }

    /** Toutes mes notes (le carnet), du culte le plus recent au plus ancien. */
    public function notes(Request $request): JsonResponse
    {
        $notes = WorshipNote::where('user_id', $request->user()->id)->with('video')->get()
            ->filter(fn (WorshipNote $n) => $n->video !== null)
            ->sortByDesc(fn (WorshipNote $n) => $n->video->started_at)
            ->values()
            ->map(fn (WorshipNote $n) => [
                'culte' => [
                    'id' => $n->video->id,
                    'date' => $n->video->service_date->toDateString(),
                    'theme' => $n->video->theme,
                    'preacher' => $n->video->preacher,
                    'thumb' => WorshipVideo::storageUrl($n->video->thumb_small),
                    'withdrawn' => ! $n->video->isVisible() || $n->video->part_of_id !== null,
                ],
            ] + self::presentNote($n));

        return response()->json(['notes' => $notes]);
    }

    /** Enregistre (ou efface, si vide) ma note sur un culte. Enregistrement automatique pendant la saisie. */
    public function saveNote(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $request->validate(['doc' => ['present', 'nullable', 'array']]);
        $culte = WorshipLibrary::find($id);
        $existing = WorshipNote::where('user_id', $user->id)->where('worship_video_id', $id)->first();
        // On n'ecrit que sur un culte affiche (sa premiere partie) ; une note deja ecrite reste modifiable.
        abort_unless(($culte && $culte['head']->id === $id) || $existing, 404, 'Ce culte n’est plus disponible.');

        [$doc, $text] = $request->input('doc') === null ? [null, ''] : RichText::clean($request->input('doc'), self::NOTE_MAX, 'doc');
        if ($doc === null) {
            $existing?->delete();

            return response()->json(['note' => null]);
        }
        $note = WorshipNote::updateOrCreate(
            ['user_id' => $user->id, 'worship_video_id' => $id],
            ['body' => $doc, 'body_text' => $text],
        );

        return response()->json(['note' => self::presentNote($note)]);
    }

    /** @return array<string, mixed>|null */
    private static function presentNote(?WorshipNote $note): ?array
    {
        return $note ? ['doc' => $note->body, 'text' => $note->body_text, 'updated_at' => $note->updated_at?->toIso8601String()] : null;
    }
}
