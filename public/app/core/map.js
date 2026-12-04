// Shared map module (MapLibre GL JS + OpenFreeMap / OpenStreetMap).
// One wrapper used by every map in the customer, driver and vendor apps:
//   const m = await createMap(el, { center: [lat, lng] });
//   m.marker('pickup', [lat, lng], { kind: 'pickup' });
//   m.route('trip', geojsonLine);
//   m.destroy();   // controllers call this from their cleanup
// MapLibre is loaded on demand (first map on the page), so pages without a map
// never download it. Markers are custom SVG elements styled by styles/map.css.
import { api } from './api.js';

const FALLBACK = {
  enabled: true,
  libraryJs: 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js',
  libraryCss: 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css',
  styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
  styleUrlLight: 'https://tiles.openfreemap.org/styles/positron',
  center: [11.1112, 125.0169], zoom: 15, // Tanauan, Leyte
  gpsActiveMs: 3000, gpsIdleMs: 15000, gpsStaleSeconds: 90, offRouteMeters: 60, arriveMeters: 60,
  routing: 'estimate', demo: false,
};

/** Polygon ring ([lng,lat]…) approximating a circle of `metres` around [lat,lng]. */
export function circleRing(ll, metres, steps = 72) {
  const ring = [];
  const dLat = metres / 110574;
  const dLng = metres / (111320 * Math.max(0.2, Math.cos((ll[0] * Math.PI) / 180)));
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    ring.push([ll[1] + dLng * Math.sin(a), ll[0] + dLat * Math.cos(a)]);
  }
  return ring;
}

/** Is [lat,lng] inside one of the service areas from maps/config? (The server decides; this is for instant hints.) */
export function insideZones(ll, zones) {
  if (!ll || !zones?.length) return true;
  return zones.some((z) => metresBetween(ll, [z.lat, z.lng]) <= z.radius);
}
function metresBetween(a, b) {
  const R = 6371000; const r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r; const dLng = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

let cfgPromise = null;
let libPromise = null;

/** Map settings from the server (cached). Never rejects. */
export function mapConfig() {
  cfgPromise ||= api.get('maps/config').then((r) => ({ ...FALLBACK, ...(r.ok ? r.map : {}) }));
  return cfgPromise;
}

/** Load MapLibre GL JS once. Resolves window.maplibregl. */
export function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  libPromise ||= mapConfig().then((cfg) => new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-maplibre]')) {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = cfg.libraryCss; css.dataset.maplibre = '';
      document.head.append(css);
    }
    const js = document.createElement('script');
    js.src = cfg.libraryJs; js.async = true;
    js.onload = () => (window.maplibregl ? resolve(window.maplibregl) : reject(new Error('Map library failed to start.')));
    js.onerror = () => { libPromise = null; js.remove(); reject(new Error('Could not download the map library. Check your connection.')); };
    document.head.append(js);
  }));
  return libPromise;
}

/* ---------- marker elements (SVG) ---------- */

const VEHICLE_GLYPH = {
  motorcycle: '<path d="M12 3.2 16.6 19 12 16.4 7.4 19z"/>',
  ebike: '<path d="M12 3.2 16.6 19 12 16.4 7.4 19z"/>',
  tricycle: '<path d="M12 3.2 16.6 19 12 16.4 7.4 19z"/>',
  car: '<path d="M12 3.2 16.6 19 12 16.4 7.4 19z"/>',
};
const PIN_ICONS = {
  pickup: '<circle cx="12" cy="10" r="3.4" fill="#fff" stroke="none"/>',
  dropoff: '<path d="M9.2 6.2v8M9.2 6.6h6l-1.6 2.2 1.6 2.2h-6" fill="#fff" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>',
  store: '<path d="M7.6 8.4 8.4 6h7.2l.8 2.4M7.6 8.4a1.5 1.5 0 0 0 2.9 0 1.5 1.5 0 0 0 2.9 0 1.5 1.5 0 0 0 2.9 0M8.2 9.6v4.2h7.6V9.6" fill="none" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>',
  stop: '<circle cx="12" cy="10" r="3" fill="#fff" stroke="none"/>',
  home: '<path d="M8 10.5 12 7l4 3.5V14H8z" fill="#fff" stroke="none"/>',
};

