import { html, icon, raw } from '../core/html.js';
import { peso } from '../core/format.js';
import { VEHICLES, PAYMENT_METHODS, rideFare, rideVehicles, surgeOn, surgeLabel } from '../models/pricing.js';
import { pageHead, steps, summaryRows, demoOutcome, field } from './components.js';
import { routeFields, paymentField, routeSummary } from './booking-shared.js';

export function rideFormView(d, route) {
  return html`${pageHead('Book a Ride', { sub: 'Fast, safe rides around the city', back: '#/' })}
  ${steps(['Trip', 'Review', 'Track'], 0)}
  <form id="ride-form" class="stack" novalidate data-testid="ride-form">
    <section class="card trip-card">${routeFields(d, { mapHint: 'Set your pickup and destination to see riders and the route.' })}</section>
    <section class="card">
      <h2 class="card-title">Choose your ride</h2>
      <div class="vehicle-list" role="radiogroup" aria-label="Ride option">
        ${rideVehicles().map((v, i, list) => {
          const fare = route ? rideFare(v.code, route.km).total : null;
          const on = d.vehicle === v.code || (i === 0 && !list.some((x) => x.code === d.vehicle));
          return html`<label class="vehicle ${on ? 'selected' : ''}">
            <input type="radio" name="vehicle" value="${v.code}" ${on ? raw('checked') : ''}>
            <span class="v-ico">${icon(v.code === 'car' ? 'car' : v.code === 'tricycle' ? 'tricycle' : 'ride')}</span>
            <span class="v-text"><strong>${v.name}</strong><small>${v.note} · ${v.seats} seat${v.seats > 1 ? 's' : ''} · ${v.eta} min away</small></span>
            <span class="v-fare" data-testid="fare-${v.code}">${fare ? peso(fare) : '—'}</span>
          </label>`;
        })}
      </div>
      ${surgeOn() ? html`<p class="surge-note" data-testid="surge-note">${icon('alert')} ${surgeLabel()} applies to the distance fare.</p>` : ''}
      <p class="hint" id="fare-hint">${route ? `Sample fare for ${route.km} km ${route.source === 'osrm' ? 'by road' : '(estimated)'}. Final fare may vary.` : 'Set pickup and destination to see sample fares.'}</p>
    </section>
    <section class="card">
      <div class="field">
        <label for="passengers">Passengers</label>
        <select id="passengers" name="passengers">${[1, 2, 3, 4].map((n) => html`<option ${Number(d.passengers) === n ? raw('selected') : ''}>${n}</option>`)}</select>
        <p class="err" id="passengers-err" hidden></p>
      </div>
      ${paymentField(d.payment)}
      ${field({ id: 'notes', label: 'Note to rider (optional)', value: d.notes || '', placeholder: 'e.g. Near the guard house, blue gate', textarea: true })}
    </section>
    <div class="sticky-cta"><button class="btn btn-primary btn-block btn-lg" type="submit" data-testid="ride-continue">Review booking ${icon('arrow')}</button></div>
  </form>`;
}

/** The price card of the review screen; redrawn in place when admins change the fares. */
export function rideFareCard(d, route) {
  const v = VEHICLES.find((x) => x.code === d.vehicle);
  const fare = rideFare(d.vehicle, route.km);
  return html`<section class="card" data-fare-summary>
      ${summaryRows([
        ['Ride option', `${v.name} · ${d.passengers} passenger${d.passengers > 1 ? 's' : ''}`],
        ['Payment', PAYMENT_METHODS.find((p) => p.code === d.payment)?.name],
        d.notes && ['Note', d.notes],
        ['Base fare', peso(fare.base)],
        ['Distance (' + route.km + ' km)', peso(fare.distance)],
        fare.surge && [surgeLabel(), peso(fare.surge)],
        fare.minFare && [`Minimum ${v.name} fare`, peso(fare.minFare)],
      ], 'Estimated fare', fare.total)}
    </section>`;
}

export function rideReviewView(d, route, signedIn) {
  return html`${pageHead('Review your ride', { back: '#/ride' })}
  ${steps(['Trip', 'Review', 'Track'], 1)}
  <div class="stack" data-testid="ride-review">
    <section class="card">${routeSummary(d, route.km, route.minutes, route.source)}</section>
    ${rideFareCard(d, route)}
    ${demoOutcome()}
    <div class="form-alert" aria-live="assertive"></div>
    <div class="sticky-cta">
      <a class="btn btn-ghost" href="#/ride">Edit</a>
      <button class="btn btn-primary btn-lg grow" type="button" data-action="confirm" data-testid="ride-confirm">${signedIn ? 'Confirm booking' : 'Sign in to confirm'}</button>
    </div>
  </div>`;
}
