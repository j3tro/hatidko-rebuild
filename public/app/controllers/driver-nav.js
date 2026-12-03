// Driver smart navigation: one screen for every service. It routes the driver
// to the pickup / store first and to the customer after pickup, gives
// turn-by-turn instructions (OSRM steps), follows the driver heading-up,
// reroutes when the driver leaves the route, detects arrival, and keeps
// reporting GPS so the customer sees the rider move.
import { $, escapeHtml } from '../core/html.js';
import { state, subscribe } from '../core/store.js';
import { go } from '../core/router.js';
import { peso } from '../core/format.js';
import { createMap, mapConfig } from '../core/map.js';
import { getRoute, bookingPoints } from '../core/places.js';
import { distance, offset, cumulative, snap, along, remainder, fmtDistance, fmtDuration, fmtArrival } from '../core/geo.js';
import { onDriverPosition, driverPosition, pushSimulatedFix, stopSimulation, isSimulating, gpsProblem, retryGps } from '../core/driver-gps.js';
import { driverNavView, navStage, driverStepButton } from '../views/driver.js';
import { activeJob } from '../models/driver.js';
import { driverStep, driverAdvance, releaseJob, getBooking } from '../models/bookings.js';
import { toast, confirmDialog, formDialog, requireRole } from './ui.js';
import { placeCall, openChat } from './call.js';

const ico = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"></use></svg>`;
const VOICE_KEY = 'hatidko-nav-voice';

/* ---------- instructions ---------- */
const TURN_ICON = {
  left: 'turn-left', 'sharp left': 'turn-left', 'slight left': 'turn-slight-left',
  right: 'turn-right', 'sharp right': 'turn-right', 'slight right': 'turn-slight-right',
  straight: 'straight', uturn: 'uturn',
};
export function stepIcon(s) {
  if (!s) return 'route';
  if (s.type === 'arrive') return 'flag';
  if (['roundabout', 'rotary', 'roundabout turn', 'exit roundabout', 'exit rotary'].includes(s.type)) return 'roundabout';
  return TURN_ICON[s.modifier] || 'straight';
}
export function stepText(s, targetName = 'your destination') {
  if (!s) return '';
  const road = s.name || s.ref || '';
  const onto = road ? ` onto ${road}` : '';
  const mod = String(s.modifier || '').replace('slight ', 'slightly ').replace('sharp ', 'sharply ');
  switch (s.type) {
    case 'depart': return road ? `Head out on ${road}` : 'Start driving';
    case 'arrive': return `Arrive at ${targetName}`;
    case 'roundabout': case 'rotary': case 'roundabout turn': return `At the roundabout, take the ${ordinal(s.exit)} exit${onto}`;
    case 'exit roundabout': case 'exit rotary': return `Exit the roundabout${onto}`;
    case 'merge': return `Merge${onto}`;
    case 'on ramp': return `Take the ramp${onto}`;
    case 'off ramp': return `Take the exit${onto}`;
    case 'fork': return `Keep ${mod || 'straight'} at the fork${onto}`;
    case 'end of road': return `At the end of the road, turn ${mod}${onto}`;
    case 'continue': case 'new name': return mod && !['straight', ''].includes(mod) ? `Keep ${mod}${onto}` : `Continue${road ? ` on ${road}` : ' straight'}`;
    default:
      if (s.modifier === 'uturn') return `Make a U-turn${road ? ` on ${road}` : ''}`;
      if (s.modifier === 'straight') return `Go straight${road ? ` on ${road}` : ''}`;
      return `Turn ${mod}${onto}`;
  }
}
const ordinal = (n) => (n ? `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}` : 'next');

