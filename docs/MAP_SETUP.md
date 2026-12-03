# Maps: setup and operations

HatidKo maps use free, open tools only. There is no Google Maps, no paid Mapbox and no API key.

| Part | Tool | Default | Production |
|---|---|---|---|
| Map display | MapLibre GL JS 4.7.1, loaded on demand | unpkg CDN | Same, or self-host the two files |
| Map tiles | OpenFreeMap (`liberty` style) | Public, free, no key | Same (or self-host tiles) |
| Road routing | OSRM | Public demo server, **demo mode only** | **Self-hosted OSRM required** |
| Place search | Local data first, then Photon | Public Photon demo, **demo mode only** | Self-hosted Photon (optional) |

All settings live in [app/Config/Map.php](../app/Config/Map.php) and can be overridden in `.env` with the `map.` prefix, for example:

```ini
map.routingUrl   = http://127.0.0.1:5000
map.geocodingUrl = http://127.0.0.1:2322
```

When `routingUrl` / `geocodingUrl` are empty **and** the app runs in demo mode (`Config\Hatidko::$demoMode`), the server uses the public OSRM and Photon demo servers. They are rate-limited and not allowed for production traffic. Outside demo mode, with no URL set, routing falls back to a straight-line estimate × 1.3, and search uses local data only. The app labels this "estimate".

## What each role gets

- **Customer:** trip map on Ride, Padala and Pabili:
  - place search with suggestions, "Use my current location", and a centre-pin picker;
  - draggable pins, swap, and the road route with distance, time and fare;
  - nearby riders, shown at approximate positions;
  - a live tracking map on each booking, with the rider's GPS position, ETA, and a "Simulated" label for bot riders;
  - a store map in the Marketplace (clusters, filters, "near me", route and delivery time), and a delivery pin at checkout.
- **Vendor:** *Store → Store location*: search, tap or drag the pin, GPS, address fields filled from the pin, then save. Until the vendor confirms, the seeded pin is approximate and the dashboard asks them to confirm it.
- **Driver:** a pickup-distance chip on job cards, a mini map on the active job, and full-screen navigation:
  - turn-by-turn banner with a "then" hint, heading-up camera, and voice guidance (browser speech);
  - automatic reroute when off route, arrival detection, an overview, and a screen wake lock;
  - job actions inside the nav screen;
  - in demo mode, **Simulate drive** (1×/2×/4×; long-press to stop). It feeds the same location pipeline, so customer tracking can be tested without moving.

## Privacy rules (enforced on the server)

- A driver's position is reported every 3 s on a job and every 15 s when idle (`gpsActiveMs`, `gpsIdleMs`). The server rejects fixes that are outside the Philippines, out of time range, or arrive out of order.
- The precise position (`driverLoc`) goes **only** to the customer of that driver's active booking, through `/api/v1/sync`.
- `maps/nearby-drivers` returns anonymous positions rounded to about 100 m, with no ids. Demo mode adds simulated riders flagged `sim: true`.
- Booking distance and fare are recomputed on the server from the pins. The server never trusts a distance sent by the browser.

## API

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/v1/maps/config` | any | Map settings for the browser |
| GET | `/api/v1/maps/search?q=&lat=&lng=` | any (throttled) | Place suggestions |
| GET | `/api/v1/maps/reverse?lat=&lng=` | any (throttled) | Address for a pin |
| GET | `/api/v1/maps/route?points=lat,lng;lat,lng` | any (throttled) | Road route with steps (2–6 points) |
| GET | `/api/v1/maps/nearby-drivers?lat=&lng=` | any | Approximate nearby riders |
| POST | `/api/v1/driver/location` | driver | Report a GPS fix `{lat,lng,heading,speed,accuracy,at}` |
| GET / PUT | `/api/v1/vendor/store/location` | vendor | Read or save the store pin and address |

Routes are cached in `route_cache` for 7 days (`routeCacheDays`). Geocoder answers are cached in `geocode_cache` for 30 days.

## Database

Migration `2026-12-04-000006_AddMapLocations` adds:

- `stores`: `lat`, `lng`, address fields, and `location_updated_at` (null means "not confirmed by the vendor");
- `drivers`: `lat`, `lng`, `heading`, `speed`, `accuracy`, `location_ms`;
- `saved_places`: `lat`, `lng`;
- new tables `map_places` (Tanauan, Leyte landmarks and barangays), `route_cache` and `geocode_cache`.

**Service town: Tanauan, Leyte.**

- The default map centre is the town plaza (11.1112, 125.0169), at zoom 15.
- `MapSeeder` (part of `DatabaseSeeder`) can be re-run safely. It gives every store with no pin, or a pin outside Tanauan, a random road-side pin in Tanauan, and does the same for demo drivers.
- A vendor's own pin inside Tanauan is never overwritten.
- The 50 store pins were generated once: random points, about 60% around the poblacion, snapped to the nearest road with OSRM and named by reverse geocoding. They are kept in the seeder so every seed is identical.
- Earlier Metro Manila places are removed from `map_places`.

```bash
php spark migrate
php spark db:seed MapSeeder
```

## Self-hosting OSRM (production)

```bash
# Philippines extract from Geofabrik (~300 MB)
wget https://download.geofabrik.de/asia/philippines-latest.osm.pbf
docker run -t -v "$PWD:/data" ghcr.io/project-osrm/osrm-backend osrm-extract -p /opt/car.lua /data/philippines-latest.osm.pbf
docker run -t -v "$PWD:/data" ghcr.io/project-osrm/osrm-backend osrm-partition /data/philippines-latest.osrm
docker run -t -v "$PWD:/data" ghcr.io/project-osrm/osrm-backend osrm-customize /data/philippines-latest.osrm
docker run -d -p 5000:5000 -v "$PWD:/data" ghcr.io/project-osrm/osrm-backend osrm-routed --algorithm mld /data/philippines-latest.osrm
```

Then set `map.routingUrl = http://127.0.0.1:5000`. The `car` profile is used for every vehicle type. A motorcycle profile can be added later.

## Self-hosting Photon (optional)

Run Photon with a Philippines index (see the Photon README), then set `map.geocodingUrl = http://127.0.0.1:2322`. Without it, search still works from local data: landmarks, districts, HatidKo stores and saved places.

## Known limits

- The public OSRM and Photon servers are for development only.
- Browsers allow GPS only on `https` or `localhost`. On a phone over plain `http://192.168.x.x`, GPS is blocked. Use HTTPS, or use Simulate drive.
- Voice guidance depends on the device's speech voices (English). It has not been tested on a real phone yet.
- The marketplace delivery fee is still the store's flat fee. The route distance is stored on the order, but not priced yet.
- Multi-stop trips are not implemented. The route API accepts up to 6 points.
- The CodeIgniter debug toolbar requests `localhost:8080` (the app `baseURL`) and logs a connection error when the server runs on another port. This is harmless and has nothing to do with maps.
