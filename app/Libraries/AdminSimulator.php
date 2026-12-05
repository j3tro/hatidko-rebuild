<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Admin simulator (admin console, works on the live site): phone panes signed
 * in as any customer, vendor or driver account, the bot settings, a live board
 * and "Clear test bookings". Bots and clearing only touch test accounts
 * (users.is_test) outside demo mode; see Simulator.
 */
class AdminSimulator
{
    public function __construct(private BaseConnection $db)
    {
    }

    /** Accounts the simulator can open, newest test accounts first. */
    public function accounts(): array
    {
        $users = $this->db->table('users u')
            ->select('u.id, u.role, u.first_name, u.last_name, u.email, u.mobile, u.is_test, d.id AS driver_id, d.vehicle')
            ->join('drivers d', "d.user_id = u.id AND u.role = 'driver'", 'left')
            ->whereIn('u.role', ['customer', 'vendor', 'driver'])->where('u.status', 'active')
            ->orderBy('u.is_test', 'DESC')->orderBy('u.first_name')->orderBy('u.last_name')->get(1500)->getResultArray();
        $stores = [];
        foreach ($this->db->table('vendor_stores vs')->select('vs.user_id, s.id, s.name')->join('stores s', 's.id = vs.store_id')->orderBy('s.id')->get()->getResultArray() as $s) {
            $stores[(int) $s['user_id']][] = ['id' => $s['id'], 'name' => $s['name']];
        }
        $out = ['customer' => [], 'vendor' => [], 'driver' => []];
        foreach ($users as $u) {
            $a = ['id' => (int) $u['id'], 'name' => trim($u['first_name'] . ' ' . $u['last_name']), 'contact' => $u['email'] ?: $u['mobile'], 'test' => (bool) $u['is_test']];
            if ($u['role'] === 'driver') {
                $a += ['driverId' => $u['driver_id'], 'vehicle' => $u['vehicle']];
            }
            if ($u['role'] === 'vendor') {
                $a['stores'] = $stores[(int) $u['id']] ?? [];
            }
            $out[$u['role']][] = $a;
        }

        return $out;
    }

    /** Live board: settings, who is online, active bookings and the latest events. */
    public function board(): array
    {
        $sim = new Simulator($this->db);
        $sim->tick();
        $svc    = new BookingService($this->db);
        $active = $svc->repo->find(static fn ($q) => $q->whereNotIn('status', BookingRepository::TERMINAL));
        $test   = $active ? array_flip(array_map('intval', array_column($this->db->table('users')->select('id')
            ->whereIn('id', array_unique(array_map(static fn ($b) => (int) substr($b['customerKey'], 1), $active)))->where('is_test', 1)->get()->getResultArray(), 'id'))) : [];

        $events = $this->db->table('booking_events e')
            ->select('e.id, e.booking_id, e.status, e.event, e.actor_type, e.note, e.at_ms, b.service, u.first_name, u.last_name')
            ->join('bookings b', 'b.id = e.booking_id')
            ->join('drivers d', "d.id = e.actor_ref AND e.actor_type = 'driver'", 'left')
            ->join('users u', 'u.id = d.user_id', 'left')
            ->groupStart()->where('e.note', null)->orWhere('e.note !=', 'seed')->groupEnd()
            ->orderBy('e.id', 'DESC')->get(40)->getResultArray();

        return [
            'sim'      => $sim->settings(),
            'demoMode' => (bool) config(\Config\Hatidko::class)->demoMode,
            'presence' => (new Presence($this->db))->list(),
            'active'   => array_map(static fn ($b) => $b + ['test' => isset($test[(int) substr($b['customerKey'], 1)])], $active),
            'hints'    => $sim->hints($active),
            'testCount' => $this->db->table('users')->where('is_test', 1)->countAllResults(),
            'log'      => array_map(static fn ($e) => [
                'id' => (int) $e['id'], 'at' => (int) $e['at_ms'], 'bookingId' => $e['booking_id'], 'service' => $e['service'],
                'event' => $e['event'], 'status' => $e['status'], 'actor' => $e['actor_type'], 'note' => $e['note'],
                'driverName' => $e['first_name'] ? $e['first_name'] . ' ' . mb_substr($e['last_name'], 0, 1) . '.' : null,
            ], $events),
        ];
    }

