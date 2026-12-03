<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Hatidko;

/**
 * Per-driver persisted state: availability, service preferences, declines,
 * payouts, and the withdrawable balance (legacy DriverWebController /
 * DriverEarningsController / DriverWalletController; amounts are samples).
 */
class DriverService
{
    public const PREFS = ['ride', 'padala', 'pabili', 'order'];

    public function __construct(private BaseConnection $db)
    {
    }

    public function state(string $driverId): array
    {
        $d = $this->db->table('drivers')->where('id', $driverId)->get()->getRowArray();

        return [
            'online'   => (bool) $d['is_online'],
            // Last reported (or demo starting) position: the driver's own data only.
            'location' => $d['lat'] !== null ? ['lat' => (float) $d['lat'], 'lng' => (float) $d['lng'], 'at' => $d['location_ms'] !== null ? (int) $d['location_ms'] : null] : null,
            'prefs'    => array_combine(self::PREFS, array_map(static fn ($k) => (bool) $d['pref_' . $k], self::PREFS)),
            'declined' => array_column($this->db->table('driver_declines')->select('booking_id')->where('driver_id', $driverId)->get()->getResultArray(), 'booking_id'),
            'credit'   => (new DriverCredit($this->db))->state($driverId, 20),
            'payouts'  => array_map(static fn ($p) => ['amount' => Pricing::num($p['amount']), 'at' => (int) $p['created_ms'], 'ref' => $p['ref'], 'status' => $p['status']],
                $this->db->table('driver_payouts')->where('driver_id', $driverId)->orderBy('created_ms', 'DESC')->get()->getResultArray()),
        ];
    }

    public function setOnline(Actor $a, bool $online): array
    {
        if (! $online && (new BookingService($this->db))->activeJobId($a->driverId)) {
            return ['ok' => false, 'code' => 409, 'error' => 'Finish or release your current job before going offline.'];
        }
        $this->touch($a->driverId, ['is_online' => $online ? 1 : 0, 'last_seen_ms' => now_ms()]);

        return ['ok' => true, 'driver' => $this->state($a->driverId)];
    }

    public function setPref(Actor $a, string $key, bool $on): array
    {
        if (! in_array($key, self::PREFS, true)) {
            return ['ok' => false, 'code' => 422, 'error' => 'Unknown service.'];
        }
        $this->touch($a->driverId, ['pref_' . $key => $on ? 1 : 0]);

        return ['ok' => true, 'driver' => $this->state($a->driverId)];
    }

    /**
     * Withdrawable = full fares of online-paid jobs − payouts. Cash fares are already in
     * the driver's hand; HatidKo's service charge is taken from driver credit, not from here.
     */
    public function balance(string $driverId): float
    {
        $earned = (float) ($this->db->table('bookings')->select('SUM(earning + COALESCE(service_charge, 0)) AS e')->where('driver_id', $driverId)
            ->where('status', 'completed')->where('payment !=', 'cash')->get()->getRow()->e ?? 0);
        $paid = (float) ($this->db->table('driver_payouts')->selectSum('amount', 'a')->where('driver_id', $driverId)->get()->getRow()->a ?? 0);

        return max(0, $earned - $paid);
    }

    public function withdraw(Actor $a, mixed $amount): array
    {
        $min = config(Hatidko::class)->minWithdraw;
        $n   = (float) $amount;
        if (! ($n >= $min)) {
            return ['ok' => false, 'code' => 422, 'error' => 'Minimum withdrawal is ₱' . $min . '.00.'];
        }
        $this->db->transBegin();
        // Lock the driver row so two withdrawals cannot both pass the balance check.
        $this->db->query('SELECT id FROM drivers WHERE id = ? FOR UPDATE', [$a->driverId]);
        if ($n > $this->balance($a->driverId)) {
            $this->db->transRollback();

            return ['ok' => false, 'code' => 422, 'error' => 'Amount is more than your withdrawable balance.'];
        }
        $now = now_ms();
        $this->db->table('driver_payouts')->insert([
            'driver_id' => $a->driverId, 'amount' => round($n, 2), 'ref' => 'WD-' . substr((string) $now, -6) . strtoupper(bin2hex(random_bytes(1))),
            'status' => 'Pending review', 'created_ms' => $now,
        ]);
        Revision::next($this->db);
        $this->db->transCommit();

        return ['ok' => true, 'driver' => $this->state($a->driverId)];
    }

    private function touch(string $driverId, array $set): void
    {
        $this->db->transStart();
        Revision::next($this->db);
        $set['updated_at'] = date('Y-m-d H:i:s');
        $this->db->table('drivers')->where('id', $driverId)->update($set);
        $this->db->transComplete();
    }
}
