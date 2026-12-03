// Simulator page: hosts the customer, vendor and driver apps in frames, edits
// the shared simulator settings, and shows presence, active bookings and a log.
// This tab is usually the sync leader, so the bots run here.
import { $, $$, escapeHtml } from './core/html.js';
import { state, subscribe, resetDemo } from './core/store.js';
import { send, on, presences, onPresence } from './core/sync.js';
import { seedHistory, statusLabel, isActive, SERVICE_NAMES } from './models/bookings.js';
import './models/vendor.js'; // keeps vendor catalog edits in this tab too
import { setSim, startSimulator, waitingOn } from './models/simulator.js';
import { catalog } from './models/catalog.js';

const form = $('#sim-controls');
const frames = Object.fromEntries($$('iframe').map((f) => [f.name, f]));

/* ---------- settings ---------- */
const storeSel = $('#sim-store');
storeSel.innerHTML = catalog.stores.map((s) => `<option value="${s.id}">${s.id} · ${escapeHtml(s.name)}${s.isOpen ? '' : ' (closed)'}</option>`).join('');

function syncForm() {
  form.autoDriver.checked = state.sim.autoDriver;
  form.autoVendor.checked = state.sim.autoVendor;
  form.noRiderSec.value = String(state.sim.noRiderSec);
}

form.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'autoDriver' || t.name === 'autoVendor') setSim({ [t.name]: t.checked });
  if (t.name === 'noRiderSec') setSim({ noRiderSec: Number(t.value) });
  if (t.name === 'driver') {
    const src = `index.html?demo=driver&driver=${t.value}#/driver`;
    frames.driver.src = src; $('#driver-open').href = src;
    $('#driver-label').textContent = t.selectedOptions[0].textContent;
  }
  if (t.name === 'store') {
    const src = `index.html?demo=vendor&store=${t.value}#/vendor`;
    frames.vendor.src = src; $('#vendor-open').href = src;
    $('#vendor-label').textContent = t.value;
  }
});

$('#sim-reset').addEventListener('click', () => {
  if (!confirm('Reset the demo in every open HatidKo tab? Bookings, carts and sign-ins are cleared.')) return;
  send('reset'); resetDemo(); location.reload();
});
on('reset', () => location.reload());

/* ---------- mobile tabs ---------- */
$('.sim-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-show]');
  if (!b) return;
  $('#sim-main').dataset.show = b.dataset.show;
  $$('.sim-tabs [data-show]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
});

/* ---------- live board ---------- */
const ACTOR = { vendor: 'Store', dispatch: 'Dispatch', driver: 'Rider' };
function renderBoard() {
  const pres = presences().filter((p) => p.role);
  $('#presence').innerHTML = pres.length
    ? pres.map((p) => p.role === 'driver'
      ? `<li><span class="pdot ${p.online ? 'on' : ''}"></span><strong>${escapeHtml(p.name)}</strong> Driver · ${escapeHtml(p.vehicle)} · ${p.online ? 'Online' : 'Offline'}</li>`
      : `<li><span class="pdot on o"></span><strong>${escapeHtml(p.storeId)}</strong> Vendor · ${escapeHtml(catalog.stores.find((s) => s.id === p.storeId)?.name || '')}</li>`).join('')
    : '<li class="muted">No driver or vendor signed in. Bots handle every step.</li>';
  const active = state.bookings.filter(isActive);
  $('#active').innerHTML = active.length
    ? active.map((b) => { const w = waitingOn(b); return `<li><span class="svc-tag s-${b.service}">${SERVICE_NAMES[b.service]}</span><strong>${escapeHtml(b.id)}</strong><span>${escapeHtml(statusLabel(b))}</span><small>${w ? `${ACTOR[w.kind]}: ${w.real ? 'real partner' : 'bot'}${b.driver ? ` · ${escapeHtml(b.driver.name)}` : ''}` : ''}</small></li>`; }).join('')
    : '<li class="muted">No active bookings. Book something in the customer app.</li>';
}

const seen = new Map();
const log = [];
function trackChanges() {
  state.bookings.forEach((b) => {
    const key = `${b.status}|${b.driver?.id || ''}`;
    const prev = seen.get(b.id);
    if (prev !== undefined && prev !== key) {
      const [prevStatus, prevDriver] = prev.split('|');
      const parts = [];
      if (b.driver && b.driver.id !== prevDriver) parts.push(`${b.driver.name} accepted${b.driver.bot ? ' (bot)' : ''}`);
      if (!b.driver && prevDriver) parts.push('rider released the job');
      if (b.status !== prevStatus) parts.push(statusLabel(b));
      log.unshift({ at: new Date(), text: `${b.id} · ${parts.join(' · ')}${b.cancelReason ? ` (${b.cancelReason})` : ''}`, service: b.service });
    } else if (prev === undefined && seen.size && b.rev > 0) {
      log.unshift({ at: new Date(), text: `${b.id} · new ${SERVICE_NAMES[b.service]} ${b.service === 'order' ? 'order' : 'booking'}`, service: b.service });
    }
    seen.set(b.id, key);
  });
  log.splice(40);
  $('#log').innerHTML = log.length
    ? log.map((l) => `<li><time>${l.at.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</time><span class="svc-tag s-${l.service}"></span>${escapeHtml(l.text)}</li>`).join('')
    : '<li class="muted">Events appear here as people book, accept and deliver.</li>';
}

seedHistory();
state.bookings.forEach((b) => seen.set(b.id, `${b.status}|${b.driver?.id || ''}`));
subscribe(() => { syncForm(); renderBoard(); trackChanges(); });
onPresence(renderBoard);
syncForm(); renderBoard(); trackChanges();
send('hello');
startSimulator();
setInterval(renderBoard, 3000);
