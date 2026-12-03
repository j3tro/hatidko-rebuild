// Live booking map for the customer (Ride, Padala, Pabili, Marketplace).
// One map element survives page re-renders: the booking page re-renders on
// every status change, and attach() moves the same map into the new slot.
//
// The rider's position comes only from the server, and only for the
// customer's own active booking (`b.driverLoc`). Simulated (bot) riders have
// no GPS; their movement along the route is animated here and labelled.
import { createMap, locateButton } from '../core/map.js';
import { getRoute, bookingPoints } from '../core/places.js';
import { distance, offset, cumulative, along, snap, remainder, fmtDistance, fmtDuration, fmtArrival } from '../core/geo.js';
import { hash } from '../core/format.js';
import { escapeHtml } from '../core/html.js';

const BOT_STEP_MS = 6000; // server: Hatidko::$botDriverStepMs

/** What the rider is doing, per service and status. */
export function stageOf(b) {
  const s = b.status;
  if (s === 'completed') return 'done';
  if (['cancelled', 'no_rider_found'].includes(s)) return 'ended';
  if (!b.driver) return b.service === 'order' ? 'store' : 'searching';
  if (s === 'in_progress') return 'to_dropoff';
  if (['arrived', 'purchasing'].includes(s)) return 'at_pickup';
  return 'to_pickup'; // accepted (+ order: preparing/ready with a rider)
}

const ico = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"></use></svg>`;