/**
 * Build a marker element. kinds:
 *  pin kinds: pickup | dropoff | store | stop | home   (opts.tone: green|orange|gray|blue, opts.label)
 *  user: pulsing location dot
 *  driver: rotating vehicle arrow (opts.vehicle, opts.state: available|busy|assigned|self|sim)
 */
export function markerElement(kind, opts = {}) {
  const el = document.createElement('div');
  if (kind === 'user') {
    el.className = 'mk-user';
    el.innerHTML = '<span class="mk-user-pulse"></span><span class="mk-user-dot"></span>';
  } else if (kind === 'driver') {
    el.className = `mk-driver st-${opts.state || 'available'} ${opts.small ? 'small' : ''}`;
    el.innerHTML = `<span class="mk-driver-halo"></span><svg class="mk-driver-svg" viewBox="0 0 24 24" aria-hidden="true">${VEHICLE_GLYPH[opts.vehicle] || VEHICLE_GLYPH.motorcycle}</svg>`;
  } else {
    const tone = opts.tone || ({ pickup: 'green', dropoff: 'orange', store: 'green', stop: 'blue', home: 'green' }[kind] || 'green');
    el.className = `mk-pin tone-${tone} kind-${kind}`;
    el.innerHTML = `<svg viewBox="0 0 24 30" class="mk-pin-svg" aria-hidden="true"><path class="mk-pin-body" d="M12 29s-9-8.4-9-16a9 9 0 0 1 18 0c0 7.6-9 16-9 16z"/>${PIN_ICONS[kind] || PIN_ICONS.stop}</svg>${opts.badge ? `<b class="mk-pin-badge">${opts.badge}</b>` : ''}`;
  }
  if (opts.label) {
    const lbl = document.createElement('span');
    lbl.className = 'mk-label';
    lbl.textContent = opts.label;
    el.append(lbl);
  }
  if (opts.title) el.title = opts.title;
  return el;
}

/* ---------- map wrapper ---------- */

class HatidMap {
  constructor(map, gl) {
    this.map = map;
    this.gl = gl;
    this.markers = new Map();   // id -> { marker, kind, anim }
    this.sources = new Set();
    this.handlers = [];
    this.destroyed = false;
    this.ready = new Promise((resolve) => { if (map.loaded()) resolve(); else map.once('load', resolve); });
  }

