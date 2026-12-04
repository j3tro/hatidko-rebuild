// Place search, reverse geocoding, road routes and GPS for every map.
// All provider calls go through the HatidKo API (/api/v1/maps/*), which
// searches local data first, caches answers and hides provider details.
import { api } from './api.js';
import { distance } from './geo.js';

/* ---------- search ---------- */
const searchCache = new Map();

/**
 * Places matching `q` inside the service areas (saved places, stores, landmarks,
 * then the online map). `local: true` skips the online map and answers at once.
 * Never rejects.
 */
export async function searchPlaces(q, near = null, { local = false } = {}) {
  const key = `${local ? 'L' : 'F'}|${q.trim().toLowerCase()}|${near ? near.map((n) => n.toFixed(2)).join(',') : ''}`;
  if (searchCache.has(key)) return searchCache.get(key);
  const qs = new URLSearchParams({ q: q.trim() });
  if (near) { qs.set('lat', near[0]); qs.set('lng', near[1]); }
  if (local) qs.set('local', '1');
  const res = await api.get(`maps/search?${qs}`);
  const out = res.ok ? res.places : [];
  if (res.ok) { searchCache.set(key, out); if (searchCache.size > 120) searchCache.delete(searchCache.keys().next().value); }
  return res.ok ? out : { error: res.error || 'Search is unavailable right now.' };
}

const revCache = new Map();
/** Address for a pin: { label, street, barangay, city, province, postalCode }. Never rejects. */
export async function reverseGeocode(ll) {
  const key = `${ll[0].toFixed(4)},${ll[1].toFixed(4)}`;
  if (revCache.has(key)) return revCache.get(key);
  const res = await api.get(`maps/reverse?lat=${ll[0]}&lng=${ll[1]}`);
  const out = res.ok ? { ...res.address, inService: res.inService } : { label: `Pinned location (${ll[0].toFixed(5)}, ${ll[1].toFixed(5)})`, inService: true, offline: true };
  if (res.ok) revCache.set(key, out);
  return out;
}

/* ---------- routes ---------- */
const routeCache = new Map();

/**
 * Road route through [lat,lng] points. Resolves
 * { ok, provider, estimated, distance (m), duration (s), geometry [[lng,lat]], legs, steps }
 * or { ok:false, error }.
 */
export async function getRoute(points) {
  const pts = points.filter(Boolean);
  if (pts.length < 2) return { ok: false, error: 'Need two points.' };
  const key = pts.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(';');
  if (routeCache.has(key)) return routeCache.get(key);
  const res = await api.get(`maps/route?points=${encodeURIComponent(key)}`);
  if (!res.ok) return { ok: false, error: res.error || 'Route unavailable.', network: res.network };
  routeCache.set(key, res.route);
  if (routeCache.size > 60) routeCache.delete(routeCache.keys().next().value);
  return res.route;
}

/** Approximate nearby drivers for the customer map. */
export async function nearbyDrivers(ll) {
  const res = await api.get(`maps/nearby-drivers?lat=${ll[0].toFixed(5)}&lng=${ll[1].toFixed(5)}`);
  return res.ok ? res.drivers : [];
}

/* ---------- legacy text addresses ---------- */
// Older bookings carry only typed addresses. Resolve them through local search
// (districts, landmarks, stores) so the map can still show them.
const textCache = new Map();
export async function geocodeText(text) {
  const key = String(text || '').trim().toLowerCase();
  if (!key) return null;
  if (textCache.has(key)) return textCache.get(key);
  const tries = [key, key.split(',').slice(-2).join(',').trim(), key.split(',')[0].trim()].filter((v, i, a) => v && a.indexOf(v) === i);
  for (const q of tries) {
    const r = await searchPlaces(q);
    if (Array.isArray(r) && r.length) { const ll = [r[0].lat, r[0].lng]; textCache.set(key, ll); return ll; }
  }
  textCache.set(key, null);
  return null;
}

/** Pickup and drop-off coordinates for a booking (pins, or resolved text). */
export async function bookingPoints(b) {
  const [pickup, dropoff] = await Promise.all([
    b.pickupLL || geocodeText(b.pickup),
    b.dropoffLL || geocodeText(b.dropoff),
  ]);
  return { pickup, dropoff, approximate: !b.pickupLL || !b.dropoffLL };
}

/* ---------- GPS ---------- */

/** Explains a geolocation error in plain words. */
export function gpsMessage(err) {
  if (!navigator.geolocation) return 'This browser cannot share your location. Set the pin on the map instead.';
  if (!window.isSecureContext) return 'Location needs a secure (https) connection. Set the pin on the map instead.';
  if (err?.code === 1) return 'Location permission is off. Allow it in your browser settings, or set the pin on the map.';
  if (err?.code === 3) return 'Getting your location took too long. Try again or set the pin on the map.';
  return 'We could not find your location. Set the pin on the map instead.';
}

/** One GPS fix: resolves { ll:[lat,lng], accuracy, heading, speed } or rejects with a friendly Error. */
export function currentPosition({ timeout = 10000, maximumAge = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation || !window.isSecureContext) { reject(new Error(gpsMessage())); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(fix(p)),
      (e) => reject(new Error(gpsMessage(e))),
      { enableHighAccuracy: true, timeout, maximumAge },
    );
  });
}

export const fix = (p) => ({
  ll: [p.coords.latitude, p.coords.longitude], accuracy: p.coords.accuracy,
  heading: Number.isFinite(p.coords.heading) ? p.coords.heading : null,
  speed: Number.isFinite(p.coords.speed) ? p.coords.speed : null, at: p.timestamp || Date.now(),
});

/** Last known customer position (memory only), to bias search and centre maps. */
let lastKnown = null;
export const lastPosition = () => lastKnown;
export const rememberPosition = (ll) => { lastKnown = ll; };

/** Sort places by distance from `ll` (adds `m`). */
export const byDistance = (list, ll) => list.map((p) => ({ ...p, m: ll ? distance(ll, [p.lat, p.lng]) : null })).sort((a, b) => (a.m ?? 0) - (b.m ?? 0));
