<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Hatidko;

/**
 * Customer wallet ledger.
 *
 * - Top-ups start "Pending verification". An admin approves or rejects them; if
 *   the admin setting `customer_topup_auto_approve` is on, they are approved after
 *   a short simulated verification instead.
 * - Admins can add or deduct balance with a note (type "adjustment").
 * - Paying a booking with the wallet does not deduct the balance yet (prototype behaviour).
 */
class Wallet
{
    public const STATUS_PENDING  = 'Pending verification';
    public const STATUS_APPROVED = 'Approved';
    public const STATUS_REJECTED = 'Rejected';

    public function __construct(private BaseConnection $db)
    {
    }

    public function state(int $userId): array
    {
        $now = now_ms();
        // Simulated verification (only rows created while auto-approve was on carry approve_after_ms).
        $this->db->table('wallet_transactions')
            ->where(['user_id' => $userId, 'status' => self::STATUS_PENDING])->where('approve_after_ms <=', $now)
            ->update(['status' => self::STATUS_APPROVED, 'reviewed_ms' => $now]);

        $rows    = $this->db->table('wallet_transactions')->where('user_id', $userId)->orderBy('created_ms', 'DESC')->orderBy('id', 'DESC')->get()->getResultArray();
        $balance = 0.0;
        $logs    = [];
        foreach ($rows as $r) {
            if ($r['status'] === self::STATUS_APPROVED) {
                $balance += (float) $r['amount'];
            }
            if (in_array($r['type'], ['topup', 'adjustment'], true)) {
                $logs[] = ['type' => $r['type'], 'amount' => Pricing::num($r['amount']), 'at' => (int) $r['created_ms'], 'status' => $r['status'], 'note' => $r['note']];
            }
        }

        return ['balance' => Pricing::num($balance), 'logs' => $logs, 'pending' => count(array_filter($logs, static fn ($l) => $l['status'] === self::STATUS_PENDING))];
    }

    public function balance(int $userId): float
    {
        return round((float) ($this->db->table('wallet_transactions')->selectSum('amount', 'a')
            ->where(['user_id' => $userId, 'status' => self::STATUS_APPROVED])->get()->getRow()->a ?? 0), 2);
    }

    public function topup(Actor $a, mixed $amount, string $reference): array
    {
        $n = (float) $amount;
        $e = [];
        if (! ($n >= 50 && $n <= 10000)) {
            $e['amount'] = 'Enter an amount from ₱50 to ₱10,000.';
        }
        if (! preg_match('/^\d{13}$/', $reference)) {
            $e['reference'] = 'The GCash reference number has 13 digits.';
        }
        if (! $e && $this->db->table('wallet_transactions')->where(['type' => 'topup', 'reference' => $reference])->countAllResults()) {
            $e['reference'] = 'This reference number was already used.';
        }
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => 'Please check the highlighted fields.', 'fields' => $e];
        }
        $auto = (bool) Settings::get($this->db, 'customer_topup_auto_approve');
        $now  = now_ms();
        $this->db->table('wallet_transactions')->insert([
            'user_id' => $a->userId, 'type' => 'topup', 'amount' => round($n, 2), 'reference' => $reference,
            'status' => self::STATUS_PENDING, 'approve_after_ms' => $auto ? $now + config(Hatidko::class)->topupApproveMs : null, 'created_ms' => $now,
        ]);

        return ['ok' => true, 'wallet' => $this->state($a->userId), 'autoApprove' => $auto];
    }

    /** Admin adds (positive) or deducts (negative) balance, with a note the customer sees. */
    public function adjust(Actor $admin, int $userId, mixed $amount, string $note): array
    {
        $n    = round((float) $amount, 2);
        $note = trim($note);
        $e    = [];
        if (! is_numeric($amount) || $n == 0.0 || abs($n) > 50000) {
            $e['amount'] = 'Enter a non-zero amount up to ₱50,000 (negative to deduct).';
        } elseif ($n < 0 && $this->balance($userId) + $n < -0.001) {
            $e['amount'] = 'That would make the wallet balance negative.';
        }
        if (mb_strlen($note) < 3) {
            $e['note'] = 'Say why (at least 3 characters). The customer sees this note.';
        }
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => 'Please check the highlighted fields.', 'fields' => $e];
        }
        $now = now_ms();
        $this->db->table('wallet_transactions')->insert([
            'user_id' => $userId, 'type' => 'adjustment', 'amount' => $n, 'note' => mb_substr($note, 0, 200), 'status' => self::STATUS_APPROVED,
            'created_by' => $admin->userId, 'reviewed_by' => $admin->userId, 'reviewed_ms' => $now, 'created_ms' => $now,
        ]);

        return ['ok' => true, 'balance' => Pricing::num($this->balance($userId))];
    }

    /** Admin approves or rejects a pending top-up. */
    public function review(Actor $admin, int $id, bool $approve, string $note = ''): array
    {
        $this->db->transBegin();
        $row = $this->db->query('SELECT * FROM wallet_transactions WHERE id = ? FOR UPDATE', [$id])->getRowArray();
        if (! $row || $row['type'] !== 'topup') {
            $this->db->transRollback();

            return ['ok' => false, 'code' => 404, 'error' => 'Top-up not found.'];
        }
        if ($row['status'] !== self::STATUS_PENDING) {
            $this->db->transRollback();

            return ['ok' => false, 'code' => 409, 'error' => 'This top-up was already ' . strtolower($row['status']) . '.'];
        }
        $set = ['status' => $approve ? self::STATUS_APPROVED : self::STATUS_REJECTED, 'approve_after_ms' => null, 'reviewed_by' => $admin->userId, 'reviewed_ms' => now_ms()];
        if (trim($note) !== '') {
            $set['note'] = mb_substr(trim($note), 0, 200);
        }
        $this->db->table('wallet_transactions')->where('id', $id)->update($set);
        $this->db->transCommit();

        return ['ok' => true, 'userId' => (int) $row['user_id'], 'amount' => Pricing::num($row['amount'])];
    }
}