/* ---------- screen ---------- */
export function mountDriverNav(root, { params }) {
  if (!requireRole('driver')) return;
  let b = activeJob() || getBooking(params.id);
  if (!b || !['accepted', 'arrived', 'purchasing', 'preparing', 'ready', 'in_progress'].includes(b.status) || b.driver?.id !== state.session?.driverId) {
    toast('No active job to navigate.', 'info');
    go('/driver/active', null, { replace: true });
    return;
  }
  document.body.classList.add('nav-mode');
  root.innerHTML = driverNavView(b);
  const q = (s) => $(s, root);
  const ui = {
    turn: q('[data-nav-turn]'), dist: q('[data-nav-dist]'), text: q('[data-nav-text]'), then: q('[data-nav-then]'), alert: q('[data-nav-alert]'),
    eta: q('[data-nav-eta]'), left: q('[data-nav-left]'), stage: q('[data-nav-stage]'), step: q('.nav-step'), details: q('[data-nav-details]'),
    recenter: q('[data-act=recenter]'), voice: q('[data-act=voice]'), sim: q('[data-act=sim]'), sheet: q('[data-act=sheet]'),
  };

  let cfg = { offRouteMeters: 60, arriveMeters: 60, demo: false };
  let map = null;
  let pts = null;
  let stage = navStage(b);
  let route = null;         // { geometry, steps, distance, duration, cum, stepStart }
  let routing = false;
  let offCount = 0;
  let follow = true;
  let arrived = false;
  let spoken = new Set();
  let simTimer = null;
  let simSpeed = 1;
  let wakeLock = null;
  let destroyed = false;
  let voice = localStorage.getItem(VOICE_KEY) === '1';
  const unsubs = [];

  const setAlert = (msg, kind = '') => { ui.alert.hidden = !msg; ui.alert.className = `nav-alert ${kind}`; ui.alert.innerHTML = msg || ''; };
  const targetLL = () => (stage.target === 'pickup' ? pts.pickup : pts.dropoff);
  const targetName = () => (stage.target === 'pickup' ? (b.service === 'order' || b.service === 'pabili' ? 'the store' : 'the pickup') : (b.service === 'ride' ? 'the drop-off' : 'the customer'));

  function speak(text) {
    if (!voice || !window.speechSynthesis) return;
    try { const u = new SpeechSynthesisUtterance(text); u.lang = 'en-PH'; u.rate = 1.02; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* unsupported */ }
  }
  const setVoice = (on) => { voice = on; localStorage.setItem(VOICE_KEY, on ? '1' : '0'); ui.voice.setAttribute('aria-pressed', String(on)); ui.voice.classList.toggle('on', on); if (on) speak('Voice guidance on.'); else window.speechSynthesis?.cancel(); };
  setVoice(voice);

  /* ----- route ----- */
  async function reroute(reason = '') {
    const pos = driverPosition();
    if (!pos || !pts || routing || stage.key === 'at_pickup') return;
    routing = true;
    if (reason) setAlert(`${ico('refresh')} ${reason}`, 'is-info');
    const r = await getRoute([pos.ll, targetLL()]);
    routing = false;
    if (destroyed) return;
    if (r.ok === false) { setAlert(`${ico('alert')} ${escapeHtml(r.error)} <button type="button" class="link-btn" data-act="reroute">Retry</button>`, 'is-warn'); return; }
    const cum = cumulative(r.geometry);
    const stepStart = [];
    let acc = 0;
    (r.steps || []).forEach((s) => { stepStart.push(acc); acc += s.distance; });
    route = { ...r, cum, stepStart };
    spoken = new Set();
    offCount = 0;
    map.route('nav', r.geometry, 'main');
    if (reason) setTimeout(() => { if (ui.alert.textContent.includes(reason)) setAlert(''); }, 1500);
    if (r.estimated) setAlert(`${ico('info')} Road routing is unavailable. Showing a straight-line estimate.`, 'is-warn');
    update();
    if (!follow) map.fitLine(r.geometry, { padding: 80 });
  }

  /* ----- position updates ----- */
  function update() {
    const pos = driverPosition();
    if (!map || !pts) return;
    if (!pos) { ui.dist.textContent = ''; ui.text.textContent = gpsProblem() || 'Getting your location…'; return; }
    map.marker('me', pos.ll, { kind: 'driver', vehicle: state.session?.vehicle || 'motorcycle', state: 'self', heading: pos.heading ?? undefined, animate: isSimulating() ? 500 : 900, z: 8 });

    if (stage.key === 'at_pickup') {
      map.removeRoute('nav');
      setBanner('flag', '', b.service === 'pabili' ? 'Buy the items, then enter the receipt' : b.service === 'padala' ? 'Collect the parcel from the sender' : 'Wait for your passenger');
      ui.eta.textContent = 'Here'; ui.left.textContent = 'At pickup';
      highlightStep(true);
      return;
    }
    if (!route) { reroute(); return; }

    const s = snap(route.geometry, pos.ll, route.cum);
    const total = route.cum[route.cum.length - 1];
    const left = Math.max(0, total - (s?.along || 0));
    const toTarget = distance(pos.ll, targetLL());

    // Off route: two fixes in a row beyond the threshold (accuracy-aware) → reroute.
    const limit = cfg.offRouteMeters + Math.min(40, pos.accuracy || 0);
    if (s && s.off > limit && !route.estimated) { offCount += 1; if (offCount >= 2) reroute('Rerouting…'); } else offCount = 0;

    // Draw only what is left of the route.
    if (s) map.route('nav', remainder(route.geometry, s.along, route.cum), 'main');

    // Next maneuver.
    const steps = route.steps || [];
    let i = steps.findIndex((st, k) => k > 0 && route.stepStart[k] > (s?.along || 0) + 3);
    if (i < 0) i = steps.length - 1;
    const next = steps[i];
    const toNext = next ? Math.max(0, route.stepStart[i] - (s?.along || 0)) : left;
    if (next) {
      setBanner(stepIcon(next), fmtDistance(toNext), stepText(next, targetName()));
      const after = steps[i + 1];
      ui.then.hidden = !after || toNext > 400;
      if (after) ui.then.innerHTML = `Then ${ico(stepIcon(after))} ${escapeHtml(stepText(after, targetName()))}`;
      [500, 150, 30].forEach((m) => {
        const key = `${i}:${m}`;
        if (toNext <= m && !spoken.has(key) && (m !== 500 || route.stepStart[i] - (route.stepStart[i - 1] || 0) > 600)) {
          spoken.add(key);
          speak(m === 30 ? stepText(next, targetName()) : `In ${fmtDistance(toNext).replace(' m', ' meters').replace(' km', ' kilometers')}, ${stepText(next, targetName())}`);
        }
      });
    } else setBanner('straight', fmtDistance(left), `Head to ${targetName()}`);

    const secs = total ? (left / total) * route.duration : left / 8;
    ui.eta.textContent = left < cfg.arriveMeters ? 'Arrived' : fmtDuration(secs);
    ui.left.textContent = `${fmtDistance(left)} · arrive ${fmtArrival(secs)}`;

    // Arrival.
    const isHere = toTarget < cfg.arriveMeters || left < cfg.arriveMeters / 2;
    if (isHere && !arrived) {
      arrived = true;
      setBanner('flag', '', `You have arrived at ${targetName()}`);
      speak(`You have arrived at ${targetName()}.`);
      try { navigator.vibrate?.([80, 60, 80]); } catch { /* unsupported */ }
      // Keep the simulated position (do not fall back to a missing real GPS fix).
      if (simTimer) stopSim(false);
      setAlert(`${ico('check')} You have arrived. Tap the button below when ready.`, 'is-ok');
    }
    highlightStep(isHere);

    if (follow) {
      map.map.easeTo({
        center: [pos.ll[1], pos.ll[0]], zoom: Math.max(map.map.getZoom(), 16.5), pitch: 50,
        bearing: pos.heading != null && ((pos.speed ?? 2) > 1 || isSimulating()) ? pos.heading : map.map.getBearing(),
        padding: { top: 140, bottom: 240, left: 0, right: 0 }, duration: isSimulating() ? 480 : 900,
      });
    }
  }

  function setBanner(iconName, dist, text) {
    ui.turn.innerHTML = ico(iconName);
    ui.dist.textContent = dist;
    ui.text.textContent = text;
  }
  function highlightStep(on) { ui.step.querySelector('[data-action=step]')?.classList.toggle('pulse', on); }

  /* ----- booking changes (status, cancel) ----- */
  function onBooking() {
    const nb = getBooking(b.id);
    if (!nb) return;
    if (['completed', 'cancelled', 'no_rider_found'].includes(nb.status) || nb.driver?.id !== state.session?.driverId) {
      if (nb.status === 'cancelled') toast('The customer cancelled this booking.', 'error');
      go('/driver/active', null, { replace: true });
      return;
    }
    if (nb.rev === b.rev) return;
    const prevKey = stage.key;
    b = nb;
    stage = navStage(b);
    ui.stage.textContent = stage.label;
    ui.step.innerHTML = String(driverStepButton(b));
    if (stage.key !== prevKey) {
      arrived = false; route = null; setAlert('');
      if (stage.key === 'to_dropoff') { setAlert(`${ico('check')} Picked up. Navigating to ${targetName()}.`, 'is-ok'); speak(`Navigating to ${targetName()}.`); setTimeout(() => setAlert(''), 2500); }
      map?.marker('target', targetLL(), { kind: stage.target === 'pickup' ? (['order', 'pabili'].includes(b.service) ? 'store' : 'pickup') : 'dropoff', z: 4 });
      if (stage.target === 'dropoff') map?.removeMarker('pickup-ghost');
      reroute();
    }
  }

  /* ----- simulate drive (demo / no GPS) ----- */
  function startSim() {
    if (!route?.geometry || route.geometry.length < 2) { toast('Wait for the route first.', 'info'); return; }
    stopSim();
    let m = (snap(route.geometry, driverPosition()?.ll || pts.pickup, route.cum)?.along) || 0;
    let geom = route.geometry; let cum = route.cum;
    ui.sim.setAttribute('aria-pressed', 'true'); ui.sim.classList.add('on');
    setAlert(`${ico('flask')} Simulated GPS · ${simSpeed}× (tap again to speed up, long-press to stop)`, 'is-info');
    simTimer = setInterval(() => {
      if (geom !== route?.geometry) { // rerouted (or next leg): keep driving on the new line
        if (!route?.geometry) return;
        geom = route.geometry; cum = route.cum;
        m = snap(geom, driverPosition()?.ll || geom[0], cum)?.along || 0;
      }
      const v = 11 * simSpeed; // ~40 km/h
      m += v * 0.5;
      const a = along(geom, m, cum);
      pushSimulatedFix(a.point, a.heading, v);
      if (m >= cum[cum.length - 1]) { stopSim(false); setAlert(`${ico('flask')} Simulated drive reached the ${stage.target === 'pickup' ? 'pickup' : 'drop-off'}. Tap Simulate again for the next leg.`, 'is-info'); }
    }, 500);
  }
  function stopSim(full = true) {
    clearInterval(simTimer); simTimer = null;
    ui.sim.setAttribute('aria-pressed', 'false'); ui.sim.classList.remove('on');
    if (full) { stopSimulation(); setAlert(''); }
  }

  /* ----- actions ----- */
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act],[data-action]');
    if (!t) return;
    const act = t.dataset.act || t.dataset.action;
    if (act === 'recenter') { follow = true; ui.recenter.hidden = true; update(); }
    if (act === 'overview') { follow = false; ui.recenter.hidden = false; map?.map.easeTo({ pitch: 0, bearing: 0, duration: 300 }); if (route) map?.fitLine(route.geometry, { padding: { top: 150, bottom: 260, left: 50, right: 50 } }); else map?.fit([driverPosition()?.ll, pts?.pickup, pts?.dropoff]); }
    if (act === 'voice') setVoice(!voice);
    if (act === 'reroute') reroute('Rerouting…');
    if (act === 'sheet') { const open = ui.details.hidden; ui.details.hidden = !open; t.setAttribute('aria-expanded', String(open)); root.querySelector('.nav-sheet').classList.toggle('open', open); }
    if (act === 'sim') {
      if (simTimer) { simSpeed = simSpeed >= 4 ? 1 : simSpeed * 2; setAlert(`${ico('flask')} Simulated GPS · ${simSpeed}×`, 'is-info'); if (simSpeed === 1) stopSim(); } else startSim();
    }
    if (act === 'retry-gps') retryGps();
    if (act === 'chat') openChat(b.id);
    if (act === 'call') placeCall(b.id, t.dataset.to || 'customer');
    if (act === 'release') {
      const ok = await confirmDialog({ title: 'Release this job?', body: 'It goes back to dispatch and another rider can take it.', confirm: 'Release job', danger: true });
      if (ok) { const r = await releaseJob(b.id); if (r.ok) { toast('Job released.', 'info'); go('/driver'); } else toast(r.error, 'error'); }
    }
    if (act === 'step') await doStep();
  });
  let pressTimer = null;
  ui.sim.addEventListener('pointerdown', () => { pressTimer = setTimeout(() => { if (simTimer) { stopSim(); simSpeed = 1; toast('Simulation stopped.', 'info'); } }, 650); });
  ['pointerup', 'pointerleave'].forEach((ev) => ui.sim.addEventListener(ev, () => clearTimeout(pressTimer)));

  async function doStep() {
    const step = driverStep(b);
    if (!step || step.waiting) return;
    let extra = {};
    if (step.needs === 'receipt') {
      const data = await formDialog({
        title: 'Enter receipt total', body: b.budget ? `Customer budget: ${peso(b.budget)}.` : 'Customer pays the receipt amount in cash.', confirm: 'Save & head to customer',
        fields: [{ name: 'receipt', label: 'Receipt total (₱)', type: 'number', attrs: 'inputmode="decimal" min="1" step="0.01" required' }, { name: 'photo', label: 'I took a photo of the receipt (simulated upload)', type: 'checkbox' }],
        validate: (d) => { const err = {}; const n = Number(d.receipt); if (!(n > 0)) err.receipt = 'Enter the amount on the receipt.'; else if (b.budget && n > b.budget) err.receipt = `Receipt is over the customer budget of ${peso(b.budget)}. Call the customer first.`; if (!d.photo) err.photo = 'Attach the receipt photo (simulated) to continue.'; return err; },
      });
      if (!data) return;
      extra = { receipt: Number(data.receipt) };
    }
    if (step.needs === 'proof') {
      // GPS proximity never completes a delivery by itself: the driver confirms with proof.
      const data = await formDialog({
        title: 'Proof of delivery', confirm: 'Complete delivery',
        fields: [{ name: 'receiver', label: 'Received by', value: b.recipient?.name || '', attrs: 'autocomplete="off"' }, { name: 'photo', label: 'I took a photo of the handed-over parcel (simulated)', type: 'checkbox' }],
        validate: (d) => { const err = {}; if (String(d.receiver || '').trim().length < 2) err.receiver = 'Enter who received the parcel.'; if (!d.photo) err.photo = 'Proof photo is required.'; return err; },
      });
      if (!data) return;
      extra = { proof: `Received by ${data.receiver}` };
    }
    if (!arrived && stage.key !== 'at_pickup' && pts && driverPosition() && distance(driverPosition().ll, targetLL()) > 300) {
      const ok = await confirmDialog({ title: 'You are not there yet', body: `You are ${fmtDistance(distance(driverPosition().ll, targetLL()))} from ${targetName()}. Continue anyway?`, confirm: 'Yes, continue' });
      if (!ok) return;
    }
    const btn = ui.step.querySelector('[data-action=step]');
    if (btn) btn.disabled = true;
    const r = await driverAdvance(b.id, extra);
    if (btn) btn.disabled = false;
    if (!r.ok) { toast(r.error || 'That step is no longer possible.', 'error'); return; }
    if (r.booking.status === 'completed') { toast(`Job completed · you earned ${peso(r.booking.earning)}`, 'success'); speak('Job completed. Great work!'); go('/driver/active'); return; }
    toast('Status updated. The customer has been notified.', 'success');
    onBooking();
  }

  /* ----- start ----- */
  (async () => {
    cfg = await mapConfig();
    if (!cfg.demo) ui.sim.hidden = true;
    pts = await bookingPoints(b);
    if (destroyed) return;
    if (!pts.pickup || !pts.dropoff) { setBanner('alert', '', 'This job has no map location. Use the addresses in the details.'); return; }
    const start = driverPosition()?.ll || pts.pickup;
    try {
      map = await createMap(q('[data-nav-map]'), { center: start, zoom: 16, pitch: 45, compass: true, controlsPosition: 'bottom-right' });
    } catch { setBanner('alert', '', 'The map could not load. Use the addresses in the details.'); return; }
    if (destroyed) { map.destroy(); return; }
    map.on('dragstart', () => { follow = false; ui.recenter.hidden = false; });
    map.marker('target', targetLL(), { kind: stage.target === 'pickup' ? (['order', 'pabili'].includes(b.service) ? 'store' : 'pickup') : 'dropoff', z: 4 });
    if (stage.target === 'pickup') map.marker('pickup-ghost', pts.dropoff, { kind: 'dropoff', tone: 'gray', z: 2, title: 'Final drop-off' });
    // No GPS fix at all (and no last known position): place the driver near the pickup so simulation can start.
    if (!driverPosition()) {
      const near = offset(pts.pickup, 900, 210);
      setTimeout(() => { if (!driverPosition() && !destroyed) { pushSimulatedFix(near, 30, 0); stopSimulation(); setAlert(`${ico('alert')} ${escapeHtml(gpsProblem() || 'No GPS yet.')} ${cfg.demo ? 'Use Simulate drive to test.' : ''} <button type="button" class="link-btn" data-act="retry-gps">Retry GPS</button>`, 'is-warn'); } }, 4000);
    }
    let shownErr = null;
    unsubs.push(onDriverPosition((pos, err) => {
      // Show a GPS problem once (not on every fix), and never over a simulated drive.
      if (err !== shownErr) { shownErr = err; if (!err && ui.alert.textContent.includes('Retry GPS')) setAlert(''); }
      else err = null;
      if (err && !isSimulating()) setAlert(`${ico('alert')} ${escapeHtml(err)} <button type="button" class="link-btn" data-act="retry-gps">Retry GPS</button>`, 'is-warn');
      update();
    }));
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed */ }
  })();

  unsubs.push(subscribe(onBooking));
  // The screen wake lock is dropped when the tab is hidden; take it again on return.
  const onVis = () => { if (document.visibilityState === 'visible' && !destroyed && (!wakeLock || wakeLock.released)) navigator.wakeLock?.request('screen').then((w) => { wakeLock = w; }).catch(() => {}); };
  document.addEventListener('visibilitychange', onVis);

  return () => {
    destroyed = true;
    document.body.classList.remove('nav-mode');
    clearInterval(simTimer);
    if (isSimulating()) stopSimulation();
    unsubs.forEach((f) => f());
    document.removeEventListener('visibilitychange', onVis);
    window.speechSynthesis?.cancel();
    wakeLock?.release?.().catch(() => {});
    map?.destroy();
  };
}