  /** Add or move a marker. `ll` = [lat, lng]. Returns the maplibre Marker. */
  marker(id, ll, opts = {}) {
    if (this.destroyed || !ll) return null;
    const kind = opts.kind || 'stop';
    let entry = this.markers.get(id);
    const sig = `${kind}|${opts.vehicle || ''}|${opts.state || ''}|${opts.tone || ''}|${opts.label || ''}|${opts.badge || ''}|${opts.small ? 1 : 0}`;
    if (entry && entry.sig !== sig) { entry.marker.remove(); this.markers.delete(id); entry = null; }
    if (!entry) {
      const el = opts.element || markerElement(kind, opts);
      if (opts.onClick) el.addEventListener('click', (e) => { e.stopPropagation(); opts.onClick(id); });
      if (opts.onClick) { el.tabIndex = 0; el.setAttribute('role', 'button'); if (opts.title) el.setAttribute('aria-label', opts.title); el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opts.onClick(id); } }); }
      const marker = new this.gl.Marker({
        element: el,
        anchor: kind === 'driver' || kind === 'user' ? 'center' : 'bottom',
        draggable: Boolean(opts.draggable),
        rotationAlignment: kind === 'driver' ? 'map' : 'viewport',
        pitchAlignment: kind === 'driver' ? 'map' : 'viewport',
      }).setLngLat([ll[1], ll[0]]).addTo(this.map);
      if (opts.draggable && opts.onDragEnd) marker.on('dragend', () => { const p = marker.getLngLat(); opts.onDragEnd([p.lat, p.lng], id); });
      entry = { marker, kind, sig, anim: null };
      this.markers.set(id, entry);
    }
    if (opts.animate && entry.marker.getLngLat()) this.#animate(entry, ll, opts.animate);
    else entry.marker.setLngLat([ll[1], ll[0]]);
    if (opts.heading != null) entry.marker.setRotation(opts.heading);
    if (opts.z != null) entry.marker.getElement().style.zIndex = String(opts.z);
    return entry.marker;
  }

  #animate(entry, ll, ms) {
    cancelAnimationFrame(entry.anim);
    const from = entry.marker.getLngLat();
    const to = { lat: ll[0], lng: ll[1] };
    const jump = Math.abs(from.lat - to.lat) + Math.abs(from.lng - to.lng) > 0.02; // > ~2 km: no slide
    if (jump || document.hidden) { entry.marker.setLngLat([to.lng, to.lat]); return; }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      entry.marker.setLngLat([from.lng + (to.lng - from.lng) * e, from.lat + (to.lat - from.lat) * e]);
      if (t < 1 && !this.destroyed) entry.anim = requestAnimationFrame(step);
    };
    entry.anim = requestAnimationFrame(step);
  }

  markerPosition(id) {
    const e = this.markers.get(id);
    if (!e) return null;
    const p = e.marker.getLngLat();
    return [p.lat, p.lng];
  }

  hasMarker(id) { return this.markers.has(id); }

  removeMarker(id) {
    const e = this.markers.get(id);
    if (!e) return;
    cancelAnimationFrame(e.anim);
    e.marker.remove();
    this.markers.delete(id);
  }

  /** Remove markers whose id starts with `prefix` and is not in `keep`. */
  pruneMarkers(prefix, keep = new Set()) {
    [...this.markers.keys()].forEach((id) => { if (id.startsWith(prefix) && !keep.has(id)) this.removeMarker(id); });
  }

  /**
   * Draw or update a route line. `coords` = [[lng,lat],…].
   * style: 'main' (green with casing), 'next' (orange), 'muted' (gray dashed), 'done' (faded).
   */
  async route(id, coords, style = 'main') {
    await this.ready;
    if (this.destroyed) return;
    const data = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords || [] } };
    const src = this.map.getSource(id);
    if (src) { src.setData(data); this.#styleRoute(id, style); return; }
    this.map.addSource(id, { type: 'geojson', data });
    this.sources.add(id);
    const before = this.#firstSymbolLayer();
    this.map.addLayer({ id: `${id}-casing`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.95 } }, before);
    this.map.addLayer({ id: `${id}-line`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0e7a3d', 'line-width': 5.5 } }, before);
    this.#styleRoute(id, style);
  }

  #styleRoute(id, style) {
    const S = {
      main: { color: '#0e7a3d', width: 5.5, casing: 9, opacity: 1, dash: null },
      next: { color: '#e36a0c', width: 5, casing: 8.5, opacity: 1, dash: null },
      muted: { color: '#7c8b82', width: 4, casing: 7, opacity: 0.75, dash: [1.2, 1.6] },
      done: { color: '#9fb3a6', width: 4, casing: 6, opacity: 0.55, dash: null },
    }[style] || {};
    const m = this.map;
    m.setPaintProperty(`${id}-line`, 'line-color', S.color);
    m.setPaintProperty(`${id}-line`, 'line-width', S.width);
    m.setPaintProperty(`${id}-line`, 'line-opacity', S.opacity);
    m.setPaintProperty(`${id}-casing`, 'line-width', S.casing);
    m.setPaintProperty(`${id}-casing`, 'line-opacity', style === 'muted' ? 0 : 0.95);
    m.setPaintProperty(`${id}-line`, 'line-dasharray', S.dash || [1, 0]);
  }

  #firstSymbolLayer() {
    return this.map.getStyle()?.layers?.find((l) => l.type === 'symbol' && l.id.includes('label'))?.id;
  }

  removeRoute(id) {
    if (this.destroyed || !this.map.getSource(id)) return;
    [`${id}-line`, `${id}-casing`].forEach((l) => { if (this.map.getLayer(l)) this.map.removeLayer(l); });
    this.map.removeSource(id);
    this.sources.delete(id);
  }

  /** GPS accuracy circle around [lat,lng] with radius in metres. */
  async accuracy(ll, metres) {
    await this.ready;
    if (this.destroyed) return;
    const id = 'gps-accuracy';
    const ring = [];
    if (ll && metres > 0) {
      for (let i = 0; i <= 48; i += 1) {
        const a = (i / 48) * Math.PI * 2;
        ring.push([ll[1] + (metres / (111320 * Math.cos((ll[0] * Math.PI) / 180))) * Math.sin(a), ll[0] + (metres / 110540) * Math.cos(a)]);
      }
    }
    const data = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: ring.length ? [ring] : [] } };
    if (this.map.getSource(id)) { this.map.getSource(id).setData(data); return; }
    this.map.addSource(id, { type: 'geojson', data });
    this.map.addLayer({ id, type: 'fill', source: id, paint: { 'fill-color': '#22a650', 'fill-opacity': 0.12 } }, this.#firstSymbolLayer());
  }

  /**
   * Service-area circles. zones = [{ id, lat, lng, radius (m), active }].
   * `selected` is highlighted orange; inactive zones are dashed and faint.
   */
  async circles(id, zones, { selected = null } = {}) {
    await this.ready;
    if (this.destroyed) return;
    const data = {
      type: 'FeatureCollection',
      features: (zones || []).map((z) => ({
        type: 'Feature',
        properties: { sel: z.id === selected ? 1 : 0, off: z.active === false ? 1 : 0 },
        geometry: { type: 'Polygon', coordinates: [circleRing([z.lat, z.lng], z.radius)] },
      })),
    };
    if (this.map.getSource(id)) { this.map.getSource(id).setData(data); return; }
    this.map.addSource(id, { type: 'geojson', data });
    this.sources.add(id);
    const before = this.#firstSymbolLayer();
    const sel = ['==', ['get', 'sel'], 1];
    const off = ['==', ['get', 'off'], 1];
    this.map.addLayer({ id: `${id}-fill`, type: 'fill', source: id, paint: { 'fill-color': ['case', sel, '#f08a24', '#16a34a'], 'fill-opacity': ['case', off, 0.03, sel, 0.14, 0.08] } }, before);
    // line-dasharray cannot vary per feature, so inactive zones get their own dashed layer.
    this.map.addLayer({ id: `${id}-line`, type: 'line', source: id, filter: ['!=', ['get', 'off'], 1], paint: { 'line-color': ['case', sel, '#e36a0c', '#0e7a3d'], 'line-width': ['case', sel, 3, 2] } }, before);
    this.map.addLayer({ id: `${id}-off`, type: 'line', source: id, filter: ['==', ['get', 'off'], 1], paint: { 'line-color': ['case', sel, '#e36a0c', '#7c8b82'], 'line-width': 2, 'line-dasharray': [2, 2] } }, before);
  }

  /** Fit to [lat,lng] points. */
  fit(points, { padding = 56, maxZoom = 16, duration = 600 } = {}) {
    const pts = (points || []).filter(Boolean);
    if (this.destroyed || !pts.length) return;
    if (pts.length === 1) { this.map.easeTo({ center: [pts[0][1], pts[0][0]], zoom: Math.min(maxZoom, 15), duration }); return; }
    const b = new this.gl.LngLatBounds();
    pts.forEach((p) => b.extend([p[1], p[0]]));
    this.map.fitBounds(b, { padding, maxZoom, duration });
  }

  /** Fit a [lng,lat] line. */
  fitLine(coords, opts) { this.fit((coords || []).map((c) => [c[1], c[0]]), opts); }

  center() { const c = this.map.getCenter(); return [c.lat, c.lng]; }

  /** Event listener that is removed on destroy. */
  on(event, layerOrFn, fn) {
    if (fn) this.map.on(event, layerOrFn, fn); else this.map.on(event, layerOrFn);
    this.handlers.push([event, layerOrFn, fn]);
    return this;
  }

  resize() { if (!this.destroyed) this.map.resize(); }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.markers.forEach((e) => { cancelAnimationFrame(e.anim); e.marker.remove(); });
    this.markers.clear();
    this.handlers.forEach(([ev, a, b]) => { try { if (b) this.map.off(ev, a, b); else this.map.off(ev, a); } catch { /* gone */ } });
    try { this.map.remove(); } catch { /* already removed */ }
  }
}

