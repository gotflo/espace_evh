<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Video de la chaine YouTube de l'eglise. Un « culte » est une video affichee sans part_of_id (sa premiere
 * partie) ; un direct coupe puis relance le meme dimanche donne des parties suivantes (part_of_id).
 *
 * Affichee = disponible, deja commencee, et soit ajoutee par le compte de gestion, soit retenue par la regle
 * automatique (direct du dimanche) sans avoir ete masquee.
 */
class WorshipVideo extends Model
{
    public const REASONS = [
        'not_sunday' => 'Pas un dimanche',
        'not_live' => 'Pas un direct',
        'too_short' => 'Trop court',
    ];

    protected $fillable = [
        'youtube_id', 'title', 'theme', 'preacher', 'series_key', 'started_at', 'service_date', 'duration_seconds',
        'was_live', 'live_status', 'embeddable', 'available', 'source', 'auto_reason', 'decision',
        'part_of_id', 'part_number', 'thumb_large', 'thumb_small', 'thumb_source', 'thumb_fetched_at',
    ];

    protected $casts = [
        'started_at' => 'datetime',
        'service_date' => 'date',
        'duration_seconds' => 'integer',
        'was_live' => 'boolean',
        'embeddable' => 'boolean',
        'available' => 'boolean',
        'part_of_id' => 'integer',
        'part_number' => 'integer',
        'thumb_fetched_at' => 'datetime',
    ];

    /** Videos que les membres voient. */
    public function scopeVisible(Builder $query): Builder
    {
        return $query->where('available', true)
            ->where('live_status', '!=', 'upcoming')
            ->where(fn (Builder $q) => $q->where('decision', 'added')
                ->orWhere(fn (Builder $w) => $w->whereNull('decision')->whereNull('auto_reason')));
    }

    public function isVisible(): bool
    {
        return $this->available && $this->live_status !== 'upcoming'
            && ($this->decision === 'added' || ($this->decision === null && $this->auto_reason === null));
    }

    /** Etat pour le compte de gestion : shown (affichee), set_aside (ecartee par la regle), hidden (masquee). */
    public function managerState(): string
    {
        if ($this->decision === 'hidden') {
            return 'hidden';
        }

        return $this->isVisible() ? 'shown' : 'set_aside';
    }

    public function parts(): HasMany
    {
        return $this->hasMany(self::class, 'part_of_id')->orderBy('part_number');
    }

    public function head(): BelongsTo
    {
        return $this->belongsTo(self::class, 'part_of_id');
    }

    public static function storageUrl(?string $path): ?string
    {
        return $path ? '/storage/'.ltrim($path, '/') : null;
    }

    public function watchUrl(): string
    {
        return 'https://www.youtube.com/watch?v='.$this->youtube_id;
    }
}
