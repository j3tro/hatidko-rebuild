// Driver app views (pure template functions).
import { html, icon, raw } from '../core/html.js';
import { peso, dateTime, titleCase, plural } from '../core/format.js';
import { SERVICE_NAMES, statusLabel, driverEarning, serviceCharge, cashToCollect, FLOWS, driverStep } from '../models/bookings.js';
import { SERVICE_PREFS, credit as creditState } from '../models/driver.js';
import { pageHead, emptyState, summaryRows } from './components.js';
import { statusPill, SERVICE_ICON } from './activity.js';

const short = (place) => String(place || '').split(',')[0];
const PAY = { cash: 'Cash', gcash: 'GCash', wallet: 'HatidKo Wallet' };

function routeBlock(b) {
  return html`<ol class="route-list" aria-label="Route">
    <li><span class="rdot a" aria-hidden="true"></span><div><small>${b.service === 'order' ? 'Pick up at store' : b.service === 'pabili' ? 'Buy from' : 'Pickup'}</small><strong>${b.service === 'pabili' && b.store ? `${b.store} · ${b.pickup}` : b.pickup}</strong></div></li>
    <li><span class="rdot b" aria-hidden="true"></span><div><small>${b.service === 'ride' ? 'Drop-off' : 'Deliver to'}</small><strong>${b.dropoff}</strong></div></li>
  </ol>`;
}

function jobFacts(b) {
  const facts = [];
  if (b.km) facts.push(`${b.km} km`);
  if (b.service === 'ride') facts.push(titleCase(b.vehicle), plural(Number(b.passengers) || 1, 'passenger'));
  if (b.service === 'padala' && b.parcel) facts.push(`${titleCase(b.parcel.size)} parcel`, `${b.parcel.weight} kg`, b.parcel.fragile ? 'Fragile' : '');
  if (b.service === 'pabili') facts.push(plural(b.items.length, 'item'), b.budget ? `Budget ${peso(b.budget)}` : '');
  if (b.service === 'order') facts.push(plural(b.lines.reduce((n, l) => n + l.qty, 0), 'item'), b.prepMinutes ? `Ready in ~${b.prepMinutes} min` : '');
  facts.push(PAY[b.payment] || titleCase(b.payment));
  return facts.filter(Boolean);
}

export function onlineCard({ online, acc }) {
  return html`<section class="online-card ${online ? 'is-on' : ''}" data-testid="online-card">
    <div class="oc-text">
      <small>${acc.model} · ${acc.plate}</small>
      <strong>${online ? 'You’re online' : 'You’re offline'}</strong>
      <p>${online ? 'New requests near you appear below.' : 'Go online to start receiving requests.'}</p>
    </div>
    <button type="button" class="power-btn" role="switch" aria-checked="${String(online)}" data-action="toggle-online" data-testid="toggle-online"
      aria-label="${online ? 'Go offline' : 'Go online'}">${icon('power')}<span>${online ? 'Online' : 'Go online'}</span></button>
  </section>`;
}

export function jobCard(b) {
  return html`<article class="job-card" data-testid="job-card" data-id="${b.id}" aria-labelledby="${`job-${b.id}`}">
    <header class="job-head">
      <span class="act-ico s-${b.service}">${icon(SERVICE_ICON[b.service])}</span>
      <div class="job-title"><strong id="${`job-${b.id}`}">${SERVICE_NAMES[b.service]} request</strong><small>${b.id} · ${dateTime(b.createdAt)}</small></div>
      <div class="job-pay"><small>You earn</small><strong data-testid="job-earning">${peso(driverEarning(b))}</strong><small class="muted">−${peso(serviceCharge(b))} from credit</small></div>
    </header>
    ${routeBlock(b)}
    <ul class="fact-chips"><li class="dist-chip" data-pickup-dist="${b.id}" hidden></li>${jobFacts(b).map((f) => html`<li>${f}</li>`)}</ul>
    ${b.service === 'order' ? html`<p class="hint">${icon('store')} ${b.vendorNames[0]} · ${statusLabel(b)}</p>` : ''}
    <div class="job-actions">
      <button type="button" class="btn btn-ghost" data-action="decline" data-id="${b.id}" data-testid="decline-job">Decline</button>
      <button type="button" class="btn btn-primary grow" data-action="accept" data-id="${b.id}" data-testid="accept-job">${icon('check')} Accept</button>
    </div>
  </article>`;
}

