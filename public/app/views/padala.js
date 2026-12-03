import { html, icon, raw } from '../core/html.js';
import { peso } from '../core/format.js';
import { VEHICLES, PARCEL_SIZES, PAYMENT_METHODS, padalaCharges } from '../models/pricing.js';
import { pageHead, steps, summaryRows, demoOutcome, field } from './components.js';
import { routeFields, paymentField, routeSummary } from './booking-shared.js';

// Legacy Padala offers only admin-enabled vehicles among ebike / motorcycle / car.
export const PADALA_VEHICLES = VEHICLES.filter((v) => ['ebike', 'motorcycle', 'car'].includes(v.code));

export function padalaFormView(d) {
  return html`${pageHead('Padala', { sub: 'Send parcels across town, same day', back: '#/' })}
  ${steps(['Details', 'Review', 'Track'], 0)}
  <form id="padala-form" class="stack" novalidate data-testid="padala-form">
    <section class="card trip-card">
      <h2 class="card-title">Pickup and drop-off</h2>
      ${routeFields(d, { fromLabel: 'Pickup address', toLabel: 'Delivery address', fromPh: 'Where should the rider pick up?', toPh: 'Where should we deliver?', mapHint: 'Set the sender and receiver locations to see the route.' })}
    </section>
    <section class="card">
      <h2 class="card-title">Sender</h2>
      <div class="grid-2">
        ${field({ id: 'senderName', label: 'Sender name', value: d.senderName, required: true, attrs: 'autocomplete="name"' })}
        ${field({ id: 'senderPhone', label: 'Sender mobile', type: 'tel', value: d.senderPhone, placeholder: '09XXXXXXXXX', required: true, attrs: 'autocomplete="tel" inputmode="tel"' })}
      </div>
    </section>
    <section class="card">
      <h2 class="card-title">Recipient</h2>
      <div class="grid-2">
        ${field({ id: 'recipientName', label: 'Recipient name', value: d.recipientName, required: true })}
        ${field({ id: 'recipientPhone', label: 'Recipient mobile', type: 'tel', value: d.recipientPhone, placeholder: '09XXXXXXXXX', required: true, attrs: 'inputmode="tel"' })}
      </div>
      ${field({ id: 'recipientNotes', label: 'Notes for the rider (optional)', value: d.recipientNotes, placeholder: 'e.g. Leave with the guard, call on arrival', textarea: true })}
    </section>
    <section class="card">
      <h2 class="card-title">Parcel</h2>
      ${field({ id: 'description', label: 'What are you sending?', value: d.description, placeholder: 'e.g. Documents, clothes, a cake box', required: true })}
      <fieldset class="field">
        <legend>Package size</legend>
        <div class="size-grid">${PARCEL_SIZES.map((s) => html`
          <label class="size-opt ${d.size === s.code ? 'selected' : ''}"><input type="radio" name="size" value="${s.code}" ${d.size === s.code ? raw('checked') : ''}>
            <strong>${s.name}</strong><small>${s.hint}</small>${s.fee ? html`<em>+${peso(s.fee)}</em>` : html`<em>Included</em>`}</label>`)}
        </div>
      </fieldset>
      <div class="grid-2">
        ${field({ id: 'weight', label: 'Weight (kg)', type: 'number', value: d.weight, placeholder: '1', required: true, hint: 'First 3 kg included, then ₱8/kg.', attrs: 'min="0.1" max="20" step="0.1" inputmode="decimal"' })}
        <div class="field">
          <label for="photo">Parcel photo (optional)</label>
          <input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="photo-hint photo-err">
          <p class="hint" id="photo-hint">JPG, PNG or WebP, 5 MB max. Used only on this page.</p>
          <p class="err" id="photo-err" hidden></p>
        </div>
      </div>
      <label class="check"><input type="checkbox" name="fragile" ${d.fragile ? raw('checked') : ''}> Fragile, handle with care (+₱20)</label>
    </section>
    <section class="card">
      <h2 class="card-title">Rider vehicle</h2>
      <div class="vehicle-list" role="radiogroup" aria-label="Vehicle">
        ${PADALA_VEHICLES.map((v) => html`<label class="vehicle ${d.vehicle === v.code ? 'selected' : ''}">
          <input type="radio" name="vehicle" value="${v.code}" ${d.vehicle === v.code ? raw('checked') : ''}>
          <span class="v-ico">${icon(v.code === 'car' ? 'car' : 'ride')}</span>
          <span class="v-text"><strong>${v.name}</strong><small>${v.code === 'car' ? 'Bulky or many parcels' : v.code === 'ebike' ? 'Light, short-distance parcels' : 'Most parcels, fastest'}</small></span>
        </label>`)}
      </div>
      ${paymentField(d.payment)}
    </section>
    <div class="sticky-cta"><button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="padala-continue">Review Padala ${icon('arrow')}</button></div>
  </form>`;
}

export function padalaReviewView(d, route, signedIn) {
  const c = padalaCharges(d.vehicle, route.km, d.size, d.weight, d.fragile);
  const size = PARCEL_SIZES.find((s) => s.code === d.size);
  return html`${pageHead('Review Padala', { back: '#/padala' })}
  ${steps(['Details', 'Review', 'Track'], 1)}
  <div class="stack" data-testid="padala-review">
    <section class="card">${routeSummary(d, route.km, route.minutes, route.source)}</section>
    <section class="card">
      ${summaryRows([
        ['Sender', `${d.senderName} · ${d.senderPhone}`],
        ['Recipient', `${d.recipientName} · ${d.recipientPhone}`],
        ['Parcel', `${d.description} · ${size.name} · ${d.weight} kg${d.fragile ? ' · Fragile' : ''}`],
        d.photoName && ['Photo', d.photoName],
        ['Vehicle', VEHICLES.find((v) => v.code === d.vehicle)?.name],
        ['Payment', PAYMENT_METHODS.find((p) => p.code === d.payment)?.name],
        ['Delivery fare', peso(c.base)],
        c.sizeFee && ['Size surcharge', peso(c.sizeFee)],
        c.weightFee && ['Extra weight', peso(c.weightFee)],
        c.fragileFee && ['Fragile handling', peso(c.fragileFee)],
      ], 'Total charges', c.total)}
    </section>
    ${demoOutcome()}
    <div class="form-alert" aria-live="assertive"></div>
    <div class="sticky-cta">
      <a class="btn btn-ghost" href="#/padala">Edit</a>
      <button class="btn btn-primary btn-lg grow" type="button" data-action="confirm" data-testid="padala-confirm">${signedIn ? 'Book Padala' : 'Sign in to confirm'}</button>
    </div>
  </div>`;
}
