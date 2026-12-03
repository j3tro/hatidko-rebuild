// Simulator page: hosts the customer app, the vendor app and any number of
// driver apps in frames, edits the shared simulator settings, and shows who is
// online, active bookings and an event log — all read from the server.
// Each frame is its own demo actor context (?pane=…), so drivers keep their own
// identity when another pane signs in, changes preferences or goes offline.
import { $, $$, escapeHtml } from './core/html.js';
import { api } from './core/api.js';
import { statusLabel, SERVICE_NAMES } from './models/bookings.js';
import { catalog } from './models/catalog.js';

const VEHICLE = { ebike: 'E-Bike', motorcycle: 'Motorcycle', tricycle: 'Tricycle', car: 'Car' };
const PANES_KEY = 'hatidko-sim:panes';
const MAX_DRIVERS = 5;

const form = $('#sim-controls');
const phones = $('#sim-phones');
const tabs = $('#sim-tabs');
const main = $('#sim-main');
let drivers = [];      // seeded demo drivers from the server
let board = null;

/* ---------- pane state (kept for this tab, so a refresh keeps the same panes) ---------- */
function loadPanes() {
  try {
    const p = JSON.parse(sessionStorage.getItem(PANES_KEY) || 'null');
    if (p && Array.isArray(p.drivers)) return p;
  } catch { /* ignore */ }
  // Start with Pedro and Liza available together.
  return { drivers: ['D001', 'D002'], store: 'S001', fresh: true };
}
const panes = loadPanes();
const savePanes = () => { try { sessionStorage.setItem(PANES_KEY, JSON.stringify({ drivers: panes.drivers, store: panes.store })); } catch { /* ignore */ } };

const driverInfo = (id) => drivers.find((d) => d.driverId === id) || { driverId: id, name: id, vehicle: '' };
const driverLabel = (id) => { const d = driverInfo(id); return `${d.name} · ${VEHICLE[d.vehicle] || d.vehicle}`; };

function frameSrc(kind, id, { online = false } = {}) {
  if (kind === 'customer') return 'index.html?demo=customer&pane=sim-customer#/';
  if (kind === 'vendor') return `index.html?demo=vendor&store=${encodeURIComponent(id)}&pane=sim-vendor-${encodeURIComponent(id)}#/vendor`;
  return `index.html?demo=driver&driver=${encodeURIComponent(id)}&pane=sim-driver-${encodeURIComponent(id)}${online ? '&online=1' : ''}#/driver`;
}

function phoneHtml(kind, id, opts) {
  const src = frameSrc(kind, id, opts);
  const title = kind === 'customer' ? 'Customer' : kind === 'vendor' ? 'Vendor' : 'Driver';
  const sub = kind === 'customer' ? 'Juan · demo account' : kind === 'vendor' ? id : driverLabel(id);
  const key = kind === 'driver' ? `driver-${id}` : kind;
  return `<section class="phone" data-app="${key}" aria-label="${escapeHtml(title)} app${kind === 'driver' ? ` ${escapeHtml(driverInfo(id).name)}` : ''}">
    <header><span class="dot ${kind === 'vendor' ? 'o' : 'g'}"></span><strong>${title}</strong><small>${escapeHtml(sub)}</small>
      <a href="${escapeHtml(src)}" target="_blank" rel="noopener">Open tab</a>
      ${kind === 'driver' ? `<button type="button" class="pane-remove" data-remove="${escapeHtml(id)}" data-testid="sim-remove-${escapeHtml(id)}" aria-label="Remove driver ${escapeHtml(driverInfo(id).name)}">Remove</button>` : ''}</header>
    <iframe title="${escapeHtml(title)} app${kind === 'driver' ? ` · ${escapeHtml(driverInfo(id).name)}` : ''}" name="${key}" data-testid="frame-${key}" src="${escapeHtml(src)}"></iframe>
  </section>`;
}

