<?php

namespace App\Controllers\Api;

use App\Libraries\BookingService;
use App\Libraries\Cart;
use App\Libraries\Reviews;
use App\Libraries\Simulator;
use App\Libraries\Wallet;
use CodeIgniter\HTTP\ResponseInterface;

/** Customer app: bookings, marketplace cart and checkout, tracking, wallet, saved places. */
class CustomerController extends ApiController
{
    private function svc(): BookingService
    {
        return new BookingService($this->db);
    }

    public function bookings(): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }
        $uid  = $this->actor->userId;
        $list = $this->svc()->repo->find(static fn ($q) => $q->where('customer_id', $uid));

        return $this->ok(['bookings' => $list, 'hints' => (new Simulator($this->db))->hints($list)]);
    }

    public function booking(string $id): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }
        $b = $this->svc()->repo->one($id);
        if (! $b || $b['customerKey'] !== $this->actor->customerKey()) {
            return $this->error('Booking not found.', 404); // never reveal other customers' bookings
        }

        return $this->ok(['booking' => $b, 'hints' => (new Simulator($this->db))->hints([$b])]);
    }

    public function create(): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }
        $in       = $this->input();
        $service  = (string) ($in['service'] ?? '');
        if (in_array($service, ['ride', 'padala', 'pabili'], true) && ($r = $this->permit('book.' . $service, 'Your account cannot book this service. Contact HatidKo support.'))) {
            return $r;
        }
        if (($in['data']['payment'] ?? '') === 'wallet' && ($r = $this->permit('wallet.use', 'Wallet payments are turned off for your account. Choose cash or GCash.'))) {
            return $r;
        }
        $noRider  = $this->cfg->demoMode && ($in['simulate'] ?? '') === 'no_rider';
        $res      = $this->svc()->create($this->actor, (string) ($in['service'] ?? ''), (array) ($in['data'] ?? []), $noRider);

        return $this->result($res)->setStatusCode($res['ok'] ? 201 : (int) $res['code']);
    }

    public function checkout(): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }
        $in = $this->input();
        if ($r = $this->permit('market.order', 'Your account cannot place Marketplace orders. Contact HatidKo support.')) {
            return $r;
        }
        if (($in['form']['payment'] ?? '') === 'wallet' && ($r = $this->permit('wallet.use', 'Wallet payments are turned off for your account. Choose cash or GCash.'))) {
            return $r;
        }

        return $this->result($this->svc()->checkout($this->actor, (array) ($in['lines'] ?? []), (array) ($in['form'] ?? [])));
    }

    /** POST checkout/quote — delivery fee by distance for each store, before placing the order. */
    public function checkoutQuote(): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }
        $in = $this->input();

        return $this->result($this->svc()->checkoutQuote($this->actor, (array) ($in['lines'] ?? []), (array) ($in['form'] ?? [])));
    }

    public function cancel(string $id): ResponseInterface
    {
        return $this->guard('customer') ?? $this->result($this->svc()->cancel($this->actor, $id, (string) ($this->input()['reason'] ?? '')));
    }

    public function retry(string $id): ResponseInterface
    {
        return $this->guard('customer') ?? $this->result($this->svc()->retry($this->actor, $id));
    }

    /** Older apps: rate the rider only. Same as reviews with { driver: { stars } }. */
    public function rate(string $id): ResponseInterface
    {
        return $this->saveReviews($id, ['driver' => ['stars' => $this->input()['stars'] ?? 0]]);
    }

    /** POST bookings/:id/reviews: { driver: {stars, comment}, products: [{id, stars, comment}] } after completion. */
    public function reviews(string $id): ResponseInterface
    {
        $in = $this->input();

        return $this->saveReviews($id, array_intersect_key($in, array_flip(['driver', 'products'])));
    }

    private function saveReviews(string $id, array $in): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }
        $res = (new Reviews($this->db))->submit($this->actor, $id, $in);
        if (! $res['ok']) {
            return $this->result($res);
        }

        return $this->ok(['booking' => $this->svc()->repo->one($id), 'reviews' => $res['reviews']]);
    }

    /** "Skip ahead (simulator)": any booking in demo mode; on the live site only test customers' bookings. */
    public function skip(string $id): ResponseInterface
    {
        return $this->guard('customer') ?? $this->result((new Simulator($this->db))->skip($this->actor, $id));
    }

    /** Track by code. Status is public; addresses only for the booking's owner. */
    public function track(string $code): ResponseInterface
    {
        $b = $this->svc()->repo->one(strtoupper(trim($code)));
        if (! $b) {
            return $this->error('No booking matches that code.', 404);
        }
        $own = $this->actor && $this->actor->customerKey() === $b['customerKey'];

        return $this->ok(['booking' => ['id' => $b['id'], 'service' => $b['service'], 'status' => $b['status'], 'cancelledBy' => $b['cancelledBy'] ?? null]
            + ($own ? ['pickup' => $b['pickup'] ?? '', 'dropoff' => $b['dropoff'] ?? ''] : [])]);
    }

    /* ---------------- cart ---------------- */

    public function cart(): ResponseInterface
    {
        return $this->guard('customer') ?? $this->ok(['cart' => (new Cart($this->db))->get($this->actor->userId)]);
    }

    public function saveCart(): ResponseInterface
    {
        return $this->guard('customer') ?? $this->ok(['cart' => (new Cart($this->db))->replace($this->actor->userId, (array) ($this->input()['cart'] ?? []))]);
    }

    /* ---------------- wallet ---------------- */

    public function wallet(): ResponseInterface
    {
        return $this->guard('customer') ?? $this->ok(['wallet' => (new Wallet($this->db))->state($this->actor->userId)]);
    }

    public function topup(): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }
        if ($r = $this->permit('wallet.use', 'The wallet is turned off for your account. Contact HatidKo support.')) {
            return $r;
        }
        $in = $this->input();

        return $this->result((new Wallet($this->db))->topup($this->actor, $in['amount'] ?? 0, trim((string) ($in['reference'] ?? ''))));
    }

    /* ---------------- saved places ---------------- */

    public function places(): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }

        return $this->ok(['places' => array_map(static fn ($p) => ['id' => (int) $p['id'], 'label' => $p['label'], 'address' => $p['address'],
            'lat' => $p['lat'] !== null ? (float) $p['lat'] : null, 'lng' => $p['lng'] !== null ? (float) $p['lng'] : null],
            $this->db->table('saved_places')->where('user_id', $this->actor->userId)->orderBy('id')->get()->getResultArray())]);
    }

    public function addPlace(): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }
        $in    = $this->input();
        $label = mb_substr(trim((string) ($in['label'] ?? '')), 0, 40);
        $addr  = mb_substr(trim((string) ($in['address'] ?? '')), 0, 190);
        $e     = array_filter(['label' => $label === '' ? 'Add a label.' : null, 'address' => $addr === '' ? 'Add an address.' : null]);
        if ($e) {
            return $this->error('Please check the highlighted fields.', 422, $e);
        }
        $ll = \App\Libraries\Geo::point([$in['lat'] ?? null, $in['lng'] ?? null]);
        $this->db->table('saved_places')->insert(['user_id' => $this->actor->userId, 'label' => $label, 'address' => $addr,
            'lat' => $ll[0] ?? null, 'lng' => $ll[1] ?? null, 'created_at' => date('Y-m-d H:i:s')]);

        return $this->places();
    }

    public function deletePlace(int $id): ResponseInterface
    {
        if ($r = $this->guard('customer')) {
            return $r;
        }
        $this->db->table('saved_places')->where(['id' => $id, 'user_id' => $this->actor->userId])->delete();

        return $this->places();
    }
}
