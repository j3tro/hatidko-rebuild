// Trip map for the booking forms (Ride, Padala, Pabili): pickup and
// destination search with suggestions, "set on map" pins, draggable markers,
// road route preview with distance and time, and nearby riders (Ride).
import { $, $$, escapeHtml } from '../core/html.js';
import { createMap, locateButton } from '../core/map.js';
import { getRoute, reverseGeocode, nearbyDrivers, searchPlaces, currentPosition, lastPosition, rememberPosition } from '../core/places.js';
import { fmtDistance, fmtDuration, fareKm } from '../core/geo.js';
import { wirePlaceInput, pickLocation } from './map-picker.js';
import { toast } from './ui.js';
import { ROUTE_SOURCE } from '../views/booking-shared.js';

const ico = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"></use></svg>`;

/**
 * Wire the trip map inside `root`.
 * draft: the form draft; this keeps draft.pickupLL / draft.dropoffLL / draft.route current.
 * opts: { service, labels: { pickup, dropoff }, onRoute(route|null), nearby: bool }
 * Returns { cleanup, ensurePoints(form) → Promise<errors> }.
 */
export function wireTripMap(root, draft, { service = 'ride', labels = {}, onRoute, nearby = false } = {}) {
  const slot = $('[data-trip-map]', root);
  const meta = $('[data-trip-meta]', root);
  const inputs = { pickup: $('#pickup', root), dropoff: $('#dropoff', root) };
  const names = { pickup: labels.pickup || 'Pickup', dropoff: labels.dropoff || 'Destination' };
  let map = null;
  let routeSeq = 0;
  let nearbyTimer = null;
  let destroyed = false;
  const unwire = [];

  const setMeta = (htmlStr, cls = '') => { if (meta) { meta.className = `trip-meta ${cls}`; meta.innerHTML = htmlStr; } };

  /* ----- points ----- */
  function setPoint(which, ll, label, { fromInput = false, fit = true } = {}) {
    draft[`${which}LL`] = ll || null;
    if (label != null && !fromInput && inputs[which]) {
      inputs[which].value = label;
      inputs[which].closest('.field')?.classList.remove('has-error');
      const err = $(`#${which}-err`, root); if (err) err.hidden = true;
    }
    if (label != null) draft[which] = inputs[which]?.value.trim() || label;
    drawPoints(fit);
    updateRoute();
  }

  function drawPoints(fit = true) {
    if (!map) return;
    ['pickup', 'dropoff'].forEach((w) => {
      const ll = draft[`${w}LL`];
      if (!ll) { map.removeMarker(w); return; }
      map.marker(w, ll, {
        kind: service === 'pabili' && w === 'pickup' ? 'store' : w, tone: w === 'pickup' ? 'green' : 'orange',
        draggable: true, title: `${names[w]}: drag to adjust`, z: 5,
        onDragEnd: async (p) => { const a = await reverseGeocode(p); setPoint(w, p, a.label, { fit: false }); },
      });
    });
    if (fit) {
      const pts = [draft.pickupLL, draft.dropoffLL].filter(Boolean);
      if (pts.length === 1) map.map.easeTo({ center: [pts[0][1], pts[0][0]], zoom: 15, duration: 500 });
    }
  }

  async function updateRoute() {
    const a = draft.pickupLL; const b = draft.dropoffLL;
    const my = ++routeSeq;
    if (!a || !b) {
      draft.route = null;
      map?.removeRoute('trip');
      setMeta(`${ico('pin')} ${!a && !b ? `Search, tap the ${ico('pin')} button, or tap the map to set your ${names.pickup.toLowerCase()}.` : `Now set the ${(a ? names.dropoff : names.pickup).toLowerCase()}.`}`);
      onRoute?.(null);
      return;
    }
    setMeta(`<span class="map-spinner sm" aria-hidden="true"></span> Finding the best road route…`);
    const r = await getRoute([a, b]);
    if (my !== routeSeq || destroyed) return;
    if (!r.ok) {
      draft.route = null;
      setMeta(`${ico('alert')} ${escapeHtml(r.error)} <button type="button" class="link-btn" data-action="retry-route">Try again</button>`, 'is-warn');
      onRoute?.(null);
      return;
    }
    draft.route = { ...r, km: fareKm(r.distance), minutes: Math.max(1, Math.round(r.duration / 60)), source: r.provider };
    if (map) {
      map.route('trip', r.geometry, r.estimated ? 'muted' : 'main');
      map.fitLine(r.geometry, { padding: { top: 40, bottom: 40, left: 40, right: 40 } });
    }
    setMeta(`${ico('route')} <strong>${fmtDistance(r.distance)}</strong> · about <strong>${fmtDuration(r.duration)}</strong> <span class="muted">(${ROUTE_SOURCE[r.provider] || r.provider})</span>`, r.estimated ? 'is-warn' : 'is-ok');
    onRoute?.(draft.route);
  }

  /* ----- nearby riders (Ride) ----- */
  async function refreshNearby() {
    if (!map || destroyed) return;
    const at = draft.pickupLL || lastPosition() || map.center();
    const list = await nearbyDrivers(at);
    if (!map || destroyed) return;
    const keep = new Set();
    list.slice(0, 12).forEach((d, i) => {
      const id = `near-${i}`;
      keep.add(id);
      map.marker(id, [d.lat, d.lng], { kind: 'driver', vehicle: d.vehicle, state: d.busy ? 'busy' : 'available', small: true, heading: d.heading, animate: 4000, title: d.sim ? 'Simulated rider (demo)' : 'Rider nearby (approximate)' });
    });
    map.pruneMarkers('near-', keep);
    const free = list.filter((d) => !d.busy).length;
    const badge = $('.trip-nearby', slot);
    if (badge) badge.textContent = free ? `${free} rider${free === 1 ? '' : 's'} nearby` : 'Looking for riders nearby…';
  }

  /* ----- map ----- */
  if (slot) {
    createMap(slot, { center: draft.pickupLL || lastPosition() || undefined, zoom: draft.pickupLL ? 15 : 12, cooperative: true, compass: false, rotate: false }).then((m) => {
      if (destroyed) { m.destroy(); return; }
      map = m;
      const loc = locateButton('Use my current location as pickup');
      loc.classList.add('trip-locate');
      slot.append(loc);
      if (nearby) { const b = document.createElement('span'); b.className = 'trip-nearby'; b.setAttribute('aria-live', 'polite'); slot.append(b); }
      loc.addEventListener('click', () => useMyLocation('pickup', loc));
      m.on('click', async (e) => {
        const which = !draft.pickupLL ? 'pickup' : !draft.dropoffLL ? 'dropoff' : null;
        if (!which) return;
        const ll = [e.lngLat.lat, e.lngLat.lng];
        const a = await reverseGeocode(ll);
        setPoint(which, ll, a.label);
      });
      drawPoints(false);
      if (draft.pickupLL && draft.dropoffLL) updateRoute();
      else if (draft.pickupLL) m.map.jumpTo({ center: [draft.pickupLL[1], draft.pickupLL[0]], zoom: 15 });
      if (nearby) { refreshNearby(); nearbyTimer = setInterval(refreshNearby, 5000); }
    }).catch(() => { setMeta(`${ico('alert')} The map could not load. You can still type addresses and pick suggestions.`, 'is-warn'); });
  }

  async function useMyLocation(which, btn) {
    btn?.classList.add('busy');
    try {
      const f = await currentPosition();
      rememberPosition(f.ll);
      const a = await reverseGeocode(f.ll);
      setPoint(which, f.ll, a.label);
      map?.marker('me', f.ll, { kind: 'user', z: 1 });
    } catch (err) { toast(err.message, 'error'); }
    btn?.classList.remove('busy');
  }

  /* ----- inputs ----- */
  ['pickup', 'dropoff'].forEach((w) => {
    if (!inputs[w]) return;
    unwire.push(wirePlaceInput(inputs[w], {
      current: w === 'pickup' && service !== 'pabili',
      near: () => draft.pickupLL || lastPosition() || map?.center(),
      onType: () => { if (draft[`${w}LL`]) { draft[`${w}LL`] = null; draft.route = null; map?.removeMarker(w); updateRoute(); } },
      onPick: (p) => {
        if (p.error) { toast(p.error, 'error'); return; }
        if (service === 'pabili' && w === 'pickup' && p.kind === 'store') { const s = $('#store', root); if (s && !s.value.trim()) s.value = p.name; }
        setPoint(w, p.ll, p.name);
      },
    }));
  });

  const onClick = async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t || !root.contains(t)) return;
    const a = t.dataset.action;
    if (a === 'pin') {
      const w = t.dataset.target;
      const res = await pickLocation({
        title: `Set ${names[w].toLowerCase()}`, kind: service === 'pabili' && w === 'pickup' ? 'store' : w,
        initial: draft[`${w}LL`] ? { ll: draft[`${w}LL`], label: inputs[w].value } : null,
        near: draft.pickupLL || lastPosition(), confirm: `Use this ${names[w].toLowerCase()}`,
      });
      if (res) setPoint(w, res.ll, res.label);
    }
    if (a === 'swap') {
      const p = inputs.pickup.value; inputs.pickup.value = inputs.dropoff.value; inputs.dropoff.value = p;
      [draft.pickupLL, draft.dropoffLL] = [draft.dropoffLL, draft.pickupLL];
      drawPoints(false); updateRoute();
    }
    if (a === 'quick-place') {
      const w = !inputs.pickup.value.trim() ? 'pickup' : 'dropoff';
      inputs[w].value = t.dataset.place;
      const r = await searchPlaces(t.dataset.place);
      if (Array.isArray(r) && r[0]) setPoint(w, [r[0].lat, r[0].lng], t.dataset.place);
    }
    if (a === 'retry-route') updateRoute();
  };
  root.addEventListener('click', onClick);

  // Pickup from GPS automatically only when permission was already granted (no surprise prompt).
  if (!draft.pickupLL && service !== 'pabili' && !inputs.pickup?.value) {
    navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted' && !draft.pickupLL && !destroyed) useMyLocation('pickup'); }).catch(() => {});
  }

  /**
   * Before continuing: make sure both addresses have coordinates. Typed text
   * without a chosen suggestion is resolved with the top search result.
   * Resolves an errors object ({} when fine).
   */
  async function ensurePoints() {
    const errors = {};
    for (const w of ['pickup', 'dropoff']) {
      const text = inputs[w]?.value.trim();
      if (!text) continue;
      if (!draft[`${w}LL`]) {
        const r = await searchPlaces(text, draft.pickupLL || lastPosition());
        if (Array.isArray(r) && r[0]) setPoint(w, [r[0].lat, r[0].lng], text, { fromInput: true });
        else errors[w] = `We could not find "${text}" on the map. Pick a suggestion or set the pin on the map.`;
      }
    }
    if (!errors.pickup && !errors.dropoff && draft.pickupLL && draft.dropoffLL && !draft.route) await updateRoute();
    return errors;
  }

  return {
    ensurePoints,
    refresh: updateRoute,
    cleanup: () => { destroyed = true; clearInterval(nearbyTimer); root.removeEventListener('click', onClick); unwire.forEach((f) => f()); map?.destroy(); },
  };
}

/** Static route preview (review pages): markers + route, no interaction. */
export async function previewTrip(root, draft, service = 'ride') {
  const slot = $('[data-trip-map]', root);
  if (!slot || !draft.pickupLL || !draft.dropoffLL) { slot?.remove(); return () => {}; }
  let map;
  try {
    map = await createMap(slot, { center: draft.pickupLL, zoom: 13, interactive: false, controls: false });
  } catch { slot.remove(); return () => {}; }
  map.marker('pickup', draft.pickupLL, { kind: service === 'pabili' ? 'store' : 'pickup' });
  map.marker('dropoff', draft.dropoffLL, { kind: 'dropoff' });
  const r = draft.route?.geometry ? draft.route : await getRoute([draft.pickupLL, draft.dropoffLL]);
  if (r?.geometry) { map.route('trip', r.geometry, r.estimated ? 'muted' : 'main'); map.fitLine(r.geometry, { padding: 30, duration: 0 }); }
  return () => map.destroy();
}

export const _inputs = (root) => $$('#pickup,#dropoff', root);
