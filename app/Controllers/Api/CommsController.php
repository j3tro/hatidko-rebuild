<?php

namespace App\Controllers\Api;

use App\Libraries\Comms;
use CodeIgniter\HTTP\ResponseInterface;

/**
 * Chat and voice calls between a booking's customer, rider and store.
 *
 *   GET  /api/v1/comms/:booking/messages?after=N   thread (marks it read)
 *   POST /api/v1/comms/:booking/messages            {body, photo?: data URL}
 *   GET  /api/v1/comms/:booking/photos/:message     photo bytes (parties only)
 *   POST /api/v1/comms/:booking/calls               {to?: driver|customer|vendor}
 *   POST /api/v1/comms/calls/:id/answer
 *   POST /api/v1/comms/calls/:id/hangup             cancel, decline or end
 *   GET  /api/v1/comms/calls/:id/token              rejoin a live call
 */
class CommsController extends ApiController
{
    private function signedIn(): ?ResponseInterface
    {
        return $this->actor ? null : $this->error('Please sign in to continue.', 401);
    }

    private function throttled(string $bucket, int $perMinute): ?ResponseInterface
    {
        $key = 'comms-' . $bucket . '-' . md5(($this->actor?->eventRef() ?? '') . '|' . $this->request->getIPAddress());

        return service('throttler')->check($key, $perMinute, MINUTE) ? null : $this->error('You are doing that too fast. Please wait a moment.', 429);
    }

    public function messages(string $bookingId): ResponseInterface
    {
        return $this->signedIn() ?? $this->result((new Comms($this->db))->messages($this->actor, $bookingId, (int) $this->request->getGet('after')));
    }

    public function send(string $bookingId): ResponseInterface
    {
        $in    = $this->input();
        $photo = $in['photo'] ?? null;

        return $this->signedIn() ?? $this->throttled('chat', 30) ?? ($photo ? $this->throttled('photo', 10) : null)
            ?? $this->result((new Comms($this->db))->send($this->actor, $bookingId, $in['body'] ?? '', $photo));
    }

    public function photo(string $bookingId, string $messageId): ResponseInterface
    {
        if ($r = $this->signedIn()) {
            return $r;
        }
        $res = (new Comms($this->db))->photo($this->actor, $bookingId, (int) $messageId);
        if (! $res['ok']) {
            return $this->result($res);
        }

        return $this->response->setHeader('Content-Type', $res['mime'])->setHeader('Cache-Control', 'private, max-age=86400')
            ->setHeader('X-Content-Type-Options', 'nosniff')->setBody((string) file_get_contents($res['path']));
    }

    public function call(string $bookingId): ResponseInterface
    {
        return $this->signedIn() ?? $this->throttled('call', 8) ?? $this->result((new Comms($this->db))->startCall($this->actor, $bookingId, $this->input()['to'] ?? null));
    }

    public function answer(string $callId): ResponseInterface
    {
        return $this->signedIn() ?? $this->result((new Comms($this->db))->answer($this->actor, (int) $callId));
    }

    public function hangup(string $callId): ResponseInterface
    {
        return $this->signedIn() ?? $this->result((new Comms($this->db))->hangUp($this->actor, (int) $callId));
    }

    public function token(string $callId): ResponseInterface
    {
        return $this->signedIn() ?? $this->result((new Comms($this->db))->token($this->actor, (int) $callId));
    }
}
