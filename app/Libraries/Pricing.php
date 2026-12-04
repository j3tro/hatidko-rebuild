<?php

namespace App\Libraries;

/**
 * Server-side port of the prototype's pricing (public/app/models/pricing.js).
 * The server recomputes every fare from the submitted inputs; client totals are
 * never trusted. Rates come from FareRates (admin Pricing & Fare Management);
 * the defaults are SAMPLE fares, not legacy production rates.
 */
class Pricing
{
    /** Fixed vehicle facts. Fares and which services a vehicle offers are in FareRates. */
    public const VEHICLES = [
        'ebike'      => ['name' => 'E-Bike', 'seats' => 1],
        'motorcycle' => ['name' => 'Motorcycle', 'seats' => 1],
        'tricycle'   => ['name' => 'Tricycle', 'seats' => 3],
        'car'        => ['name' => 'Car', 'seats' => 4],
    ];

    public const PAYMENTS = ['cash', 'gcash', 'wallet'];

    public static function rates(): array
    {
        return FareRates::get();
    }

    /** Vehicle codes currently offered for a service ('ride' or 'padala'). */
    public static function vehiclesFor(string $service): array
    {
        return array_keys(array_filter(self::rates()['vehicles'], static fn ($v) => ! empty($v[$service])));
    }

    /** Marketplace service fee, charged once per checkout (on the first store's order). */
    public static function marketServiceFee(): float|int
    {
        return self::rates()['market']['serviceFee'];
    }

    /** The peak multiplier's extra on top of an amount (0 when there is no peak pricing). */
    private static function surgeOn(float $amount): float
    {
        $m = (float) self::rates()['surge']['multiplier'];

        return $m > 1 ? self::roundTo($amount * $m, 1) - self::roundTo($amount, 1) : 0.0;
    }

    /** Same 32-bit FNV-1a hash as core/format.js `hash()` (over UTF-16 code units). */
    public static function hash(string $str): int
    {
        $h     = 2166136261;
        $units = $str === '' ? [] : unpack('v*', mb_convert_encoding($str, 'UTF-16LE', 'UTF-8'));

        foreach ($units as $u) {
            $h ^= $u;
            $h = ($h * 16777619) & 0xFFFFFFFF;
        }

        return $h;
    }

    /** JavaScript Math.round (half up). */
    public static function jsRound(float $n): float
    {
        return floor($n + 0.5);
    }

    public static function roundTo(float $n, float $step = 5): float
    {
        return self::jsRound($n / $step) * $step;
    }

    /** Deterministic simulated route between two typed addresses (2.0–14.0 km). */
    public static function simulateRoute(string $from, string $to): array
    {
        $h  = self::hash(mb_strtolower(trim($from)) . '→' . mb_strtolower(trim($to)));
        $km = self::jsRound((2 + ($h % 120) / 10) * 10) / 10;

        return ['km' => $km, 'minutes' => (int) self::jsRound($km * 3.2 + 4)];
    }

    /**
     * Ride fare: base + per km, times the peak multiplier, at least the vehicle's
     * minimum fare. `surge` and `minFare` appear only when they add something.
     */
    public static function rideFare(string $vehicle, float $km): array
    {
        $all   = self::rates()['vehicles'];
        $v     = $all[$vehicle] ?? $all['ebike'];
        $raw   = $v['base'] + $v['perKm'] * $km;
        $fare  = self::roundTo($raw, 1);
        $surge = self::surgeOn($raw);
        $min   = max(0, $v['minFare'] - ($fare + $surge));
        $out   = ['base' => $v['base'], 'distance' => self::roundTo($v['perKm'] * $km, 1)];
        if ($surge > 0) {
            $out['surge'] = self::num($surge);
        }
        if ($min > 0) {
            $out['minFare'] = self::num($min);
        }

        return $out + ['total' => self::num($fare + $surge + $min)];
    }

    public static function pabiliCharges(float $km, float $budget): array
    {
        $r        = self::rates()['pabili'];
        $raw      = $r['deliveryBase'] + $r['perKm'] * max(0, $km - $r['includedKm']);
        $delivery = self::roundTo($raw, 1);
        $surge    = self::surgeOn($raw);
        $out      = ['delivery' => self::num($delivery), 'service' => $r['fixedFee']];
        if ($surge > 0) {
            $out['surge'] = self::num($surge);
        }

        return $out + ['budget' => self::num($budget), 'total' => self::num($delivery + $surge + $r['fixedFee'] + $budget)];
    }

    /** Marketplace delivery by road distance: base for the first included km, then per km (× peak). */
    public static function marketDelivery(float $km): array
    {
        $m     = self::rates()['market'];
        $raw   = $m['deliveryBase'] + $m['perKm'] * max(0, $km - $m['includedKm']);
        $surge = self::surgeOn($raw);
        $out   = ['delivery' => self::num(self::roundTo($raw, 1))];
        if ($surge > 0) {
            $out['surge'] = self::num($surge);
        }

        return $out;
    }

    public static function padalaCharges(string $vehicle, float $km, string $size, float $weightKg, bool $fragile): array
    {
        $rates      = self::rates();
        $p          = $rates['padala'];
        $v          = $rates['vehicles'][$vehicle] ?? $rates['vehicles']['motorcycle'];
        $raw        = $v['base'] + $v['perKm'] * $km;
        $base       = self::roundTo($raw, 1);
        $surge      = self::surgeOn($raw);
        $sizeFee    = $p['sizes'][$size] ?? 0;
        $weightFee  = self::num(max(0, (int) ceil($weightKg - $p['freeKg'])) * $p['perKg']);
        $fragileFee = $fragile ? $p['fragileFee'] : 0;
        $out        = ['base' => self::num($base)];
        if ($surge > 0) {
            $out['surge'] = self::num($surge);
        }

        return $out + [
            'sizeFee'    => $sizeFee,
            'weightFee'  => $weightFee,
            'fragileFee' => $fragileFee,
            'total'      => self::num($base + $surge + $sizeFee + $weightFee + $fragileFee),
        ];
    }

    /**
     * The rider's fare for a job, before HatidKo's service charge: the trip total for
     * rides and parcels, the delivery + Pabili fee for Pabili (not the items bought),
     * and the delivery fee for Marketplace orders (not the food or items).
     */
    public static function jobFare(array $b): float
    {
        if ($b['service'] === 'order') {
            return (float) (($b['delivery'] ?? 0) + ($b['surge'] ?? 0));
        }
        if ($b['service'] === 'pabili') {
            return (float) (($b['charges']['delivery'] ?? 0) + ($b['charges']['surge'] ?? 0) + ($b['charges']['service'] ?? 0));
        }

        return (float) ($b['total'] ?? 0);
    }

    /** HatidKo's service charge for a job: `pct` % of the job fare, to the centavo. Deducted from driver credit. */
    public static function serviceCharge(array $b, float $pct): float
    {
        return round(self::jobFare($b) * max(0, $pct) / 100, 2);
    }

    /** What the rider keeps: the job fare minus the service charge (default 20%, set by admins). */
    public static function driverEarning(array $b, float $pct = 20): float
    {
        return round(self::jobFare($b) - self::serviceCharge($b, $pct), 2);
    }

    /** Integers stay integers in JSON (64, not 64.0), matching the UI's numbers. */
    public static function num(float|int $n): float|int
    {
        $f = (float) $n;

        return floor($f) === $f && abs($f) < PHP_INT_MAX ? (int) $f : round($f, 2);
    }
}