/** Render panes. Existing frames are kept (never reloaded) so their apps keep running. */
function renderPanes(online = false) {
  const wanted = ['customer', 'vendor', ...panes.drivers.map((d) => `driver-${d}`)];
  $$('.phone', phones).forEach((p) => { if (!wanted.includes(p.dataset.app)) p.remove(); });
  wanted.forEach((key, i) => {
    let el = $(`.phone[data-app="${key}"]`, phones);
    if (!el) {
      const kind = key.startsWith('driver-') ? 'driver' : key;
      const id = kind === 'driver' ? key.slice(7) : kind === 'vendor' ? panes.store : null;
      phones.insertAdjacentHTML('beforeend', phoneHtml(kind, id, { online }));
      el = phones.lastElementChild;
    }
    if (phones.children[i] !== el) phones.insertBefore(el, phones.children[i]);
  });
  renderTabs();
  renderPicker();
}

function renderTabs() {
  const items = [['customer', 'Customer'], ['vendor', 'Vendor'], ...panes.drivers.map((d) => [`driver-${d}`, driverInfo(d).name]), ['board', 'Live board']];
  if (!items.some(([k]) => k === main.dataset.show)) main.dataset.show = 'customer';
  tabs.innerHTML = items.map(([k, label]) => `<button type="button" role="tab" aria-selected="${k === main.dataset.show}" data-show="${escapeHtml(k)}">${escapeHtml(label)}</button>`).join('');
  $$('.phone', phones).forEach((p) => p.classList.toggle('shown', p.dataset.app === main.dataset.show));
}

function renderPicker() {
  const free = drivers.filter((d) => !panes.drivers.includes(d.driverId));
  const sel = $('#sim-add-driver');
  sel.innerHTML = free.length ? free.map((d) => `<option value="${escapeHtml(d.driverId)}">${escapeHtml(d.name)} · ${escapeHtml(VEHICLE[d.vehicle] || d.vehicle)}</option>`).join('') : '<option value="">All drivers added</option>';
  const full = panes.drivers.length >= MAX_DRIVERS;
  sel.disabled = !free.length || full;
  $('#sim-add').disabled = !free.length || full;
}

/* ---------- controls ---------- */
$('#sim-store').innerHTML = catalog.stores.map((s) => `<option value="${s.id}">${s.id} · ${escapeHtml(s.name)}${s.isOpen ? '' : ' (closed)'}</option>`).join('');

form.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.name === 'autoDriver' || t.name === 'autoVendor') await api.put('sim/settings', { [t.name]: t.checked });
  if (t.name === 'noRiderSec') await api.put('sim/settings', { noRiderSec: Number(t.value) });
  if (t.name === 'store') {
    panes.store = t.value; savePanes();
    $('.phone[data-app="vendor"]', phones)?.remove();
    renderPanes();
  }
  refreshBoard();
});

$('#sim-add').addEventListener('click', () => {
  const id = $('#sim-add-driver').value;
  if (!id || panes.drivers.includes(id) || panes.drivers.length >= MAX_DRIVERS) return;
  panes.drivers.push(id); savePanes();
  renderPanes();
  main.dataset.show = `driver-${id}`; renderTabs();
  $(`.phone[data-app="driver-${id}"]`, phones)?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
});

phones.addEventListener('click', (e) => {
  const b = e.target.closest('[data-remove]');
  if (!b) return;
  panes.drivers = panes.drivers.filter((d) => d !== b.dataset.remove); savePanes();
  renderPanes();
  $('#sim-add').focus();
});

tabs.addEventListener('click', (e) => {
  const b = e.target.closest('[data-show]');
  if (!b) return;
  main.dataset.show = b.dataset.show;
  renderTabs();
});

