<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Platform settings that admins can change (app_settings table). Values are read
 * once per request; unknown keys fall back to DEFAULTS.
 */
final class Settings
{
    public const DEFAULTS = [
        // Share of each completed job's fare that HatidKo keeps, deducted from the driver's credit.
        'driver_service_charge_pct' => 20,
        // Drivers need at least this much credit (and enough for the job's charge) to accept jobs.
        'driver_min_credit' => 50,
        // When 0, customer wallet top-ups wait for an admin; when 1 they are approved after a short delay.
        'customer_topup_auto_approve' => 0,
        // When 0, driver credit top-ups wait for an admin.
        'driver_topup_auto_approve' => 0,
        // A product shows "Popular" once at least this many units were ordered.
        'badge_popular_min' => 5,
        // New products show "New" for this many days (admins can change each product).
        'badge_new_days' => 14,
    ];

    /** Validation and labels for the admin settings screen. */
    public const RULES = [
        'driver_service_charge_pct'   => ['label' => 'Driver service charge (%)', 'min' => 0, 'max' => 50, 'type' => 'number'],
        'driver_min_credit'           => ['label' => 'Minimum driver credit (₱)', 'min' => 0, 'max' => 5000, 'type' => 'number'],
        'customer_topup_auto_approve' => ['label' => 'Auto-approve customer top-ups', 'type' => 'bool'],
        'driver_topup_auto_approve'   => ['label' => 'Auto-approve driver credit top-ups', 'type' => 'bool'],
        'badge_popular_min'           => ['label' => 'Orders needed for "Popular"', 'min' => 1, 'max' => 1000, 'type' => 'number'],
        'badge_new_days'              => ['label' => 'Days a new product shows "New"', 'min' => 1, 'max' => 90, 'type' => 'number'],
    ];

    private static ?array $cache = null;

    public static function flush(): void
    {
        self::$cache = null;
    }

    public static function all(BaseConnection $db): array
    {
        if (self::$cache === null) {
            $rows        = array_column($db->table('app_settings')->get()->getResultArray(), 'value', 'key');
            self::$cache = [];
            foreach (self::DEFAULTS as $k => $default) {
                $v               = $rows[$k] ?? $default;
                self::$cache[$k] = (self::RULES[$k]['type'] ?? 'number') === 'bool' ? (bool) (int) $v : Pricing::num((float) $v);
            }
        }

        return self::$cache;
    }

    public static function get(BaseConnection $db, string $key): mixed
    {
        return self::all($db)[$key] ?? self::DEFAULTS[$key] ?? null;
    }

    /** Validate and save a patch. Returns [errors, changed]. */
    public static function save(BaseConnection $db, array $patch, int $adminId): array
    {
        $errors  = [];
        $changed = [];
        $current = self::all($db);
        foreach ($patch as $k => $v) {
            $rule = self::RULES[$k] ?? null;
            if (! $rule) {
                continue;
            }
            if ($rule['type'] === 'bool') {
                $val = filter_var($v, FILTER_VALIDATE_BOOLEAN) ? '1' : '0';
            } else {
                if (! is_numeric($v) || (float) $v < $rule['min'] || (float) $v > $rule['max']) {
                    $errors[$k] = sprintf('%s must be from %s to %s.', $rule['label'], $rule['min'], $rule['max']);

                    continue;
                }
                $val = (string) round((float) $v, 2);
            }
            $old = $rule['type'] === 'bool' ? ($current[$k] ? '1' : '0') : (string) $current[$k];
            if ($old !== $val) {
                $changed[$k] = [$old, $val];
            }
            $patch[$k] = $val;
        }
        if ($errors) {
            return [$errors, []];
        }
        foreach ($changed as $k => [, $val]) {
            $db->table('app_settings')->replace(['key' => $k, 'value' => $val, 'updated_by' => $adminId, 'updated_at' => date('Y-m-d H:i:s')]);
        }
        self::flush();

        return [[], $changed];
    }
}