export function driverHomeView({ acc, online, jobs, active, earn, prefs, hiddenCount }) {
  return html`<h1 class="sr-only">Driver jobs</h1>
  <div class="d-greet"><p class="eyebrow">Hi, ${acc.firstName}!</p><span class="muted">${dateTime(Date.now())}</span></div>
  ${onlineCard({ online, acc })}
  ${creditBanner(creditState())}
  <section class="stat-row" aria-label="Today">
    <div class="stat"><small>Today</small><strong data-testid="today-earnings">${peso(earn.today)}</strong></div>
    <div class="stat"><small>Jobs today</small><strong>${earn.todayCount}</strong></div>
    <div class="stat"><small>Rating</small><strong>${earn.rating ? `${earn.rating.toFixed(1)} ★` : 'New'}</strong></div>
  </section>
  ${active ? html`<a class="active-banner" href="#/driver/active" data-testid="active-banner">
      <span class="act-ico s-${active.service}">${icon(SERVICE_ICON[active.service])}</span>
      <span class="grow"><strong>Current job · ${active.id}</strong><small>${statusLabel(active)}</small></span>${icon('chev')}</a>` : ''}
  <section class="section" aria-live="polite">
    <div class="section-head"><h2>Incoming requests</h2>${online && !active ? html`<span class="pill pill-live">${plural(jobs.length, 'request')}</span>` : ''}</div>
    ${!online
      ? emptyState({ iconName: 'power', title: 'You’re offline', body: 'Go online to receive ride and delivery requests from customers.' })
      : active
        ? emptyState({ iconName: 'route', title: 'Finish your current job', body: 'New requests appear after you complete or release your current job.', action: html`<a class="btn btn-primary" href="#/driver/active">Open current job</a>` })
        : jobs.length
          ? html`<div class="job-list" data-testid="job-list">${jobs.map(jobCard)}</div>`
          : emptyState({ iconName: 'bell', title: 'Waiting for requests…', body: 'Book a ride, Pabili, Padala or marketplace order in the customer app, or open the simulator.', action: html`<a class="btn btn-soft" href="simulator.html" target="_top">${icon('monitor')} Open simulator</a>` })}
    ${online && hiddenCount ? html`<p class="hint" data-testid="hidden-by-prefs">${plural(hiddenCount, 'request')} hidden by your service preferences.</p>` : ''}
  </section>
  <section class="card">
    <h2 class="card-title">Service preferences</h2>
    <div class="pref-grid" role="group" aria-label="Services you accept">${SERVICE_PREFS.map((p) => html`
      <button type="button" class="pref ${prefs[p.key] ? 'on' : ''}" aria-pressed="${String(prefs[p.key])}" data-action="pref" data-key="${p.key}" data-testid="${`pref-${p.key}`}">${icon(p.icon)}<span>${p.label}</span></button>`)}</div>
    <p class="hint">Rides and parcels need your vehicle type (${titleCase(acc.vehicle)}).</p>
  </section>`;
}

function customerCard(b) {
  return html`<section class="card rider-card" data-testid="customer-card">
    <div class="rider-top"><span class="avatar">${b.customerName[0]}</span>
      <div><strong>${b.customerName}</strong><small>Customer · call or message in the app${b.service === 'order' ? ' · store chat too' : ''}</small></div>
      <div class="rider-actions"><button class="icon-btn" type="button" data-action="call" data-to="customer" aria-label="Call customer" data-testid="call-customer">${icon('phone')}</button><button class="icon-btn" type="button" data-action="chat" data-chat-for="${b.id}" aria-label="Message customer" data-testid="chat-customer">${icon('chat')}</button></div></div>
  </section>`;
}

function detailRows(b) {
  const rows = [];
  if (b.service === 'order') b.lines.forEach((l) => rows.push([`${l.name} × ${l.qty}`, peso(l.total)]));
  if (b.service === 'pabili') {
    b.items.forEach((i) => rows.push(['Buy', i]));
    rows.push(['Budget', b.budget ? peso(b.budget) : 'Pay from cash on hand']);
    if (b.receipt) rows.push(['Receipt total', peso(b.receipt)]);
  }
  if (b.service === 'padala' && b.parcel) rows.push(['Parcel', `${b.parcel.description} · ${titleCase(b.parcel.size)} · ${b.parcel.weight} kg${b.parcel.fragile ? ' · Fragile' : ''}`], ['Recipient', b.recipient?.name]);
  if (b.service === 'ride') rows.push(['Passengers', String(b.passengers || 1)]);
  if (b.notes) rows.push(['Notes', b.notes]);
  rows.push(['Payment', PAY[b.payment] || titleCase(b.payment)]);
  return rows;
}

