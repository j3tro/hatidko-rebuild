<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Where HatidKo operates: admin-drawn circles (service_zones) and the
 * quick-search places customers see before typing (map_places.is_quick).
 *
 * Used by bookings (pickup/drop-off must be inside), store pins, and place
 * search, which only asks the geocoder inside the zones' bounding box and
 * drops anything outside, so suggestions stay local and come back fast.
 * With no active zone the whole Philippines counts (safe fallback).
 */
final class ServiceArea
{
    public const MIN_RADIUS = 300;
    public const MAX_RADIUS = 50000;
    public const MAX_ZONES  = 30;
    public const PLACE_KINDS = ['landmark' => 'Landmark', 'area' => 'Barangay / area'];

    /** Philippines, used when no zone is active and to sanity-check zone centres. */
    private const PH = ['minLat' => 4.5, 'maxLat' => 21.2, 'minLng' => 116.9, 'maxLng' => 126.7];

    private static ?array $zones = null;

    public static function flush(): void
    {
        self::$zones = null;
    }

    /** Active zones: [['id','name','lat','lng','radius']]. Cached per request. */
    public static function zones(?BaseConnection $db = null): array
    {
        if (self::$zones === null) {
            $db ??= db_connect();
            self::$zones = $db->tableExists('service_zones')
                ? array_map(self::zone(...), $db->table('service_zones')->where('is_active', 1)->orderBy('id')->get()->getResultArray())
                : [];
        }

        return self::$zones;
    }

    private static function zone(array $r): array
    {
        return ['id' => (int) $r['id'], 'name' => $r['name'], 'lat' => (float) $r['lat'], 'lng' => (float) $r['lng'], 'radius' => (int) $r['radius_m'], 'active' => (bool) $r['is_active']];
    }

    public static function inPhilippines(array $p): bool
    {
        return $p[0] >= self::PH['minLat'] && $p[0] <= self::PH['maxLat'] && $p[1] >= self::PH['minLng'] && $p[1] <= self::PH['maxLng'];
    }

    /** Is [lat, lng] inside an active zone? */
    public static function contains(array $p, ?BaseConnection $db = null): bool
    {
        $zones = self::zones($db);
        if (! $zones) {
            return self::inPhilippines($p);
        }
        foreach ($zones as $z) {
            if (Geo::distance($p[0], $p[1], $z['lat'], $z['lng']) <= $z['radius']) {
                return true;
            }
        }

        return false;
    }

    /** Bounding box of all active zones as "minLng,minLat,maxLng,maxLat" (Photon's bbox), or null. */
    public static function bbox(?BaseConnection $db = null): ?string
    {
        $zones = self::zones($db);
        if (! $zones) {
            return null;
        }
        $b = [INF, INF, -INF, -INF];
        foreach ($zones as $z) {
            $dLat = $z['radius'] / 111320;
            $dLng = $z['radius'] / (111320 * max(0.2, cos(deg2rad($z['lat']))));
            $b    = [min($b[0], $z['lng'] - $dLng), min($b[1], $z['lat'] - $dLat), max($b[2], $z['lng'] + $dLng), max($b[3], $z['lat'] + $dLat)];
        }

        return implode(',', array_map(static fn ($v) => round($v, 5), $b));
    }

    /** Centre of the zone nearest to `near` (or the first zone): biases search results. */
    public static function focus(?array $near, ?BaseConnection $db = null): ?array
    {
        $best = null;
        foreach (self::zones($db) as $z) {
            $d = $near ? Geo::distance($near[0], $near[1], $z['lat'], $z['lng']) : 0;
            if (! $best || $d < $best[0]) {
                $best = [$d, [$z['lat'], $z['lng']]];
            }
        }

        return $best[1] ?? null;
    }

    /** For the apps (maps/config): active zones and quick places. */
    public static function forClient(BaseConnection $db): array
    {
        return ['zones' => self::zones($db), 'quickPlaces' => self::quickPlaces($db)];
    }

