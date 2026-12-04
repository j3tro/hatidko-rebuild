<?php

namespace App\Libraries;

/**
 * Server-side validation for each service, mirroring the UI's form rules
 * (controllers/ride.js, padala.js, pabili.js, market.js checkout). Returns
 * [errors, data] where data = ['columns' => …, 'details' => …, 'items' => …]
 * with prices recomputed by Pricing.
 */
class BookingValidator
{
    public static function str(array $in, string $key, int $max = 190): string
    {
        return mb_substr(trim((string) ($in[$key] ?? '')), 0, $max);
    }

    public static function maskPhone(string $p): string
    {
        $d = preg_replace('/\D/', '', $p);

        return strlen($d) >= 7 ? substr($d, 0, 4) . ' ••• ' . substr($d, -4) : 'Hidden';
    }

    /** Pickup/destination rules shared by every service. */
    private static function route(array $in, string $fromMsg, string $toMsg): array
    {
        $e  = [];
        $p  = self::str($in, 'pickup');
        $d  = self::str($in, 'dropoff');
        if ($p === '') {
            $e['pickup'] = $fromMsg;
        }
        if ($d === '') {
            $e['dropoff'] = $toMsg;
        }
        if ($p !== '' && $d !== '' && mb_strtolower($p) === mb_strtolower($d)) {
            $e['dropoff'] = 'Pickup and destination must be different.';
        }

        return [$e, $p, $d];
    }

    /**
     * Distance used for pricing. With both map pins, the server asks the road
     * router itself (client distances are never trusted). Without pins (old
     * clients, typed text only) the legacy simulated distance is used and
     * labelled as such.
     */
    private static function distance(array $in, string $p, string $d, array &$e): array
    {
        $a = Geo::point($in['pickupLL'] ?? null);
        $b = Geo::point($in['dropoffLL'] ?? null);
        if (! $a || ! $b) {
            return Pricing::simulateRoute($p, $d) + ['routeSource' => 'simulated'];
        }
        if (! Geo::inService($a)) {
            $e['pickup'] = 'This pickup point is outside the HatidKo service area.';
        }
        if (! Geo::inService($b)) {
            $e['dropoff'] = 'This destination is outside the HatidKo service area.';
        }
        if (! $e && Geo::distance($a[0], $a[1], $b[0], $b[1]) < 30) {
            $e['dropoff'] = 'Pickup and destination are the same spot. Move one of the pins.';
        }
        if ($e) {
            return [];
        }
        $r  = (new RoutingService(db_connect()))->route([$a, $b]);
        $km = max(0.5, round($r['distance'] / 100) / 10);
        if ($km > 100) {
            $e['dropoff'] = 'This trip is longer than 100 km. Choose a destination closer to the pickup.';

            return [];
        }

        return ['km' => $km, 'minutes' => max(1, (int) round($r['duration'] / 60)), 'pickupLL' => $a, 'dropoffLL' => $b, 'routeSource' => $r['provider']];
    }

    /** The route facts stored in booking details. */
    private static function routeDetails(array $route): array
    {
        return array_intersect_key($route, array_flip(['km', 'minutes', 'pickupLL', 'dropoffLL', 'routeSource']));
    }

    private static function payment(array $in, array &$e): string
    {
        $pay = (string) ($in['payment'] ?? 'cash');
        if (! in_array($pay, Pricing::PAYMENTS, true)) {
            $e['payment'] = 'Choose a payment method.';
        }

        return $pay;
    }

    public static function ride(array $in): array
    {
        [$e, $p, $d] = self::route($in, 'Enter a pickup location.', 'Enter a destination.');
        $vehicle     = (string) ($in['vehicle'] ?? 'motorcycle');
        $pass        = (int) ($in['passengers'] ?? 1);
        $v           = Pricing::VEHICLES[$vehicle] ?? null;
        if (! $v) {
            $e['vehicle'] = 'Choose a vehicle type.';
        } elseif (! in_array($vehicle, Pricing::vehiclesFor('ride'), true)) {
            $e['vehicle'] = $v['name'] . ' rides are not available right now. Choose another ride option.';
        } elseif ($pass < 1 || $pass > $v['seats']) {
            $e['passengers'] = 'This vehicle type supports up to ' . $v['seats'] . ' passenger' . ($v['seats'] === 1 ? '' : 's') . '.';
        }
        $pay   = self::payment($in, $e);
        $route = $e ? [] : self::distance($in, $p, $d, $e);
        if ($e) {
            return [$e, []];
        }
        $fare = Pricing::rideFare($vehicle, $route['km']);

        return [[], [
            'columns' => ['vehicle' => $vehicle, 'payment' => $pay, 'total' => $fare['total']],
            'details' => ['pickup' => $p, 'dropoff' => $d, 'passengers' => $pass, 'notes' => self::str($in, 'notes', 200)] + self::routeDetails($route),
        ]];
    }

