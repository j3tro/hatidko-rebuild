<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Map;

/**
 * Live driver positions.
 *  - Drivers report GPS fixes (validated, rate-limited, timestamp-checked).
 *  - Customers see approximate nearby drivers (rounded, no identity).
 *  - Only the customer of an active booking gets that driver's precise
 *    position, and only while the booking is active (see attach()).
 * In demo mode, a few clearly flagged simulated riders fill the nearby map.
 */
class Tracking
{
    private Map $cfg;

    public function __construct(private BaseConnection $db)
    {
        $this->cfg = config(Map::class);
    }

    /** Save a GPS fix from the driver app. */
    public function update(Actor $a, array $in): array
    {
        $p = Geo::point([$in['lat'] ?? null, $in['lng'] ?? null]);
        if (! $p) {
            return ['ok' => false, 'code' => 422, 'error' => 'Invalid coordinates.'];
        }
        if (! ServiceArea::inPhilippines($p)) { // riders may drive outside the service area (e.g. going home)
            return ['ok' => false, 'code' => 422, 'error' => 'This location is outside the HatidKo service area.'];
        }
        $now = RoutingService::nowMs();
        $at  = isset($in['at']) && is_numeric($in['at']) ? (int) $in['at'] : $now;
        if ($at > $now + 30000 || $at < $now - 120000) {
            return ['ok' => false, 'code' => 422, 'error' => 'GPS time is out of range. Check the device clock.'];
        }
        $row = $this->db->table('drivers')->select('location_ms')->where('id', $a->driverId)->get()->getRowArray();
        if ($row && $row['location_ms'] !== null && $at <= (int) $row['location_ms']) {
            return ['ok' => true, 'ignored' => 'stale']; // out-of-order or duplicate fix
        }
        $heading = isset($in['heading']) && is_numeric($in['heading']) ? (((int) round((float) $in['heading'])) % 360 + 360) % 360 : null;
        $speed   = isset($in['speed']) && is_numeric($in['speed']) ? max(0, min(60, (float) $in['speed'])) : null;
        $acc     = isset($in['accuracy']) && is_numeric($in['accuracy']) ? max(0, min(5000, (float) $in['accuracy'])) : null;

        $this->db->table('drivers')->where('id', $a->driverId)->update([
            'lat' => $p[0], 'lng' => $p[1], 'heading' => $heading, 'speed' => $speed, 'accuracy' => $acc, 'location_ms' => $at,
        ]);

        return ['ok' => true];
    }

    /** Nearby online drivers for the customer map (approximate, anonymous). */
    public function nearby(array $p, bool $demo): array
    {
        $since = RoutingService::nowMs() - $this->cfg->gpsStaleSeconds * 1000;
        $deg   = $this->cfg->nearbyRadiusKm / 111;
        $rows  = $this->db->table('drivers')->select('id, vehicle, lat, lng, heading')
            ->where('is_online', 1)->where('location_ms >', $since)
            ->where('lat >', $p[0] - $deg)->where('lat <', $p[0] + $deg)->where('lng >', $p[1] - $deg)->where('lng <', $p[1] + $deg)
            ->get()->getResultArray();

        $busy = array_flip(array_column($this->db->table('bookings')->select('driver_id')->where('driver_id IS NOT NULL')
            ->whereNotIn('status', BookingRepository::TERMINAL)->get()->getResultArray(), 'driver_id'));

        $out = [];
        foreach ($rows as $d) {
            if (Geo::distance($p[0], $p[1], (float) $d['lat'], (float) $d['lng']) > $this->cfg->nearbyRadiusKm * 1000) {
                continue;
            }
            // ~100 m approximation with a stable per-driver offset, so customers never get a precise position.
            $h     = crc32($d['id']);
            $out[] = [
                'lat' => round((float) $d['lat'], 3) + (($h & 0xFF) / 255 - 0.5) * 0.0008,
                'lng' => round((float) $d['lng'], 3) + ((($h >> 8) & 0xFF) / 255 - 0.5) * 0.0008,
                'heading' => (int) ($d['heading'] ?? 0), 'vehicle' => $d['vehicle'], 'busy' => isset($busy[$d['id']]), 'sim' => false,
            ];
        }

        return $demo ? array_merge($out, self::ambient($p)) : $out;
    }

