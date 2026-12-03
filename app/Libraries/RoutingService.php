<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use Config\Hatidko;
use Config\Map;
use Throwable;

/**
 * Road routes from OSRM (self-hosted in production; the public OSRM demo in
 * demo mode when none is configured). Answers are cached in `route_cache`.
 *
 * When no router answers, a clearly flagged estimate is returned
 * (`estimated: true`, straight segments × 1.3). The UI labels it, and the
 * booking stores `routeSource = 'estimate'` so it is never mistaken for a road
 * distance.
 *
 * Result: ['ok', 'provider', 'estimated', 'distance' (m), 'duration' (s),
 *          'geometry' => [[lng,lat],…], 'legs' => [[distance,duration],…], 'steps' => […]]
 */
class RoutingService
{
    private Map $cfg;

    public function __construct(private BaseConnection $db)
    {
        $this->cfg = config(Map::class);
    }

    /** OSRM base URL in use, or '' when routing is unavailable. */
    public function baseUrl(): string
    {
        if ($this->cfg->routingUrl !== '') {
            return rtrim($this->cfg->routingUrl, '/');
        }

        return config(Hatidko::class)->demoMode ? rtrim($this->cfg->routingDemoUrl, '/') : '';
    }

    /** @param list<array{0:float,1:float}> $points [lat,lng] in visiting order (2–6 points) */
    public function route(array $points): array
    {
        $points = array_values($points);
        $base   = $this->baseUrl();
        $key    = sha1(($base ?: 'estimate') . '|' . implode(';', array_map(static fn ($p) => sprintf('%.5f,%.5f', $p[0], $p[1]), $points)));

        $hit = $this->db->table('route_cache')->where('key', $key)->get()->getRowArray();
        if ($hit && (int) $hit['created_ms'] > self::nowMs() - $this->cfg->routeCacheDays * 86400000) {
            $data = json_decode($hit['payload'], true);
            if (is_array($data)) {
                return $data + ['cached' => true];
            }
        }

        $res = $base !== '' ? $this->osrm($base, $points) : null;
        if ($res === null) {
            return $this->estimate($points); // not cached: retry the router next time
        }
        $this->db->table('route_cache')->replace(['key' => $key, 'provider' => 'osrm', 'payload' => json_encode($res), 'created_ms' => self::nowMs()]);

        return $res;
    }

    private function osrm(string $base, array $points): ?array
    {
        $coords = implode(';', array_map(static fn ($p) => $p[1] . ',' . $p[0], $points));
        $url    = $base . '/route/v1/driving/' . $coords . '?overview=full&geometries=geojson&steps=true&alternatives=false';

        try {
            $http = service('curlrequest', ['timeout' => $this->cfg->routingTimeout, 'http_errors' => false]);
            $resp = $http->get($url, ['headers' => ['User-Agent' => 'HatidKo-Map/1.0', 'Accept' => 'application/json']]);
            if ($resp->getStatusCode() !== 200) {
                log_message('warning', 'OSRM answered HTTP ' . $resp->getStatusCode());

                return null;
            }
            $j = json_decode((string) $resp->getBody(), true);
        } catch (Throwable $e) {
            log_message('warning', 'OSRM unreachable: ' . $e->getMessage());

            return null;
        }
        $r = $j['routes'][0] ?? null;
        if (($j['code'] ?? '') !== 'Ok' || ! $r) {
            return null;
        }

        $steps = [];
        $legs  = [];
        foreach ($r['legs'] as $li => $leg) {
            $legs[] = [round($leg['distance']), round($leg['duration'])];
            foreach ($leg['steps'] as $s) {
                $m       = $s['maneuver'];
                $steps[] = [
                    'leg' => $li, 'type' => $m['type'], 'modifier' => $m['modifier'] ?? '', 'exit' => $m['exit'] ?? null,
                    'name' => $s['name'] ?? '', 'ref' => $s['ref'] ?? '', 'distance' => round($s['distance']), 'duration' => round($s['duration']),
                    'location' => [round($m['location'][0], 6), round($m['location'][1], 6)],
                ];
            }
        }

        return [
            'ok' => true, 'provider' => 'osrm', 'estimated' => false,
            'distance' => round($r['distance']), 'duration' => round($r['duration']),
            'geometry' => array_map(static fn ($c) => [round($c[0], 6), round($c[1], 6)], $r['geometry']['coordinates']),
            'legs' => $legs, 'steps' => $steps,
        ];
    }

    /** Labelled fallback when no router answers: straight segments, 1.3 road factor, ~22 km/h. */
    private function estimate(array $points): array
    {
        $legs  = [];
        $total = 0.0;
        for ($i = 1, $n = count($points); $i < $n; $i++) {
            $d      = Geo::distance($points[$i - 1][0], $points[$i - 1][1], $points[$i][0], $points[$i][1]) * 1.3;
            $legs[] = [round($d), round($d / 6.1)];
            $total += $d;
        }

        return [
            'ok' => true, 'provider' => 'estimate', 'estimated' => true,
            'distance' => round($total), 'duration' => round($total / 6.1),
            'geometry' => array_map(static fn ($p) => [$p[1], $p[0]], $points),
            'legs' => $legs, 'steps' => [],
        ];
    }

    public static function nowMs(): int
    {
        return (int) floor(microtime(true) * 1000);
    }
}