export function driverActiveView(b, step, { lastDone } = {}) {
  if (!b) {
    return html`${pageHead('Active job')}
    ${lastDone ? html`<section class="card done-card" data-testid="job-done">${icon('check')}<div><strong>${lastDone.status === 'completed' ? 'Job completed' : 'Job ended'}</strong>
      <p class="muted">${lastDone.id} · ${lastDone.status === 'completed' ? `You earned ${peso(lastDone.earning ?? driverEarning(lastDone))}` : lastDone.cancelledBy === 'customer' ? 'The customer cancelled this booking.' : statusLabel(lastDone)}</p></div></section>` : ''}
    ${emptyState({ iconName: 'route', title: 'No active job', body: 'Accept a request from the Jobs tab to start.', action: html`<a class="btn btn-primary" href="#/driver">See requests</a>` })}`;
  }
  const cash = cashToCollect(b);
  return html`${pageHead(`${SERVICE_NAMES[b.service]} job`, { sub: b.id })}
  <div class="stack" data-testid="driver-active">
    <section class="track-hero has-live-map is-live st-${b.status}">
      <div class="track-map-slot" data-map-slot data-testid="driver-mini-map"></div>
      <div class="track-status" aria-live="polite">${statusPill(b)}<p>${navStage(b).label} · the customer sees your position live.</p></div>
    </section>
    <a class="btn btn-primary btn-block btn-lg nav-start" href="#/driver/map/${b.id}" data-testid="navigate-job">${icon('route')} Start navigation</a>
    <section class="card">${routeBlock(b)}</section>
    ${customerCard(b)}
    <section class="card payout-card">
      <div><small>You earn</small><strong>${peso(driverEarning(b))}</strong></div>
      <div class="${cash ? 'collect' : ''}"><small>${cash ? 'Collect in cash' : 'Payment'}</small><strong data-testid="collect">${cash ? peso(cash) : 'Paid online'}</strong></div>
    </section>
    <section class="card"><h2 class="card-title">Job details</h2>${summaryRows(detailRows(b))}</section>
    ${['accepted', 'arrived', 'preparing', 'ready'].includes(b.status) ? html`<button type="button" class="btn btn-danger-ghost" data-action="release" data-testid="release-job">Can’t continue? Release job</button>` : ''}
    <div class="sticky-cta">
      ${step?.waiting
        ? html`<button type="button" class="btn btn-soft btn-block btn-lg" disabled data-testid="driver-step">${icon('clock')} ${step.label}</button>`
        : step ? html`<button type="button" class="btn btn-accent btn-block btn-lg" data-action="step" data-testid="driver-step">${step.label} ${icon('arrow')}</button>` : ''}
    </div>
  </div>`;
}

/** Home screen: compact credit status, loud when the driver cannot take jobs. */
function creditBanner(c) {
  const low = c.balance + 0.001 < c.minCredit;
  return html`<a class="card credit-banner ${low ? 'low' : ''}" href="#/driver/earnings?show=credit" data-testid="credit-banner">
    <span><small class="muted block">Driver credit</small><strong class="${low ? 'neg' : ''}" data-testid="credit-balance-home">${peso(c.balance)}</strong></span>
    <span class="muted small grow">${low ? `Below the ${peso(c.minCredit)} minimum: top up to accept jobs.` : `${c.chargePct}% service charge is deducted after each job.`}</span>
    <span class="btn ${low ? 'btn-accent' : 'btn-soft'} btn-sm">${low ? 'Top up' : 'Details'}</span></a>`;
}

const CREDIT_LABEL = { opening: 'Opening credit', topup: 'GCash top-up', load: 'Loaded by HatidKo', charge: 'Service charge', adjustment: 'Adjusted by HatidKo' };

