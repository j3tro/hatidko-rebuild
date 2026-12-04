<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Fares that admins manage (Pricing & Fare Management). One JSON document in
 * fare_rates (key 'rates'), merged over DEFAULTS, read once per request.
 * Pricing computes every fare from these; bookings keep the price they were
 * created with, so a change applies to new bookings only.
 */
final class FareRates
{
    /** Vehicles that can carry Padala parcels (legacy: no tricycle). */
    public const PADALA_ELIGIBLE = ['ebike', 'motorcycle', 'car'];

    public const DEFAULTS = [
        'vehicles' => [
            'ebike'      => ['base' => 30, 'perKm' => 8, 'minFare' => 0, 'ride' => true, 'padala' => true],
            'motorcycle' => ['base' => 40, 'perKm' => 10, 'minFare' => 0, 'ride' => true, 'padala' => true],
            'tricycle'   => ['base' => 45, 'perKm' => 12, 'minFare' => 0, 'ride' => true, 'padala' => false],
            'car'        => ['base' => 90, 'perKm' => 18, 'minFare' => 0, 'ride' => true, 'padala' => true],
        ],
        // Peak pricing: multiplies the distance fare of rides and Padala and the Pabili delivery fee.
        'surge'  => ['multiplier' => 1, 'label' => ''],
        'pabili' => ['deliveryBase' => 49, 'includedKm' => 2, 'perKm' => 9, 'fixedFee' => 30, 'maxPurchase' => 2000, 'maxItems' => 10],
        'padala' => ['sizes' => ['small' => 0, 'medium' => 25, 'large' => 60], 'freeKg' => 3, 'perKg' => 8, 'fragileFee' => 20, 'maxKg' => 20],
        // Marketplace: the customer pays delivery by distance (store pin → customer pin) and the service fee.
        'market' => ['deliveryBase' => 49, 'includedKm' => 2, 'perKm' => 8, 'serviceFee' => 15],
    ];

    /** [min, max, label] for every number, by path. */
    public const LIMITS = [
        'vehicle.base'        => [0, 1000, 'Base fare'],
        'vehicle.perKm'       => [0, 200, 'Per km'],
        'vehicle.minFare'     => [0, 2000, 'Minimum fare'],
        'surge.multiplier'    => [1, 3, 'Peak multiplier'],
        'pabili.deliveryBase' => [0, 1000, 'Pabili delivery base'],
        'pabili.includedKm'   => [0, 20, 'Pabili included km'],
        'pabili.perKm'        => [0, 200, 'Pabili per km'],
        'pabili.fixedFee'     => [0, 500, 'Pabili service fee'],
        'pabili.maxPurchase'  => [100, 20000, 'Pabili maximum purchase'],
        'pabili.maxItems'     => [1, 50, 'Pabili maximum items'],
        'padala.size'         => [0, 1000, 'Size fee'],
        'padala.freeKg'       => [0, 20, 'Included weight'],
        'padala.perKg'        => [0, 200, 'Per extra kg'],
        'padala.fragileFee'   => [0, 500, 'Fragile fee'],
        'padala.maxKg'        => [1, 50, 'Maximum weight'],
        'market.deliveryBase' => [0, 1000, 'Marketplace delivery base'],
        'market.includedKm'   => [0, 20, 'Marketplace included km'],
        'market.perKm'        => [0, 200, 'Marketplace per km'],
        'market.serviceFee'   => [0, 200, 'Marketplace service fee'],
    ];

    private static ?array $cache = null;

    private static ?int $rev = null;

    public static function flush(): void
    {
        self::$cache = null;
        self::$rev   = null;
    }

    /** Current rates (defaults merged with the saved document). */
    public static function get(?BaseConnection $db = null): array
    {
        if (self::$cache === null) {
            $db ??= db_connect();
            $row   = $db->tableExists('fare_rates') ? $db->table('fare_rates')->where('key', 'rates')->get()->getRowArray() : null;
            $saved = $row ? (json_decode((string) $row['value'], true) ?: []) : [];
            self::$cache = self::merge(self::DEFAULTS, $saved);
            self::$rev   = $row ? (int) strtotime((string) $row['updated_at']) * 1000 + (int) ($row['version'] ?? 0) : 0;
        }

        return self::$cache;
    }

    /** Changes whenever the rates are saved; the apps reload rates when it differs. */
    public static function rev(?BaseConnection $db = null): int
    {
        self::get($db);

        return (int) self::$rev;
    }

    /** Rates for the apps, with vehicle names and seats for the admin screen. */
    public static function forClient(?BaseConnection $db = null): array
    {
        return self::get($db) + ['rev' => self::rev($db)];
    }

