import { html, icon, raw } from '../core/html.js';
import { peso } from '../core/format.js';
import { VEHICLES, PARCEL_SIZES, PADALA, PAYMENT_METHODS, padalaCharges, padalaVehicles, surgeOn, surgeLabel } from '../models/pricing.js';
import { pageHead, steps, summaryRows, demoOutcome, field } from './components.js';
import { routeFields, paymentField, routeSummary } from './booking-shared.js';

// Padala vehicles: the ones admins turned on for Padala (legacy: e-bike, motorcycle or car).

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
      ${field({ id: 'weight', label: 'Weight (kg)', type: 'number', value: d.weight, placeholder: '1', required: true, hint: `First ${PADALA.freeKg} kg included, then ${peso(PADALA.perKg)}/kg. Up to ${PADALA.maxKg} kg.`, attrs: `min="0.1" max="${PADALA.maxKg}" step="0.1" inputmode="decimal"` })}
      <div class="field" role="group" aria-labelledby="photo-label">
        <span class="label" id="photo-label">Parcel photo (optional)</span>
        <div data-photo-box>${parcelPhotoBox(d)}</div>
        <input type="file" id="photo-file" accept="image/jpeg,image/png,image/webp" hidden data-testid="padala-photo-file">
        <input type="file" id="photo-camera" accept="image/*" capture="environment" hidden data-testid="padala-photo-camera">
        <p class="err" id="photo-err" hidden></p>
      </div>
      <label class="check"><input type="checkbox" name="fragile" ${d.fragile ? raw('checked') : ''}> Fragile, handle with care (+${peso(PADALA.fragileFee)})</label>
    </section>
    <section class="card">
      <h2 class="card-title">Rider vehicle</h2>
      <div class="vehicle-list" role="radiogroup" aria-label="Vehicle">
        ${padalaVehicles().map((v, i, list) => {
          const on = d.vehicle === v.code || (i === 0 && !list.some((x) => x.code === d.vehicle));
          return html`<label class="vehicle ${on ? 'selected' : ''}">
          <input type="radio" name="vehicle" value="${v.code}" ${on ? raw('checked') : ''}>
          <span class="v-ico">${icon(v.code === 'car' ? 'car' : 'ride')}</span>
          <span class="v-text"><strong>${v.name}</strong><small>${v.code === 'car' ? 'Bulky or many parcels' : v.code === 'ebike' ? 'Light, short-distance parcels' : 'Most parcels, fastest'}</small></span>
        </label>`;
        })}
      </div>
      ${surgeOn() ? html`<p class="surge-note" data-testid="surge-note">${icon('alert')} ${surgeLabel()} applies to the delivery fare.</p>` : ''}
      ${paymentField(d.payment)}
    </section>
    <div class="sticky-cta"><button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="padala-continue">Review Padala ${icon('arrow')}</button></div>
  </form>`;
}

/** The price card of the review screen; redrawn in place when admins change the fares. */
export function padalaFareCard(d, route) {
  const c = padalaCharges(d.vehicle, route.km, d.size, d.weight, d.fragile);
  const size = PARCEL_SIZES.find((s) => s.code === d.size);
  return html`<section class="card" data-fare-summary>
      ${summaryRows([
        ['Sender', `${d.senderName} · ${d.senderPhone}`],
        ['Recipient', `${d.recipientName} · ${d.recipientPhone}`],
        ['Parcel', `${d.description} · ${size.name} · ${d.weight} kg${d.fragile ? ' · Fragile' : ''}`],
        d.photoName && ['Photo', d.photoName],
        ['Vehicle', VEHICLES.find((v) => v.code === d.vehicle)?.name],
        ['Payment', PAYMENT_METHODS.find((p) => p.code === d.payment)?.name],
        ['Delivery fare', peso(c.base)],
        c.surge && [surgeLabel(), peso(c.surge)],
        c.sizeFee && ['Size surcharge', peso(c.sizeFee)],
        c.weightFee && ['Extra weight', peso(c.weightFee)],
        c.fragileFee && ['Fragile handling', peso(c.fragileFee)],
      ], 'Total charges', c.total)}
    </section>`;
}

/** Preview plus "Choose file" / "Use camera" (rear camera on phones). */
export function parcelPhotoBox(d, { busy = false } = {}) {
  return html`<div class="img-drop">
    <div class="img-preview ${d.photoUrl ? '' : 'is-empty'}" data-testid="padala-photo-preview">
      ${d.photoUrl ? html`<img class="preview-img" src="${d.photoUrl}" alt="Parcel photo">` : html`${icon('image')}<small>${busy ? 'Loading…' : 'No photo'}</small>`}
    </div>
    <div class="img-copy">
      <small class="hint" id="photo-hint">A photo helps the rider find the right parcel. JPG, PNG or WebP, 5 MB max.</small>
      <div class="img-btns">
        <button type="button" class="btn btn-soft btn-sm" data-action="photo-file" data-testid="padala-photo-pick" aria-describedby="photo-hint">${icon('upload')} Choose file</button>
        <button type="button" class="btn btn-soft btn-sm" data-action="photo-camera" data-testid="padala-photo-take" aria-describedby="photo-hint">${icon('camera')} Use camera</button>
        ${d.photoUrl ? html`<button type="button" class="link-btn" data-action="photo-remove" data-testid="padala-photo-remove">Remove</button>` : ''}
      </div>
    </div>
  </div>`;
}

export function padalaReviewView(d, route, signedIn) {
  return html`${pageHead('Review Padala', { back: '#/padala' })}
  ${steps(['Details', 'Review', 'Track'], 1)}
  <div class="stack" data-testid="padala-review">
    <section class="card">${routeSummary(d, route.km, route.minutes, route.source)}</section>
    ${padalaFareCard(d, route)}
    ${demoOutcome()}
    <div class="form-alert" aria-live="assertive"></div>
    <div class="sticky-cta">
      <a class="btn btn-ghost" href="#/padala">Edit</a>
      <button class="btn btn-primary btn-lg grow" type="button" data-action="confirm" data-testid="padala-confirm">${signedIn ? 'Book Padala' : 'Sign in to confirm'}</button>
    </div>
  </div>`;
}
