<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Driver credit: prepaid load that pays HatidKo's service charge.
 *
 * - Drivers top up by GCash (pending until an admin approves, unless auto-approve is on)
 *   or an admin loads credit directly (e.g. cash at the office).
 * - When a driver completes a job, the job's service charge (a % of the job fare,
 *   set by admins) is deducted automatically, in the same transaction as the completion.
 * - A driver needs at least the minimum credit, and enough for the job's charge, to accept a job.
 *
 * Balance = sum of approved rows. Amounts are in pesos.
 */
class DriverCredit
{
    public const STATUS_PENDING  = 'Pending verification';
    public const STATUS_APPROVED = 'Approved';
    public const STATUS_REJECTED = 'Rejected';

    public const TOPUP_MIN = 50;
    public const TOPUP_MAX = 10000;

    public function __construct(private BaseConnection $db)
    {
    }

    public function balance(string $driverId): float
    {
        return round((float) ($this->db->table('driver_credit_transactions')->selectSum('amount', 'a')
            ->where(['driver_id' => $driverId, 'status' => self::STATUS_APPROVED])->get()->getRow()->a ?? 0), 2);
    }

    /** Driver app view: balance, rules and the latest movements. */
    public function state(string $driverId, int $limit = 30): array
    {
        $s    = Settings::all($this->db);
        $rows = $this->db->table('driver_credit_transactions')->where('driver_id', $driverId)
            ->orderBy('created_ms', 'DESC')->orderBy('id', 'DESC')->get($limit)->getResultArray();

        return [
            'balance'   => Pricing::num($this->balance($driverId)),
            'minCredit' => $s['driver_min_credit'],
            'chargePct' => $s['driver_service_charge_pct'],
            'logs'      => array_map([self::class, 'row'], $rows),
        ];
    }

    public static function row(array $r): array
    {
        return [
            'id' => (int) $r['id'], 'type' => $r['type'], 'amount' => Pricing::num($r['amount']), 'status' => $r['status'],
            'bookingId' => $r['booking_id'], 'reference' => $r['reference'], 'note' => $r['note'], 'at' => (int) $r['created_ms'],
        ];
    }

    /**
     * Can this driver take a job with this service charge? Returns null when yes, or
     * the reason when not. Call inside the accept transaction (driver row locked).
     */
    public function blockReason(string $driverId, float $charge): ?string
    {
        $min     = (float) Settings::get($this->db, 'driver_min_credit');
        $balance = $this->balance($driverId);
        $need    = max($min, $charge);
        if ($balance + 0.001 < $need) {
            return sprintf('Your credit is ₱%s. You need at least ₱%s to take this job. Top up your credit first.',
                number_format($balance, 2), number_format($need, 2));
        }

        return null;
    }

    /** Deduct a completed job's service charge (caller owns the transaction). Idempotent per booking. */
    public function charge(string $driverId, string $bookingId, float $amount, float $pct): void
    {
        if ($amount <= 0) {
            return;
        }
        $this->db->table('driver_credit_transactions')->ignore(true)->insert([
            'driver_id' => $driverId, 'type' => 'charge', 'amount' => -round($amount, 2), 'booking_id' => $bookingId,
            'note' => sprintf('Service charge %s%% for %s', rtrim(rtrim(number_format($pct, 2), '0'), '.'), $bookingId),
            'status' => self::STATUS_APPROVED, 'created_ms' => now_ms(),
        ]);
    }

    /** Driver asks for a GCash top-up. */
    public function requestTopup(Actor $a, mixed $amount, string $reference): array
    {
        $n = (float) $amount;
        $e = [];
        if (! ($n >= self::TOPUP_MIN && $n <= self::TOPUP_MAX)) {
            $e['amount'] = 'Enter an amount from ₱50 to ₱10,000.';
        }
        if (! preg_match('/^\d{13}$/', $reference)) {
            $e['reference'] = 'The GCash reference number has 13 digits.';
        }
        if (! $e && $this->db->table('driver_credit_transactions')->where(['type' => 'topup', 'reference' => $reference])->countAllResults()) {
            $e['reference'] = 'This reference number was already used.';
        }
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => 'Please check the highlighted fields.', 'fields' => $e];
        }
        $auto = (bool) Settings::get($this->db, 'driver_topup_auto_approve');
        $now  = now_ms();
        $this->db->transStart();
        $this->db->table('driver_credit_transactions')->insert([
            'driver_id' => $a->driverId, 'type' => 'topup', 'amount' => round($n, 2), 'reference' => $reference,
            'note' => 'GCash top-up', 'status' => $auto ? self::STATUS_APPROVED : self::STATUS_PENDING,
            'reviewed_ms' => $auto ? $now : null, 'created_ms' => $now,
        ]);
        Revision::next($this->db);
        $this->db->transComplete();

        return ['ok' => true, 'credit' => $this->state($a->driverId), 'autoApproved' => $auto];
    }

    /** Admin loads or deducts credit directly (positive = add, negative = deduct). */
    public function adjust(Actor $admin, string $driverId, mixed $amount, string $note, string $reference = ''): array
    {
        $n    = round((float) $amount, 2);
        $note = trim($note);
        $e    = [];
        if (! is_numeric($amount) || $n == 0.0 || abs($n) > 50000) {
            $e['amount'] = 'Enter a non-zero amount up to ₱50,000 (negative to deduct).';
        }
        if (mb_strlen($note) < 3) {
            $e['note'] = 'Say why (at least 3 characters). The driver sees this note.';
        }
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => 'Please check the highlighted fields.', 'fields' => $e];
        }
        $now = now_ms();
        $this->db->transStart();
        $this->db->table('driver_credit_transactions')->insert([
            'driver_id' => $driverId, 'type' => $n > 0 ? 'load' : 'adjustment', 'amount' => $n,
            'reference' => mb_substr(trim($reference), 0, 40) ?: null, 'note' => mb_substr($note, 0, 200),
            'status' => self::STATUS_APPROVED, 'created_by' => $admin->userId, 'reviewed_by' => $admin->userId, 'reviewed_ms' => $now, 'created_ms' => $now,
        ]);
        Revision::next($this->db);
        $this->db->transComplete();

        return ['ok' => true, 'balance' => Pricing::num($this->balance($driverId))];
    }

    /** Admin approves or rejects a pending top-up. */
    public function review(Actor $admin, int $id, bool $approve, string $note = ''): array
    {
        $this->db->transBegin();
        $row = $this->db->query('SELECT * FROM driver_credit_transactions WHERE id = ? FOR UPDATE', [$id])->getRowArray();
        if (! $row || $row['type'] !== 'topup') {
            $this->db->transRollback();

            return ['ok' => false, 'code' => 404, 'error' => 'Top-up not found.'];
        }
        if ($row['status'] !== self::STATUS_PENDING) {
            $this->db->transRollback();

            return ['ok' => false, 'code' => 409, 'error' => 'This top-up was already ' . strtolower($row['status']) . '.'];
        }
        $set = ['status' => $approve ? self::STATUS_APPROVED : self::STATUS_REJECTED, 'reviewed_by' => $admin->userId, 'reviewed_ms' => now_ms()];
        if (trim($note) !== '') {
            $set['note'] = mb_substr(trim($note), 0, 200);
        }
        $this->db->table('driver_credit_transactions')->where('id', $id)->update($set);
        Revision::next($this->db);
        $this->db->transCommit();

        return ['ok' => true, 'driverId' => $row['driver_id'], 'amount' => Pricing::num($row['amount'])];
    }
}