    /**
     * Validate and save a full rates document. Returns [errors, changes]: errors by
     * field path (e.g. 'vehicles.car.base'), changes as human-readable lines.
     */
    public static function save(BaseConnection $db, array $in, int $adminId): array
    {
        $cur  = self::get($db);
        $next = $cur;
        $e    = [];

        foreach (self::DEFAULTS['vehicles'] as $code => $_) {
            $v = (array) ($in['vehicles'][$code] ?? []);
            foreach (['base', 'perKm', 'minFare'] as $k) {
                $next['vehicles'][$code][$k] = self::number($v[$k] ?? $cur['vehicles'][$code][$k], 'vehicle.' . $k, "vehicles.$code.$k", $e);
            }
            $next['vehicles'][$code]['ride']   = self::bool($v['ride'] ?? $cur['vehicles'][$code]['ride']);
            $next['vehicles'][$code]['padala'] = in_array($code, self::PADALA_ELIGIBLE, true) && self::bool($v['padala'] ?? $cur['vehicles'][$code]['padala']);
        }
        if (! array_filter(array_column($next['vehicles'], 'ride'))) {
            $e['vehicles'] = 'Keep at least one vehicle on for rides.';
        } elseif (! array_filter(array_column($next['vehicles'], 'padala'))) {
            $e['vehicles'] = 'Keep at least one vehicle on for Padala.';
        }

        $next['surge']['multiplier'] = self::number($in['surge']['multiplier'] ?? $cur['surge']['multiplier'], 'surge.multiplier', 'surge.multiplier', $e);
        $label                       = trim(strip_tags((string) ($in['surge']['label'] ?? $cur['surge']['label'])));
        if (mb_strlen($label) > 40) {
            $e['surge.label'] = 'Keep the peak label to 40 characters.';
        }
        $next['surge']['label'] = mb_substr($label, 0, 40);

        foreach (['deliveryBase', 'includedKm', 'perKm', 'fixedFee', 'maxPurchase', 'maxItems'] as $k) {
            $next['pabili'][$k] = self::number($in['pabili'][$k] ?? $cur['pabili'][$k], 'pabili.' . $k, "pabili.$k", $e, $k === 'maxItems');
        }
        foreach (self::DEFAULTS['padala']['sizes'] as $size => $_) {
            $next['padala']['sizes'][$size] = self::number($in['padala']['sizes'][$size] ?? $cur['padala']['sizes'][$size], 'padala.size', "padala.sizes.$size", $e);
        }
        foreach (['freeKg', 'perKg', 'fragileFee', 'maxKg'] as $k) {
            $next['padala'][$k] = self::number($in['padala'][$k] ?? $cur['padala'][$k], 'padala.' . $k, "padala.$k", $e);
        }
        if (! isset($e['padala.freeKg'], $e['padala.maxKg']) && $next['padala']['freeKg'] > $next['padala']['maxKg']) {
            $e['padala.freeKg'] = 'Included weight cannot be more than the maximum weight.';
        }
        foreach (['deliveryBase', 'includedKm', 'perKm', 'serviceFee'] as $k) {
            $next['market'][$k] = self::number($in['market'][$k] ?? $cur['market'][$k], 'market.' . $k, "market.$k", $e);
        }

        if ($e) {
            return [$e, []];
        }
        $changes = self::diff($cur, $next);
        if (! $changes) {
            return [[], []];
        }
        $prev    = $db->table('fare_rates')->where('key', 'rates')->get()->getRowArray();
        $db->table('fare_rates')->replace([
            'key' => 'rates', 'value' => json_encode($next, JSON_UNESCAPED_UNICODE), 'version' => (int) ($prev['version'] ?? 0) + 1,
            'updated_by' => $adminId, 'updated_at' => date('Y-m-d H:i:s'),
        ]);
        self::flush();

        return [[], $changes];
    }

    /** Human-readable list of what changed, for the audit log. */
    public static function diff(array $a, array $b, string $path = ''): array
    {
        $out = [];
        foreach ($b as $k => $v) {
            $p = $path === '' ? (string) $k : $path . '.' . $k;
            if (is_array($v)) {
                $out = array_merge($out, self::diff((array) ($a[$k] ?? []), $v, $p));
            } elseif (($a[$k] ?? null) !== $v) {
                $fmt   = static fn ($x) => is_bool($x) ? ($x ? 'on' : 'off') : ($x === '' ? '(none)' : (string) $x);
                $out[] = sprintf('%s %s → %s', $p, $fmt($a[$k] ?? null), $fmt($v));
            }
        }

        return $out;
    }

    public static function limitMessage(string $limit): string
    {
        [$min, $max, $label] = self::LIMITS[$limit];

        return sprintf('%s must be from %s to %s.', $label, number_format($min), number_format($max));
    }

    private static function number(mixed $v, string $limit, string $path, array &$e, bool $int = false): float|int
    {
        [$min, $max] = self::LIMITS[$limit];
        if (! is_numeric($v) || (float) $v < $min || (float) $v > $max || ($int && floor((float) $v) !== (float) $v)) {
            $e[$path] = $int && is_numeric($v) && floor((float) $v) !== (float) $v ? 'Use a whole number.' : self::limitMessage($limit);

            return 0;
        }

        return Pricing::num(round((float) $v, 2));
    }

    private static function bool(mixed $v): bool
    {
        return filter_var($v, FILTER_VALIDATE_BOOLEAN);
    }

    private static function merge(array $base, array $over): array
    {
        foreach ($base as $k => $v) {
            if (! array_key_exists($k, $over)) {
                continue;
            }
            if (is_array($v)) {
                $base[$k] = self::merge($v, (array) $over[$k]);
            } elseif (is_bool($v)) {
                $base[$k] = (bool) $over[$k];
            } elseif (is_string($v)) {
                $base[$k] = (string) $over[$k];
            } elseif (is_numeric($over[$k])) {
                $base[$k] = Pricing::num((float) $over[$k]);
            }
        }

        return $base;
    }
}
