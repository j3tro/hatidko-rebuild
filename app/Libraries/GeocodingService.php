<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Hatidko;
use Config\Map;
use Throwable;

/**
 * Place search and reverse geocoding.
 *
 * Search runs locally first (the customer's saved places, HatidKo stores, and
 * the `map_places` gazetteer), then, for longer queries with few local hits,
 * an optional Photon server (self-hosted in production; the public Photon demo
 * in demo mode). Public Nominatim is never used for search-as-you-type.
 *
 * A place: ['id', 'kind' (saved|store|landmark|area|osm), 'name', 'address', 'lat', 'lng'].
 */
class GeocodingService
{
    private Map $cfg;

    public function __construct(private BaseConnection $db)
    {
        $this->cfg = config(Map::class);
    }

    public function photonUrl(): string
    {
        if ($this->cfg->geocodingUrl !== '') {
            return rtrim($this->cfg->geocodingUrl, '/');
        }

        return config(Hatidko::class)->demoMode ? rtrim($this->cfg->geocodingDemoUrl, '/') : '';
    }

    /**
     * `$localOnly` skips the online geocoder: the apps ask for local results
     * first (instant), then for the full list only when they need more.
     */
    public function search(string $q, ?array $near = null, ?int $userId = null, int $limit = 8, bool $localOnly = false): array
    {
        $q = trim(preg_replace('/\s+/', ' ', $q));
        if (mb_strlen($q) < 2) {
            return [];
        }
        $like = $this->db->escapeLikeString($q);
        $out  = [];

        if ($userId) {
            foreach ($this->db->table('saved_places')->where('user_id', $userId)->where('lat IS NOT NULL')
                ->groupStart()->like('label', $like, 'both', null, true)->orLike('address', $like, 'both', null, true)->groupEnd()
                ->limit(3)->get()->getResultArray() as $p) {
                $out[] = ['id' => 'saved-' . $p['id'], 'kind' => 'saved', 'name' => $p['label'], 'address' => $p['address'], 'lat' => (float) $p['lat'], 'lng' => (float) $p['lng']];
            }
        }

        foreach ($this->db->table('stores')->select('id, name, area, street_address, city, lat, lng')->where('lat IS NOT NULL')
            ->groupStart()->like('name', $like, 'both', null, true)->orLike('area', $like, 'both', null, true)->groupEnd()
            ->limit(12)->get()->getResultArray() as $s) {
            $out[] = ['id' => 'store-' . $s['id'], 'kind' => 'store', 'name' => $s['name'], 'address' => self::storeAddress($s), 'lat' => (float) $s['lat'], 'lng' => (float) $s['lng'], 'storeId' => $s['id']];
        }

        foreach ($this->db->table('map_places')->groupStart()->like('name', $like, 'both', null, true)->orLike('address', $like, 'both', null, true)->groupEnd()
            ->orderBy('sort')->limit(12)->get()->getResultArray() as $p) {
            $out[] = ['id' => 'place-' . $p['id'], 'kind' => $p['kind'], 'name' => $p['name'], 'address' => $p['address'], 'lat' => (float) $p['lat'], 'lng' => (float) $p['lng']];
        }

        // Only places inside the service areas (customers cannot book elsewhere).
        $out = array_values(array_filter($out, fn ($p) => ServiceArea::contains([$p['lat'], $p['lng']], $this->db)));
        $near ??= ServiceArea::focus(null, $this->db);

        // Rank: saved places first, then names that start with the query, then nearest.
        $ql = mb_strtolower($q);
        usort($out, static function ($a, $b) use ($ql, $near) {
            $score = static function ($p) use ($ql, $near) {
                $s = $p['kind'] === 'saved' ? 0 : 10;
                $s += str_starts_with(mb_strtolower($p['name']), $ql) ? 0 : 5;
                if ($near) {
                    $s += min(9, Geo::distance($near[0], $near[1], $p['lat'], $p['lng']) / 3000);
                }

                return $s;
            };

            return $score($a) <=> $score($b);
        });
        $out = array_slice($out, 0, $limit);

        if (! $localOnly && count($out) < 4 && mb_strlen($q) >= 3) {
            $seen = array_flip(array_map(static fn ($p) => mb_strtolower($p['name']), $out));
            foreach ($this->photonSearch($q, $near) as $p) {
                if (! isset($seen[mb_strtolower($p['name'])]) && count($out) < $limit) {
                    $out[] = $p;
                }
            }
        }

        return $out;
    }

    /** Address for a point: ['label', 'street', 'barangay', 'city', 'province', 'postalCode', 'provider']. */
    public function reverse(float $lat, float $lng): array
    {
        $local = $this->nearestPlace($lat, $lng);
        $osm   = $this->photonReverse($lat, $lng);

        if ($osm) {
            if ($local && $local['m'] < 120 && $local['kind'] === 'landmark') {
                $osm['label'] = $local['name'];
            }

            return $osm;
        }

        return [
            'label' => $local ? ($local['m'] < 250 ? $local['name'] : 'Near ' . $local['name']) : sprintf('Pinned location (%.5f, %.5f)', $lat, $lng),
            'street' => '', 'barangay' => '', 'city' => '', 'province' => '', 'postalCode' => '', 'provider' => 'local',
        ];
    }

