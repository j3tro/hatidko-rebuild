<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\LiveKit;

/**
 * In-app chat and voice calls for one booking.
 *
 * Parties: the booking's customer, its rider (driver) and, for marketplace
 * orders, the store (vendor). Only parties can read or write the thread or
 * join a call, and nobody's phone number is shared. Audio goes through
 * LiveKit; the call state (ringing, answered, ended) lives here and reaches
 * the other side through /api/v1/sync.
 *
 * Simulated (bot) riders and stores answer chat with a labelled demo reply;
 * they cannot take voice calls.
 */
class Comms
{
    public const PARTY_LABEL = ['customer' => 'Customer', 'driver' => 'Rider', 'vendor' => 'Store'];
    public const LIVE        = ['ringing', 'active'];
    private const MAX_BODY   = 500;
    /** Largest photo accepted (decoded bytes); the apps downscale to ~1280 px first. */
    public const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

    private LiveKit $lk;

    public function __construct(private BaseConnection $db)
    {
        $this->lk = config(LiveKit::class);
    }

    /* ---------------- parties ---------------- */

    /** The actor's party in this booking, or null if they are not part of it. */
    public static function party(Actor $a, array $row): ?string
    {
        return match (true) {
            $a->is('customer') && $a->userId !== null && (int) $row['customer_id'] === $a->userId => 'customer',
            $a->is('driver') && $a->driverId !== null && $row['driver_id'] === $a->driverId     => 'driver',
            $a->is('vendor') && $a->storeId !== null && $row['service'] === 'order' && $row['store_id'] === $a->storeId => 'vendor',
            default => null,
        };
    }

    /** Everyone in the thread: party => [name, label, bot]. */
    public function parties(array $row): array
    {
        $out = [];
        $u   = $this->db->table('users')->select('first_name, last_name')->where('id', $row['customer_id'])->get()->getRowArray();
        $out['customer'] = ['party' => 'customer', 'name' => $u ? self::short($u['first_name'], $u['last_name']) : 'Customer', 'label' => 'Customer', 'bot' => false];

        if ($row['driver_id']) {
            $d = $this->db->table('drivers d')->select('u.first_name, u.last_name')->join('users u', 'u.id = d.user_id')->where('d.id', $row['driver_id'])->get()->getRowArray();
            $out['driver'] = ['party' => 'driver', 'name' => $d ? self::short($d['first_name'], $d['last_name']) : 'Rider', 'label' => 'Rider', 'bot' => false];
        } elseif ($row['bot_driver']) {
            $bot           = json_decode($row['bot_driver'], true) ?: [];
            $out['driver'] = ['party' => 'driver', 'name' => (string) ($bot['name'] ?? 'Rider'), 'label' => 'Rider', 'bot' => true];
        }

        if ($row['service'] === 'order' && $row['store_id']) {
            $s             = $this->db->table('stores')->select('name')->where('id', $row['store_id'])->get()->getRowArray();
            $out['vendor'] = ['party' => 'vendor', 'name' => (string) ($s['name'] ?? 'Store'), 'label' => 'Store', 'bot' => ! (new Simulator($this->db))->realVendorFor($row['store_id'])];
        }

        return $out;
    }

    private static function short(string $first, string $last): string
    {
        return trim($first . ' ' . mb_substr($last, 0, 1) . ($last !== '' ? '.' : ''));
    }

    /** [row, party] for a participant, or an error result. */
    private function load(Actor $a, string $bookingId): array
    {
        $row = $this->db->table('bookings')->where('id', $bookingId)->get()->getRowArray();
        $party = $row ? self::party($a, $row) : null;
        if (! $party) {
            return [null, null, ['ok' => false, 'code' => 404, 'error' => 'Booking not found.']];
        }

        return [$row, $party, null];
    }

    /** Why the thread is read-only right now (null when sending is allowed). */
    private function closedReason(array $row, array $parties, string $party): ?string
    {
        if (! BookingService::isActiveStatus($row['status'])) {
            return 'This booking has ended, so the chat is closed.';
        }
        if (count($parties) < 2 || (count($parties) === 2 && ! isset($parties[$party]))) {
            return $row['service'] === 'order' ? 'Chat opens once the order is placed.' : 'Chat opens once a rider accepts your booking.';
        }

        return null;
    }

