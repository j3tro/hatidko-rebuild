<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Database;
use Throwable;

/**
 * Booking and order rules for ride, padala, pabili and marketplace orders.
 * Ported from the prototype (public/app/models/bookings.js) and enforced here:
 * ownership, eligibility and valid status transitions. Ordinary users,
 * simulator panes and bots all go through these same methods.
 *
 * Every change runs in mutate(): the booking row is locked (SELECT … FOR UPDATE),
 * the rule is checked against the locked row, and the change, its timeline event
 * and a new global sync revision are committed together. Two drivers accepting
 * the same job therefore serialize on the row: one wins, the other gets "taken".
 *
 * Results: ['ok' => bool, 'booking' => array|null, 'error' => string, 'code' => int, 'reason' => string]
 */
class BookingService
{
    public const FLOWS = [
        'ride'   => ['pending', 'accepted', 'arrived', 'in_progress', 'completed'],
        'padala' => ['pending', 'accepted', 'arrived', 'in_progress', 'completed'],
        'pabili' => ['dispatching', 'accepted', 'purchasing', 'in_progress', 'completed'],
        'order'  => ['placed', 'accepted', 'preparing', 'ready', 'in_progress', 'completed'],
    ];

    public const PREFIX = ['ride' => 'RD', 'padala' => 'PD', 'pabili' => 'PB', 'order' => 'MK'];

    public const TAKEN = 'This request is no longer available. Another rider may have taken it, or the customer cancelled.';

    private const BOT_RIDERS = [
        ['name' => 'Mark R.', 'lgu' => 'LGU-QC-04821', 'color' => 'Red', 'plate' => 'NBA 4821'],
        ['name' => 'Joy S.', 'lgu' => 'LGU-MKT-11930', 'color' => 'Gray', 'plate' => 'NDC 1193'],
        ['name' => 'Paolo D.', 'lgu' => 'LGU-PSG-07745', 'color' => 'White', 'plate' => 'NEX 7745'],
    ];

    private const BOT_MODELS = ['ebike' => 'Nwow E-Bike', 'motorcycle' => 'Yamaha NMAX', 'tricycle' => 'Honda TMX Tricycle', 'car' => 'Toyota Vios'];

    public const REJECT_REASONS = ['Item out of stock', 'Store is too busy', 'Closing soon', 'Cannot deliver to this area'];

    public BaseConnection $db;
    public BookingRepository $repo;

    public function __construct(?BaseConnection $db = null)
    {
        $this->db   = $db ?? Database::connect();
        $this->repo = new BookingRepository($this->db);
    }

    /* =================================================================
     * Pure rules (mirror bookings.js)
     * ================================================================= */

    public static function isActiveStatus(string $status): bool
    {
        return ! in_array($status, BookingRepository::TERMINAL, true);
    }

    public static function canCancel(string $service, string $status): bool
    {
        if ($service === 'order') {
            return $status === 'placed';
        }

        return in_array($status, ['pending', 'dispatching', 'accepted', 'no_rider_found'], true);
    }

    /** True while the job waits for a rider (row or draft fields). */
    public static function needsDriver(string $service, string $status, bool $hasDriver): bool
    {
        if ($hasDriver || ! self::isActiveStatus($status)) {
            return false;
        }
        if ($service === 'order') {
            return in_array($status, ['accepted', 'preparing', 'ready'], true);
        }

        return $status === self::FLOWS[$service][0];
    }

    /** Vehicle + service-preference eligibility (legacy service-preferences). */
    public static function fitsDriver(string $service, ?string $vehicle, array $driver): bool
    {
        if (empty($driver['pref_' . $service])) {
            return false;
        }
        if ($service === 'ride' || $service === 'padala') {
            return ! $vehicle || $vehicle === $driver['vehicle'];
        }

        return $driver['vehicle'] !== 'tricycle' || $service !== 'order';
    }