function creditSection(c) {
  const low = c.balance + 0.001 < c.minCredit;
  const pending = c.logs.filter((l) => l.status === 'Pending verification');
  return html`<section class="card credit-card ${low ? 'low' : ''}" id="credit" data-testid="credit-card">
    <div class="card-title-row"><h2 class="card-title">Driver credit</h2>${low ? html`<span class="pill pill-bad">Top up to take jobs</span>` : html`<span class="pill pill-ok">Ready for jobs</span>`}</div>
    <p class="money-big ${c.balance < 0 ? 'neg' : ''}" data-testid="credit-balance">${peso(c.balance)}</p>
    <p class="muted small">HatidKo's service charge (${c.chargePct}% of each fare) is deducted from this credit when you complete a job. You need at least ${peso(c.minCredit)} to accept jobs.</p>
    <div class="btn-row"><button type="button" class="btn btn-accent btn-sm" data-action="credit-topup" data-testid="credit-topup">${icon('plus')} Top up credit</button>
      ${pending.length ? html`<span class="pill pill-live">${pending.length} waiting for approval</span>` : ''}</div>
    ${c.logs.length ? html`<ul class="ledger" data-testid="credit-logs">${c.logs.map((l) => html`<li><span><strong>${l.type === 'adjustment' && l.amount > 0 ? 'Added by HatidKo' : CREDIT_LABEL[l.type] || l.type}</strong>
        <small class="muted block">${dateTime(l.at)}${l.bookingId ? ` · ${l.bookingId}` : ''}${l.note && l.type !== 'charge' && l.type !== 'topup' ? ` · ${l.note}` : ''}${l.type === 'topup' && l.status === 'Rejected' && l.note ? ` · ${l.note}` : ''}</small></span>
        <span class="ledger-side"><b class="${l.amount < 0 ? 'neg' : 'pos'}">${l.amount < 0 ? '−' : '+'}${peso(Math.abs(l.amount))}</b>${l.type === 'topup' ? html`<span class="pill ${l.status === 'Approved' ? 'pill-ok' : l.status === 'Rejected' ? 'pill-bad' : 'pill-live'}">${l.status === 'Pending verification' ? 'Pending' : l.status}</span>` : ''}</span></li>`)}</ul>`
      : html`<p class="muted">No credit activity yet.</p>`}
  </section>`;
}

export function driverEarningsView(e, payouts, minWithdraw, c = creditState()) {
  const max = Math.max(1, ...e.days.map((d) => d.total));
  return html`${pageHead('Earnings', { sub: `You keep ${100 - c.chargePct}% of each fare; the ${c.chargePct}% service charge comes out of your credit` })}
  ${creditSection(c)}
  <section class="wallet-card earn-card"><small>Withdrawable balance (online payments)</small><strong data-testid="driver-balance">${peso(e.balance)}</strong>
    <button type="button" class="btn btn-accent btn-sm" data-action="withdraw" data-testid="withdraw" ${e.balance < minWithdraw ? raw('disabled') : ''}>Withdraw</button></section>
  <section class="stat-row" aria-label="Summary">
    <div class="stat"><small>Today</small><strong>${peso(e.today)}</strong><span>${plural(e.todayCount, 'job')}</span></div>
    <div class="stat"><small>Last 7 days</small><strong data-testid="week-earnings">${peso(e.week)}</strong><span>${plural(e.weekCount, 'job')}</span></div>
    <div class="stat"><small>Cash collected</small><strong>${peso(e.cash)}</strong><span>from customers</span></div>
  </section>
  <section class="card"><h2 class="card-title">Last 7 days</h2>
    <div class="bars" role="img" aria-label="${`Earnings per day: ${e.days.map((d) => `${d.label} ${peso(d.total)}`).join(', ')}`}">
      ${e.days.map((d) => html`<div class="bar"><span class="bar-val">${d.total ? peso(d.total).replace('.00', '') : ''}</span><span class="bar-fill" style="--h:${Math.round((d.total / max) * 100)}%"></span><small>${d.label}</small></div>`)}
    </div></section>
  <section class="card"><h2 class="card-title">Completed jobs</h2>
    ${e.list.length ? html`<ul class="earn-list" data-testid="earn-list">${e.list.map((b) => html`<li><span class="act-ico s-${b.service}">${icon(SERVICE_ICON[b.service])}</span>
      <span class="grow"><strong>${SERVICE_NAMES[b.service]} · ${b.id}</strong><small>${short(b.pickup)} → ${short(b.dropoff)} · ${PAY[b.payment]}</small></span><b>${peso(b.earning ?? 0)}</b></li>`)}</ul>`
      : html`<p class="muted">No completed jobs yet.</p>`}
  </section>
  ${payouts.length ? html`<section class="card"><h2 class="card-title">Withdrawals</h2><ul class="earn-list">${payouts.map((p) => html`<li><span class="act-ico s-order">${icon('cash')}</span><span class="grow"><strong>${p.ref}</strong><small>${dateTime(p.at)} · ${p.status}</small></span><b>${peso(p.amount)}</b></li>`)}</ul></section>` : ''}`;
}

