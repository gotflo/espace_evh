<?php

namespace App\Models;

use App\Support\FormationCatalog;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Une école de formation suivie par un membre (« Autres » : avec l'intitule qu'il a ecrit). */
class MemberFormation extends Model
{
    protected $fillable = ['user_id', 'school', 'label'];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return array{school: string, name: string, label: ?string, since: ?string} */
    public function present(): array
    {
        return [
            'school' => $this->school,
            'name' => FormationCatalog::SCHOOLS[$this->school] ?? $this->school,
            'label' => $this->school === FormationCatalog::OTHER ? $this->label : null,
            'since' => $this->created_at?->toDateString(),
        ];
    }
}
