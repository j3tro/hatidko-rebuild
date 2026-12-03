// Geometry helpers for maps and navigation. Points are [lat, lng]; GeoJSON
// line coordinates are [lng, lat] (as OSRM and MapLibre use them).

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

/** Great-circle distance in metres between two [lat, lng] points. */
export function distance(a, b) {
  if (!a || !b) return Infinity;
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Initial bearing (0–360°, 0 = north) from a to b. */
export function bearing(a, b) {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Point `m` metres from `p` towards `brg` degrees. */
export function offset(p, m, brg) {
  const d = m / R;
  const b = rad(brg);
  const lat1 = rad(p[0]);
  const lng1 = rad(p[1]);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [deg(lat2), deg(lng2)];
}

export const toLatLng = (c) => [c[1], c[0]];
export const toLngLat = (p) => [p[1], p[0]];

/** Cumulative distances (m) along a [lng,lat] line. */
export function cumulative(line) {
  const out = [0];
  for (let i = 1; i < line.length; i += 1) out.push(out[i - 1] + distance(toLatLng(line[i - 1]), toLatLng(line[i])));
  return out;
}

/**
 * Closest point on a [lng,lat] line to [lat,lng] `p`.
 * Returns { point:[lat,lng], index (segment start), along (m from start), off (m from line) }.
 * Uses a local flat projection, accurate enough within a city.
 */
export function snap(line, p, cum = cumulative(line)) {
  if (!line || line.length < 2) return null;
  const kx = Math.cos(rad(p[0])) * 111320;
  const ky = 110540;
  let best = null;
  for (let i = 0; i < line.length - 1; i += 1) {
    const ax = line[i][0] * kx; const ay = line[i][1] * ky;
    const bx = line[i + 1][0] * kx; const by = line[i + 1][1] * ky;
    const px = p[1] * kx; const py = p[0] * ky;
    const dx = bx - ax; const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const cx = ax + t * dx; const cy = ay + t * dy;
    const off = Math.hypot(px - cx, py - cy);
    if (!best || off < best.off) {
      best = { index: i, t, off, point: [cy / ky, cx / kx], along: cum[i] + t * (cum[i + 1] - cum[i]) };
    }
  }
  return best;
}

/** [lat,lng] point `m` metres along a [lng,lat] line, plus the heading there. */
export function along(line, m, cum = cumulative(line)) {
  if (!line?.length) return null;
  if (m <= 0 || line.length === 1) return { point: toLatLng(line[0]), heading: line.length > 1 ? bearing(toLatLng(line[0]), toLatLng(line[1])) : 0 };
  const total = cum[cum.length - 1];
  if (m >= total) {
    const n = line.length;
    return { point: toLatLng(line[n - 1]), heading: bearing(toLatLng(line[n - 2]), toLatLng(line[n - 1])) };
  }
  let i = 1;
  while (cum[i] < m) i += 1;
  const t = (m - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
  const a = line[i - 1]; const b = line[i];
  return { point: [a[1] + (b[1] - a[1]) * t, a[0] + (b[0] - a[0]) * t], heading: bearing(toLatLng(a), toLatLng(b)) };
}

/** The part of a [lng,lat] line after `m` metres (starts at the exact point). */
export function remainder(line, m, cum = cumulative(line)) {
  const start = along(line, m, cum);
  if (!start) return [];
  let i = 0;
  while (i < cum.length && cum[i] <= m) i += 1;
  return [toLngLat(start.point), ...line.slice(i)];
}

/** "350 m", "1.2 km", "12 km" */
export function fmtDistance(m) {
  if (!Number.isFinite(m)) return '—';
  if (m < 950) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return m < 9950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`;
}

/** "4 min", "1 h 05 min" */
export function fmtDuration(s) {
  if (!Number.isFinite(s)) return '—';
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/** Clock time `s` seconds from now: "3:42 PM". */
export const fmtArrival = (s) => new Date(Date.now() + s * 1000).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });

/** Kilometres for fares, rounded the same way as the server (0.1 km, min 0.5). */
export const fareKm = (metres) => Math.max(0.5, Math.round(metres / 100) / 10);
