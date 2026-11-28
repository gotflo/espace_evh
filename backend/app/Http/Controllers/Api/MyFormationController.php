<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\MemberFormation;
use App\Models\User;
use App\Support\FormationCatalog;
use App\Support\PlainText;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Formation (espace du membre) : les écoles de formation qu'il suit, une ou plusieurs ; « Autres » avec
 * l'intitule de la formation. Vues par les pasteurs, le patriarche et l'AP de sa tribu.
 */
class MyFormationController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json(['schools' => FormationCatalog::schools(), 'mine' => self::mine($request->user())]);
    }

    /** Remplace la liste de ses formations (une ecole gardee conserve sa date d'inscription). */
    public function save(Request $request): JsonResponse
    {
        $keys = array_keys(FormationCatalog::SCHOOLS);
        $data = $request->validate([
            'schools' => ['present', 'array', 'max:'.count($keys)],
            'schools.*' => ['string', 'distinct', Rule::in($keys)],
            'other_label' => ['nullable', 'string', 'max:500'],
        ], [
            'schools.*.in' => 'Cette école de formation n’existe pas.',
            'schools.*.distinct' => 'Une école est choisie deux fois.',
        ]);
        $schools = array_values(array_unique($data['schools']));
        $label = (string) PlainText::title(preg_replace('/[\x{0000}-\x{001F}\x{007F}\x{202A}-\x{202E}\x{2066}-\x{2069}]/u', ' ', (string) ($data['other_label'] ?? '')));
        if (in_array(FormationCatalog::OTHER, $schools, true)) {
            if ($label === '') {
                throw ValidationException::withMessages(['other_label' => 'Écrivez l’intitulé de votre formation.']);
            }
            if (mb_strlen($label) > FormationCatalog::LABEL_MAX) {
                throw ValidationException::withMessages(['other_label' => 'L’intitulé ne peut pas dépasser '.FormationCatalog::LABEL_MAX.' caractères.']);
            }
        }

        $user = $request->user();
        DB::transaction(function () use ($user, $schools, $label) {
            MemberFormation::where('user_id', $user->id)->whereNotIn('school', $schools ?: ['-'])->delete();
            foreach ($schools as $school) {
                $row = MemberFormation::firstOrNew(['user_id' => $user->id, 'school' => $school]);
                $row->label = $school === FormationCatalog::OTHER ? $label : null;
                $row->save();
            }
        });

        return response()->json([
            'message' => $schools ? 'Vos formations sont enregistrées.' : 'Aucune formation enregistrée.',
            'mine' => self::mine($user),
        ]);
    }

    /** @return list<array<string, mixed>> */
    private static function mine(User $user): array
    {
        return MemberFormation::where('user_id', $user->id)->orderBy('id')->get()
            ->sortBy(fn (MemberFormation $f) => array_search($f->school, array_keys(FormationCatalog::SCHOOLS), true))
            ->map(fn (MemberFormation $f) => $f->present())->values()->all();
    }
}
