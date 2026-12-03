<?php

namespace Config;

use CodeIgniter\Config\BaseConfig;

/**
 * Map settings (MapLibre GL JS + OpenStreetMap). Override any value in .env,
 * e.g. `map.routingUrl = http://127.0.0.1:5000`. No paid service or API key is
 * needed. See docs/MAP_SETUP.md.
 */
class Map extends BaseConfig
{
    public bool $enabled = true;

    /** MapLibre GL JS build loaded on demand by the browser (pinned version). */
    public string $libraryJs  = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js';
    public string $libraryCss = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css';

    /** OpenFreeMap vector tiles (free, no key). `liberty` for the app; `positron` is the calm alternative. */
    public string $styleUrl      = 'https://tiles.openfreemap.org/styles/liberty';
    public string $styleUrlLight = 'https://tiles.openfreemap.org/styles/positron';

    /**
     * OSRM road routing. Production must point to a self-hosted OSRM
     * (docs/MAP_SETUP.md). When empty, demo mode falls back to the public OSRM
     * demo server, which is for development only.
     */
    public string $routingUrl     = '';
    public string $routingDemoUrl = 'https://router.project-osrm.org';
    public int $routingTimeout    = 8;

    /** Days a cached route stays valid. */
    public int $routeCacheDays = 7;

    /**
     * Extended place search (Photon). Local search (landmarks, stores, saved
     * places) always runs first. Production should self-host Photon; when empty,
     * demo mode uses the public Photon demo for development only.
     */
    public string $geocodingUrl     = '';
    public string $geocodingDemoUrl = 'https://photon.komoot.io';

    /** Default view: Tanauan, Leyte (town plaza), where the demo stores are. */
    public float $defaultLat = 11.1112;
    public float $defaultLng = 125.0169;
    public int $defaultZoom  = 15;

    /** Search results are biased to this box (Philippines). minLng,minLat,maxLng,maxLat */
    public string $searchBbox = '116.9,4.5,126.7,21.2';

    /** GPS (ms): how often the driver app reports its position. */
    public int $gpsActiveMs = 3000;
    public int $gpsIdleMs   = 15000;

    /** A driver position older than this is stale (not shown, not matched). */
    public int $gpsStaleSeconds = 90;

    /** Nearby drivers shown to customers (km) and the approximation applied. */
    public float $nearbyRadiusKm = 5.0;

    /** Off-route distance (m) that triggers a reroute in driver navigation. */
    public int $offRouteMeters = 60;

    /** Distance (m) at which the driver is treated as arrived at a stop. */
    public int $arriveMeters = 60;
}