    /* ---------------- chat ---------------- */

    public function messages(Actor $a, string $bookingId, int $after = 0): array
    {
        [$row, $party, $err] = $this->load($a, $bookingId);
        if ($err) {
            return $err;
        }
        $now  = now_ms();
        $rows = $this->db->table('booking_messages')->where('booking_id', $bookingId)->where('id >', max(0, $after))
            ->where('created_ms <=', $now)->orderBy('id')->get(200)->getResultArray();
        $last = $rows ? (int) end($rows)['id'] : 0;
        if ($last) {
            $this->markRead($bookingId, $party, $last);
        }
        $parties = $this->parties($row);
        $reads   = [];
        foreach ($this->db->table('booking_chat_reads')->where('booking_id', $bookingId)->get()->getResultArray() as $r) {
            $reads[$r['party']] = (int) $r['last_read_id'];
        }

        return [
            'ok'       => true,
            'me'       => $party,
            'messages' => array_map(static fn ($m) => [
                'id' => (int) $m['id'], 'from' => $m['sender'], 'name' => $m['sender_name'], 'kind' => $m['kind'],
                'body' => $m['body'], 'at' => (int) $m['created_ms'],
                // Photo messages: the app loads the image from comms/:booking/photos/:id (parties only).
                'photo' => $m['kind'] === 'photo' && ! empty($m['photo']),
            ], $rows),
            'parties'  => array_values($parties),
            // Highest message id each other party has read (for "Seen").
            'reads'    => array_diff_key($reads, [$party => true]),
            'closed'   => $this->closedReason($row, $parties, $party),
            'calls'    => $this->lk->configured(),
        ];
    }

    public function send(Actor $a, string $bookingId, mixed $body, mixed $photo = null): array
    {
        [$row, $party, $err] = $this->load($a, $bookingId);
        if ($err) {
            return $err;
        }
        $text = trim(preg_replace('/[^\P{C}\n]+/u', '', (string) $body) ?? '');
        $text = preg_replace("/\n{3,}/", "\n\n", $text);
        $img  = null;
        if (is_string($photo) && $photo !== '') {
            $img = self::decodePhoto($photo);
            if (! $img) {
                return ['ok' => false, 'code' => 422, 'error' => 'That photo could not be sent. Use a JPG, PNG or WebP under 5 MB.'];
            }
        } elseif ($text === '') {
            return ['ok' => false, 'code' => 422, 'error' => 'Type a message first.'];
        }
        if (mb_strlen($text) > self::MAX_BODY) {
            return ['ok' => false, 'code' => 422, 'error' => 'Messages can be up to ' . self::MAX_BODY . ' characters.'];
        }
        $parties = $this->parties($row);
        if ($why = $this->closedReason($row, $parties, $party)) {
            return ['ok' => false, 'code' => 409, 'error' => $why];
        }
        $now  = now_ms();
        $kind = $img ? 'photo' : 'text';
        $id   = $this->insert($bookingId, $party, $parties[$party]['name'], $kind, $text, $now);
        if ($img && ! $this->storePhoto($bookingId, $id, $img)) {
            $this->db->table('booking_messages')->where('id', $id)->delete();

            return ['ok' => false, 'code' => 500, 'error' => 'The photo could not be saved. Please try again.'];
        }
        $this->markRead($bookingId, $party, $id);

        // Demo: a simulated rider (or store) answers after a short pause, labelled as simulated.
        $bot = ($parties['driver']['bot'] ?? false) && $party !== 'driver' ? 'driver'
            : (($parties['vendor']['bot'] ?? false) && $party === 'customer' ? 'vendor' : null);
        if ($bot && config(\Config\Hatidko::class)->demoMode) {
            $reply = $img ? ($bot === 'vendor' ? 'Natanggap po namin ang photo. Salamat!' : 'Salamat po, nakita ko na ang photo.') : self::botReply($bot, $text, $row['status']);
            $this->insert($bookingId, $bot, $parties[$bot]['name'], 'bot', $reply, $now + 2500);
        }

        return ['ok' => true, 'message' => ['id' => $id, 'from' => $party, 'name' => $parties[$party]['name'], 'kind' => $kind, 'body' => $text, 'at' => $now, 'photo' => (bool) $img]];
    }

