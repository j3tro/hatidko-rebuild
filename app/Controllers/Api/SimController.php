<?php

namespace App\Controllers\Api;

use App\Database\Seeds\BookingHistorySeeder;
use App\Database\Seeds\CatalogSeeder;
use App\Libraries\BookingService;
use App\Libraries\Presence;
use App\Libraries\Revision;
use App\Libraries\Simulator;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Database;

/** Simulator page endpoints (demo mode only): live board, settings, reset. */
class SimController extends ApiController
{
    public function board(): ResponseInterface
    {
        if ($r = $this->demoOnly()) {
            return $r;
        }
        $sim = new Simulator($this->db);
        $sim->tick();
        $svc    = new BookingService($this->db);
        $active = $svc->repo->find(static fn ($q) => $q->whereNotIn('status', ['completed', 'cancelled', 'no_rider_found']));

        // Event log: latest booking events with display names for the actors.
        $events = $this->db->table('booking_events e')
            ->select('e.id, e.booking_id, e.status, e.event, e.actor_type, e.actor_ref, e.note, e.at_ms, b.service, b.cancel_reason, u.first_name, u.last_name')
            ->join('bookings b', 'b.id = e.booking_id')
            ->join('drivers d', "d.id = e.actor_ref AND e.actor_type = 'driver'", 'left')
            ->join('users u', 'u.id = d.user_id', 'left')
            ->groupStart()->where('e.note', null)->orWhere('e.note !=', 'seed')->groupEnd()
            ->orderBy('e.id', 'DESC')->get(40)->getResultArray();

        $drivers = $this->db->table('drivers d')->select('d.id, d.vehicle, u.first_name, u.last_name')->join('users u', 'u.id = d.user_id')
            ->where('u.is_demo', 1)->orderBy('d.id')->get()->getResultArray();

        return $this->ok([
            'sim'      => $sim->settings(),
            'presence' => (new Presence($this->db))->list(),
            'active'   => $active,
            'hints'    => $sim->hints($active),
            'drivers'  => array_map(static fn ($d) => ['driverId' => $d['id'], 'name' => $d['first_name'], 'lastName' => $d['last_name'], 'vehicle' => $d['vehicle']], $drivers),
            'log'      => array_map(static fn ($e) => [
                'id' => (int) $e['id'], 'at' => (int) $e['at_ms'], 'bookingId' => $e['booking_id'], 'service' => $e['service'],
                'event' => $e['event'], 'status' => $e['status'], 'actor' => $e['actor_type'], 'note' => $e['note'],
                'driverName' => $e['first_name'] ? $e['first_name'] . ' ' . mb_substr($e['last_name'], 0, 1) . '.' : null,
            ], $events),
            'rev'      => Revision::current($this->db),
        ]);
    }

    public function settings(): ResponseInterface
    {
        return $this->demoOnly() ?? $this->result((new Simulator($this->db))->update($this->input()));
    }

    /**
     * "Reset all": back to the seeded demo — bookings, carts, payouts, demo
     * sign-ins, presence and vendor catalog edits. Accounts are kept.
     */
    public function reset(): ResponseInterface
    {
        if ($r = $this->demoOnly()) {
            return $r;
        }
        $db = $this->db;
        $db->transStart();
        foreach (['bookings', 'driver_payouts', 'cart_items', 'presence', 'demo_actor_tokens'] as $t) {
            $db->table($t)->emptyTable();
        }
        $db->table('wallet_transactions')->where('type !=', 'opening')->delete();
        $db->table('driver_credit_transactions')->where('type !=', 'opening')->delete();
        $db->table('drivers')->update(['is_online' => 0, 'pref_ride' => 1, 'pref_padala' => 1, 'pref_pabili' => 1, 'pref_order' => 1]);

        // Restore seeded catalog values; bump the revision so open apps refresh.
        $rev = Revision::next($db);
        $fx  = CatalogSeeder::fixture();
        foreach ($fx['stores'] as $s) {
            $db->table('stores')->where('id', $s['id'])->where('is_open !=', $s['isOpen'] ? 1 : 0)->update(['is_open' => $s['isOpen'] ? 1 : 0, 'rev' => $rev]);
        }
        foreach ($fx['products'] as $p) {
            $db->table('products')->where('id', $p['id'])->groupStart()->where('price !=', $p['price'])->orWhere('is_available !=', $p['available'] ? 1 : 0)->groupEnd()
                ->update(['price' => $p['price'], 'is_available' => $p['available'] ? 1 : 0, 'rev' => $rev]);
        }
        $db->table('sim_settings')->where('id', 1)->update(['auto_driver' => 1, 'auto_vendor' => 1, 'no_rider_sec' => 90]);
        $db->transComplete();

        $seeder = Database::seeder();
        $seeder->setSilent(true);
        $seeder->call(BookingHistorySeeder::class);

        return $this->ok(['rev' => Revision::current($db)]);
    }
}
