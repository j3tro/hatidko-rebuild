// Shared bits for the Ride / Pabili / Padala booking views.
import { html, icon, raw } from '../core/html.js';
import { PAYMENT_METHODS } from '../models/pricing.js';

// Tanauan, Leyte landmarks (map_places). The first five are the quick-place chips.
export const SAMPLE_PLACES = [
  'Tanauan Public Plaza', 'Tanauan New Public Market', 'J & F Mall (Puregold Tanauan)', 'Tanauan Municipal Hall',
  'St. Vincent Ferrer Parish Church', 'Tanauan National High School', 'Mercury Drug Tanauan', 'Remlit Hotel',
  'Barangay Pago Health Center', 'Tanauan School of Arts and Trade (Cabuynan)', 'Yolanda Memorial Park', 'Tanauan Police Station',
];

export const placesDatalist = () => html`<datalist id="places">${SAMPLE_PLACES.map((p) => html`<option value="${p}"></option>`)}</datalist>`;

/** Live map of the trip (filled by controllers/trip-map.js). */
export const tripMapCard = (hint = 'Set your pickup and destination to see the route.') => html`<div class="trip-map-card">
  <div class="trip-map" data-trip-map data-testid="trip-map"></div>
  <p class="trip-meta" data-trip-meta aria-live="polite">${icon('route')} ${hint}</p>
</div>`;

/** An address input with a "set on map" pin button (suggestions are wired by the controller). */
export const placeField = ({ id, label, value = '', placeholder = '', required = true, hint = '', pinLabel = 'Set on map' }) => html`<div class="field">
  <label for="${id}">${label}${required ? html`<span class="req" aria-hidden="true"> *</span>` : ''}</label>
  <div class="place-input">
    <input id="${id}" name="${id}" value="${value}" placeholder="${placeholder}" autocomplete="off" ${required ? raw('required') : ''} aria-describedby="${`${id}-err${hint ? ` ${id}-hint` : ''}`}">
    <button type="button" class="field-pin" data-action="pin" data-target="${id}" aria-label="${`${pinLabel}: ${label}`}" title="${pinLabel}">${icon('pin')}</button>
  </div>
  ${hint ? html`<p class="hint" id="${`${id}-hint`}">${hint}</p>` : ''}
  <p class="err" id="${`${id}-err`}" hidden></p>
</div>`;

export function routeFields(d, { fromLabel = 'Pickup location', toLabel = 'Destination', fromPh = 'Where should we pick you up?', toPh = 'Where are you going?', errors = {}, mapHint } = {}) {
  return html`${tripMapCard(mapHint)}
  <div class="route-box ${errors.pickup || errors.dropoff ? 'has-error' : ''}">
    <div class="route-line" aria-hidden="true"><span class="pin a"></span><span class="bar"></span><span class="pin b"></span></div>
    <div class="route-inputs">
      ${placeField({ id: 'pickup', label: fromLabel, value: d.pickup || '', placeholder: fromPh, pinLabel: 'Set on map' })}
      ${placeField({ id: 'dropoff', label: toLabel, value: d.dropoff || '', placeholder: toPh, pinLabel: 'Set on map' })}
    </div>
    <button type="button" class="icon-btn swap" data-action="swap" aria-label="Swap pickup and destination">${icon('swap')}</button>
  </div>
  <div class="chips-row" role="group" aria-label="Quick places">
    ${SAMPLE_PLACES.slice(0, 5).map((p) => html`<button type="button" class="chip" data-action="quick-place" data-place="${p}">${icon('pin')}${p.split(' (')[0].replace('Tanauan ', '')}</button>`)}
  </div>`;
}

export function paymentField(selected = 'cash') {
  return html`<fieldset class="field">
    <legend>Payment method</legend>
    <div class="seg">${PAYMENT_METHODS.map((m) => html`
      <label class="seg-opt"><input type="radio" name="payment" value="${m.code}" ${m.code === selected ? raw('checked') : ''}><span>${m.name}</span></label>`)}
    </div>
  </fieldset>`;
}

export const ROUTE_SOURCE = { osrm: 'by road', estimate: 'estimated, road routing unavailable', simulated: 'simulated route' };

export const routeSummary = (d, km, minutes, source = 'simulated') => html`<div class="route-summary">
  <div class="trip-map trip-map-static" data-trip-map data-testid="review-map"></div>
  <div><span class="pin a" aria-hidden="true"></span><div><small>From</small><strong>${d.pickup}</strong></div></div>
  <div><span class="pin b" aria-hidden="true"></span><div><small>To</small><strong>${d.dropoff}</strong></div></div>
  <p class="route-meta">${icon('route')} ${km} km · about ${minutes} min (${ROUTE_SOURCE[source] || source})</p>
</div>`;
