<?php

namespace App\Libraries;

/** Small geographic helpers. Coordinates are [lat, lng] in degrees. */
final class Geo
{
    /** Rough service box: the Philippines. */
    private const BOX = ['minLat' => 4.5, 'maxLat' => 21.2, 'minLng' => 116.9, 'maxLng' => 126.7];

    /** Great-circle distance in metres. */
    public static function distance(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $r    = 6371000.0;
        $dLat = deg2rad($lat2 - $lat1);
        $dLng = deg2rad($lng2 - $lng1);
        $a    = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;

        return $r * 2 * atan2(sqrt($a), sqrt(1 - $a));
    }

    /** Parse [lat, lng] (array or {lat,lng}); returns null when invalid. */
    public static function point(mixed $v): ?array
    {
        if (is_array($v) && isset($v['lat'], $v['lng'])) {
            $v = [$v['lat'], $v['lng']];
        }
        if (! is_array($v) || count($v) < 2 || ! is_numeric($v[0] ?? null) || ! is_numeric($v[1] ?? null)) {
            return null;
        }
        $lat = (float) $v[0];
        $lng = (float) $v[1];
        if ($lat < -90 || $lat > 90 || $lng < -180 || $lng > 180) {
            return null;
        }

        return [round($lat, 6), round($lng, 6)];
    }

    /** True when the point is inside HatidKo's service box. */
    public static function inService(array $p): bool
    {
        return $p[0] >= self::BOX['minLat'] && $p[0] <= self::BOX['maxLat'] && $p[1] >= self::BOX['minLng'] && $p[1] <= self::BOX['maxLng'];
    }
}