export function createTracker() {
  const el = document.createElement('div');
  el.className = 'track-live';
  el.innerHTML = '<div class="track-live-map"></div><div class="track-chip" aria-live="polite"></div>';
  const mapEl = el.firstElementChild;
  const chip = el.lastElementChild;
  let map = null;
  let starting = null;
  let b = null;
  let pts = null;         // { pickup, dropoff, approximate }
  let trip = null;        // pickup → dropoff route
  let approach = null;    // rider → pickup route (real) or simulated approach path (bot)
  let approachFor = null;
  let lastStage = null;
  let userMoved = false;
  let raf = null;
  let destroyed = false;

  const setChip = (html, cls = '') => { chip.className = `track-chip ${cls}`; chip.innerHTML = html; chip.hidden = !html; };

  async function start() {
    pts = await bookingPoints(b);
    if (destroyed) return;
    if (!pts.pickup || !pts.dropoff) { el.classList.add('no-map'); setChip(`${ico('info')} Map preview is not available for this booking.`); return; }
    map = await createMap(mapEl, { center: pts.pickup, zoom: 14, cooperative: true, compass: false, rotate: false });
    if (destroyed) { map.destroy(); return; }
    const loc = locateButton('Show the whole trip');
    loc.classList.add('track-recenter');
    loc.innerHTML = ico('route');
    loc.addEventListener('click', () => { userMoved = false; fitStage(true); });
    el.append(loc);
    map.on('dragstart', () => { userMoved = true; });
    map.marker('pickup', pts.pickup, { kind: ['order', 'pabili'].includes(b.service) ? 'store' : 'pickup', z: 3, title: 'Pickup' });
    map.marker('dropoff', pts.dropoff, { kind: 'dropoff', z: 3, title: 'Drop-off' });
    trip = await getRoute([pts.pickup, pts.dropoff]);
    if (destroyed) return;
    if (trip.ok === false) trip = null;
    render();
    tick();
  }

  /** Rider position now: real GPS, or the simulated bot position. */
  function riderPosition(stage) {
    if (b.driverLoc) return { ll: [b.driverLoc.lat, b.driverLoc.lng], heading: b.driverLoc.heading, real: true, stale: b.driverLoc.stale };
    if (!b.driver?.bot) return null;
    if (stage === 'at_pickup') return { ll: pts.pickup, heading: null, sim: true };
    const since = (b.timeline || []).filter((t) => t.status === b.status).pop()?.at || b.updatedAt || Date.now();
    const p = Math.max(0, Math.min(1, (Date.now() - since) / BOT_STEP_MS));
    const line = stage === 'to_pickup' ? approach?.geometry : trip?.geometry;
    if (!line) return { ll: stage === 'to_pickup' ? botStart() : pts.pickup, sim: true };
    const cum = line._cum || (line._cum = cumulative(line));
    const a = along(line, p * cum[cum.length - 1], cum);
    return { ll: a.point, heading: a.heading, sim: true, progress: p };
  }

  const botStart = () => offset(pts.pickup, 900 + (hash(b.id) % 500), hash(`${b.id}h`) % 360);

  async function ensureApproach(stage, rider) {
    if (stage !== 'to_pickup') { approach = null; approachFor = null; map?.removeRoute('approach'); return; }
    const from = rider?.real ? rider.ll : botStart();
    if (approach && approachFor && distance(approachFor, from) < 150 && !rider?.real) return;
    if (approach && rider?.real && approach.geometry) {
      const s = snap(approach.geometry, rider.ll);
      if (s && s.off < 80) return; // still on the planned approach
    }
    approachFor = from;
    const r = await getRoute([from, pts.pickup]);
    if (destroyed || r.ok === false) return;
    approach = r;
    map.route('approach', r.geometry, 'next');
  }

  /** Is `ll` inside the visible map, away from the edges (chip on top)? */
  function inView(ll) {
    const m = map?.map;
    if (!m) return true;
    const pt = m.project([ll[1], ll[0]]);
    const c = m.getContainer();
    return pt.x > 30 && pt.y > 100 && pt.x < c.clientWidth - 30 && pt.y < c.clientHeight - 30;
  }

  function fitStage(force) {
    if (!map || (userMoved && !force)) return;
    const stage = stageOf(b);
    const rider = riderPosition(stage);
    const focus = stage === 'to_pickup' ? [rider?.ll || botStart(), pts.pickup]
      : stage === 'to_dropoff' ? [rider?.ll || pts.pickup, pts.dropoff]
        : [pts.pickup, pts.dropoff];
    map.fit(focus, { padding: { top: 112, bottom: 44, left: 48, right: 60 }, maxZoom: 16 });
  }

  async function render() {
    if (!map || !b) return;
    const stage = stageOf(b);
    const rider = riderPosition(stage);
    await ensureApproach(stage, rider);
    if (destroyed) return;

    // Trip line: muted until the trip starts, then the remaining part is green.
    if (trip?.geometry) {
      if (stage === 'to_dropoff' && rider) {
        const cum = trip.geometry._cum || (trip.geometry._cum = cumulative(trip.geometry));
        const s = snap(trip.geometry, rider.ll, cum);
        map.route('trip', s ? remainder(trip.geometry, s.along, cum) : trip.geometry, 'main');
      } else map.route('trip', trip.geometry, stage === 'done' ? 'done' : stage === 'ended' ? 'muted' : stage === 'to_dropoff' ? 'main' : 'muted');
    }

    if (rider && !['done', 'ended'].includes(stage)) {
      map.marker('rider', rider.ll, { kind: 'driver', vehicle: b.vehicle || b.driver?.vehicle || 'motorcycle', state: 'assigned', heading: rider.heading ?? undefined, animate: rider.real ? 2500 : 0, z: 6, title: rider.sim ? `${b.driver?.name || 'Rider'} (simulated)` : b.driver?.name });
    } else map.removeMarker('rider');

    if (stage !== lastStage) { lastStage = stage; userMoved = false; fitStage(); }
    else if (rider && !userMoved && !inView(rider.ll)) fitStage(); // keep the rider on screen
    updateChip(stage, rider);
  }

  function updateChip(stage, rider) {
    const name = escapeHtml(b.driver?.name?.split(' ')[0] || 'Your rider');
    const simTag = rider?.sim ? ' <span class="sim-tag">Simulated</span>' : '';
    if (stage === 'searching') return setChip(`<span class="map-spinner sm"></span> Finding a rider near the pickup…`);
    if (stage === 'store') return setChip(`${ico('store')} ${b.status === 'placed' ? 'Waiting for the store to confirm' : 'The store is preparing your order'}`);
    if (stage === 'ended') return setChip(`${ico('info')} ${b.status === 'cancelled' ? 'This booking was cancelled' : 'No rider was found'}`, 'is-muted');
    if (stage === 'done') return setChip(`${ico('check')} Completed${trip ? ` · ${fmtDistance(trip.distance)}` : ''}`, 'is-ok');
    if (stage === 'at_pickup') return setChip(`${ico('pin')} ${name} ${b.service === 'pabili' ? 'is at the store, buying your items' : b.service === 'order' ? 'is at the store' : 'has arrived at the pickup'}${simTag}`, 'is-ok');
    if (!rider) return setChip(`${ico('clock')} ${name} accepted. Waiting for the rider's GPS…`);
    if (rider.stale) return setChip(`${ico('alert')} ${name}'s GPS signal is weak. Showing the last known position.`, 'is-warn');
    const target = stage === 'to_pickup' ? pts.pickup : pts.dropoff;
    const line = stage === 'to_pickup' ? approach?.geometry : trip?.geometry;
    const total = stage === 'to_pickup' ? approach : trip;
    let left = distance(rider.ll, target) * 1.25;
    if (line) {
      const cum = line._cum || (line._cum = cumulative(line));
      const s = snap(line, rider.ll, cum);
      if (s) left = Math.max(0, cum[cum.length - 1] - s.along);
    }
    const secs = total?.distance ? (left / total.distance) * total.duration : left / 6.5;
    const what = stage === 'to_pickup' ? (b.service === 'order' || b.service === 'pabili' ? 'to the store' : 'to you') : (b.service === 'ride' ? 'to your destination' : 'to the drop-off');
    setChip(`${ico('clock')} <strong>${left < 60 ? 'Arriving now' : fmtDuration(secs)}</strong> <span>${name} · ${fmtDistance(left)} ${what}${left >= 60 ? ` · ETA ${fmtArrival(secs)}` : ''}</span>${simTag}`, 'is-live');
  }

  // Smoothly advance simulated riders between server updates.
  function tick() {
    if (destroyed) return;
    if (b?.driver?.bot && ['to_pickup', 'to_dropoff'].includes(stageOf(b)) && map) {
      const stage = stageOf(b);
      const rider = riderPosition(stage);
      if (rider) {
        map.marker('rider', rider.ll, { kind: 'driver', vehicle: b.vehicle || 'motorcycle', state: 'assigned', heading: rider.heading ?? undefined, z: 6 });
        if (!userMoved && !inView(rider.ll)) fitStage();
        updateChip(stage, rider);
      }
    }
    raf = setTimeout(tick, 250);
  }

  return {
    /** Move the persistent map element into `slot` (after each page render). */
    attach(slot) {
      if (!slot) return;
      slot.replaceWith(el);
      map?.resize();
    },
    /** New booking state from sync. */
    update(next) {
      if (!next || destroyed) return;
      b = next;
      if (!starting) starting = start().catch(() => { el.classList.add('no-map'); setChip(`${ico('alert')} The map could not load. Status updates continue below.`, 'is-warn'); });
      else render();
    },
    destroy() { destroyed = true; clearTimeout(raf); map?.destroy(); el.remove(); },
  };
}
