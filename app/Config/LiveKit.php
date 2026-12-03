<?php

namespace Config;

use CodeIgniter\Config\BaseConfig;

/**
 * LiveKit voice calls between booking participants (customer, rider, store).
 * Values come from .env (`livekit.url`, `livekit.apiUrl`, `livekit.apiKey`,
 * `livekit.apiSecret`, `livekit.ringSeconds`). The secret never leaves the
 * server: browsers only receive short-lived room tokens.
 */
class LiveKit extends BaseConfig
{
    /** WebSocket URL the browser connects to, e.g. wss://call.example.com */
    public string $url = '';

    /** HTTPS URL of the same server, for room management (end call for everyone). */
    public string $apiUrl = '';

    public string $apiKey    = '';
    public string $apiSecret = '';

    /** How long an unanswered call rings before it becomes "missed". */
    public int $ringSeconds = 30;

    /** Longest call allowed (token lifetime). */
    public int $maxCallSeconds = 3600;

    /** Browser SDK, loaded only when a call starts (pinned version). */
    public string $clientJs = 'https://cdn.jsdelivr.net/npm/livekit-client@2.26.2/dist/livekit-client.umd.js';

    public function configured(): bool
    {
        return $this->url !== '' && $this->apiKey !== '' && $this->apiSecret !== '';
    }
}
