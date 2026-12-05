<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Hatidko;

/**
 * Demo simulator ("bots"), server side. When no vendor app is open for a store,
 * or no eligible driver is online, a simulated partner takes the next step so
 * the customer flow always moves. A real driver or vendor always wins: bots
 * never act on a step a real partner can take, and every bot action rechecks
 * eligibility and status inside the booking's row lock, so a delayed bot or the
 * no-rider timeout cannot overwrite a human action.
 *
 * Outside demo mode (the live site) bots only ever act on bookings made by
 * customers an admin marked as test accounts (users.is_test); real bookings
 * are never touched.
 *
 * Exactly one process runs a tick at a time (sim_settings.last_tick_ms slot).
 * Mirrors public/app/models/simulator.js (BOT_DELAY, 90-second legacy rule).
 */
class Simulator
{
    private Hatidko $cfg;
    private BookingService $svc;
    private Presence $presence;

    public function __construct(private BaseConnection $db)
    {
        $this->cfg      = config(Hatidko::class);
        $this->svc      = new BookingService($db);
        $this->presence = new Presence($db);
    }

    public function settings(): array
    {
        $s = $this->db->table('sim_settings')->where('id', 1)->get()->getRowArray()
            ?? ['auto_driver' => 1, 'auto_vendor' => 1, 'no_rider_sec' => 90];

        return ['autoDriver' => (bool) $s['auto_driver'], 'autoVendor' => (bool) $s['auto_vendor'], 'noRiderSec' => (int) $s['no_rider_sec']];
    }

    public function update(array $patch): array
    {
        $set = [];
        if (array_key_exists('autoDriver', $patch)) {
            $set['auto_driver'] = filter_var($patch['autoDriver'], FILTER_VALIDATE_BOOL) ? 1 : 0;
        }
        if (array_key_exists('autoVendor', $patch)) {
            $set['auto_vendor'] = filter_var($patch['autoVendor'], FILTER_VALIDATE_BOOL) ? 1 : 0;
        }
        if (array_key_exists('noRiderSec', $patch)) {
            $n = (int) $patch['noRiderSec'];
            if (! in_array($n, [0, 30, 90], true)) {
                return ['ok' => false, 'code' => 422, 'error' => 'Timeout must be 30, 90 or 0 (off).'];
            }
            $set['no_rider_sec'] = $n;
        }
        if ($set) {
            $this->db->transStart();
            Revision::next($this->db);
            $this->db->table('sim_settings')->where('id', 1)->update($set);
            $this->db->transComplete();
        }

        return ['ok' => true, 'sim' => $this->settings()];
    }

    /** Run bots + timeout once if this request wins the tick slot. Returns steps taken. */
    public function tick(): int
    {
        $now = now_ms();
        $this->db->table('sim_settings')->where('id', 1)->where('last_tick_ms <', $now - $this->cfg->tickIntervalMs)
            ->update(['last_tick_ms' => $now]);
        if ($this->db->affectedRows() !== 1) {
            return 0;
        }

        $sim   = $this->settings();
        $ctx   = $this->context();
        $taken = 0;
        foreach ($this->activeRows() as $b) {
            $steps = $this->botSteps($b, $ctx);
            $auto  = array_values(array_filter($steps, static fn ($s) => $s['ready'] && ($s['actor'] === 'vendor' ? $sim['autoVendor'] : $sim['autoDriver'])));
            if ($auto) {
                if (($auto[0]['run'])()['ok'] ?? false) {
                    $taken++;
                    $ctx = $this->context(); // a bot took a job: refresh who is busy
                }

                continue;
            }
            $limit = $sim['noRiderSec'] * 1000;
            if ($limit > 0 && $b['service'] !== 'order' && $this->needsDriver($b)
                && $now - (int) ($b['dispatch_ms'] ?? $b['created_ms']) > $limit) {
                if ($this->svc->markNoRider($b['id'], $limit)['ok']) {
                    $taken++;
                }
            }
        }

        return $taken;
    }

    /** Customer "Skip ahead (simulator)": run the next bot step now. */
    public function skip(Actor $c, string $id): array
    {
        $b = $this->svc->repo->row($id);
        if (! $b || ! $c->is('customer') || (int) $b['customer_id'] !== $c->userId) {
            return ['ok' => false, 'code' => 404, 'error' => 'Booking not found.'];
        }
        if (! $this->botsAllowed($b)) {
            return ['ok' => false, 'code' => 409, 'error' => 'Simulator steps are only for test accounts.'];
        }
        $steps = $this->botSteps($b, $this->context());
        if (! $steps) {
            return ['ok' => false, 'code' => 409, 'error' => 'A real partner is handling this step.'];
        }

        return ($steps[0]['run'])();
    }

    /**
     * UI hints per booking: can the customer skip ahead, and who are they
     * waiting for (store, dispatch, driver; real partner or bot).
     *
     * @param list<array> $bookings client-shaped bookings
     */
    public function hints(array $bookings): array
    {
        if (! $bookings) {
            return [];
        }
        $ids  = array_column(array_filter($bookings, static fn ($b) => BookingService::isActiveStatus($b['status'])), 'id');
        $rows = $ids ? array_column($this->scoped($this->db->table('bookings b')->select('b.*')->whereIn('b.id', $ids))->get()->getResultArray(), null, 'id') : [];
        $ctx  = $this->context();
        $out  = [];
        foreach ($rows as $id => $b) {
            $out[$id] = ['canSkip' => (bool) $this->botSteps($b, $ctx), 'waiting' => $this->waitingOn($b, $ctx)];
        }

        return $out;
    }