    /* ---------------- photos ---------------- */

    /**
     * Check a data URL really is a JPG/PNG/WebP image of a sane size.
     * Returns ['bin' => bytes, 'ext' => jpg|png|webp] or null.
     */
    public static function decodePhoto(string $dataUrl): ?array
    {
        if (strlen($dataUrl) > (int) (self::MAX_PHOTO_BYTES * 1.4) || ! preg_match('#^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$#', $dataUrl, $m)) {
            return null;
        }
        $bin = base64_decode(preg_replace('/\s+/', '', $m[2]), true);
        if ($bin === false || strlen($bin) < 64 || strlen($bin) > self::MAX_PHOTO_BYTES) {
            return null;
        }
        // Trust the bytes, not the declared type.
        $info = @getimagesizefromstring($bin);
        $ext  = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'][$info['mime'] ?? ''] ?? null;
        if (! $ext || $info[0] < 1 || $info[1] < 1 || $info[0] > 8000 || $info[1] > 8000) {
            return null;
        }

        return ['bin' => $bin, 'ext' => $ext];
    }

    private static function photoDir(string $bookingId): string
    {
        return WRITEPATH . 'uploads/chat/' . preg_replace('/[^A-Za-z0-9_-]/', '', $bookingId);
    }

    private function storePhoto(string $bookingId, int $messageId, array $img): bool
    {
        $dir = self::photoDir($bookingId);
        if (! is_dir($dir) && ! mkdir($dir, 0775, true) && ! is_dir($dir)) {
            return false;
        }
        $name = $messageId . '.' . $img['ext'];
        if (file_put_contents($dir . '/' . $name, $img['bin']) === false) {
            return false;
        }
        $this->db->table('booking_messages')->where('id', $messageId)->update(['photo' => $name]);

        return true;
    }

    /** A photo message's file for one of the booking's parties: [path, mime] or an error result. */
    public function photo(Actor $a, string $bookingId, int $messageId): array
    {
        [, , $err] = $this->load($a, $bookingId);
        if ($err) {
            return $err;
        }
        $m    = $this->db->table('booking_messages')->where(['id' => $messageId, 'booking_id' => $bookingId, 'kind' => 'photo'])->get()->getRowArray();
        $path = $m && $m['photo'] ? self::photoDir($bookingId) . '/' . basename((string) $m['photo']) : null;
        if (! $path || ! is_file($path)) {
            return ['ok' => false, 'code' => 404, 'error' => 'Photo not found.'];
        }
        $ext = pathinfo($path, PATHINFO_EXTENSION);

        return ['ok' => true, 'path' => $path, 'mime' => ['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'][$ext] ?? 'application/octet-stream'];
    }

    private static function botReply(string $who, string $text, string $status): string
    {
        $t = mb_strtolower($text);
        if ($who === 'vendor') {
            return match (true) {
                (bool) preg_match('/salamat|thank/', $t) => 'Salamat din po! Enjoy your order.',
                (bool) preg_match('/long|tagal|when|kailan|ready/', $t) => 'Inihahanda na po namin. It will be ready soon.',
                default => 'Noted po! We will take care of it.',
            };
        }

        return match (true) {
            (bool) preg_match('/salamat|thank/', $t)                => 'Walang anuman po! Ingat.',
            (bool) preg_match('/where|asan|nasaan|saan|eta|long|tagal/', $t) => in_array($status, ['in_progress'], true) ? 'Papunta na po tayo sa drop-off.' : 'Malapit na po ako, ilang minuto na lang.',
            (bool) preg_match('/gate|landmark|blue|red|front|harap|tapat/', $t) => 'Sige po, noted. Hahanapin ko po yan.',
            default => 'Okay po, noted!',
        };
    }

    private function insert(string $bookingId, string $from, string $name, string $kind, string $body, int $at): int
    {
        $this->db->table('booking_messages')->insert([
            'booking_id' => $bookingId, 'sender' => $from, 'sender_name' => mb_substr($name, 0, 80), 'kind' => $kind, 'body' => $body, 'created_ms' => $at,
        ]);

        return (int) $this->db->insertID();
    }