export function driverTripsView(list, filter) {
  const tabs = [['all', 'All'], ['completed', 'Completed'], ['cancelled', 'Cancelled']];
  const shown = list.filter((b) => filter === 'all' || (filter === 'cancelled' ? ['cancelled', 'no_rider_found'].includes(b.status) : b.status === filter));
  return html`${pageHead('My trips', { sub: 'Jobs you accepted' })}
  <div class="tabs" role="tablist" aria-label="Filter trips">${tabs.map(([k, l]) => html`<a role="tab" class="tab ${filter === k ? 'active' : ''}" aria-selected="${String(filter === k)}" href="#/driver/trips?f=${k}">${l}</a>`)}</div>
  ${shown.length ? html`<ul class="act-list" data-testid="trip-list">${shown.map((b) => html`<li><div class="act-row">
      <span class="act-ico s-${b.service}">${icon(SERVICE_ICON[b.service])}</span>
      <span class="act-main"><strong>${SERVICE_NAMES[b.service]} · ${b.customerName}</strong><span class="act-title">${short(b.pickup)} → ${short(b.dropoff)}</span><small>${dateTime(b.createdAt)} · ${b.id}</small></span>
      <span class="act-side">${statusPill(b)}<b>${peso(b.earning ?? driverEarning(b))}</b>${b.rating ? html`<small class="muted">${'★'.repeat(b.rating)}</small>` : ''}</span></div></li>`)}</ul>`
    : emptyState({ iconName: 'history', title: 'No trips here yet', body: 'Accepted jobs will be listed here.' })}`;
}

/* ---------- Driver smart navigation (full screen) ---------- */

/** Where the driver is heading for this job and status. */
export function navStage(b) {
  const s = b.status;
  if (s === 'in_progress') return { key: 'to_dropoff', label: b.service === 'ride' ? 'To drop-off' : 'To customer', target: 'dropoff' };
  if (['arrived', 'purchasing'].includes(s)) return { key: 'at_pickup', label: b.service === 'pabili' ? 'Shopping' : 'At pickup', target: 'pickup' };
  if (b.service === 'order' || b.service === 'pabili') return { key: 'to_pickup', label: 'To store', target: 'pickup' };
  if (b.service === 'padala') return { key: 'to_pickup', label: 'To sender', target: 'pickup' };
  return { key: 'to_pickup', label: 'To pickup', target: 'pickup' };
}

