<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Notes personnelles d'un membre sur un culte (texte enrichi, voir App\Support\RichText). Strictement privees :
 * aucune route ne les montre a quelqu'un d'autre, ni pasteur ni responsable ni compte de gestion.
 */
class WorshipNote extends Model
{
    protected $fillable = ['user_id', 'worship_video_id', 'body', 'body_text'];

    protected $casts = ['body' => 'array'];

    public function video(): BelongsTo
    {
        return $this->belongsTo(WorshipVideo::class, 'worship_video_id');
    }
}