    private function markRead(string $bookingId, string $party, int $id): void
    {
        $this->db->query(
            'INSERT INTO booking_chat_reads (booking_id, party, last_read_id) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE last_read_id = GREATEST(last_read_id, VALUES(last_read_id))',
            [$bookingId, $party, $id],
        );
    }

    /* ---------------- sync summary ---------------- */

    /**
     * For /sync: unread counts per booking, and the actor's current call
     * (ringing/active, or one that just ended so the screen can say why).
     */
    public function summary(Actor $a): array
    {
        $this->sweep();
        $col = match ($a->role) { 'customer' => 'customer_id', 'driver' => 'driver_id', 'vendor' => 'store_id', default => null };
        $val = match ($a->role) { 'customer' => $a->userId, 'driver' => $a->driverId, 'vendor' => $a->storeId, default => null };
        if (! $col || $val === null) {
            return ['chat' => (object) [], 'call' => null];
        }
        $party = $a->role;
        $now   = now_ms();
        $where = $a->is('vendor') ? " AND b.service = 'order'" : '';
        $rows  = $this->db->query(
            "SELECT m.booking_id, COUNT(*) AS unread, MAX(m.id) AS last FROM booking_messages m
             JOIN bookings b ON b.id = m.booking_id
             LEFT JOIN booking_chat_reads r ON r.booking_id = m.booking_id AND r.party = ?
             WHERE b.{$col} = ?{$where} AND m.sender <> ? AND m.created_ms <= ? AND m.id > COALESCE(r.last_read_id, 0)
             GROUP BY m.booking_id",
            [$party, $val, $party, $now],
        )->getResultArray();
        $chat = [];
        foreach ($rows as $r) {
            $chat[$r['booking_id']] = ['unread' => (int) $r['unread'], 'last' => (int) $r['last']];
        }

        $call = $this->db->query(
            "SELECT c.*, b.service FROM booking_calls c JOIN bookings b ON b.id = c.booking_id
             WHERE b.{$col} = ?{$where} AND (c.caller = ? OR c.callee = ?)
               AND (c.status IN ('ringing', 'active') OR c.ended_ms > ?)
             ORDER BY c.id DESC LIMIT 1",
            [$val, $party, $party, $now - 12000],
        )->getRowArray();

        return ['chat' => $chat ?: (object) [], 'call' => $call ? $this->presentCall($call, $party) : null];
    }

    /* ---------------- calls ---------------- */

    public function startCall(Actor $a, string $bookingId, mixed $to): array
    {
        if (! $this->lk->configured()) {
            return ['ok' => false, 'code' => 503, 'error' => 'Voice calls are not set up on this server.'];
        }
        [$row, $party, $err] = $this->load($a, $bookingId);
        if ($err) {
            return $err;
        }
        $parties = $this->parties($row);
        $to      = is_string($to) && $to !== '' ? $to : ($party === 'customer' ? (isset($parties['driver']) ? 'driver' : 'vendor') : 'customer');
        if ($to === $party || ! isset($parties[$to])) {
            return ['ok' => false, 'code' => 422, 'error' => 'There is no one to call on this booking yet.'];
        }
        if (! BookingService::isActiveStatus($row['status'])) {
            return ['ok' => false, 'code' => 409, 'error' => 'This booking has ended, so calls are closed.'];
        }
        if ($parties[$to]['bot']) {
            return ['ok' => false, 'code' => 409, 'error' => self::PARTY_LABEL[$to] === 'Store' ? 'This is a simulated store, so it can\'t take voice calls. Send a message instead.' : 'This is a simulated rider, so voice calls are not available. Send a message instead.', 'reason' => 'simulated'];
        }

        $this->sweep();
        $this->db->transBegin();
        $this->db->query('SELECT id FROM bookings WHERE id = ? FOR UPDATE', [$bookingId]);
        if ($this->db->table('booking_calls')->where('booking_id', $bookingId)->whereIn('status', self::LIVE)->countAllResults()) {
            $this->db->transRollback();

            return ['ok' => false, 'code' => 409, 'error' => 'A call is already in progress on this booking.'];
        }
        if ($this->busyElsewhere($row, $to)) {
            $this->db->transRollback();

            return ['ok' => false, 'code' => 409, 'error' => $parties[$to]['name'] . ' is on another call. Try again in a moment, or send a message.', 'reason' => 'busy'];
        }
        $now = now_ms();
        $this->db->table('booking_calls')->insert([
            'booking_id' => $bookingId, 'room' => 'hk-' . strtolower($bookingId) . '-' . bin2hex(random_bytes(6)),
            'caller' => $party, 'callee' => $to, 'status' => 'ringing', 'created_ms' => $now,
        ]);
        $id = (int) $this->db->insertID();
        $this->db->transCommit();

        $call = $this->db->table('booking_calls')->where('id', $id)->get()->getRowArray();

        return ['ok' => true, 'call' => $this->presentCall($call + ['service' => $row['service']], $party), 'join' => $this->join($call, $party, $parties)];
    }

