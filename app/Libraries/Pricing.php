<?php

namespace App\Libraries;

/**
 * Server-side port of the prototype's pricing (public/app/models/pricing.js).
 * The server recomputes every fare from the submitted inputs; client totals are
 * never trusted. These are SAMPLE fares, not legacy production rates.
 */
class Pricing
{
    public const VEHICLES = [
        'ebike'      => ['name' => 'E-Bike', 'seats' => 1, 'base' => 30, 'perKm' => 8],
        'motorcycle' => ['name' => 'Motorcycle', 'seats' => 1, 'base' => 40, 'perKm' => 10],
        'tricycle'   => ['name' => 'Tricycle', 'seats' => 3, 'base' => 45, 'perKm' => 12],
        'car'        => ['name' => 'Car', 'seats' => 4, 'base' => 90, 'perKm' => 18],
    ];

    public const PAYMENTS = ['cash', 'gcash', 'wallet'];

    /** Legacy Padala offers only ebike / motorcycle / car (views/padala.js PADALA_VEHICLES). */
    public const PADALA_VEHICLES = ['ebike', 'motorcycle', 'car'];

    public const PABILI = ['fixedFee' => 30, 'maxPurchase' => 2000, 'maxItems' => 10];

    public const PARCEL_SIZES = ['small' => 0, 'medium' => 25, 'large' => 60];

    /** Marketplace service fee, charged once per checkout (on the first store's order). */
    public const MARKET_SERVICE_FEE = 15;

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

    public static function rideFare(string $vehicle, float $km): array
    {
        $v = self::VEHICLES[$vehicle] ?? self::VEHICLES['ebike'];

        return [
            'base'     => $v['base'],
            'distance' => self::roundTo($v['perKm'] * $km, 1),
            'total'    => self::num(self::roundTo($v['base'] + $v['perKm'] * $km, 1)),
        ];
    }

    public static function pabiliCharges(float $km, float $budget): array
    {
        $delivery = self::roundTo(49 + 9 * max(0, $km - 2), 1);

        return [
            'delivery' => self::num($delivery),
            'service'  => self::PABILI['fixedFee'],
            'budget'   => self::num($budget),
            'total'    => self::num($delivery + self::PABILI['fixedFee'] + $budget),
        ];
    }

    public static function padalaCharges(string $vehicle, float $km, string $size, float $weightKg, bool $fragile): array
    {
        $v          = self::VEHICLES[$vehicle] ?? self::VEHICLES['motorcycle'];
        $base       = self::roundTo($v['base'] + $v['perKm'] * $km, 1);
        $sizeFee    = self::PARCEL_SIZES[$size] ?? 0;
        $weightFee  = max(0, (int) ceil($weightKg - 3)) * 8;
        $fragileFee = $fragile ? 20 : 0;

        return [
            'base'       => self::num($base),
            'sizeFee'    => $sizeFee,
            'weightFee'  => $weightFee,
            'fragileFee' => $fragileFee,
            'total'      => self::num($base + $sizeFee + $weightFee + $fragileFee),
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
            return (float) ($b['delivery'] ?? 0);
        }
        if ($b['service'] === 'pabili') {
            return (float) (($b['charges']['delivery'] ?? 0) + ($b['charges']['service'] ?? 0));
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
