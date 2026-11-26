<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Lecture par le pasteur de la reponse d'un membre a son devoir (« Lu par ... », vu du membre et du pasteur). */
class AssignmentResponseRead extends Model
{
    protected $fillable = ['response_id', 'user_id', 'member_id', 'read_at'];

    protected $casts = ['read_at' => 'datetime'];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