$('#sim-reset').addEventListener('click', async () => {
  if (!confirm('Reset the demo? Bookings, carts, payouts, demo sign-ins and vendor edits go back to the seeded data for every open HatidKo app.')) return;
  const r = await api.post('sim/reset');
  if (!r.ok) { alert(r.error || 'Reset failed.'); return; }
  try { sessionStorage.clear(); } catch { /* ignore */ }
  location.reload();
});

/* ---------- live board ---------- */
const ACTOR = { vendor: 'Store', dispatch: 'Dispatch', driver: 'Rider' };

function logText(l) {
  const b = { service: l.service, status: l.status };
  if (l.event === 'status' && l.note === 'created') return `${l.bookingId} · new ${SERVICE_NAMES[l.service]} ${l.service === 'order' ? 'order' : 'booking'}`;
  if (l.event === 'status') return `${l.bookingId} · ${statusLabel(b)}${l.status === 'cancelled' && l.note ? ` (${l.note})` : ''}${l.actor === 'bot' ? ' · bot' : ''}`;
  if (l.event === 'assigned') return `${l.bookingId} · ${l.driverName || l.note} accepted`;
  if (l.event === 'released') return `${l.bookingId} · ${l.driverName || 'rider'} released the job`;
  if (l.event === 'rated') return `${l.bookingId} · customer rated ${l.note}★`;
  return `${l.bookingId} · ${l.event}`;
}

function renderBoard() {
  if (!board) return;
  form.autoDriver.checked = board.sim.autoDriver;
  form.autoVendor.checked = board.sim.autoVendor;
  form.noRiderSec.value = String(board.sim.noRiderSec);
  if (form.store.value !== panes.store) form.store.value = panes.store;

  const pres = board.presence;
  $('#presence').innerHTML = pres.length
    ? pres.map((p) => p.role === 'driver'
      ? `<li data-testid="presence-${escapeHtml(p.driverId)}"><span class="pdot ${p.online ? 'on' : ''}"></span><strong>${escapeHtml(p.name)}</strong> Driver · ${escapeHtml(VEHICLE[p.vehicle] || p.vehicle)} · ${p.online ? (p.job ? `On job ${escapeHtml(p.job)}` : 'Online') : 'Offline'}</li>`
      : `<li><span class="pdot on o"></span><strong>${escapeHtml(p.storeId)}</strong> Vendor · ${escapeHtml(p.storeName || '')}</li>`).join('')
    : '<li class="muted">No driver or vendor app is open. Bots handle every step.</li>';

  $('#active').innerHTML = board.active.length
    ? board.active.map((b) => {
      const w = board.hints[b.id]?.waiting;
      return `<li><span class="svc-tag s-${b.service}">${SERVICE_NAMES[b.service]}</span><strong>${escapeHtml(b.id)}</strong><span>${escapeHtml(statusLabel(b))}</span><small>${w ? `${ACTOR[w.kind]}: ${w.real ? 'real partner' : 'bot'}${b.driver ? ` · ${escapeHtml(b.driver.name)}` : ''}` : ''}</small></li>`;
    }).join('')
    : '<li class="muted">No active bookings. Book something in the customer app.</li>';

  $('#log').innerHTML = board.log.length
    ? board.log.map((l) => `<li><time>${new Date(l.at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</time><span class="svc-tag s-${l.service}"></span>${escapeHtml(logText(l))}</li>`).join('')
    : '<li class="muted">Events appear here as people book, accept and deliver.</li>';
}

async function refreshBoard() {
  const r = await api.get('sim/board');
  if (!r.ok) {
    $('#presence').innerHTML = `<li class="muted">${escapeHtml(r.status === 404 ? 'The simulator is only available in the demo environment.' : r.error)}</li>`;
    return;
  }
  board = r;
  if (!drivers.length) { drivers = r.drivers; renderPanes(panes.fresh); delete panes.fresh; savePanes(); }
  renderBoard();
}

(async function loop() {
  await refreshBoard();
  setTimeout(loop, document.visibilityState === 'hidden' ? 5000 : 1500);
}());