    /** The driver's next step for a job, or null (mirrors driverStep()). */
    public static function driverStep(string $service, string $status): ?array
    {
        $map = [
            'ride'   => ['accepted' => ['to' => 'arrived', 'label' => "I've arrived at pickup"], 'arrived' => ['to' => 'in_progress', 'label' => 'Start trip'], 'in_progress' => ['to' => 'completed', 'label' => 'Complete trip']],
            'padala' => ['accepted' => ['to' => 'arrived', 'label' => 'Arrived at pickup'], 'arrived' => ['to' => 'in_progress', 'label' => 'Parcel picked up'], 'in_progress' => ['to' => 'completed', 'label' => 'Mark as delivered', 'needs' => 'proof']],
            'pabili' => ['accepted' => ['to' => 'purchasing', 'label' => 'Start buying items'], 'purchasing' => ['to' => 'in_progress', 'label' => 'Items bought · enter receipt', 'needs' => 'receipt'], 'in_progress' => ['to' => 'completed', 'label' => 'Mark as delivered']],
            'order'  => ['ready' => ['to' => 'in_progress', 'label' => 'Picked up the order'], 'in_progress' => ['to' => 'completed', 'label' => 'Mark as delivered']],
        ];
        if ($service === 'order' && in_array($status, ['accepted', 'preparing'], true)) {
            return ['to' => null, 'label' => 'Waiting for the store to finish', 'waiting' => true];
        }

        return $map[$service][$status] ?? null;
    }

    public static function botRider(string $bookingId, ?string $vehicle): array
    {
        $h = Pricing::hash($bookingId);
        $r = self::BOT_RIDERS[$h % count(self::BOT_RIDERS)];
        $v = $vehicle ?: 'motorcycle';

        return ['id' => 'BOT-' . ($h % 97)] + $r + ['vehicle' => $v, 'model' => self::BOT_MODELS[$v] ?? 'Yamaha NMAX', 'bot' => true];
    }

    /* =================================================================
     * Customer
     * ================================================================= */

    /** Create a ride, padala or pabili booking. Fares are recomputed here. */
    public function create(Actor $c, string $service, array $in, bool $simulateNoRider = false): array
    {
        if (! $c->is('customer')) {
            return $this->fail('Sign in as a customer to book.', 403);
        }
        [$errors, $data] = match ($service) {
            'ride'   => BookingValidator::ride($in),
            'padala' => BookingValidator::padala($in),
            'pabili' => BookingValidator::pabili($in),
            default  => [['service' => 'Unknown service.'], []],
        };
        if ($errors) {
            return $this->fail('Please check the highlighted fields.', 422, $errors);
        }
        // The customer confirmed the total on the review screen. If an admin changed the
        // fares since, ask them to look again instead of charging a different amount.
        $quoted = $in['total'] ?? null;
        if (is_numeric($quoted) && abs((float) $quoted - (float) $data['columns']['total']) > 0.009) {
            return $this->fail(sprintf('HatidKo updated its fares. The new total is ₱%s. Check the details and confirm again.', number_format((float) $data['columns']['total'], 2)), 409, [], 'price_changed')
                + ['total' => $data['columns']['total']];
        }

        $this->db->transBegin();

        try {
            $id = $this->insertBooking($c, $service, $data['columns'], $data['details'], $data['items'] ?? []);
            $this->db->transCommit();
        } catch (Throwable $e) {
            $this->abort();
            log_message('error', 'create booking failed: {msg}', ['msg' => $e->getMessage()]);

            return $this->fail('We could not save your booking. Please try again.', 500);
        }

        if ($simulateNoRider) {
            $this->markNoRider($id, 0);
        }

        return $this->okId($id);
    }