    /** Is the callee already in a live call on another booking? */
    private function busyElsewhere(array $row, string $to): bool
    {
        [$col, $val] = match ($to) {
            'customer' => ['customer_id', $row['customer_id']],
            'driver'   => ['driver_id', $row['driver_id']],
            default    => ['store_id', $row['store_id']],
        };

        return (bool) $this->db->query(
            "SELECT 1 FROM booking_calls c JOIN bookings b ON b.id = c.booking_id
             WHERE b.{$col} = ? AND c.booking_id <> ? AND c.status IN ('ringing', 'active') AND (c.caller = ? OR c.callee = ?) LIMIT 1",
            [$val, $row['id'], $to, $to],
        )->getRow();
    }

    public function answer(Actor $a, int $callId): array
    {
        [$call, $row, $party, $err] = $this->loadCall($a, $callId);
        if ($err) {
            return $err;
        }
        if ($call['callee'] !== $party) {
            return ['ok' => false, 'code' => 403, 'error' => 'Only the person being called can answer.'];
        }
        $updated = $this->db->table('booking_calls')->where('id', $callId)->where('status', 'ringing')
            ->update(['status' => 'active', 'answered_ms' => now_ms()]);
        if (! $updated || ! $this->db->affectedRows()) {
            $call = $this->db->table('booking_calls')->where('id', $callId)->get()->getRowArray();

            return ['ok' => false, 'code' => 409, 'error' => 'This call has already ended.', 'call' => $this->presentCall($call + ['service' => $row['service']], $party)];
        }
        $call = $this->db->table('booking_calls')->where('id', $callId)->get()->getRowArray();

        return ['ok' => true, 'call' => $this->presentCall($call + ['service' => $row['service']], $party), 'join' => $this->join($call, $party, $this->parties($row))];
    }

    /** Hang up: cancels (caller, ringing), declines (callee, ringing) or ends (active). */
    public function hangUp(Actor $a, int $callId): array
    {
        [$call, $row, $party, $err] = $this->loadCall($a, $callId);
        if ($err) {
            return $err;
        }
        if (! in_array($call['status'], self::LIVE, true)) {
            return ['ok' => true, 'call' => $this->presentCall($call + ['service' => $row['service']], $party)];
        }
        $status = $call['status'] === 'active' ? 'ended' : ($call['caller'] === $party ? 'cancelled' : 'declined');
        $call   = $this->finish($call, $status, $party, $row);

        return ['ok' => true, 'call' => $this->presentCall($call + ['service' => $row['service']], $party)];
    }

    /** A fresh room token for a participant of a live call (reconnect after a page reload). */
    public function token(Actor $a, int $callId): array
    {
        [$call, $row, $party, $err] = $this->loadCall($a, $callId);
        if ($err) {
            return $err;
        }
        if ($call['status'] !== 'active' && ! ($call['status'] === 'ringing' && $call['caller'] === $party)) {
            return ['ok' => false, 'code' => 409, 'error' => 'This call has ended.'];
        }

        return ['ok' => true, 'call' => $this->presentCall($call + ['service' => $row['service']], $party), 'join' => $this->join($call, $party, $this->parties($row))];
    }