    private function nearestPlace(float $lat, float $lng): ?array
    {
        $best = null;
        foreach ($this->db->table('map_places')->where('lat >', $lat - 0.05)->where('lat <', $lat + 0.05)
            ->where('lng >', $lng - 0.05)->where('lng <', $lng + 0.05)->get()->getResultArray() as $p) {
            $m = Geo::distance($lat, $lng, (float) $p['lat'], (float) $p['lng']);
            if (! $best || $m < $best['m']) {
                $best = ['name' => $p['name'], 'kind' => $p['kind'], 'm' => $m];
            }
        }

        return $best;
    }

    private function photonSearch(string $q, ?array $near): array
    {
        $base = $this->photonUrl();
        if ($base === '') {
            return [];
        }
        // Ask only inside the service areas, biased to the nearest one: fewer, closer, faster answers.
        $focus  = ServiceArea::focus($near, $this->db) ?? $near;
        $params = ['q' => $q, 'limit' => 8, 'bbox' => ServiceArea::bbox($this->db) ?? $this->cfg->searchBbox];
        if ($focus) {
            $params += ['lat' => $focus[0], 'lon' => $focus[1]];
        }
        $j = $this->cachedGet($base . '/api/?' . http_build_query($params), 3);

        $out = [];
        foreach ($j['features'] ?? [] as $f) {
            $p = $f['properties'] ?? [];
            $c = $f['geometry']['coordinates'] ?? null;
            if (! $c || ($p['countrycode'] ?? 'PH') !== 'PH' || ! ServiceArea::contains([(float) $c[1], (float) $c[0]], $this->db)) {
                continue;
            }
            $a     = self::photonAddress($p);
            $name  = $p['name'] ?? ($a['street'] ?: $a['label']);
            $out[] = ['id' => 'osm-' . ($p['osm_type'] ?? '') . ($p['osm_id'] ?? md5(json_encode($c))), 'kind' => 'osm', 'name' => $name,
                'address' => $a['label'], 'lat' => (float) $c[1], 'lng' => (float) $c[0]];
        }

        return $out;
    }

    private function photonReverse(float $lat, float $lng): ?array
    {
        $base = $this->photonUrl();
        if ($base === '') {
            return null;
        }
        $j = $this->cachedGet($base . '/reverse?' . http_build_query(['lat' => round($lat, 5), 'lon' => round($lng, 5), 'limit' => 1]));
        $p = $j['features'][0]['properties'] ?? null;
        if (! $p) {
            return null;
        }
        $a = self::photonAddress($p);
        if (! empty($p['name']) && ($p['type'] ?? '') !== 'street') {
            $a['label'] = $p['name'] . ', ' . $a['label'];
        }

        return $a + ['provider' => 'photon'];
    }

    /** Photon → address parts. In the Philippines `district`/`locality` is usually the barangay. */
    private static function photonAddress(array $p): array
    {
        $streetName = $p['street'] ?? ((($p['type'] ?? '') === 'street') ? ($p['name'] ?? '') : '');
        $street     = trim(($p['housenumber'] ?? '') . ' ' . $streetName);
        $barangay = $p['district'] ?? $p['locality'] ?? '';
        $city     = $p['city'] ?? $p['county'] ?? '';
        $province = $p['state'] ?? '';
        $label    = implode(', ', array_values(array_unique(array_filter([$street, $barangay, $city, $province]))));

        return ['label' => $label ?: ($p['name'] ?? 'Pinned location'), 'street' => $street, 'barangay' => $barangay, 'city' => $city,
            'province' => $province, 'postalCode' => (string) ($p['postcode'] ?? '')];
    }

    private function cachedGet(string $url, int $timeout = 5): array
    {
        $key = sha1($url);
        $hit = $this->db->table('geocode_cache')->where('key', $key)->get()->getRowArray();
        if ($hit && (int) $hit['created_ms'] > RoutingService::nowMs() - 30 * 86400000) {
            return json_decode($hit['payload'], true) ?: [];
        }

        try {
            $http = service('curlrequest', ['timeout' => $timeout, 'connect_timeout' => 2, 'http_errors' => false]);
            $resp = $http->get($url, ['headers' => ['User-Agent' => 'HatidKo-Map/1.0', 'Accept' => 'application/json']]);
            if ($resp->getStatusCode() !== 200) {
                return [];
            }
            $j = json_decode((string) $resp->getBody(), true) ?: [];
        } catch (Throwable $e) {
            log_message('warning', 'Geocoder unreachable: ' . $e->getMessage());

            return [];
        }
        $this->db->table('geocode_cache')->replace(['key' => $key, 'provider' => 'photon', 'payload' => json_encode($j), 'created_ms' => RoutingService::nowMs()]);

        return $j;
    }

    public static function storeAddress(array $s): string
    {
        return implode(', ', array_filter([$s['street_address'] ?? null, $s['area'] ?? null])) ?: (string) ($s['city'] ?? '');
    }
}
