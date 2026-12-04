<?php

namespace App\Controllers\Api;

use App\Libraries\BookingService;
use App\Libraries\Catalog;
use App\Libraries\DriverService;
use App\Libraries\Presence;
use App\Libraries\Revision;
use App\Libraries\Simulator;
use App\Libraries\Wallet;
use CodeIgniter\HTTP\ResponseInterface;

/**
 * GET /api/v1/sync?catalogSince=N — polled every ~2 s by every open app.
 * Replaces the prototype's BroadcastChannel: works across tabs, browsers and
 * devices. Returns everything the signed-in actor may see: their bookings (or
 * open jobs / store orders), role state, catalog edits since N, simulator
 * settings and presence. Also drives the simulator tick (bots, timeout).
 */
class SyncController extends ApiController
{
    public function index(): ResponseInterface
    {
        $sim = new Simulator($this->db);
        $sim->tick();

        $presence = new Presence($this->db);
        if ($this->actor) {
            $presence->touch($this->actor);
        }

        $since = $this->request->getGet('catalogSince');
        $out   = [
            'rev'      => Revision::current($this->db),
            'session'  => $this->actor?->toClient(),
            'sim'      => $sim->settings(),
            'presence' => $presence->list(),
            'catalog'  => $since !== null && $since !== '' ? (new Catalog($this->db))->changes((int) $since) : null,
            // Fares (admin Pricing & Fare Management), only when the app's copy is out of date.
            'pricing'  => (string) \App\Libraries\FareRates::rev($this->db) !== (string) $this->request->getGet('pricingRev') ? \App\Libraries\FareRates::forClient($this->db) : null,
            'bookings' => [],
        ];

        $svc = new BookingService($this->db);
        $a   = $this->actor;
        if ($a?->is('customer')) {
            $out['bookings'] = (new \App\Libraries\Tracking($this->db))->attach($svc->repo->find(static fn ($q) => $q->where('customer_id', $a->userId)));
            $out['hints']    = $sim->hints($out['bookings']);
            $out['wallet']   = (new Wallet($this->db))->state($a->userId);
        } elseif ($a?->is('driver')) {
            $out['bookings'] = self::driverBookings($svc, $a->driverId, $a);
            $out['driver']   = (new DriverService($this->db))->state($a->driverId);
        } elseif ($a?->is('vendor')) {
            $out['bookings'] = $a->storeId ? $svc->repo->find(static fn ($q) => $q->where('store_id', $a->storeId)) : [];
        } elseif ($a?->is('admin')) {
            $out['admin'] = ['pending' => (new \App\Libraries\AdminService($this->db))->pendingCounts()];
        }

        // Unread chat per booking and the actor's current call (ringing, live or just ended).
        if ($a && in_array($a->role, ['customer', 'driver', 'vendor'], true)) {
            $out['comms'] = (new \App\Libraries\Comms($this->db))->summary($a);
        }

        return $this->ok($out);
    }

    /**
     * A driver sees their own jobs (history, active) and every request still
     * waiting for a rider; the app filters those by vehicle, preferences and
     * declines exactly as the server does on accept.
     */
    public static function driverBookings(BookingService $svc, string $driverId, ?\App\Libraries\Actor $actor = null): array
    {
        $list = $svc->repo->find(static fn ($q) => $q->groupStart()
            ->where('driver_id', $driverId)
            ->orGroupStart()->where('driver_id', null)->where('bot_driver', null)
            ->whereIn('status', ['pending', 'dispatching', 'accepted', 'preparing', 'ready'])->groupEnd()
            ->groupEnd());

        // Open jobs are limited to ones this driver's vehicle can take and that the driver has
        // not declined, so other customers' trip details only reach eligible drivers. Service
        // preferences stay a client-side filter (the app shows how many jobs they hide); accept()
        // enforces them.
        $db       = db_connect();
        $vehicle  = (string) ($db->table('drivers')->select('vehicle')->where('id', $driverId)->get()->getRow()->vehicle ?? '');
        $declined = array_flip(array_column($db->table('driver_declines')->select('booking_id')->where('driver_id', $driverId)->get()->getResultArray(), 'booking_id'));
        $anyPref  = ['vehicle' => $vehicle, 'pref_ride' => 1, 'pref_padala' => 1, 'pref_pabili' => 1, 'pref_order' => 1];

        // Services the driver's role does not allow are never offered.
        $allowed = static fn (string $service) => ! $actor || $actor->can('job.' . $service);

        return array_values(array_filter($list, static fn ($b) => ($b['driver']['id'] ?? null) === $driverId
            || (BookingService::needsDriver($b['service'], $b['status'], $b['driver'] !== null)
                && ! isset($declined[$b['id']])
                && $allowed($b['service'])
                && BookingService::fitsDriver($b['service'], $b['vehicle'] ?? null, $anyPref))));
    }
}