    /**
     * Marketplace checkout: one order per store (legacy: one merchant per order).
     * Prices, availability and open status are read from the database.
     *
     * @param list<array{id:string,qty:int}> $lines
     */
    public function checkout(Actor $c, array $lines, array $form): array
    {
        if (! $c->is('customer')) {
            return $this->fail('Sign in as a customer to check out.', 403);
        }
        $errors = BookingValidator::checkoutForm($form);
        if ($errors) {
            return $this->fail('Please check the highlighted fields.', 422, $errors);
        }
        $qty = self::cartQty($lines);
        if (! $qty) {
            return $this->fail('Your cart is empty.', 422);
        }

        $this->db->transStart();
        [$groups, $blocked] = $this->cartGroups($qty);
        if ($blocked) {
            $this->db->transComplete();

            return $this->fail('Your cart changed. A store closed or an item sold out while you were checking out. Review your cart.', 409, [], 'cart_changed') + ['blocked' => $blocked];
        }
        $quote = $this->deliveryQuote($groups, $form);

        // The customer saw a delivery fee at checkout. If the fares (or the route) changed
        // since, show the new total instead of charging a different amount.
        $quoted = $form['quotedTotal'] ?? null;
        if (is_numeric($quoted) && abs((float) $quoted - (float) $quote['total']) > 0.009) {
            $this->db->transComplete();

            return $this->fail(sprintf('HatidKo updated its fares. The new total is ₱%s. Check the details and place the order again.', number_format((float) $quote['total'], 2)), 409, [], 'price_changed')
                + ['quote' => $quote];
        }

        $ids = [];
        foreach ($groups as $storeId => $g) {
            $q       = $quote['stores'][$storeId];
            $details = [
                'vendorNames' => [$g['store']['store_name']],
                'subtotal'    => Pricing::num($g['subtotal']),
                'pickup'      => $g['store']['store_name'] . ', ' . $g['store']['area'],
                'dropoff'     => $form['address'],
                'phone'       => BookingValidator::maskPhone($form['phone']),
                'delivery'    => $q['delivery'],
                'service_fee' => $q['serviceFee'],
                'notes'       => mb_substr((string) ($form['notes'] ?? ''), 0, 200),
                'km'          => $q['km'],
                'routeSource' => $q['routeSource'],
            ];
            if (! empty($q['surge'])) {
                $details['surge'] = $q['surge'];
            }
            if ($q['minutes'] !== null) {
                $details['minutes'] = $q['minutes'];
            }
            if ($q['pickupLL']) {
                $details['pickupLL'] = $q['pickupLL'];
            }
            if ($q['dropoffLL']) {
                $details['dropoffLL'] = $q['dropoffLL'];
            }
            $ids[] = $this->insertBooking($c, 'order', [
                'store_id' => $storeId, 'payment' => $form['payment'], 'total' => $g['subtotal'] + $q['delivery'] + ($q['surge'] ?? 0) + $q['serviceFee'],
            ], $details, $g['lines']);
        }
        $this->db->table('cart_items')->where('user_id', $c->userId)->delete();
        $this->db->transComplete();
        if (! $this->db->transStatus()) {
            $this->db->resetTransStatus();

            return $this->fail('We could not place your order. Please try again.', 500);
        }

        (new Reviews($this->db))->refreshBookings($ids); // real "ordered" counts

        return ['ok' => true, 'orders' => $this->repo->find(static fn ($q) => $q->whereIn('id', $ids))];
    }

    /**
     * Checkout quote: per-store delivery fee by road distance (store pin → customer pin)
     * and the totals, exactly as checkout() will charge them.
     */
    public function checkoutQuote(Actor $c, array $lines, array $form): array
    {
        if (! $c->is('customer')) {
            return $this->fail('Sign in as a customer to check out.', 403);
        }
        if (trim((string) ($form['address'] ?? '')) === '' && ! Geo::point($form['addressLL'] ?? null)) {
            return $this->fail('Set your delivery location to see the delivery fee.', 422, ['address' => 'Enter or pin your delivery address.']);
        }
        if (($pin = Geo::point($form['addressLL'] ?? null)) && ! Geo::inService($pin)) {
            return $this->fail('This delivery address is outside the HatidKo service area.', 422, ['address' => 'This delivery address is outside the HatidKo service area.']);
        }
        $qty = self::cartQty($lines);
        if (! $qty) {
            return $this->fail('Your cart is empty.', 422);
        }
        [$groups, $blocked] = $this->cartGroups($qty);
        if ($blocked) {
            return $this->fail('Your cart changed. A store closed or an item sold out. Review your cart.', 409, [], 'cart_changed') + ['blocked' => $blocked];
        }

        return ['ok' => true, 'quote' => $this->deliveryQuote($groups, $form)];
    }

    /** @return array<string,int> product id => quantity */
    private static function cartQty(array $lines): array
    {
        $qty = [];
        foreach ($lines as $l) {
            $pid = (string) ($l['id'] ?? '');
            $n   = (int) ($l['qty'] ?? 0);
            if ($pid !== '' && $n > 0) {
                $qty[$pid] = min(Cart::MAX_QTY, ($qty[$pid] ?? 0) + $n);
            }
        }

        return $qty;
    }