    public static function padala(array $in): array
    {
        [$e, $p, $d] = self::route($in, 'Enter the pickup address.', 'Enter the delivery address.');
        $parcel      = (array) ($in['parcel'] ?? []);
        $sender      = trim((string) (($in['sender']['name'] ?? '') ?: ($in['senderName'] ?? '')));
        $recipient   = trim((string) (($in['recipient']['name'] ?? '') ?: ($in['recipientName'] ?? '')));
        $desc        = self::str($parcel, 'description', 160);
        $size        = (string) ($parcel['size'] ?? 'small');
        $weight      = (float) ($parcel['weight'] ?? 0);
        $fragile     = filter_var($parcel['fragile'] ?? false, FILTER_VALIDATE_BOOL);
        $vehicle     = (string) ($in['vehicle'] ?? 'motorcycle');

        if ($sender === '') {
            $e['senderName'] = 'Enter the sender name.';
        }
        if ($recipient === '') {
            $e['recipientName'] = 'Recipient name and mobile number are required.';
        }
        foreach (['senderPhone', 'recipientPhone'] as $k) {
            if (isset($in[$k]) && ! Auth::isMobile((string) $in[$k])) {
                $e[$k] = 'Enter a valid PH mobile number (09XXXXXXXXX).';
            }
        }
        if ($desc === '') {
            $e['description'] = 'Please describe what you are sending.';
        }
        $rates = Pricing::rates()['padala'];
        if (! array_key_exists($size, $rates['sizes'])) {
            $e['size'] = 'Choose a parcel size.';
        }
        if ($weight <= 0) {
            $e['weight'] = 'Please enter the package weight.';
        } elseif ($weight > $rates['maxKg']) {
            $e['weight'] = 'Padala parcels can weigh up to ' . $rates['maxKg'] . ' kg.';
        }
        if (! in_array($vehicle, Pricing::vehiclesFor('padala'), true)) {
            $e['vehicle'] = 'Choose a vehicle offered for Padala.';
        }
        $pay   = self::payment($in, $e);
        $route = $e ? [] : self::distance($in, $p, $d, $e);
        if ($e) {
            return [$e, []];
        }
        $charges = Pricing::padalaCharges($vehicle, $route['km'], $size, $weight, $fragile);

        return [[], [
            'columns' => ['vehicle' => $vehicle, 'payment' => $pay, 'total' => $charges['total']],
            'details' => [
                'pickup' => $p, 'dropoff' => $d,
                'parcel' => ['description' => $desc, 'size' => $size, 'weight' => Pricing::num($weight), 'fragile' => $fragile],
                'sender' => ['name' => mb_substr($sender, 0, 80)], 'recipient' => ['name' => mb_substr($recipient, 0, 80)],
                'notes' => self::str($in, 'notes', 200), 'charges' => $charges,
            ] + self::routeDetails($route),
        ]];
    }

    public static function pabili(array $in): array
    {
        [$e, $p, $d] = self::route($in, 'Enter the store area or pickup point.', 'Enter your delivery address.');
        $items       = [];
        foreach ((array) ($in['itemsList'] ?? $in['items'] ?? []) as $it) {
            $name = trim((string) (is_array($it) ? ($it['name'] ?? '') : $it));
            $qty  = is_array($it) ? max(1, min(99, (int) ($it['qty'] ?? 1))) : 1;
            if ($name !== '') {
                $items[] = ['name' => mb_substr($name, 0, 80), 'qty' => $qty];
            }
        }
        if (! $items) {
            $e['items'] = 'Add at least one item to your shopping list.';
        } elseif (count($items) > Pricing::rates()['pabili']['maxItems']) {
            $e['items'] = 'You can add up to ' . Pricing::rates()['pabili']['maxItems'] . ' items per Pabili.';
        }
        $budget = ($in['budget'] ?? '') === '' ? 0.0 : (float) $in['budget'];
        $pay    = self::payment($in, $e);
        if ($pay === 'gcash' && $budget <= 0) {
            $e['budget'] = 'An estimated item budget is required when using Pabili GCash.';
        }
        if ($budget < 0) {
            $e['budget'] = 'Budget cannot be negative.';
        }
        if ($budget > Pricing::rates()['pabili']['maxPurchase']) {
            $e['budget'] = 'The estimated item budget exceeds the current Pabili maximum of ₱' . number_format((float) Pricing::rates()['pabili']['maxPurchase'], 2) . '.';
        }
        $route = $e ? [] : self::distance($in, $p, $d, $e);
        if ($e) {
            return [$e, []];
        }
        $charges = Pricing::pabiliCharges($route['km'], $budget);

        return [[], [
            'columns' => ['payment' => $pay, 'total' => $charges['total'], 'budget' => $budget],
            'details' => [
                'items' => array_map(static fn ($i) => $i['name'] . ' × ' . $i['qty'], $items),
                'store' => self::str($in, 'store', 120), 'pickup' => $p, 'dropoff' => $d, 'notes' => self::str($in, 'notes', 200),
                'charges' => $charges,
            ] + self::routeDetails($route),
            'items' => $items,
        ]];
    }

    public static function checkoutForm(array $f): array
    {
        $e = [];
        if (mb_strlen(trim((string) ($f['address'] ?? ''))) < 6) {
            $e['address'] = 'Enter a complete delivery address.';
        }
        if (! Auth::isMobile((string) ($f['phone'] ?? ''))) {
            $e['phone'] = 'Enter a valid PH mobile number (09XXXXXXXXX).';
        }
        if (! in_array((string) ($f['payment'] ?? ''), Pricing::PAYMENTS, true)) {
            $e['payment'] = 'Choose a payment method.';
        }
        if (($pin = Geo::point($f['addressLL'] ?? null)) && ! Geo::inService($pin)) {
            $e['address'] = 'This delivery address is outside the HatidKo service area.';
        }

        return $e;
    }
}