export function driverNavView(b) {
  if (!b) {
    return html`${pageHead('Navigation')}
    ${emptyState({ iconName: 'route', title: 'No active job', body: 'Accept a request to start navigation.', action: html`<a class="btn btn-primary" href="#/driver">See requests</a>` })}`;
  }
  const stage = navStage(b);
  const cash = cashToCollect(b);
  return html`<div class="nav-screen" data-testid="driver-nav">
    <h1 class="sr-only">Navigation for ${SERVICE_NAMES[b.service]} job ${b.id}</h1>
    <div class="nav-map" data-nav-map></div>

    <header class="nav-top">
      <a class="map-fab nav-exit" href="#/driver/active" aria-label="Exit navigation">${icon('x')}</a>
      <section class="nav-banner" aria-live="polite" data-testid="nav-banner">
        <span class="nav-turn" data-nav-turn>${icon('route')}</span>
        <div class="nav-instr"><strong data-nav-dist>—</strong><span data-nav-text>Getting your location…</span></div>
      </section>
    </header>
    <p class="nav-then" data-nav-then hidden></p>
    <p class="nav-alert" data-nav-alert hidden role="status"></p>

    <div class="nav-fabs">
      <button type="button" class="map-fab" data-act="voice" aria-pressed="false" aria-label="Voice guidance" title="Voice guidance">${icon('volume')}</button>
      <button type="button" class="map-fab" data-act="overview" aria-label="Show the whole route" title="Overview">${icon('route')}</button>
      <button type="button" class="map-fab" data-act="sim" aria-pressed="false" aria-label="Simulate drive (demo)" title="Simulate drive">${icon('flask')}</button>
    </div>
    <button type="button" class="nav-recenter" data-act="recenter" hidden>${icon('locate')} Re-center</button>

    <section class="nav-sheet" data-nav-sheet>
      <button type="button" class="nav-grip" data-act="sheet" aria-expanded="false" aria-label="Show job details"><span></span></button>
      <div class="nav-summary">
        <div class="nav-eta"><strong data-nav-eta>—</strong><small data-nav-left>Calculating route…</small></div>
        <span class="nav-stage s-${b.service}" data-testid="nav-stage">${icon(SERVICE_ICON[b.service])} <span data-nav-stage>${stage.label}</span></span>
      </div>
      <div class="nav-step">${driverStepButton(b)}</div>
      <div class="nav-details" data-nav-details hidden>
        ${routeBlock(b)}
        <ul class="fact-chips">${jobFacts(b).map((f) => html`<li>${f}</li>`)}</ul>
        ${customerCard(b)}
        <div class="payout-card card">
          <div><small>You earn</small><strong>${peso(driverEarning(b))}</strong></div>
          <div class="${cash ? 'collect' : ''}"><small>${cash ? 'Collect in cash' : 'Payment'}</small><strong>${cash ? peso(cash) : 'Paid online'}</strong></div>
        </div>
        ${b.notes ? html`<p class="order-note">${icon('info')} ${b.notes}</p>` : ''}
        ${['accepted', 'arrived', 'preparing', 'ready'].includes(b.status) ? html`<button type="button" class="btn btn-danger-ghost btn-block" data-action="release" data-testid="nav-release">Can’t continue? Release job</button>` : ''}
      </div>
    </section>
  </div>`;
}

export function driverStepButton(b) {
  const step = driverStep(b);
  if (!step) return '';
  return step.waiting
    ? html`<button type="button" class="btn btn-soft btn-block btn-lg" disabled data-testid="nav-step">${icon('clock')} ${step.label}</button>`
    : html`<button type="button" class="btn btn-accent btn-block btn-lg" data-action="step" data-testid="nav-step">${step.label} ${icon('arrow')}</button>`;
}

export function driverAccountView(acc, e, online) {
  return html`${pageHead('Account')}
  <section class="card profile-card"><span class="avatar lg">${acc.firstName[0]}</span><div><strong>${acc.firstName} ${acc.lastName}</strong>
    <small class="muted block">${acc.contact}</small><small class="muted block">Driver since ${acc.since} · ${online ? 'Online' : 'Offline'}</small></div></section>
  <section class="card"><h2 class="card-title">Vehicle</h2>${summaryRows([['Type', titleCase(acc.vehicle)], ['Model', acc.model], ['Color', acc.color], ['Plate no.', acc.plate], ['LGU franchise no.', acc.lgu]])}</section>
  <section class="card"><h2 class="card-title">Documents (demo)</h2>
    <ul class="doc-list">${["Driver's license", 'OR/CR', 'NBI clearance', 'LGU franchise'].map((d) => html`<li>${icon('doc')}<span class="grow">${d}</span><span class="pill pill-ok">Verified</span></li>`)}</ul></section>
  <section class="card"><h2 class="card-title">Performance</h2>${summaryRows([['Completed jobs', String(e.allCount)], ['Average rating', e.rating ? `${e.rating.toFixed(1)} ★ (${plural(e.ratedCount, 'rating')})` : 'No ratings yet'], ['Total earned', peso(e.all)]])}</section>
  <ul class="svc-list">
    <li><a class="svc" href="simulator.html" target="_top"><span class="svc-ico">${icon('monitor')}</span><span><strong>Open simulator</strong><small>Customer, vendor and driver side by side</small></span>${icon('chev')}</a></li>
    <li><a class="svc" href="#/"><span class="svc-ico">${icon('user')}</span><span><strong>Customer app</strong><small>Book as a customer (signs you out of driver mode when you sign in)</small></span>${icon('chev')}</a></li>
    <li><button type="button" class="svc" data-action="sign-out"><span class="svc-ico">${icon('power')}</span><span><strong>Sign out</strong><small>You go offline</small></span>${icon('chev')}</button></li>
  </ul>`;
}
