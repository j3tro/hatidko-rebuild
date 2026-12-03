<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Hatidko;

/**
 * Customer wallet ledger. Top-ups start "Pending verification" and are approved
 * after a short simulated verification (prototype behaviour). Paying a booking
 * with the wallet does not deduct the balance yet (same as the prototype).
 */
class Wallet
{
    public function __construct(private BaseConnection $db)
    {
    }

    public function state(int $userId): array
    {
        $now = now_ms();
        $this->db->table('wallet_transactions')
            ->where(['user_id' => $userId, 'status' => 'Pending verification'])->where('approve_after_ms <=', $now)
            ->update(['status' => 'Approved']);

        $rows    = $this->db->table('wallet_transactions')->where('user_id', $userId)->orderBy('created_ms', 'DESC')->orderBy('id', 'DESC')->get()->getResultArray();
        $balance = 0.0;
        $logs    = [];
        foreach ($rows as $r) {
            if ($r['status'] === 'Approved') {
                $balance += (float) $r['amount'];
            }
            if ($r['type'] === 'topup') {
                $logs[] = ['amount' => Pricing::num($r['amount']), 'at' => (int) $r['created_ms'], 'status' => $r['status']];
            }
        }

        return ['balance' => Pricing::num($balance), 'logs' => $logs];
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
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => 'Please check the highlighted fields.', 'fields' => $e];
        }
        $now = now_ms();
        $this->db->table('wallet_transactions')->insert([
            'user_id' => $a->userId, 'type' => 'topup', 'amount' => round($n, 2), 'reference' => $reference,
            'status' => 'Pending verification', 'approve_after_ms' => $now + config(Hatidko::class)->topupApproveMs, 'created_ms' => $now,
        ]);

        return ['ok' => true, 'wallet' => $this->state($a->userId)];
    }
}
