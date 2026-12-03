// Shared bits for the Ride / Pabili / Padala booking views.
import { html, icon, raw } from '../core/html.js';
import { PAYMENT_METHODS } from '../models/pricing.js';

export const SAMPLE_PLACES = [
  'SM North EDSA, Quezon City', 'Trinoma Mall, Quezon City', 'UP Diliman, Quezon City', 'Ayala Triangle, Makati City',
  'Greenhills Shopping Center, San Juan', 'Robinsons Galleria, Ortigas, Pasig', 'Bonifacio High Street, Taguig City',
  'Divisoria Market, Manila', 'Rizal Park, Manila', 'SM Mall of Asia, Pasay City', 'Kapitolyo, Pasig City', 'Cubao Expo, Quezon City',
];

export const placesDatalist = () => html`<datalist id="places">${SAMPLE_PLACES.map((p) => html`<option value="${p}"></option>`)}</datalist>`;

export function routeFields(d, { fromLabel = 'Pickup location', toLabel = 'Destination', fromPh = 'Where should we pick you up?', toPh = 'Where are you going?', errors = {} } = {}) {
  return html`<div class="route-box ${errors.pickup || errors.dropoff ? 'has-error' : ''}">
    <div class="route-line" aria-hidden="true"><span class="pin a"></span><span class="bar"></span><span class="pin b"></span></div>
    <div class="route-inputs">
      <div class="field">
        <label for="pickup">${fromLabel}<span class="req" aria-hidden="true"> *</span></label>
        <input id="pickup" name="pickup" list="places" value="${d.pickup || ''}" placeholder="${fromPh}" autocomplete="off" required aria-describedby="pickup-err">
        <p class="err" id="pickup-err" hidden></p>
      </div>
      <div class="field">
        <label for="dropoff">${toLabel}<span class="req" aria-hidden="true"> *</span></label>
        <input id="dropoff" name="dropoff" list="places" value="${d.dropoff || ''}" placeholder="${toPh}" autocomplete="off" required aria-describedby="dropoff-err">
        <p class="err" id="dropoff-err" hidden></p>
      </div>
    </div>
    <button type="button" class="icon-btn swap" data-action="swap" aria-label="Swap pickup and destination">${icon('swap')}</button>
  </div>
  <div class="chips-row" role="group" aria-label="Quick places">
    ${SAMPLE_PLACES.slice(0, 5).map((p) => html`<button type="button" class="chip" data-action="quick-place" data-place="${p}">${icon('pin')}${p.split(',')[0]}</button>`)}
  </div>
  ${placesDatalist()}`;
}

export function paymentField(selected = 'cash') {
  return html`<fieldset class="field">
    <legend>Payment method</legend>
    <div class="seg">${PAYMENT_METHODS.map((m) => html`
      <label class="seg-opt"><input type="radio" name="payment" value="${m.code}" ${m.code === selected ? raw('checked') : ''}><span>${m.name}</span></label>`)}
    </div>
  </fieldset>`;
}

export const routeSummary = (d, km, minutes) => html`<div class="route-summary">
  <div><span class="pin a" aria-hidden="true"></span><div><small>From</small><strong>${d.pickup}</strong></div></div>
  <div><span class="pin b" aria-hidden="true"></span><div><small>To</small><strong>${d.dropoff}</strong></div></div>
  <p class="route-meta">${icon('route')} ${km} km · about ${minutes} min (simulated route)</p>
</div>`;