    /** Cart lines grouped by store, with current prices; and lines that can't be ordered. */
    private function cartGroups(array $qty): array
    {
        $products = $this->db->table('products p')
            ->select('p.id, p.name, p.price, p.is_available, p.store_id, s.name AS store_name, s.area, s.is_open, s.lat, s.lng')
            ->join('stores s', 's.id = p.store_id')->whereIn('p.id', array_keys($qty))
            ->get()->getResultArray();
        $byId = array_column($products, null, 'id');

        $groups  = [];
        $blocked = [];
        foreach ($qty as $pid => $n) {
            $p = $byId[$pid] ?? null;
            if (! $p) {
                $blocked[] = ['id' => $pid, 'name' => $pid, 'reason' => 'removed'];

                continue;
            }
            if (! $p['is_available'] || ! $p['is_open']) {
                $blocked[] = ['id' => $pid, 'name' => $p['name'], 'reason' => $p['is_open'] ? 'sold out' : 'store closed'];
            }
            $groups[$p['store_id']] ??= ['store' => $p, 'lines' => [], 'subtotal' => 0];
            $total                               = (float) $p['price'] * $n;
            $groups[$p['store_id']]['lines'][]    = ['id' => $pid, 'name' => $p['name'], 'qty' => $n, 'price' => (float) $p['price'], 'total' => $total];
            $groups[$p['store_id']]['subtotal'] += $total;
        }

        return [$groups, $blocked];
    }

    /**
     * Delivery by distance for each store's order. With both pins the road router
     * measures store → customer; otherwise the simulated distance between the typed
     * names is used (labelled 'simulated'). The service fee is charged once, on the
     * first store's order.
     */
    private function deliveryQuote(array $groups, array $form): array
    {
        $dropLL  = Geo::point($form['addressLL'] ?? null);
        $dropLL  = $dropLL && Geo::inService($dropLL) ? $dropLL : null;
        $routing = new RoutingService($this->db);
        $stores  = [];
        $sum     = ['subtotal' => 0.0, 'delivery' => 0.0, 'service' => 0.0];
        $i       = 0;
        foreach ($groups as $storeId => $g) {
            $s       = $g['store'];
            $storeLL = $s['lat'] !== null ? [(float) $s['lat'], (float) $s['lng']] : null;
            if ($storeLL && $dropLL) {
                $r       = $routing->route([$storeLL, $dropLL]);
                $km      = max(0.5, round($r['distance'] / 100) / 10);
                $minutes = max(1, (int) round($r['duration'] / 60));
                $source  = $r['provider'];
            } else {
                $sim     = Pricing::simulateRoute($s['store_name'] . ', ' . $s['area'], (string) ($form['address'] ?? ''));
                $km      = $sim['km'];
                $minutes = $sim['minutes'];
                $source  = 'simulated';
            }
            $fee      = Pricing::marketDelivery($km);
            $service  = $i === 0 ? Pricing::marketServiceFee() : 0;
            $stores[$storeId] = [
                'storeId' => $storeId, 'name' => $s['store_name'], 'km' => $km, 'minutes' => $minutes, 'routeSource' => $source,
                'delivery' => $fee['delivery'], 'surge' => $fee['surge'] ?? 0, 'serviceFee' => $service, 'subtotal' => Pricing::num($g['subtotal']),
                'pickupLL' => $storeLL, 'dropoffLL' => $dropLL,
            ];
            $sum['subtotal'] += $g['subtotal'];
            $sum['delivery'] += $fee['delivery'] + ($fee['surge'] ?? 0);
            $sum['service'] += $service;
            $i++;
        }

        return [
            'stores'   => $stores,
            'subtotal' => Pricing::num($sum['subtotal']),
            'delivery' => Pricing::num($sum['delivery']),
            'service'  => Pricing::num($sum['service']),
            'total'    => Pricing::num($sum['subtotal'] + $sum['delivery'] + $sum['service']),
        ];
    }

