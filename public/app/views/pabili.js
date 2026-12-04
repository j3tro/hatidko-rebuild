import { html, icon } from '../core/html.js';
import { peso } from '../core/format.js';
import { PABILI, PAYMENT_METHODS, pabiliCharges, surgeLabel } from '../models/pricing.js';
import { pageHead, steps, summaryRows, demoOutcome, field } from './components.js';
import { paymentField, routeSummary, tripMapCard, placeField } from './booking-shared.js';

export const itemRow = (it, i) => html`<li class="list-row" data-row>
  <span class="row-num" aria-hidden="true">${i + 1}</span>
  <label class="sr-only" for="item-${i}">Item ${i + 1}</label>
  <input id="item-${i}" name="item" value="${it.name}" placeholder="e.g. Rice 5kg, Eggs 1 tray" autocomplete="off">
  <label class="sr-only" for="qty-${i}">Quantity for item ${i + 1}</label>
  <input id="qty-${i}" name="qty" class="qty-input" type="number" min="1" max="99" value="${it.qty}" inputmode="numeric">
  <button type="button" class="icon-btn" data-action="remove-item" aria-label="${`Remove item ${i + 1}`}">${icon('trash')}</button>
</li>`;

export function pabiliFormView(d) {
  return html`${pageHead('Pabili', { sub: 'Tell us what to buy. A rider shops and delivers it.', back: '#/' })}
  ${steps(['List', 'Review', 'Track'], 0)}
  <form id="pabili-form" class="stack" novalidate data-testid="pabili-form">
    <section class="card">
      <div class="card-title-row"><h2 class="card-title">Shopping list</h2><span class="muted" id="item-count">${d.items.length}/${PABILI.maxItems} items</span></div>
      <ul class="list-rows" id="items">${d.items.map(itemRow)}</ul>
      <p class="err" id="items-err" hidden></p>
      <button type="button" class="btn btn-soft btn-block" data-action="add-item" data-testid="add-item">${icon('plus')} Add item</button>
      <input type="hidden" name="items">
    </section>
    <section class="card trip-card">
      <h2 class="card-title">Where to buy and deliver</h2>
      ${tripMapCard('Choose where the rider shops and where to deliver.')}
      ${placeField({ id: 'pickup', label: 'Store or market location', value: d.pickup, placeholder: 'Search a store, market or area', hint: 'HatidKo stores and landmarks appear first.', pinLabel: 'Set on map' })}
      ${field({ id: 'store', label: 'Store name (optional)', value: d.store, placeholder: 'e.g. Puregold Cubao, any sari-sari store', hint: 'Leave blank and the rider picks the nearest store.' })}
      ${placeField({ id: 'dropoff', label: 'Deliver to', value: d.dropoff, placeholder: 'House no., street, barangay, city', pinLabel: 'Set on map' })}
    </section>
    <section class="card">
      <h2 class="card-title">Budget and payment</h2>
      ${field({ id: 'budget', label: 'Estimated item budget (₱)', type: 'number', value: d.budget, placeholder: '0.00', hint: `Optional for cash. Required for GCash. Maximum ${peso(PABILI.maxPurchase)}.`, attrs: `min="0" max="${PABILI.maxPurchase}" step="1" inputmode="decimal"` })}
      ${field({ id: 'notes', label: 'Special instructions (optional)', value: d.notes, placeholder: 'Brands, substitutes, or what to do if out of stock', textarea: true })}
      ${paymentField(d.payment)}
    </section>
    <div class="sticky-cta"><button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="pabili-continue">Review request ${icon('arrow')}</button></div>
  </form>`;
}

/** The price card of the review screen; redrawn in place when admins change the fares. */
export function pabiliFareCard(d, route) {
  const c = pabiliCharges(route.km, d.budget);
  return html`<section class="card" data-fare-summary>
      ${summaryRows([
        ['Payment', PAYMENT_METHODS.find((p) => p.code === d.payment)?.name],
        d.notes && ['Instructions', d.notes],
        ['Delivery fee', peso(c.delivery)],
        c.surge && [surgeLabel(), peso(c.surge)],
        ['Pabili service fee', peso(c.service)],
        ['Estimated item budget', c.budget ? peso(c.budget) : 'Pay actual receipt amount'],
      ], 'Estimated total', c.total)}
      <p class="hint">The rider uploads the receipt. You pay the actual item cost plus fees.</p>
    </section>`;
}

export function pabiliReviewView(d, route, signedIn) {
  return html`${pageHead('Review Pabili', { back: '#/pabili' })}
  ${steps(['List', 'Review', 'Track'], 1)}
  <div class="stack" data-testid="pabili-review">
    <section class="card">
      <h2 class="card-title">Items (${d.items.length})</h2>
      <ul class="plain-list">${d.items.map((it) => html`<li><span>${it.name}</span><span class="muted">× ${it.qty}</span></li>`)}</ul>
      ${d.store ? html`<p class="muted">${icon('store')} ${d.store}</p>` : ''}
    </section>
    <section class="card">${routeSummary(d, route.km, route.minutes, route.source)}</section>
    ${pabiliFareCard(d, route)}
    ${demoOutcome()}
    <div class="form-alert" aria-live="assertive"></div>
    <div class="sticky-cta">
      <a class="btn btn-ghost" href="#/pabili">Edit</a>
      <button class="btn btn-primary btn-lg grow" type="button" data-action="confirm" data-testid="pabili-confirm">${signedIn ? 'Send Pabili request' : 'Sign in to confirm'}</button>
    </div>
  </div>`;
}