    public static function quickPlaces(BaseConnection $db): array
    {
        if (! $db->query("SHOW COLUMNS FROM map_places LIKE 'is_quick'")->getResultArray()) {
            return [];
        }

        return array_values(array_filter(array_map(static fn ($p) => [
            'id' => 'place-' . $p['id'], 'kind' => $p['kind'], 'name' => $p['name'], 'address' => $p['address'], 'lat' => (float) $p['lat'], 'lng' => (float) $p['lng'],
        ], $db->table('map_places')->where('is_quick', 1)->orderBy('quick_sort')->orderBy('name')->get()->getResultArray()),
            static fn ($p) => self::contains([$p['lat'], $p['lng']], $db)));
    }

    /* ---------------- admin ---------------- */

    /** Everything the admin map page needs. */
    public static function adminPayload(BaseConnection $db): array
    {
        $zones  = array_map(self::zone(...), $db->table('service_zones')->orderBy('id')->get()->getResultArray());
        $places = array_map(static fn ($p) => [
            'id' => (int) $p['id'], 'kind' => $p['kind'], 'name' => $p['name'], 'address' => $p['address'], 'lat' => (float) $p['lat'], 'lng' => (float) $p['lng'],
            'quick' => (bool) $p['is_quick'], 'quickSort' => (int) $p['quick_sort'], 'inService' => self::contains([(float) $p['lat'], (float) $p['lng']], $db),
        ], $db->table('map_places')->orderBy('is_quick', 'desc')->orderBy('quick_sort')->orderBy('name')->get()->getResultArray());

        return ['zones' => $zones, 'places' => $places, 'kinds' => self::PLACE_KINDS,
            'limits' => ['minRadius' => self::MIN_RADIUS, 'maxRadius' => self::MAX_RADIUS, 'maxZones' => self::MAX_ZONES]];
    }

