// Admin simulator views (pure templates): bot settings, pane pickers, phone
// panes and the live board. Data comes from controllers/admin-simulator.js.
import { html, icon, raw } from '../core/html.js';
import { pageHead, alertBox } from './components.js';
import { statusLabel, SERVICE_NAMES } from '../models/bookings.js';
import { can } from '../models/admin.js';

export const VEHICLE = { ebike: 'E-Bike', motorcycle: 'Motorcycle', tricycle: 'Tricycle', car: 'Car' };
export const KIND_LABEL = { customer: 'Customer', vendor: 'Vendor', driver: 'Driver' };
const ACTOR = { vendor: 'Store', dispatch: 'Dispatch', driver: 'Rider' };

/** Option label for an account in a picker. */
export function accountLabel(a, kind) {
  const extra = kind === 'driver' ? ` · ${a.driverId || ''} ${VEHICLE[a.vehicle] || a.vehicle || ''}`
    : kind === 'vendor' ? ` · ${plural(a.stores?.length || 0)}` : '';
  return `${a.test ? '[Test] ' : ''}${a.name}${extra} · ${a.contact || 'no contact'}`;
}
const plural = (n) => `${n} store${n === 1 ? '' : 's'}`;

export function simulatorView({ board, accounts, panes }) {
  const live = !board.demoMode;
  return html`${pageHead('Simulator', {
    sub: 'Open customer, vendor and driver accounts side by side and run bookings end to end.',
    action: can('simulator.use') ? html`<button type="button" class="btn btn-danger-ghost btn-sm" data-action="clear" data-testid="sim-clear">${icon('trash')} Clear test bookings</button>` : '',
  })}
  ${live && !board.testCount ? alertBox('info', raw('No account is marked as a test account yet. Bots and "Clear test bookings" only touch test accounts, so mark some in <a href="#/admin/accounts">Accounts</a> (open an account and tick "Test account") first.')) : ''}
  ${live ? html`<p class="sim-scope muted small" data-testid="sim-scope">${icon('info')}<span>Live site: panes act as real accounts and every booking is real. Bots only move bookings made by <strong>test customers</strong> (${board.testCount} test account${board.testCount === 1 ? '' : 's'}).</span></p>` : ''}
  <form class="card asim-controls" id="asim-controls" aria-label="Simulator settings" onsubmit="return false">
    <div class="asim-bots">
      <label class="sim-toggle"><input type="checkbox" name="autoDriver" data-testid="sim-auto-driver" ${board.sim.autoDriver ? raw('checked') : ''}><span aria-hidden="true"></span>Bot drivers <small>take test jobs when no real driver fits</small></label>
      <label class="sim-toggle"><input type="checkbox" name="autoVendor" data-testid="sim-auto-vendor" ${board.sim.autoVendor ? raw('checked') : ''}><span aria-hidden="true"></span>Bot vendors <small>confirm test orders for stores nobody manages</small></label>
      <label class="sim-field">No-rider timeout
        <select name="noRiderSec" data-testid="sim-timeout">${[[30, '30 seconds'], [90, '90 seconds'], [0, 'Off']].map(([v, l]) => html`<option value="${v}" ${board.sim.noRiderSec === v ? raw('selected') : ''}>${l}</option>`)}</select></label>
    </div>
    <div class="asim-open" data-testid="sim-open">
      <label class="sim-field">Open
        <select name="kind" data-testid="sim-kind">${['customer', 'vendor', 'driver'].map((k) => html`<option value="${k}">${KIND_LABEL[k]}</option>`)}</select></label>
      <label class="sim-field grow"><span class="sr-only">Account</span>
        <select name="account" data-testid="sim-account">${accountOptions(accounts, 'customer', panes)}</select></label>
      <label class="sim-field" data-store-field hidden><span class="sr-only">Store</span><select name="store" data-testid="sim-store"></select></label>
      <button type="button" class="btn btn-primary btn-sm" data-action="open" data-testid="sim-open-pane">${icon('plus')} Open pane</button>
    </div>
  </form>
  <nav class="sim-tabs" id="asim-tabs" aria-label="Show pane" role="tablist"></nav>
  <div class="asim-main" id="asim-main" data-show="">
    <div class="sim-phones" id="asim-phones">${panes.length ? '' : html`<p class="asim-empty muted" data-testid="sim-empty">${icon('phonedev')}<span>Pick an account above and press <strong>Open pane</strong>. Each pane is signed in as that account, apart from your admin sign-in.</span></p>`}</div>
    <aside class="board" data-app="board" aria-label="Live board">
      <section class="board-card"><h2>Who is online</h2><ul id="presence" class="presence" data-testid="sim-presence"></ul></section>
      <section class="board-card"><h2>Active bookings</h2><ul id="active" class="active-list" data-testid="sim-active"></ul></section>
      <section class="board-card grow"><h2>Event log</h2><ol id="log" class="log" aria-live="polite" data-testid="sim-log"></ol></section>
    </aside>
  </div>`;
}