    /**
     * Demo only: simulated riders cruising near the point. Deterministic per
     * ~2 km cell and slowly moving with time, so every customer sees the same
     * traffic. Flagged `sim: true` and labelled in the UI.
     */
    public static function ambient(array $p): array
    {
        $cellLat = floor($p[0] * 50) / 50;
        $cellLng = floor($p[1] * 50) / 50;
        $seed    = crc32(sprintf('%.2f,%.2f', $cellLat, $cellLng));
        $t       = microtime(true) / 60; // minutes
        $types   = ['motorcycle', 'motorcycle', 'motorcycle', 'car', 'tricycle', 'ebike'];
        $out     = [];
        for ($i = 0; $i < 7; $i++) {
            $h     = crc32($seed . ':' . $i);
            $r     = 0.004 + ($h & 0xFF) / 255 * 0.012;       // 0.4–1.8 km orbit
            $w     = 0.25 + (($h >> 8) & 0xFF) / 255 * 0.35;  // radians per minute
            $phase = (($h >> 16) & 0xFF) / 255 * 6.283;
            $dir   = ($h >> 24) & 1 ? 1 : -1;
            $a     = $phase + $dir * $w * $t;
            $lat   = $p[0] + $r * cos($a);
            $lng   = $p[1] + $r * sin($a) / cos(deg2rad($p[0]));
            // Heading = direction of travel on the orbit.
            $heading = (int) fmod(rad2deg(atan2($dir * cos($a), -$dir * sin($a))) + 360, 360);
            $out[]   = ['lat' => round($lat, 5), 'lng' => round($lng, 5), 'heading' => $heading, 'vehicle' => $types[$h % count($types)], 'busy' => ($h % 4) === 0, 'sim' => true];
        }

        return $out;
    }

    /**
     * Add the assigned driver's live position to a customer's own active
     * bookings. Bot (simulated) drivers have no GPS; the app animates them
     * along the route and labels them as simulated.
     */
    public function attach(array $bookings): array
    {
        $ids = [];
        foreach ($bookings as $b) {
            if (($b['driver']['id'] ?? null) && empty($b['driver']['bot']) && BookingService::isActiveStatus($b['status'])) {
                $ids[] = $b['driver']['id'];
            }
        }
        if (! $ids) {
            return $bookings;
        }
        $since = RoutingService::nowMs() - $this->cfg->gpsStaleSeconds * 1000;
        $loc   = [];
        foreach ($this->db->table('drivers')->select('id, lat, lng, heading, speed, accuracy, location_ms')->whereIn('id', array_unique($ids))->get()->getResultArray() as $d) {
            if ($d['location_ms'] !== null && $d['lat'] !== null) {
                $loc[$d['id']] = [
                    'lat' => (float) $d['lat'], 'lng' => (float) $d['lng'], 'heading' => $d['heading'] !== null ? (int) $d['heading'] : null,
                    'speed' => $d['speed'] !== null ? (float) $d['speed'] : null, 'accuracy' => $d['accuracy'] !== null ? (float) $d['accuracy'] : null,
                    'at' => (int) $d['location_ms'], 'stale' => (int) $d['location_ms'] < $since,
                ];
            }
        }
        foreach ($bookings as &$b) {
            $id = $b['driver']['id'] ?? null;
            if ($id && isset($loc[$id]) && empty($b['driver']['bot']) && BookingService::isActiveStatus($b['status'])) {
                $b['driverLoc'] = $loc[$id];
            }
        }

        return $bookings;
    }
}