    /** Create or update a zone. Returns ['ok', 'zone'] or an error result with fields. */
    public static function saveZone(BaseConnection $db, ?int $id, array $in, int $adminId): array
    {
        $cur = $id ? $db->table('service_zones')->where('id', $id)->get()->getRowArray() : null;
        if ($id && ! $cur) {
            return ['ok' => false, 'code' => 404, 'error' => 'Service area not found.'];
        }
        $name   = trim(preg_replace('/\s+/', ' ', strip_tags((string) ($in['name'] ?? $cur['name'] ?? ''))));
        $p      = Geo::point([$in['lat'] ?? $cur['lat'] ?? null, $in['lng'] ?? $cur['lng'] ?? null]);
        $radius = $in['radius'] ?? $cur['radius_m'] ?? null;
        $active = array_key_exists('active', $in) ? filter_var($in['active'], FILTER_VALIDATE_BOOLEAN) : (bool) ($cur['is_active'] ?? true);
        $e      = [];
        if (mb_strlen($name) < 2 || mb_strlen($name) > 60) {
            $e['name'] = 'Name needs 2 to 60 characters.';
        } elseif ($db->table('service_zones')->where('name', $name)->where('id !=', (int) $id)->countAllResults()) {
            $e['name'] = 'Another service area already has this name.';
        }
        if (! $p) {
            $e['lat'] = 'Click the map to place the centre of the service area.';
        } elseif (! self::inPhilippines($p)) {
            $e['lat'] = 'The centre must be in the Philippines.';
        }
        if (! is_numeric($radius) || (int) $radius < self::MIN_RADIUS || (int) $radius > self::MAX_RADIUS) {
            $e['radius'] = sprintf('Radius must be from %s m to %s km.', number_format(self::MIN_RADIUS), number_format(self::MAX_RADIUS / 1000));
        }
        if (! $id && $db->table('service_zones')->countAllResults() >= self::MAX_ZONES) {
            return ['ok' => false, 'code' => 422, 'error' => 'You can have up to ' . self::MAX_ZONES . ' service areas. Remove one first.'];
        }
        if ($id && ! $active && $cur['is_active'] && self::activeCount($db) <= 1) {
            $e['active'] = 'Keep at least one service area on, or customers could book anywhere in the Philippines.';
        }
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => reset($e), 'fields' => $e];
        }
        $row = ['name' => $name, 'lat' => $p[0], 'lng' => $p[1], 'radius_m' => (int) $radius, 'is_active' => $active ? 1 : 0, 'updated_by' => $adminId, 'updated_at' => date('Y-m-d H:i:s')];
        if ($id) {
            $db->table('service_zones')->where('id', $id)->update($row);
        } else {
            $db->table('service_zones')->insert($row + ['created_at' => $row['updated_at']]);
            $id = (int) $db->insertID();
        }
        self::flush();

        return ['ok' => true, 'zone' => self::zone($db->table('service_zones')->where('id', $id)->get()->getRowArray()), 'before' => $cur];
    }

    public static function deleteZone(BaseConnection $db, int $id): array
    {
        $cur = $db->table('service_zones')->where('id', $id)->get()->getRowArray();
        if (! $cur) {
            return ['ok' => false, 'code' => 404, 'error' => 'Service area not found.'];
        }
        if ($cur['is_active'] && self::activeCount($db) <= 1) {
            return ['ok' => false, 'code' => 422, 'error' => 'This is the last active service area. Add or turn on another one first.'];
        }
        $db->table('service_zones')->where('id', $id)->delete();
        self::flush();

        return ['ok' => true, 'zone' => self::zone($cur)];
    }

    private static function activeCount(BaseConnection $db): int
    {
        return $db->table('service_zones')->where('is_active', 1)->countAllResults();
    }

    /** Create or update a map place (landmark / area), incl. its quick-search flag. */
    public static function savePlace(BaseConnection $db, ?int $id, array $in): array
    {
        $cur = $id ? $db->table('map_places')->where('id', $id)->get()->getRowArray() : null;
        if ($id && ! $cur) {
            return ['ok' => false, 'code' => 404, 'error' => 'Place not found.'];
        }
        $clean   = static fn ($v, $max) => mb_substr(trim(preg_replace('/\s+/', ' ', strip_tags((string) $v))), 0, $max + 1);
        $name    = $clean($in['name'] ?? $cur['name'] ?? '', 120);
        $address = $clean($in['address'] ?? $cur['address'] ?? '', 190);
        $kind    = (string) ($in['kind'] ?? $cur['kind'] ?? 'landmark');
        $p       = Geo::point([$in['lat'] ?? $cur['lat'] ?? null, $in['lng'] ?? $cur['lng'] ?? null]);
        $quick   = array_key_exists('quick', $in) ? filter_var($in['quick'], FILTER_VALIDATE_BOOLEAN) : (bool) ($cur['is_quick'] ?? false);
        $sort    = $in['quickSort'] ?? $cur['quick_sort'] ?? 0;
        $e       = [];
        if (mb_strlen($name) < 2 || mb_strlen($name) > 120) {
            $e['name'] = 'Name needs 2 to 120 characters.';
        } elseif ($db->table('map_places')->where('name', $name)->where('id !=', (int) $id)->countAllResults()) {
            $e['name'] = 'A place with this name already exists.';
        }
        if (mb_strlen($address) > 190) {
            $e['address'] = 'Keep the address to 190 characters.';
        }
        if (! isset(self::PLACE_KINDS[$kind])) {
            $e['kind'] = 'Choose a type.';
        }
        if (! $p) {
            $e['lat'] = 'Click the map to place the pin.';
        } elseif (! self::contains($p, $db)) {
            $e['lat'] = 'This spot is outside every active service area. Move the pin or add a service area first.';
        }
        if (! is_numeric($sort) || (int) $sort < 0 || (int) $sort > 999) {
            $e['quickSort'] = 'Order must be from 0 to 999.';
        }
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => reset($e), 'fields' => $e];
        }
        $row = ['name' => $name, 'kind' => $kind, 'address' => $address, 'lat' => $p[0], 'lng' => $p[1], 'is_quick' => $quick ? 1 : 0, 'quick_sort' => (int) $sort];
        if ($id) {
            $db->table('map_places')->where('id', $id)->update($row);
        } else {
            $row['sort'] = (int) ($db->table('map_places')->selectMax('sort', 'm')->get()->getRow()->m ?? 0) + 1;
            $db->table('map_places')->insert($row);
            $id = (int) $db->insertID();
        }

        return ['ok' => true, 'id' => $id, 'name' => $name, 'before' => $cur];
    }

    public static function deletePlace(BaseConnection $db, int $id): array
    {
        $cur = $db->table('map_places')->where('id', $id)->get()->getRowArray();
        if (! $cur) {
            return ['ok' => false, 'code' => 404, 'error' => 'Place not found.'];
        }
        $db->table('map_places')->where('id', $id)->delete();

        return ['ok' => true, 'name' => $cur['name']];
    }
}