    /**
     * Delete everything test customers booked (bookings with their events,
     * items, chats, calls, reviews, payments and the service charges on them)
     * and reset test accounts' carts, wallets, driver credit and payouts.
     * Real accounts' data is never touched.
     */
    public function clearTestData(): array
    {
        $testUsers = array_map('intval', array_column($this->db->table('users')->select('id')->where('is_test', 1)->get()->getResultArray(), 'id'));
        if (! $testUsers) {
            return ['ok' => false, 'code' => 422, 'error' => 'No account is marked as a test account yet. Mark accounts as Test in Accounts first.'];
        }
        $testDrivers = array_column($this->db->table('drivers')->select('id')->whereIn('user_id', $testUsers)->get()->getResultArray(), 'id');
        $bookingIds  = array_column($this->db->table('bookings')->select('id')->whereIn('customer_id', $testUsers)->get()->getResultArray(), 'id');
        $busy        = $testDrivers ? $this->db->table('bookings')->whereIn('driver_id', $testDrivers)->whereNotIn('status', BookingRepository::TERMINAL)
            ->whereNotIn('customer_id', $testUsers)->countAllResults() : 0;
        if ($busy) {
            return ['ok' => false, 'code' => 409, 'error' => 'A test driver is on a real customer\'s job. Wait until it is finished.'];
        }

        $n = ['bookings' => count($bookingIds)];
        $this->db->transStart();
        if ($bookingIds) {
            $n['reviews'] = $this->del('reviews', 'booking_id', $bookingIds);
            $this->del('driver_credit_transactions', 'booking_id', $bookingIds);
            $this->del('wallet_transactions', 'reference', $bookingIds);
            $this->del('bookings', 'id', $bookingIds); // events, items, chats, calls and declines cascade
        }
        $this->db->table('cart_items')->whereIn('user_id', $testUsers)->delete();
        $this->db->table('presence')->whereIn('user_id', $testUsers)->delete();
        $this->db->table('wallet_transactions')->whereIn('user_id', $testUsers)->where('type !=', 'opening')->delete();
        if ($testDrivers) {
            $this->db->table('driver_credit_transactions')->whereIn('driver_id', $testDrivers)->where('type !=', 'opening')->delete();
            $this->db->table('driver_payouts')->whereIn('driver_id', $testDrivers)->delete();
            $this->db->table('drivers')->whereIn('id', $testDrivers)->update(['is_online' => 0]);
        }
        (new Reviews($this->db))->refreshAll(); // ordered counts and ratings without the test orders
        Revision::next($this->db);
        $this->db->transComplete();
        if (! $this->db->transStatus()) {
            return ['ok' => false, 'code' => 500, 'error' => 'Clearing failed. Nothing was changed.'];
        }
        foreach ($bookingIds as $id) { // private chat photos of the deleted bookings
            $dir = WRITEPATH . 'uploads/chat/' . preg_replace('/[^A-Za-z0-9_-]/', '', $id);
            if (is_dir($dir)) {
                array_map('unlink', glob($dir . '/*') ?: []);
                @rmdir($dir);
            }
        }

        return ['ok' => true, 'cleared' => $n + ['accounts' => count($testUsers)]];
    }

    private function del(string $table, string $col, array $ids): int
    {
        $count = 0;
        foreach (array_chunk($ids, 500) as $chunk) {
            $this->db->table($table)->whereIn($col, $chunk)->delete();
            $count += $this->db->affectedRows();
        }

        return $count;
    }
}
