import { html, icon, raw } from '../core/html.js';
import { peso, dateTime, titleCase } from '../core/format.js';
import { FLOWS, SERVICE_NAMES, statusLabel, isActive, canCancel } from '../models/bookings.js';
import { pageHead, emptyState, summaryRows } from './components.js';

export const SERVICE_ICON = { ride: 'ride', padala: 'box', pabili: 'bag', order: 'store' };

export const statusPill = (b) => html`<span class="pill pill-${b.status === 'completed' ? 'ok' : ['cancelled', 'no_rider_found'].includes(b.status) ? 'bad' : 'live'}" data-testid="status-pill">${statusLabel(b)}</span>`;

export function bookingRow(b) {
  const title = b.service === 'order' ? `${b.vendorNames.join(', ')}` : `${b.pickup.split(',')[0]} → ${b.dropoff.split(',')[0]}`;
  return html`<li><a class="act-row" href="#/booking/${b.id}" data-testid="history-row">
    <span class="act-ico s-${b.service}">${icon(SERVICE_ICON[b.service])}</span>
    <span class="act-main"><strong>${SERVICE_NAMES[b.service]}</strong><span class="act-title">${title}</span><small>${dateTime(b.createdAt)} · ${b.id}</small></span>
    <span class="act-side">${statusPill(b)}<b>${peso(b.total)}</b></span>
  </a></li>`;
}

export function historyView(bookings, filter) {
  const tabs = [['all', 'All'], ['active', 'Active'], ['ride', 'Ride'], ['pabili', 'Pabili'], ['padala', 'Padala'], ['order', 'Orders']];
  const list = bookings.filter((b) => filter === 'all' || (filter === 'active' ? isActive(b) : b.service === filter));
  return html`${pageHead('My Activity', { sub: 'Bookings and orders', back: '#/' })}
  <div class="tabs scroll-x" role="tablist" aria-label="Filter activity">${tabs.map(([k, l]) => html`
    <a role="tab" class="tab ${filter === k ? 'active' : ''}" aria-selected="${String(filter === k)}" href="#/history?f=${k}">${l}</a>`)}</div>
  ${list.length
    ? html`<ul class="act-list" data-testid="history-list">${list.map(bookingRow)}</ul>`
    : emptyState({ iconName: 'history', title: 'Nothing here yet', body: filter === 'active' ? 'You have no active bookings right now.' : 'Your bookings and orders will appear here.', action: html`<a class="btn btn-primary" href="#/">Book a service</a>` })}`;
}

function timeline(b) {
  const flow = FLOWS[b.service];
  const failed = ['cancelled', 'no_rider_found'].includes(b.status);
  const idx = failed ? -1 : flow.indexOf(b.status);
  return html`<ol class="timeline" aria-label="Status timeline">${flow.map((s, i) => {
    const at = b.timeline.find((t) => t.status === s)?.at;
    const label = statusLabel({ ...b, status: s });
    return html`<li class="${i < idx || (i === idx && s === 'completed') ? 'done' : i === idx ? 'now' : ''}" ${i === idx ? raw('aria-current="step"') : ''}>
      <span class="t-dot">${i < idx || (i === idx && s === 'completed') ? icon('check') : ''}</span><span class="t-txt">${label}${at ? html`<small>${dateTime(at)}</small>` : ''}</span></li>`;
  })}</ol>`;
}

function trackNote(b, waiting) {
  if (b.status === 'completed') return 'Thanks for using HatidKo!';
  if (!waiting) return '';
  if (waiting.kind === 'vendor') return waiting.real ? 'The store is online and has your order. Updates appear here live.' : 'Simulated store: it confirms and prepares automatically.';
  if (waiting.kind === 'dispatch') return waiting.real ? 'Sent to online riders near you. Waiting for one to accept.' : 'Simulated dispatch: a demo rider accepts shortly.';
  return waiting.real ? `${waiting.name} is handling your booking. Updates appear here live.` : 'Simulated rider. Status updates every few seconds.';
}