    public function cancel(Actor $a, string $id, string $reason = ''): array
    {
        return $this->mutate($id, $a, function (BookingDraft $b) use ($a, $reason) {
            if (! $a->is('customer') || (int) $b->customer_id !== $a->userId) {
                return [404, 'Booking not found.'];
            }
            if (! self::canCancel($b->service, $b->status)) {
                return 'It is too late to cancel this booking.';
            }
            $b->status('cancelled', $reason ?: null);
            $b->set('cancelled_by', 'customer');
            $b->set('cancel_reason', $reason !== '' ? mb_substr($reason, 0, 120) : null);

            return true;
        });
    }

    public function retry(Actor $a, string $id): array
    {
        return $this->mutate($id, $a, function (BookingDraft $b) use ($a) {
            if (! $a->is('customer') || (int) $b->customer_id !== $a->userId) {
                return [404, 'Booking not found.'];
            }
            if ($b->status !== 'no_rider_found') {
                return 'Only bookings with no rider found can be retried.';
            }
            $b->status(self::FLOWS[$b->service][0], 'retry');
            $b->set('dispatch_ms', now_ms());
            $b->set('driver_id', null);
            $b->set('bot_driver', null);
            $this->db->table('driver_declines')->where('booking_id', $b->id)->delete();

            return true;
        });
    }

    public function rate(Actor $a, string $id, int $stars): array
    {
        return $this->mutate($id, $a, function (BookingDraft $b) use ($a, $stars) {
            if (! $a->is('customer') || (int) $b->customer_id !== $a->userId) {
                return [404, 'Booking not found.'];
            }
            if ($b->status !== 'completed' || ! $b->hasDriver()) {
                return 'You can rate a rider after the booking is completed.';
            }
            if ($stars < 1 || $stars > 5) {
                return [422, 'Choose from 1 to 5 stars.'];
            }
            $b->set('rating', $stars);
            $b->event('rated', (string) $stars);

            return true;
        });
    }

    /** Legacy rule: no rider accepted within the timeout → no_rider_found. */
    public function markNoRider(string $id, int $limitMs): array
    {
        return $this->mutate($id, Actor::system(), function (BookingDraft $b) use ($limitMs) {
            if ($b->service === 'order' || ! self::needsDriver($b->service, $b->status, $b->hasDriver())) {
                return 'Booking is not waiting for a rider.';
            }
            if ($limitMs > 0 && now_ms() - (int) ($b->dispatch_ms ?? $b->created_ms) <= $limitMs) {
                return 'Timeout not reached.';
            }
            $b->status('no_rider_found', 'No rider accepted in time');

            return true;
        });
    }

    /* =================================================================
     * Driver
     * ================================================================= */

    /** Atomically assign a job to a human driver (one winner per job). */
    public function accept(Actor $a, string $id): array
    {
        if (! $a->is('driver') || ! $a->driverId) {
            return $this->fail('Sign in as a driver first.', 403);
        }
        $driver = null;
        $lock   = function () use ($a, &$driver) {
            $driver = $this->db->query('SELECT * FROM drivers WHERE id = ? FOR UPDATE', [$a->driverId])->getRowArray();
            if (! $driver) {
                return [403, 'Driver profile not found.'];
            }
            if (! $driver['is_online']) {
                return 'Go online to accept requests.';
            }
            if ($this->activeJobId($a->driverId)) {
                return 'Finish your current job first.';
            }

            return true;
        };

        return $this->mutate($id, $a, function (BookingDraft $b) use ($a, &$driver) {
            if (! self::needsDriver($b->service, $b->status, $b->hasDriver())) {
                return [409, self::TAKEN, 'taken'];
            }
            if (! self::fitsDriver($b->service, $b->vehicle, $driver)) {
                return [409, 'This request does not match your vehicle or service preferences.', 'ineligible'];
            }
            if ($this->db->table('driver_declines')->where(['driver_id' => $a->driverId, 'booking_id' => $b->id])->countAllResults()) {
                return [409, 'You declined this request.', 'declined'];
            }
            if (! $a->can('job.' . $b->service)) {
                return [403, 'Your driver role does not allow this kind of job. Contact HatidKo support.', 'permission'];
            }
            // Driver credit pays HatidKo's service charge: enough must be loaded before accepting.
            $charge = Pricing::serviceCharge($b->asArray(), (float) Settings::get($this->db, 'driver_service_charge_pct'));
            if ($why = (new DriverCredit($this->db))->blockReason($a->driverId, $charge)) {
                return [409, $why, 'credit'];
            }
            $b->set('driver_id', $a->driverId);
            $b->event('assigned', $driver['id']);
            if ($b->service !== 'order') {
                $b->status('accepted');
            }

            return true;
        }, $lock);
    }