    /* ------------------------------------------------------------------ */

    private function context(): array
    {
        return ['drivers' => $this->presence->liveDrivers(), 'stores' => array_flip($this->presence->liveStores())];
    }

    private function activeRows(): array
    {
        return $this->scoped($this->db->table('bookings b')->select('b.*')->whereNotIn('b.status', BookingRepository::TERMINAL))
            ->orderBy('b.created_ms')->get()->getResultArray();
    }

    /** Live site: limit a bookings query to test customers' bookings. */
    private function scoped($q)
    {
        return $this->cfg->demoMode ? $q : $q->join('users tu', 'tu.id = b.customer_id')->where('tu.is_test', 1);
    }

    /** May bots act on this booking? Always in demo mode; on the live site only for test customers. */
    public function botsAllowed(array $b): bool
    {
        return $this->cfg->demoMode
            || (bool) $this->db->table('users')->where(['id' => (int) $b['customer_id'], 'is_test' => 1])->countAllResults();
    }

    private function needsDriver(array $b): bool
    {
        return BookingService::needsDriver($b['service'], $b['status'], $b['driver_id'] !== null || $b['bot_driver'] !== null);
    }

    /** Is an eligible, idle, online driver present who has not declined this job? */
    public function realDriverFor(array $b, ?array $ctx = null): bool
    {
        foreach (($ctx ?? $this->context())['drivers'] as $d) {
            if ($d['is_online'] && ! $d['job'] && ! isset($d['declines'][$b['id']])
                && BookingService::fitsDriver($b['service'], $b['vehicle'], $d)) {
                return true;
            }
        }

        return false;
    }

    public function realVendorFor(?string $storeId, ?array $ctx = null): bool
    {
        return $storeId !== null && isset(($ctx ?? $this->context())['stores'][$storeId]);
    }

    /** Steps a bot may take for a booking: [{actor, ready, run}] (mirrors botSteps()). */
    private function botSteps(array $b, array $ctx): array
    {
        if (! BookingService::isActiveStatus($b['status'])) {
            return [];
        }
        $now   = now_ms();
        $since = $now - (int) $b['updated_ms'];
        $steps = [];
        $bot   = Actor::bot();
        $id    = $b['id'];

        if ($b['service'] === 'order' && ! $this->realVendorFor($b['store_id'], $ctx)) {
            $guard = fn (BookingDraft $d) => ! $this->realVendorFor($d->store_id);
            $run   = match ($b['status']) {
                'placed'    => fn () => $this->svc->vendorAccept($bot, $id, 15, $guard),
                'accepted'  => fn () => $this->svc->vendorPreparing($bot, $id, $guard),
                'preparing' => fn () => $this->svc->vendorReady($bot, $id, $guard),
                default     => null,
            };
            if ($run) {
                $steps[] = ['actor' => 'vendor', 'ready' => $since > $this->cfg->botVendorMs, 'run' => $run];
            }
        }
        if ($this->needsDriver($b) && ! $this->realDriverFor($b, $ctx)) {
            $steps[] = [
                'actor' => 'driver', 'ready' => $now - (int) ($b['dispatch_ms'] ?? $b['updated_ms']) > $this->cfg->botDriverAcceptMs,
                'run'   => fn () => $this->svc->acceptBot($id, fn (BookingDraft $d) => ! $this->realDriverFor($d->row)),
            ];
        }
        if ($b['bot_driver'] !== null && (BookingService::driverStep($b['service'], $b['status'])['to'] ?? null)) {
            $budget  = (float) ($b['budget'] ?? 0);
            $steps[] = [
                'actor' => 'driver', 'ready' => $since > $this->cfg->botDriverStepMs,
                'run'   => fn () => $this->svc->advance($bot, $id, ['receipt' => $budget > 0 ? round($budget * 0.9) : 250, 'proof' => 'Simulated recipient']),
            ];
        }

        return $steps;
    }

    private function waitingOn(array $b, array $ctx): ?array
    {
        if ($b['driver_id'] !== null) {
            $d = $this->db->table('drivers d')->select('u.first_name, u.last_name')->join('users u', 'u.id = d.user_id')->where('d.id', $b['driver_id'])->get()->getRowArray();

            return ['kind' => 'driver', 'real' => true, 'name' => $d ? $d['first_name'] . ' ' . mb_substr($d['last_name'], 0, 1) . '.' : ''];
        }
        if ($b['service'] === 'order' && in_array($b['status'], ['placed', 'accepted', 'preparing'], true)) {
            return ['kind' => 'vendor', 'real' => $this->realVendorFor($b['store_id'], $ctx)];
        }
        if ($this->needsDriver($b)) {
            return ['kind' => 'dispatch', 'real' => $this->realDriverFor($b, $ctx)];
        }
        $bot = $b['bot_driver'] ? json_decode($b['bot_driver'], true) : null;

        return ['kind' => 'driver', 'real' => false, 'name' => $bot['name'] ?? null];
    }
}
