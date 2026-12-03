<?php

namespace App\Libraries;

use Config\LiveKit;

/**
 * LiveKit access tokens (JWT, HS256, signed with the API secret) and the one
 * room-management call we need: close a room so both sides hang up.
 * No SDK dependency; the token format is LiveKit's documented JWT.
 */
class LiveKitService
{
    public function __construct(private ?LiveKit $cfg = null)
    {
        $this->cfg ??= config(LiveKit::class);
    }

    public function configured(): bool
    {
        return $this->cfg->configured();
    }

    public function url(): string
    {
        return $this->cfg->url;
    }

    /** Token to join one room with the microphone only. */
    public function joinToken(string $room, string $identity, string $name, int $ttl = 0): string
    {
        return $this->jwt([
            'sub'   => $identity,
            'name'  => $name,
            'video' => [
                'room' => $room, 'roomJoin' => true, 'canPublish' => true, 'canSubscribe' => true,
                'canPublishData' => false, 'canPublishSources' => ['microphone'],
            ],
        ], $ttl ?: $this->cfg->maxCallSeconds);
    }

    /** Close the room for everyone (best effort; the app also ends the call itself). */
    public function deleteRoom(string $room): bool
    {
        $base = rtrim($this->cfg->apiUrl, '/');
        if ($base === '' || ! $this->configured() || ! function_exists('curl_init')) {
            return false;
        }
        $token = $this->jwt(['video' => ['roomCreate' => true, 'roomAdmin' => true, 'room' => $room]], 60);
        $ch    = curl_init($base . '/twirp/livekit.RoomService/DeleteRoom');
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => json_encode(['room' => $room]),
            CURLOPT_HTTPHEADER     => ['Content-Type: application/json', 'Authorization: Bearer ' . $token],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 2,
            CURLOPT_TIMEOUT        => 3,
        ]);
        curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);

        return $code >= 200 && $code < 300;
    }

    private function jwt(array $claims, int $ttl): string
    {
        $now     = time();
        $payload = $claims + ['iss' => $this->cfg->apiKey, 'nbf' => $now - 10, 'exp' => $now + $ttl, 'jti' => bin2hex(random_bytes(8))];
        $b64     = static fn (string $s) => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
        $head    = $b64(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
        $body    = $b64(json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

        return $head . '.' . $body . '.' . $b64(hash_hmac('sha256', $head . '.' . $body, $this->cfg->apiSecret, true));
    }
}
