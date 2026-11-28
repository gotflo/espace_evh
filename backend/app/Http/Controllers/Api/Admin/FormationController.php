<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\MemberFormation;
use App\Models\Profile;
use App\Models\Tribe;
use App\Support\FormationCatalog;
use App\Support\MemberScope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Écoles de formation (gestion) : les membres inscrits dans chaque ecole, dans la portee de celui qui regarde
 * (permission formations.view) : toute l'eglise pour les pasteurs, sa ou ses tribus pour le patriarche et l'AP.
 * Un seul appel : l'ecran trie, cherche et filtre lui-meme (quelques centaines de lignes au plus).
 */
class FormationController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $viewer = $request->user();
        abort_unless($viewer->hasPermission('formations.view'), 403, 'Accès refusé.');

        $scoped = fn () => MemberScope::scopeProfiles(Profile::query(), $viewer, 'formations.view')
            ->whereHas('user', fn ($u) => $u->exceptPlatformManagers());
        $inScope = $scoped()->count();
        $profiles = $scoped()->whereIn('user_id', MemberFormation::select('user_id'))
            ->with(['tribe:id,name', 'gem:id,name', 'departments:id', 'user.formations'])
            ->orderBy('first_name')->orderBy('last_name')->get();

        $order = array_flip(array_keys(FormationCatalog::SCHOOLS));
        $counts = array_fill_keys(array_keys(FormationCatalog::SCHOOLS), 0);
        $others = [];
        $members = [];
        foreach ($profiles as $p) {
            $user = $p->user;
            $user->setRelation('profile', $p);
            $entries = $user->formations->filter(fn (MemberFormation $f) => isset($order[$f->school]))
                ->sortBy(fn (MemberFormation $f) => $order[$f->school])->values();
            foreach ($entries as $f) {
                $counts[$f->school]++;
                if ($f->school === FormationCatalog::OTHER && $f->label) {
                    $key = mb_strtolower($f->label);
                    $others[$key] ??= ['label' => $f->label, 'count' => 0];
                    $others[$key]['count']++;
                }
            }
            $members[] = [
                'user_id' => $user->id,
                'name' => $p->full_name,
                'photo_url' => $p->photo_url,
                'tribe' => $p->tribe ? ['id' => $p->tribe->id, 'name' => $p->tribe->name] : null,
                'gem' => $p->gem?->label(),
                'entries' => $entries->map(fn (MemberFormation $f) => $f->present())->all(),
                // La fiche ne s'ouvre que si ce responsable peut la consulter (memes regles que la fiche).
                'can_open' => $viewer->canViewMember($user),
            ];
        }

        // Tribus de la portee (filtre et repartition) : toutes pour les pasteurs, les siennes sinon.
        $tribeIds = $viewer->isChurchWideFor('formations.view') ? null : $viewer->scopesFor('formations.view')['tribe'];
        $tribes = Tribe::query()->when($tribeIds !== null, fn ($q) => $q->whereIn('id', $tribeIds ?: [0]))
            ->orderBy('name')->get(['id', 'name']);
        $perTribe = $scoped()->selectRaw('tribe_id, count(*) as c')->groupBy('tribe_id')->pluck('c', 'tribe_id');

        uasort($others, fn ($a, $b) => [$b['count'], $a['label']] <=> [$a['count'], $b['label']]);

        return response()->json([
            'scope' => $tribeIds === null ? null : $tribes->pluck('name')->values(),
            'in_scope' => $inScope,
            'enrolled' => count($members),
            'schools' => array_map(fn ($s) => $s + ['count' => $counts[$s['key']]], FormationCatalog::schools()),
            'others' => array_values($others),
            'tribes' => $tribes->map(fn (Tribe $t) => ['id' => $t->id, 'name' => $t->name, 'members' => (int) ($perTribe[$t->id] ?? 0)])->values(),
            'members' => $members,
        ]);
    }
}