    /** Bot rider takes the job. `guard` rechecks (inside the lock) that no real driver can. */
    public function acceptBot(string $id, ?callable $guard = null): array
    {
        return $this->mutate($id, Actor::bot(), function (BookingDraft $b) use ($guard) {
            if (! self::needsDriver($b->service, $b->status, $b->hasDriver())) {
                return [409, self::TAKEN, 'taken'];
            }
            if ($guard && ! $guard($b)) {
                return [409, 'A real driver can take this job.', 'human'];
            }
            $bot = self::botRider($b->id, $b->vehicle);
            $b->set('bot_driver', json_encode($bot));
            $b->event('assigned', $bot['name'] . ' (bot)');
            if ($b->service !== 'order') {
                $b->status('accepted');
            }

            return true;
        });
    }

    /** A decline only affects the driver who declined. */
    public function decline(Actor $a, string $id): array
    {
        if (! $a->is('driver')) {
            return $this->fail('Sign in as a driver first.', 403);
        }
        $row = $this->repo->row($id);
        if (! $row) {
            return $this->fail('Booking not found.', 404);
        }
        $this->db->table('driver_declines')->ignore(true)->insert(['driver_id' => $a->driverId, 'booking_id' => $id, 'created_ms' => now_ms()]);
        Revision::next($this->db); // so the driver's own queue refreshes everywhere

        return ['ok' => true];
    }

    /** Driver gives the job back before pickup; it returns to dispatch. */
    public function release(Actor $a, string $id): array
    {
        return $this->mutate($id, $a, function (BookingDraft $b) use ($a) {
            if (! $a->is('driver') || $b->driver_id !== $a->driverId) {
                return [404, 'Booking not found.'];
            }
            if (! in_array($b->status, ['accepted', 'arrived', 'preparing', 'ready'], true)) {
                return 'This job can no longer be released.';
            }
            $b->set('driver_id', null);
            $b->set('dispatch_ms', now_ms());
            $b->event('released', $a->driverId);
            if ($b->service !== 'order') {
                $b->status(self::FLOWS[$b->service][0], 'released');
            }
            // The releasing driver should not be offered the same job again.
            $this->db->table('driver_declines')->ignore(true)->insert(['driver_id' => $a->driverId, 'booking_id' => $b->id, 'created_ms' => now_ms()]);

            return true;
        });
    }

    /** Next service-specific step (arrived, start, pabili purchase + receipt, proof, complete). */
    public function advance(Actor $a, string $id, array $extra = []): array
    {
        return $this->mutate($id, $a, function (BookingDraft $b) use ($a, $extra) {
            if ($a->is('driver')) {
                if ($b->driver_id !== $a->driverId) {
                    return [404, 'Booking not found.'];
                }
            } elseif (! $a->is('bot') || $b->bot_driver === null) {
                return [403, 'Only the assigned rider can update this job.'];
            }
            $step = self::driverStep($b->service, $b->status);
            if (! $step || empty($step['to'])) {
                return 'That step is no longer possible. The booking changed.';
            }
            if (($step['needs'] ?? '') === 'receipt') {
                $amt    = (float) ($extra['receipt'] ?? 0);
                $budget = (float) ($b->budget ?? 0);
                if ($amt <= 0) {
                    return [422, 'Enter the amount on the receipt.'];
                }
                if ($budget > 0 && $amt > $budget) {
                    return [422, 'Receipt is over the customer budget. Call the customer first.'];
                }
                $b->set('receipt', $amt);
            }
            if (($step['needs'] ?? '') === 'proof') {
                $proof = trim((string) ($extra['proof'] ?? ''));
                $b->set('proof', mb_substr($proof !== '' ? $proof : 'Recipient confirmed', 0, 120));
            }
            $b->status($step['to']);
            if ($step['to'] === 'completed') {
                // The service charge is deducted from the driver's credit in this same transaction.
                $pct    = (float) Settings::get($this->db, 'driver_service_charge_pct');
                $charge = Pricing::serviceCharge($b->asArray(), $pct);
                $b->set('earning', Pricing::driverEarning($b->asArray(), $pct));
                $b->set('service_charge', $charge);
                $b->set('completed_ms', now_ms());
                if ($a->is('driver')) {
                    (new DriverCredit($this->db))->charge($a->driverId, $b->id, $charge, $pct);
                }
            }

            return true;
        });
    }