/**
 * Create a map in `container` (an element). Shows a loading state, and a
 * friendly error with a retry button when the library or tiles fail.
 * Options: center [lat,lng], zoom, interactive, controls (default true),
 * light (calm positron style), attributionCompact, pitch, bearing.
 */
export async function createMap(container, opts = {}) {
  const cfg = await mapConfig();
  container.classList.add('hk-map');
  const status = document.createElement('div');
  status.className = 'map-status';
  status.innerHTML = '<span class="map-spinner" aria-hidden="true"></span><span>Loading map…</span>';
  container.append(status);
  let gl;
  try {
    gl = await loadMapLibre();
  } catch (err) {
    status.classList.add('is-error');
    status.innerHTML = `<strong>Map unavailable</strong><span>${err.message}</span><button type="button" class="btn btn-soft btn-sm" data-map-retry>Try again</button>`;
    throw err;
  }
  if (!container.isConnected && !opts.detached) throw new Error('Map container was removed.');
  const map = new gl.Map({
    container,
    style: opts.light ? cfg.styleUrlLight : cfg.styleUrl,
    center: opts.center ? [opts.center[1], opts.center[0]] : [cfg.center[1], cfg.center[0]],
    zoom: opts.zoom ?? cfg.zoom,
    pitch: opts.pitch || 0,
    bearing: opts.bearing || 0,
    interactive: opts.interactive !== false,
    attributionControl: false,
    cooperativeGestures: Boolean(opts.cooperative),
    dragRotate: opts.rotate !== false,
    pitchWithRotate: opts.rotate !== false,
    maxZoom: 19,
    fadeDuration: 150,
  });
  // Map data credit as plain text: OpenStreetMap's licence asks for credit, but no
  // links or logos here, so a stray tap never takes the user off the app.
  const credit = document.createElement('div');
  credit.className = 'map-credit';
  credit.setAttribute('aria-hidden', 'true');
  credit.textContent = '© OpenStreetMap';
  container.append(credit);
  if (opts.controls !== false && opts.interactive !== false) {
    map.addControl(new gl.NavigationControl({ showCompass: opts.compass !== false, visualizePitch: true }), opts.controlsPosition || 'top-right');
  }
  const hm = new HatidMap(map, gl);
  let tileErrors = 0;
  map.on('error', (e) => {
    // Tile/network hiccups are retried by MapLibre; only a style failure is fatal.
    if (String(e?.error?.message || '').match(/style/i) || (e?.sourceId === undefined && !map.isStyleLoaded())) {
      tileErrors += 1;
      if (tileErrors === 1) {
        status.hidden = false;
        status.classList.add('is-error');
        status.innerHTML = '<strong>Map tiles could not load</strong><span>You can still use the address fields. We will retry when you are back online.</span>';
      }
    }
  });
  hm.ready.then(() => { status.hidden = true; status.classList.remove('is-error'); });
  window.addEventListener('online', () => { if (tileErrors && !hm.destroyed) { map.setStyle(opts.light ? cfg.styleUrlLight : cfg.styleUrl); tileErrors = 0; } }, { once: true });
  return hm;
}

/** Small reusable "locate me" control button element. */
export function locateButton(label = 'Show my location') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'map-fab map-locate';
  b.setAttribute('aria-label', label);
  b.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-locate"></use></svg>';
  return b;
}
