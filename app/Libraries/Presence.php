<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Hatidko;

/**
 * Who has an app open right now. Each poll from a signed-in app refreshes its
 * row; a driver/vendor is "present" while their app polled within the TTL.
 * Presence decides whether a real partner or a simulator bot takes a step.
 */
class Presence
{
    private int $ttl;

    public function __construct(private BaseConnection $db)
    {
        $this->ttl = config(Hatidko::class)->presenceTtlMs;
    }

    public function touch(Actor $a): void
    {
        if (! $a->key || ! $a->userId) {
            return;
        }
        $now = now_ms();
        $this->db->query(
            'INSERT INTO presence (actor_key, user_id, role, store_id, driver_id, last_seen_ms) VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), role = VALUES(role), store_id = VALUES(store_id), driver_id = VALUES(driver_id), last_seen_ms = VALUES(last_seen_ms)',
            [$a->key, $a->userId, $a->role, $a->storeId, $a->driverId, $now],
        );
        if ($a->is('driver')) {
            $this->db->table('drivers')->where('id', $a->driverId)->update(['last_seen_ms' => $now]);
        }
    }

    public function forget(Actor $a): void
    {
        if ($a->key) {
            $this->db->table('presence')->where('actor_key', $a->key)->delete();
        }
    }

    /** Online drivers whose app is open, with busy flag and their declines. */
    public function liveDrivers(): array
    {
        $rows = $this->db->table('drivers d')
            ->select('d.*, u.first_name, u.last_name')
            ->join('users u', 'u.id = d.user_id')
            ->where('d.last_seen_ms >=', now_ms() - $this->ttl)
            ->orderBy('d.id')->get()->getResultArray();
        if (! $rows) {
            return [];
        }
        $ids  = array_column($rows, 'id');
        $busy = array_column($this->db->table('bookings')->select('driver_id, id')->whereIn('driver_id', $ids)
            ->whereNotIn('status', BookingRepository::TERMINAL)->get()->getResultArray(), 'id', 'driver_id');
        $declines = [];
        foreach ($this->db->table('driver_declines')->select('driver_id, booking_id')->whereIn('driver_id', $ids)->get()->getResultArray() as $r) {
            $declines[$r['driver_id']][$r['booking_id']] = true;
        }
        foreach ($rows as &$r) {
            $r['job']      = $busy[$r['id']] ?? null;
            $r['declines'] = $declines[$r['id']] ?? [];
        }

        return $rows;
    }

    /** Store IDs that have a vendor app open. */
    public function liveStores(): array
    {
        // A vendor who has not created a store yet is online without one.
        return array_column($this->db->table('presence')->distinct()->select('store_id')->where('role', 'vendor')->where('store_id IS NOT NULL')
            ->where('last_seen_ms >=', now_ms() - $this->ttl)->get()->getResultArray(), 'store_id');
    }

    /** Presence list for the UI (live chips, simulator board). */
    public function list(): array
    {
        $out = [];
        foreach ($this->liveDrivers() as $d) {
            $out[] = [
                'role' => 'driver', 'driverId' => $d['id'], 'name' => $d['first_name'] . ' ' . mb_substr($d['last_name'], 0, 1) . '.',
                'vehicle' => $d['vehicle'], 'online' => (bool) $d['is_online'], 'job' => $d['job'],
                'prefs' => array_combine(DriverService::PREFS, array_map(static fn ($k) => (bool) $d['pref_' . $k], DriverService::PREFS)),
            ];
        }
        $stores = $this->liveStores();
        if ($stores) {
            foreach ($this->db->table('stores')->select('id, name')->whereIn('id', $stores)->orderBy('id')->get()->getResultArray() as $s) {
                $out[] = ['role' => 'vendor', 'storeId' => $s['id'], 'storeName' => $s['name']];
            }
        }

        return $out;
    }
}
