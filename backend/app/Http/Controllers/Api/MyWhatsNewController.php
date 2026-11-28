<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Presentation des nouveautes : le membre l'a vue pour cette version (marque des son affichage), elle ne revient
 * plus, sur aucun de ses appareils.
 */
class MyWhatsNewController extends Controller
{
    public function seen(Request $request): JsonResponse
    {
        $data = $request->validate(['release' => ['required', 'string', 'regex:/^[0-9a-z.-]{1,20}$/']]);
        $user = $request->user();
        if ($user->whats_new_seen !== $data['release']) {
            $user->forceFill(['whats_new_seen' => $data['release']])->save();
        }

        return response()->json(['whats_new_seen' => $user->whats_new_seen]);
    }
}
