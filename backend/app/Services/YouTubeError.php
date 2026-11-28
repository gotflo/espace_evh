<?php

namespace App\Services;

/** Refus ou panne de l'API YouTube, avec un message en clair pour le compte de gestion (jamais la cle). */
class YouTubeError extends \RuntimeException {}