/** The rider's real average from customer reviews. */
export const riderRating = (d) => (d.bot ? '' : d.ratingCount
  ? html`<small class="rider-rating" data-testid="rider-rating">★ ${Number(d.rating).toFixed(1)} · ${d.ratingCount} rating${d.ratingCount === 1 ? '' : 's'}</small>`
  : html`<small class="rider-rating" data-testid="rider-rating">New rider · no ratings yet</small>`);

/** Star picker: buttons in a radiogroup; the chosen value lives on the group. */
const starPicker = (group, value, label) => html`<div class="stars" role="radiogroup" aria-label="${label}" data-group="${group}" data-value="${value || ''}">
  ${[1, 2, 3, 4, 5].map((n) => html`<button type="button" role="radio" aria-checked="${String(value === n)}" class="star ${value >= n ? 'on' : ''}" data-action="star" data-stars="${n}" aria-label="${`${n} star${n > 1 ? 's' : ''}`}">★</button>`)}
</div>`;

/** After completion: rate the rider and (orders) each product, with optional comments. */
function reviewCardView(b) {
  const rv = b.reviews || {};
  const driverStars = rv.driver?.stars || b.rating || 0;
  const lines = b.service === 'order' ? (b.lines || []) : [];
  const done = (!b.driver || driverStars) && lines.every((l) => rv.products?.[l.id]);
  return html`<section class="card review-card" data-testid="review-card">
    <h2 class="card-title">${done ? 'Your review' : 'How did it go?'}</h2>
    <p class="hint">${done ? 'Thanks! You can change your stars or comments any time.' : 'Your stars help other customers and show riders and stores how they are doing.'}</p>
    ${b.driver ? html`<div class="review-block" data-testid="review-rider">
      <strong>Rider · ${b.driver.name}</strong>
      ${starPicker('driver', driverStars, `Rate ${b.driver.name}`)}
      ${b.driver.bot ? '' : html`<label class="sr-only" for="rv-driver">Comment about the rider</label><textarea id="rv-driver" rows="2" maxlength="300" placeholder="Optional: what was good or could be better?" data-comment="driver">${rv.driver?.comment || ''}</textarea>`}
    </div>` : ''}
    ${lines.map((l) => html`<div class="review-block" data-testid="review-product">
      <strong>${l.name}</strong>
      ${starPicker(`p:${l.id}`, rv.products?.[l.id]?.stars || 0, `Rate ${l.name}`)}
      <label class="sr-only" for="${`rv-${l.id}`}">Comment about ${l.name}</label><textarea id="${`rv-${l.id}`}" rows="2" maxlength="300" placeholder="Optional: how was it?" data-comment="${`p:${l.id}`}">${rv.products?.[l.id]?.comment || ''}</textarea>
    </div>`)}
    <button type="button" class="btn btn-primary btn-block" data-action="save-review" data-testid="save-review">${done ? 'Update review' : 'Send review'}</button>
  </section>`;
}

function driverCardView(b) {
  const d = b.driver;
  return html`<section class="card rider-card" data-testid="rider-card">
    <div class="rider-top"><span class="avatar">${d.name[0]}</span><div><strong data-testid="rider-name">${d.name}</strong>${riderRating(d)}<small>${d.model} · ${d.color} · ${d.plate}</small><small>LGU No. ${d.lgu}${d.bot ? ' · Simulated rider' : ' · HatidKo driver'}</small></div>
    <div class="rider-actions"><button class="icon-btn" type="button" data-action="call" data-to="driver" aria-label="Call rider" data-testid="call-rider">${icon('phone')}</button><button class="icon-btn" type="button" data-action="chat" data-chat-for="${b.id}" aria-label="Message rider" data-testid="chat-rider">${icon('chat')}</button></div></div>
  </section>`;
}

/** Marketplace orders: message or call the store while the order is open. */
function storeContactView(b) {
  return html`<section class="card rider-card store-contact" data-testid="store-contact">
    <div class="rider-top"><span class="avatar store">${icon('store')}</span><div><strong>${b.vendorNames.join(', ')}</strong><small>Store · questions about your order</small></div>
    <div class="rider-actions"><button class="icon-btn" type="button" data-action="call" data-to="vendor" aria-label="Call store">${icon('phone')}</button><button class="icon-btn" type="button" data-action="chat" data-chat-for="${b.id}" aria-label="Message store">${icon('chat')}</button></div></div>
  </section>`;
}