    private function loadCall(Actor $a, int $callId): array
    {
        $this->sweep();
        $call = $this->db->table('booking_calls')->where('id', $callId)->get()->getRowArray();
        $row  = $call ? $this->db->table('bookings')->where('id', $call['booking_id'])->get()->getRowArray() : null;
        $party = $row ? self::party($a, $row) : null;
        if (! $party || ($call['caller'] !== $party && $call['callee'] !== $party)) {
            return [null, null, null, ['ok' => false, 'code' => 404, 'error' => 'Call not found.']];
        }

        return [$call, $row, $party, null];
    }

    private function join(array $call, string $party, array $parties): array
    {
        $identity = $party . '-' . bin2hex(random_bytes(3));

        return [
            'url'      => $this->lk->url,
            'token'    => (new LiveKitService($this->lk))->joinToken($call['room'], $identity, $parties[$party]['name'] ?? self::PARTY_LABEL[$party]),
            'clientJs' => $this->lk->clientJs,
        ];
    }

    /** Close a live call and log it in the chat. */
    private function finish(array $call, string $status, ?string $by, array $row): array
    {
        $now = now_ms();
        $n   = $this->db->table('booking_calls')->where('id', $call['id'])->whereIn('status', self::LIVE)
            ->update(['status' => $status, 'ended_by' => $by, 'ended_ms' => $now]);
        if ($n && $this->db->affectedRows()) {
            $secs = $call['answered_ms'] ? (int) round(($now - (int) $call['answered_ms']) / 1000) : 0;
            $text = match ($status) {
                'ended'     => 'Voice call · ' . sprintf('%d:%02d', intdiv($secs, 60), $secs % 60),
                'missed'    => 'Missed voice call',
                'declined'  => 'Declined voice call',
                default     => 'Cancelled voice call',
            };
            $parties = $this->parties($row);
            $this->insert($call['booking_id'], $call['caller'], $parties[$call['caller']]['name'] ?? '', 'call', $text, $now);
            // A person hung up: both apps leave the room themselves (closing it under them logs errors).
            // Missed or over-time calls are closed on the server so nobody stays connected.
            if ($by === null) {
                (new LiveKitService($this->lk))->deleteRoom($call['room']);
            }
        }

        return $this->db->table('booking_calls')->where('id', $call['id'])->get()->getRowArray();
    }

    /** Unanswered calls become missed; calls past the time limit end. */
    public function sweep(): void
    {
        $now   = now_ms();
        $stale = $this->db->table('booking_calls')->groupStart()
            ->groupStart()->where('status', 'ringing')->where('created_ms <', $now - $this->lk->ringSeconds * 1000)->groupEnd()
            ->orGroupStart()->where('status', 'active')->where('answered_ms <', $now - $this->lk->maxCallSeconds * 1000)->groupEnd()
            ->groupEnd()->get(20)->getResultArray();
        foreach ($stale as $c) {
            $row = $this->db->table('bookings')->where('id', $c['booking_id'])->get()->getRowArray();
            if ($row) {
                $this->finish($c, $c['status'] === 'ringing' ? 'missed' : 'ended', null, $row);
            }
        }
    }

    private function presentCall(array $c, string $party): array
    {
        $peer = $c['caller'] === $party ? $c['callee'] : $c['caller'];
        $row  = $this->db->table('bookings')->where('id', $c['booking_id'])->get()->getRowArray();
        $p    = $row ? $this->parties($row) : [];

        return [
            'id'          => (int) $c['id'],
            'bookingId'   => $c['booking_id'],
            'service'     => $c['service'] ?? ($row['service'] ?? null),
            'status'      => $c['status'],
            'direction'   => $c['caller'] === $party ? 'out' : 'in',
            'peer'        => ['party' => $peer, 'name' => $p[$peer]['name'] ?? self::PARTY_LABEL[$peer], 'label' => self::PARTY_LABEL[$peer]],
            'createdAt'   => (int) $c['created_ms'],
            'answeredAt'  => $c['answered_ms'] !== null ? (int) $c['answered_ms'] : null,
            'endedAt'     => $c['ended_ms'] !== null ? (int) $c['ended_ms'] : null,
            'endedBy'     => $c['ended_by'],
            'ringSeconds' => $this->lk->ringSeconds,
        ];
    }
}