    /* =================================================================
     * Vendor (legacy MerchantOrderController)
     * ================================================================= */

    public function vendorAccept(Actor $a, string $id, int $minutes = 15, ?callable $guard = null): array
    {
        if (! in_array($minutes, [10, 15, 20, 30, 45], true)) {
            return $this->fail('Choose a preparation time.', 422);
        }

        return $this->vendorStep($a, $id, $guard, function (BookingDraft $b) use ($minutes) {
            if ($b->status !== 'placed') {
                return 'This order changed. It may have been cancelled.';
            }
            $b->set('prep_minutes', $minutes);
            $b->set('dispatch_ms', now_ms());
            $b->status('accepted', $minutes . ' min');

            return true;
        });
    }

    public function vendorPreparing(Actor $a, string $id, ?callable $guard = null): array
    {
        return $this->vendorStep($a, $id, $guard, static function (BookingDraft $b) {
            if ($b->status !== 'accepted') {
                return 'This order is not waiting to be prepared.';
            }
            $b->status('preparing');

            return true;
        });
    }

    public function vendorReady(Actor $a, string $id, ?callable $guard = null): array
    {
        return $this->vendorStep($a, $id, $guard, static function (BookingDraft $b) {
            if ($b->status !== 'preparing') {
                return 'This order is not being prepared.';
            }
            $b->status('ready');

            return true;
        });
    }

    public function vendorReject(Actor $a, string $id, string $reason): array
    {
        if (! in_array($reason, self::REJECT_REASONS, true)) {
            return $this->fail('Choose a reason.', 422);
        }

        return $this->vendorStep($a, $id, null, static function (BookingDraft $b) use ($reason) {
            if ($b->status !== 'placed') {
                return 'This order can no longer be rejected.';
            }
            $b->status('cancelled', $reason);
            $b->set('cancelled_by', 'store');
            $b->set('cancel_reason', $reason);

            return true;
        });
    }

    private function vendorStep(Actor $a, string $id, ?callable $guard, callable $rule): array
    {
        return $this->mutate($id, $a, function (BookingDraft $b) use ($a, $guard, $rule) {
            if ($b->service !== 'order') {
                return [404, 'Order not found.'];
            }
            if ($a->is('vendor')) {
                if ($b->store_id !== $a->storeId) {
                    return [404, 'Order not found.'];
                }
            } elseif (! $a->is('bot')) {
                return [403, 'Only the store can update this order.'];
            } elseif ($guard && ! $guard($b)) {
                return [409, 'A real vendor manages this store.', 'human'];
            }

            return $rule($b);
        });
    }

    /* =================================================================
     * Plumbing
     * ================================================================= */

    public function activeJobId(string $driverId): ?string
    {
        $row = $this->db->table('bookings')->select('id')->where('driver_id', $driverId)
            ->whereNotIn('status', BookingRepository::TERMINAL)->get(1)->getRowArray();

        return $row['id'] ?? null;
    }