export function accountOptions(accounts, kind, panes) {
  const open = new Set(panes.filter((p) => p.kind === kind).map((p) => `${p.userId}`));
  const list = (accounts[kind] || []).filter((a) => kind === 'vendor' || !open.has(`${a.id}`));
  if (!list.length) return html`<option value="">No ${KIND_LABEL[kind].toLowerCase()} accounts available</option>`;
  return html`${list.map((a) => html`<option value="${a.id}" ${kind === 'vendor' && !a.stores?.length ? raw('disabled') : ''}>${accountLabel(a, kind)}</option>`)}`;
}

export function phoneView(p) {
  return html`<section class="phone" data-app="${p.key}" aria-label="${`${KIND_LABEL[p.kind]} pane: ${p.name}`}">
    <header><span class="dot ${p.kind === 'vendor' ? 'o' : 'g'}"></span><strong>${KIND_LABEL[p.kind]}</strong>
      <small>${p.name}${p.test ? ' · test' : ''}${p.storeName ? ` · ${p.storeName}` : ''}</small>
      <button type="button" class="pane-btn" data-reopen="${p.key}" data-testid="${`sim-reopen-${p.key}`}" title="Sign this pane in again and reload it">Reload</button>
      <button type="button" class="pane-remove" data-remove="${p.key}" data-testid="${`sim-remove-${p.key}`}" aria-label="${`Close ${p.name}`}">Close</button></header>
    <iframe title="${`${KIND_LABEL[p.kind]} app · ${p.name}`}" name="${p.key}" data-testid="${`frame-${p.key}`}" src="${frameSrc(p)}"></iframe>
  </section>`;
}

export const storeOptions = (stores) => (stores?.length
  ? html`${stores.map((st) => html`<option value="${st.id}">${st.id} · ${st.name}</option>`)}`
  : html`<option value="">No store</option>`);

export const frameSrc = (p) => `./?pane=${encodeURIComponent(p.key)}#/${p.kind === 'customer' ? '' : p.kind}`;

export function tabsView(panes, show) {
  const items = [...panes.map((p) => [p.key, p.name.split(' ')[0] || KIND_LABEL[p.kind]]), ['board', 'Live board']];
  return html`${items.map(([k, label]) => html`<button type="button" role="tab" aria-selected="${String(k === show)}" data-show="${k}">${label}</button>`)}`;
}

/* ---------------- live board ---------------- */

function logText(l) {
  const b = { service: l.service, status: l.status };
  if (l.event === 'status' && l.note === 'created') return `${l.bookingId} · new ${SERVICE_NAMES[l.service]} ${l.service === 'order' ? 'order' : 'booking'}`;
  if (l.event === 'status') return `${l.bookingId} · ${statusLabel(b)}${l.status === 'cancelled' && l.note ? ` (${l.note})` : ''}${l.actor === 'bot' ? ' · bot' : ''}`;
  if (l.event === 'assigned') return `${l.bookingId} · ${l.driverName || l.note} accepted`;
  if (l.event === 'released') return `${l.bookingId} · ${l.driverName || 'rider'} released the job`;
  if (l.event === 'rated') return `${l.bookingId} · customer rated ${l.note}★`;
  return `${l.bookingId} · ${l.event}`;
}

export function presenceView(board) {
  return board.presence.length
    ? html`${board.presence.map((p) => (p.role === 'driver'
      ? html`<li data-testid="${`presence-${p.driverId}`}"><span class="pdot ${p.online ? 'on' : ''}"></span><strong>${p.name}</strong> Driver · ${VEHICLE[p.vehicle] || p.vehicle} · ${p.online ? (p.job ? `On job ${p.job}` : 'Online') : 'Offline'}</li>`
      : html`<li><span class="pdot on o"></span><strong>${p.storeName || p.storeId}</strong> Vendor app open</li>`))}`
    : html`<li class="muted">No driver or vendor app is open.${board.sim.autoDriver || board.sim.autoVendor ? ' Bots handle test bookings.' : ''}</li>`;
}

export function activeView(board) {
  return board.active.length
    ? html`${board.active.map((b) => {
      const w = board.hints[b.id]?.waiting;
      return html`<li class="${b.test ? '' : 'is-real'}" data-testid="sim-active-row" data-test="${b.test ? '1' : '0'}"><span class="svc-tag s-${b.service}">${SERVICE_NAMES[b.service]}</span><strong>${b.id} ${b.test ? html`<span class="tag-mini test">Test</span>` : board.demoMode ? '' : html`<span class="tag-mini">Real</span>`}</strong><span>${statusLabel(b)}</span><small>${w ? `${ACTOR[w.kind]}: ${w.real ? 'real partner' : 'bot'}${b.driver ? ` · ${b.driver.name}` : ''}` : (!b.test && !board.demoMode ? 'Real customer: bots never touch it' : '')}</small></li>`;
    })}`
    : html`<li class="muted">No active bookings. Book something in a customer pane.</li>`;
}

export function logView(board) {
  return board.log.length
    ? html`${board.log.map((l) => html`<li><time>${new Date(l.at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</time><span class="svc-tag s-${l.service}"></span>${logText(l)}</li>`)}`
    : html`<li class="muted">Events appear here as people book, accept and deliver.</li>`;
}
