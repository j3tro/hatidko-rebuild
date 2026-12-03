import { html, icon, raw } from '../core/html.js';
import { peso, dateTime, titleCase } from '../core/format.js';
import { FLOWS, SERVICE_NAMES, statusLabel, isActive, canCancel } from '../models/bookings.js';
import { pageHead, emptyState, summaryRows } from './components.js';

const SERVICE_ICON = { ride: 'ride', padala: 'box', pabili: 'bag', order: 'store' };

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
    <a role="tab" class="tab ${filter === k ? 'active' : ''}" aria-selected="${filter === k}" href="#/history?f=${k}">${l}</a>`)}</div>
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

export function bookingDetailView(b) {
  if (!b) return emptyState({ iconName: 'alert', title: 'Booking not found', body: 'This booking may have been cleared when the demo was reset.', action: html`<a class="btn btn-primary" href="#/history">Go to My Activity</a>` });
  const live = isActive(b);
  const showRider = ['accepted', 'arrived', 'in_progress', 'purchasing'].includes(b.status) && b.service !== 'order';
  const rows = [];
  if (b.service === 'order') {
    b.lines.forEach((l) => rows.push([`${l.name} × ${l.qty}`, peso(l.total)]));
    rows.push(['Delivery fees', peso(b.delivery)], ['Service fee', peso(b.service_fee)]);
  } else {
    rows.push(['From', b.pickup], ['To', b.dropoff]);
    if (b.vehicle) rows.push(['Vehicle', titleCase(b.vehicle)]);
    if (b.items) rows.push(['Items', b.items.join(', ')]);
    if (b.parcel) rows.push(['Parcel', `${b.parcel.description} · ${titleCase(b.parcel.size)} · ${b.parcel.weight} kg`]);
    if (b.recipient) rows.push(['Recipient', b.recipient.name]);
    rows.push(['Distance', `${b.km} km`]);
  }
  rows.push(['Payment', titleCase(b.payment)]);
  return html`${pageHead(`${SERVICE_NAMES[b.service]} ${b.service === 'order' ? 'order' : 'booking'}`, { sub: b.id, back: '#/history' })}
  <div class="stack" data-testid="booking-detail">
    <section class="track-hero ${live ? 'is-live' : ''} st-${b.status}">
      <div class="track-map" aria-hidden="true">
        <svg viewBox="0 0 320 120" preserveAspectRatio="none"><path d="M20 95 C 90 20, 160 120, 300 30" class="route-path"/><circle cx="20" cy="95" r="7" class="pa"/><circle cx="300" cy="30" r="7" class="pb"/></svg>
        <span class="mover" style="--p:${Math.max(0, FLOWS[b.service].indexOf(b.status)) / (FLOWS[b.service].length - 1)}">${icon(SERVICE_ICON[b.service])}</span>
      </div>
      <div class="track-status" aria-live="polite">${statusPill(b)}<p>${live ? (b.service === 'order' ? 'Simulated tracking: status updates every few seconds.' : 'Simulated live tracking. Updates every few seconds.') : b.status === 'completed' ? 'Thanks for using HatidKo!' : ''}</p></div>
    </section>
    ${b.status === 'no_rider_found' ? html`<div class="alert alert-error" role="alert"><div><strong>No rider found</strong><br>No rider accepted within 90 seconds. Please try booking again.</div></div>` : ''}
    ${showRider ? html`<section class="card rider-card" data-testid="rider-card">
      <div class="rider-top"><span class="avatar">${b.rider.name[0]}</span><div><strong>${b.rider.name}</strong><small>${b.rider.model} · ${b.rider.color} · ${b.rider.plate}</small><small>LGU No. ${b.rider.lgu}</small></div>
      <div class="rider-actions"><button class="icon-btn" type="button" data-action="call" aria-label="Call rider">${icon('phone')}</button><button class="icon-btn" type="button" data-action="chat" aria-label="Message rider">${icon('chat')}</button></div></div>
    </section>` : ''}
    <section class="card"><h2 class="card-title">Status</h2>${timeline(b)}</section>
    <section class="card"><h2 class="card-title">Details</h2>${summaryRows(rows, 'Total', b.total)}</section>
    ${b.status === 'completed' && b.service !== 'order' ? html`<section class="card" data-testid="rate-card"><h2 class="card-title">${b.rating ? 'Your rating' : 'Rate your rider'}</h2>
      <div class="stars" role="radiogroup" aria-label="Rate rider">${[1, 2, 3, 4, 5].map((n) => html`<button type="button" role="radio" aria-checked="${b.rating === n}" class="star ${b.rating >= n ? 'on' : ''}" data-action="rate" data-stars="${n}" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`)}</div></section>` : ''}
    <div class="actions-row">
      ${live ? html`<button class="btn btn-soft" type="button" data-action="advance" data-testid="advance">${icon('flask')} Next status (demo)</button>` : ''}
      ${b.status === 'no_rider_found' ? html`<button class="btn btn-primary" type="button" data-action="retry" data-testid="retry">Retry booking</button>` : ''}
      ${canCancel(b) ? html`<button class="btn btn-danger-ghost" type="button" data-action="cancel" data-testid="cancel-booking">Cancel</button>` : ''}
    </div>
  </div>`;
}