export function bookingDetailView(b, { canSkip = false, waiting = null } = {}) {
  if (!b) return emptyState({ iconName: 'alert', title: 'Booking not found', body: 'This booking may have been cleared when the demo was reset.', action: html`<a class="btn btn-primary" href="#/history">Go to My Activity</a>` });
  const live = isActive(b);
  const showRider = b.driver && live && !['pending', 'dispatching'].includes(b.status);
  const rows = [];
  if (b.service === 'order') {
    rows.push(['Store', b.vendorNames.join(', ')]);
    b.lines.forEach((l) => rows.push([`${l.name} × ${l.qty}`, peso(l.total)]));
    rows.push([`Delivery fee${b.km ? ` (${b.km} km)` : ''}`, peso((b.delivery || 0) + (b.surge || 0))]);
    if (b.service_fee) rows.push(['Service fee', peso(b.service_fee)]);
    rows.push(['Deliver to', b.dropoff]);
    if (b.prepMinutes) rows.push(['Preparation time', `${b.prepMinutes} min`]);
  } else {
    rows.push(['From', b.pickup], ['To', b.dropoff]);
    if (b.vehicle) rows.push(['Vehicle', titleCase(b.vehicle)]);
    if (b.items) rows.push(['Items', b.items.join(', ')]);
    if (b.receipt) rows.push(['Receipt total (from rider)', peso(b.receipt)]);
    if (b.parcel) rows.push(['Parcel', `${b.parcel.description} · ${titleCase(b.parcel.size)} · ${b.parcel.weight} kg`]);
    if (b.recipient) rows.push(['Recipient', b.recipient.name]);
    if (b.proof) rows.push(['Proof of delivery', b.proof]);
    rows.push(['Distance', `${b.km} km`]);
  }
  rows.push(['Payment', titleCase(b.payment)]);
  const storeRejected = b.status === 'cancelled' && b.cancelledBy === 'store';
  return html`${pageHead(`${SERVICE_NAMES[b.service]} ${b.service === 'order' ? 'order' : 'booking'}`, { sub: b.id, back: '#/history' })}
  <div class="stack" data-testid="booking-detail">
    <section class="track-hero has-live-map ${live ? 'is-live' : ''} st-${b.status}">
      <div class="track-map-slot" data-map-slot data-testid="track-map"></div>
      <div class="track-status" aria-live="polite">${statusPill(b)}<p data-testid="track-note">${trackNote(b, waiting)}</p></div>
    </section>
    ${b.status === 'no_rider_found' ? html`<div class="alert alert-error" role="alert"><div><strong>No rider found</strong><br>No rider accepted within the time limit. Please try booking again.</div></div>` : ''}
    ${storeRejected ? html`<div class="alert alert-error" role="alert" data-testid="store-rejected"><div><strong>The store could not take your order</strong><br>Reason: ${b.cancelReason || 'Not given'}. You were not charged.</div></div>` : ''}
    ${showRider ? driverCardView(b) : ''}
    ${b.service === 'order' && live && !showRider ? storeContactView(b) : ''}
    <section class="card"><h2 class="card-title">Status</h2>${timeline(b)}</section>
    <section class="card"><h2 class="card-title">Details</h2>${summaryRows(rows, 'Total', b.total)}</section>
    ${b.status === 'completed' && (b.driver || (b.service === 'order' && (b.lines || []).length)) ? reviewCardView(b) : ''}
    <div class="actions-row">
      ${canSkip ? html`<button class="btn btn-soft" type="button" data-action="advance" data-testid="advance">${icon('flask')} Skip ahead (simulator)</button>` : ''}
      ${b.status === 'no_rider_found' ? html`<button class="btn btn-primary" type="button" data-action="retry" data-testid="retry">Retry booking</button>` : ''}
      ${canCancel(b) ? html`<button class="btn btn-danger-ghost" type="button" data-action="cancel" data-testid="cancel-booking">Cancel</button>` : ''}
      ${storeRejected ? html`<a class="btn btn-primary" href="#/market/store/${b.storeId}">Back to the store</a>` : ''}
    </div>
  </div>`;
}
