// Driver location service. While a driver is online (or on a job) the app
// watches GPS and reports fixes to the server: every 3 s on a job, every 15 s
// when idle (configurable in Config/Map.php). Customers only ever see an
// approximate position before assignment, and the precise one during their
// own active booking (server rule).
//
// No GPS (denied, unsupported, insecure http on a phone): the driver can keep
// working; the position falls back to the last known one, and the navigation
// screen offers "Simulate drive", which feeds the same pipeline (labelled
// "Simulated GPS") so customer tracking can be tested end to end.
import { api } from './api.js';
import { state, subscribe } from './store.js';
import { mapConfig } from './map.js';
import { fix as toFix, gpsMessage } from './places.js';
import { distance, bearing } from './geo.js';

const listeners = new Set();
let current = null;        // { ll, accuracy, heading, speed, at, simulated }
let watchId = null;
let gpsError = null;
let simulated = false;
let lastSent = 0;
let lastSentLL = null;
let reportTimer = null;
let started = false;
let cfg = { gpsActiveMs: 3000, gpsIdleMs: 15000 };

const emit = () => listeners.forEach((fn) => fn(current, gpsError));

/** Subscribe to position changes: fn(fix, errorMessage). Returns unsubscribe. */
export function onDriverPosition(fn) { listeners.add(fn); fn(current, gpsError); return () => listeners.delete(fn); }
export const driverPosition = () => current;
export const gpsProblem = () => gpsError;
export const isSimulating = () => simulated;

function accept(f) {
  if (simulated && !f.simulated) return; // a simulated drive owns the position
  // Ignore jumps that are physically impossible (> 70 m/s) unless the fix is very accurate.
  if (current && !f.simulated && current.at && f.at > current.at) {
    const v = distance(current.ll, f.ll) / ((f.at - current.at) / 1000);
    if (v > 70 && (f.accuracy || 999) > 30) return;
  }
  if (f.heading == null && current && distance(current.ll, f.ll) > 4) f.heading = bearing(current.ll, f.ll);
  else if (f.heading == null) f.heading = current?.heading ?? null;
  current = f;
  gpsError = null;
  emit();
  maybeReport();
}

function startWatch() {
  if (watchId != null || simulated) return;
  if (!navigator.geolocation || !window.isSecureContext) { gpsError = gpsMessage(); fallback(); emit(); return; }
  watchId = navigator.geolocation.watchPosition(
    (p) => accept(toFix(p)),
    (e) => { gpsError = gpsMessage(e); fallback(); emit(); },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
  );
}

function stopWatch() {
  if (watchId != null) navigator.geolocation?.clearWatch(watchId);
  watchId = null;
}

/** Without GPS, use the last server-known position so maps still centre sensibly. */
function fallback() {
  if (current) return;
  const loc = state.driver?.location;
  if (loc) current = { ll: [loc.lat, loc.lng], accuracy: null, heading: null, speed: null, at: loc.at || Date.now(), fallback: true };
}

const hasJob = () => state.bookings.some((b) => b.driver?.id === state.session?.driverId && !['completed', 'cancelled', 'no_rider_found'].includes(b.status));
const shouldRun = () => state.session?.role === 'driver' && (state.driver.online || hasJob());

async function maybeReport(force = false) {
  if (!current || current.fallback || !shouldRun()) return;
  const every = hasJob() ? cfg.gpsActiveMs : cfg.gpsIdleMs;
  const now = Date.now();
  if (!force && now - lastSent < every - 250) return;
  if (!force && lastSentLL && now - lastSent < every * 4 && distance(lastSentLL, current.ll) < 3) return; // parked: report less
  lastSent = now;
  lastSentLL = current.ll;
  await api.post('driver/location', {
    lat: current.ll[0], lng: current.ll[1], heading: current.heading, speed: current.speed, accuracy: current.accuracy, at: current.simulated ? now : Math.min(current.at, now),
  });
}

/** Called by the navigation screen while simulating a drive. */
export function pushSimulatedFix(ll, heading, speed) {
  simulated = true;
  stopWatch();
  accept({ ll, heading, speed, accuracy: 5, at: Date.now(), simulated: true });
}

/** End a simulated drive and return to real GPS. */
export function stopSimulation() {
  if (!simulated) return;
  simulated = false;
  if (shouldRun()) startWatch();
}

/** Start/stop with the driver's online state. Called once from main.js. */
export function initDriverGps() {
  if (started) return;
  started = true;
  mapConfig().then((c) => { cfg = c; });
  const sync = () => {
    if (shouldRun()) {
      startWatch();
      if (!reportTimer) reportTimer = setInterval(() => maybeReport(), 1000);
    } else {
      stopWatch();
      clearInterval(reportTimer); reportTimer = null;
      if (state.session?.role !== 'driver') { current = null; simulated = false; }
    }
    if (!current && state.session?.role === 'driver') { fallback(); if (current) emit(); }
  };
  subscribe(sync);
  sync();
}

/** Ask for GPS again after the driver fixed permissions. */
export function retryGps() { gpsError = null; stopWatch(); startWatch(); emit(); }
