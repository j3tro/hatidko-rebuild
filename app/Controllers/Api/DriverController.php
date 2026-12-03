<?php

namespace App\Controllers\Api;

use App\Libraries\BookingService;
use App\Libraries\DriverService;
use CodeIgniter\HTTP\ResponseInterface;

/** Driver app: availability, preferences, jobs (accept/decline/release/steps), earnings, withdrawals. */
class DriverController extends ApiController
{
    private function svc(): BookingService
    {
        return new BookingService($this->db);
    }

    private function drv(): DriverService
    {
        return new DriverService($this->db);
    }

    public function online(): ResponseInterface
    {
        return $this->guard('driver') ?? $this->result($this->drv()->setOnline($this->actor, ! empty($this->input()['online'])));
    }

    /** POST driver/location: a GPS fix from the driver app. */
    public function location(): ResponseInterface
    {
        return $this->guard('driver') ?? $this->result((new \App\Libraries\Tracking($this->db))->update($this->actor, $this->input()));
    }

    public function prefs(): ResponseInterface
    {
        if ($r = $this->guard('driver')) {
            return $r;
        }
        $in = $this->input();

        return $this->result($this->drv()->setPref($this->actor, (string) ($in['key'] ?? ''), ! empty($in['on'])));
    }

    /** This driver's own jobs plus requests waiting for a rider. */
    public function jobs(): ResponseInterface
    {
        if ($r = $this->guard('driver')) {
            return $r;
        }

        return $this->ok(['bookings' => SyncController::driverBookings($this->svc(), $this->actor->driverId), 'driver' => $this->drv()->state($this->actor->driverId)]);
    }

    public function accept(string $id): ResponseInterface
    {
        if ($r = $this->guard('driver')) {
            return $r;
        }

        return $this->result($this->svc()->accept($this->actor, $id), ['driver' => $this->drv()->state($this->actor->driverId)]);
    }

    public function decline(string $id): ResponseInterface
    {
        if ($r = $this->guard('driver')) {
            return $r;
        }

        return $this->result($this->svc()->decline($this->actor, $id), ['driver' => $this->drv()->state($this->actor->driverId)]);
    }

    public function release(string $id): ResponseInterface
    {
        return $this->guard('driver') ?? $this->result($this->svc()->release($this->actor, $id));
    }

    public function advance(string $id): ResponseInterface
    {
        return $this->guard('driver') ?? $this->result($this->svc()->advance($this->actor, $id, $this->input()));
    }

    public function withdraw(): ResponseInterface
    {
        return $this->guard('driver') ?? $this->result($this->drv()->withdraw($this->actor, $this->input()['amount'] ?? 0));
    }

    /** Earnings summary computed on the server (the UI shows the same figures). */
    public function earnings(): ResponseInterface
    {
        if ($r = $this->guard('driver')) {
            return $r;
        }
        $id   = $this->actor->driverId;
        $done = $this->db->table('bookings')->select('COUNT(*) n, COALESCE(SUM(earning),0) e')->where(['driver_id' => $id, 'status' => 'completed'])->get()->getRowArray();
        $cash = $this->db->table('bookings')->selectSum('total', 't')->where(['driver_id' => $id, 'status' => 'completed', 'payment' => 'cash'])->get()->getRow()->t ?? 0;

        return $this->ok(['earnings' => [
            'allCount' => (int) $done['n'], 'all' => (float) $done['e'], 'cashCollected' => (float) $cash,
            'balance' => $this->drv()->balance($id), 'minWithdraw' => $this->cfg->minWithdraw,
        ]]);
    }
}