    /**
     * Lock the booking, apply `rule`, persist. `rule` returns true, an error
     * string (409), or [code, message, reason?]. `lockFirst` runs first inside the
     * same transaction (used to lock the driver row before the booking row).
     */
    public function mutate(string $id, Actor $actor, callable $rule, ?callable $lockFirst = null): array
    {
        $this->db->transBegin();

        try {
            if ($lockFirst && ($pre = $lockFirst()) !== true) {
                $this->db->transRollback();

                return $this->failFrom($pre);
            }
            $row = $this->db->query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [$id])->getRowArray();
            if (! $row) {
                $this->db->transRollback();

                return $this->fail('Booking not found.', 404);
            }
            $draft = new BookingDraft($row, $actor);
            $res   = $rule($draft);
            if ($res !== true) {
                $this->db->transRollback();

                return $this->failFrom($res);
            }

            $now = now_ms();
            $rev = Revision::next($this->db);
            $set = $draft->changed;
            unset($set['details']);
            if (isset($draft->changed['details'])) {
                $set['details'] = json_encode($draft->details, JSON_UNESCAPED_UNICODE);
            }
            $set['rev']        = $rev;
            $set['updated_ms'] = $now;
            $this->db->table('bookings')->where('id', $id)->update($set);

            foreach ($draft->events as $e) {
                $this->db->table('booking_events')->insert($e + ['booking_id' => $id, 'at_ms' => $now]);
            }
            $this->db->transCommit();
            // A cancelled order no longer counts toward its products' "ordered" numbers.
            if ($row['service'] === 'order' && isset($set['status']) && $set['status'] !== $row['status'] && in_array($set['status'], Reviews::NOT_ORDERED, true)) {
                (new Reviews($this->db))->refreshBookings([$id]);
            }
        } catch (Throwable $e) {
            $this->abort();
            log_message('error', 'booking mutate {id} failed: {msg}', ['id' => $id, 'msg' => $e->getMessage()]);

            return $this->fail('Something went wrong. Please try again.', 500);
        }

        return $this->okId($id);
    }

    /**
     * Roll back after an exception and clear CI's failed-transaction flag. In strict
     * mode a failed query (e.g. a lock-wait timeout) otherwise leaves transStatus false
     * for the rest of the request, silently rolling back every later transaction.
     */
    private function abort(): void
    {
        $this->db->transRollback();
        $this->db->resetTransStatus();
    }

    /** Insert a new booking and its first timeline event (caller owns the transaction). */
    public function insertBooking(Actor $c, string $service, array $columns, array $details, array $items = [], ?int $createdMs = null): string
    {
        $now     = $createdMs ?? now_ms();
        $first   = self::FLOWS[$service][0];
        $details = ['customerName' => $c->shortName()] + $details;

        for ($attempt = 0; $attempt < 5; $attempt++) {
            $id = self::PREFIX[$service] . '-' . strtoupper(substr(base_convert((string) $now, 10, 36), -4)) . strtoupper(bin2hex(random_bytes(2)));
            if (! $this->repo->row($id)) {
                break;
            }
        }
        $rev = Revision::next($this->db);
        $this->db->table('bookings')->insert($columns + [
            'id' => $id, 'service' => $service, 'status' => $first, 'customer_id' => $c->userId,
            'details' => json_encode($details, JSON_UNESCAPED_UNICODE), 'rev' => $rev,
            'dispatch_ms' => $service === 'order' ? null : $now, 'created_ms' => $now, 'updated_ms' => $now,
        ]);
        $this->db->table('booking_events')->insert([
            'booking_id' => $id, 'status' => $first, 'event' => 'status', 'actor_type' => 'customer',
            'actor_ref' => 'C' . $c->userId, 'note' => 'created', 'at_ms' => $now,
        ]);
        foreach (array_values($items) as $i => $it) {
            $this->db->table('booking_items')->insert([
                'booking_id' => $id, 'product_id' => $it['id'] ?? null, 'name' => $it['name'], 'qty' => $it['qty'],
                'price' => $it['price'] ?? null, 'total' => $it['total'] ?? null, 'sort' => $i,
            ]);
        }

        return $id;
    }

    private function okId(string $id): array
    {
        return ['ok' => true, 'booking' => $this->repo->one($id)];
    }

    private function failFrom(mixed $res): array
    {
        if (is_array($res)) {
            return $this->fail($res[1], $res[0], [], $res[2] ?? '');
        }

        return $this->fail(is_string($res) ? $res : 'Not allowed.', 409);
    }

    private function fail(string $error, int $code = 409, array $fields = [], string $reason = ''): array
    {
        return ['ok' => false, 'error' => $error, 'code' => $code, 'fields' => $fields, 'reason' => $reason];
    }
}
