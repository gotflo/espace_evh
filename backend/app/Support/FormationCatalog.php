<?php

namespace App\Support;

/**
 * Écoles de formation que les membres declarent suivre (noms donnes par l'eglise, tels quels). « Autres » demande
 * l'intitule de la formation, ecrit par le membre.
 */
class FormationCatalog
{
    public const SCHOOLS = [
        'eden' => 'Eden',
        'academie' => 'Académie',
        'porteur_de_vie' => 'Porteur de vie',
        'autres' => 'Autres',
    ];

    /** Ecole dont l'intitule est ecrit par le membre. */
    public const OTHER = 'autres';

    /** Longueur maximale de l'intitule d'une autre formation. */
    public const LABEL_MAX = 120;

    /** @return list<array{key: string, label: string}> */
    public static function schools(): array
    {
        return array_map(fn ($key, $label) => ['key' => $key, 'label' => $label], array_keys(self::SCHOOLS), self::SCHOOLS);
    }
}
