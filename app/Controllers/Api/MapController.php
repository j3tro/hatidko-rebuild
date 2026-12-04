<?php

namespace App\Controllers\Api;

use App\Libraries\GeocodingService;
use App\Libraries\Geo;
use App\Libraries\RoutingService;
use App\Libraries\ServiceArea;
use App\Libraries\Tracking;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Map;

/**
 * Map API shared by the customer, driver and vendor apps:
 * config, place search, reverse geocoding, road routes and nearby drivers.
 */
class MapController extends ApiController
{
    /** Per-client request budget for the map endpoints that may call a provider. */
    private function throttled(string $bucket, int $perMinute): ?ResponseInterface
    {
        $key = 'map-' . $bucket . '-' . md5((string) $this->request->getIPAddress());
        if (! service('throttler')->check($key, $perMinute, MINUTE)) {
            return $this->error('Too many map requests. Please wait a moment and try again.', 429);
        }

        return null;
    }

    public function config(): ResponseInterface
    {
        $m = config(Map::class);

        return $this->ok(['map' => [
            'enabled' => $m->enabled, 'libraryJs' => $m->libraryJs, 'libraryCss' => $m->libraryCss,
            'styleUrl' => $m->styleUrl, 'styleUrlLight' => $m->styleUrlLight,
            'center' => [$m->defaultLat, $m->defaultLng], 'zoom' => $m->defaultZoom,
            'gpsActiveMs' => $m->gpsActiveMs, 'gpsIdleMs' => $m->gpsIdleMs, 'gpsStaleSeconds' => $m->gpsStaleSeconds,
            'offRouteMeters' => $m->offRouteMeters, 'arriveMeters' => $m->arriveMeters,
            'routing' => (new RoutingService($this->db))->baseUrl() !== '' ? ($m->routingUrl !== '' ? 'osrm' : 'osrm-demo') : 'estimate',
            'demo' => $this->cfg->demoMode,
        ] + ServiceArea::forClient($this->db)]);
    }

    /** GET maps/search?q=&lat=&lng=[&local=1] (local=1: saved places, stores and landmarks only, no online lookup) */
    public function search(): ResponseInterface
    {
        if ($r = $this->throttled('search', 90)) {
            return $r;
        }
        $q    = mb_substr((string) $this->request->getGet('q'), 0, 80);
        $near = Geo::point([$this->request->getGet('lat'), $this->request->getGet('lng')]);
        $uid  = $this->actor?->is('customer') ? $this->actor->userId : null;

        $local = (bool) $this->request->getGet('local');

        return $this->ok(['places' => (new GeocodingService($this->db))->search($q, $near, $uid, 8, $local)]);
    }

    /** GET maps/reverse?lat=&lng= */
    public function reverse(): ResponseInterface
    {
        if ($r = $this->throttled('reverse', 60)) {
            return $r;
        }
        $p = Geo::point([$this->request->getGet('lat'), $this->request->getGet('lng')]);
        if (! $p) {
            return $this->error('Invalid coordinates.', 422);
        }

        return $this->ok(['address' => (new GeocodingService($this->db))->reverse($p[0], $p[1]), 'inService' => Geo::inService($p)]);
    }

    /** GET maps/route?points=lat,lng;lat,lng[;…] (2–6 points, in visiting order) */
    public function route(): ResponseInterface
    {
        if ($r = $this->throttled('route', 60)) {
            return $r;
        }
        $points = [];
        foreach (explode(';', (string) $this->request->getGet('points')) as $pair) {
            $p = Geo::point(explode(',', $pair));
            if (! $p) {
                return $this->error('Invalid route points.', 422);
            }
            $points[] = $p;
        }
        if (count($points) < 2 || count($points) > 6) {
            return $this->error('A route needs 2 to 6 points.', 422);
        }

        return $this->ok(['route' => (new RoutingService($this->db))->route($points)]);
    }

    /** GET maps/nearby-drivers?lat=&lng= — approximate positions only, never identities. */
    public function nearbyDrivers(): ResponseInterface
    {
        $p = Geo::point([$this->request->getGet('lat'), $this->request->getGet('lng')]);
        if (! $p) {
            return $this->error('Invalid coordinates.', 422);
        }

        return $this->ok(['drivers' => (new Tracking($this->db))->nearby($p, $this->cfg->demoMode)]);
    }
}
