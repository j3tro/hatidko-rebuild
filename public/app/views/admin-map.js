// Admin: service areas (circles on a map) and quick-search places.
import { html, icon, raw } from '../core/html.js';
import { pageHead } from './components.js';

const km = (m) => `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
const err = (errors, k) => html`<p class="err" ${errors[k] ? '' : raw('hidden')}>${errors[k] || ''}</p>`;

export function adminMapView({ tab, counts }) {
  return html`${pageHead('Service area & places', { sub: 'Where customers can book, and the places they can pick in one tap.' })}
  <div class="tabs" role="tablist" aria-label="Map settings">
    <a role="tab" class="tab ${tab === 'zones' ? 'active' : ''}" aria-selected="${String(tab === 'zones')}" href="#/admin/map?tab=zones" data-testid="mtab-zones">Service areas <span class="count">${counts.zones}</span></a>
    <a role="tab" class="tab ${tab === 'places' ? 'active' : ''}" aria-selected="${String(tab === 'places')}" href="#/admin/map?tab=places" data-testid="mtab-places">Quick places <span class="count">${counts.quick}</span></a>
  </div>
  <div class="amap-layout">
    <div class="amap-map-wrap"><div class="amap-map" data-amap data-testid="admin-map"></div><p class="amap-hint" data-amap-hint></p></div>
    <aside class="amap-panel" data-panel aria-live="polite"></aside>
  </div>`;
}

/* ---------- service areas ---------- */

export function zoneListView({ zones, canEdit, maxZones }) {
  return html`<section class="card">
    <div class="card-title-row"><h2 class="card-title">Service areas</h2>${canEdit && zones.length < maxZones ? html`<button type="button" class="btn btn-primary btn-sm" data-action="zone-new" data-testid="zone-new">${icon('plus')} Add area</button>` : ''}</div>
    <p class="hint">Customers can only book pickups and drop-offs inside a green circle, and place search only looks inside them, so suggestions are local and fast.</p>
    <ul class="amap-list" data-testid="zone-list">${zones.map((z) => html`<li class="${z.active ? '' : 'is-off'}" data-testid="${`zone-${z.id}`}">
      <button type="button" class="amap-item" data-action="zone-focus" data-id="${z.id}">
        <span class="amap-dot ${z.active ? 'on' : ''}" aria-hidden="true"></span>
        <span><strong>${z.name}</strong><small>Radius ${km(z.radius)} · ${z.active ? 'On' : 'Off'}</small></span>
      </button>
      ${canEdit ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="zone-edit" data-id="${z.id}" data-testid="${`zone-edit-${z.id}`}">${icon('pencil')} Edit</button>` : ''}
    </li>`)}</ul>
  </section>
  ${searchTester()}`;
}

export function zoneFormView({ zone, limits, errors = {}, isNew }) {
  return html`<form class="card stack" data-testid="zone-form" novalidate>
    <div class="card-title-row"><h2 class="card-title">${isNew ? 'New service area' : 'Edit service area'}</h2></div>
    <p class="hint">${zone.lat == null ? 'Click the map where the centre should be.' : 'Click the map to move the centre, or drag the orange pin.'} The circle updates as you change the radius.</p>
    <div class="field ${errors.name ? 'has-error' : ''}">
      <label for="z-name">Name<span class="req" aria-hidden="true"> *</span></label>
      <input id="z-name" name="name" value="${zone.name}" maxlength="60" placeholder="e.g. Tanauan town proper" data-testid="zone-name">
      ${err(errors, 'name')}
    </div>
    <div class="field ${errors.radius ? 'has-error' : ''}">
      <label for="z-radius">Radius</label>
      <div class="amap-radius">
        <input type="range" id="z-radius-range" min="${limits.minRadius}" max="${limits.maxRadius}" step="100" value="${zone.radius}" aria-label="Radius in metres" data-testid="zone-radius-range">
        <span class="amap-km"><input id="z-radius" name="radius" type="number" inputmode="decimal" min="${limits.minRadius / 1000}" max="${limits.maxRadius / 1000}" step="0.1" value="${(zone.radius / 1000).toFixed(1)}" data-testid="zone-radius"> km</span>
      </div>
      <p class="hint">${(limits.minRadius / 1000).toFixed(1)} km to ${limits.maxRadius / 1000} km. Tip: several smaller circles fit a town better than one huge one.</p>
      ${err(errors, 'radius')}
    </div>
    <div class="field ${errors.lat ? 'has-error' : ''}">
      <label>Centre</label>
      <p class="amap-coords" data-testid="zone-centre">${zone.lat == null ? 'Not set yet' : `${zone.lat.toFixed(5)}, ${zone.lng.toFixed(5)}`}</p>
      <input type="hidden" name="lat" value="${zone.lat ?? ''}">
      ${err(errors, 'lat')}
    </div>
    <div class="field ${errors.active ? 'has-error' : ''}">
      <label class="check"><input type="checkbox" name="active" ${zone.active ? raw('checked') : ''} data-testid="zone-active"><span><strong>On</strong><small class="muted block">Off keeps the circle but customers cannot book inside it.</small></span></label>
      ${err(errors, 'active')}
    </div>
    <div class="form-actions amap-actions">
      <button type="submit" class="btn btn-primary" data-testid="zone-save">${icon('check')} Save area</button>
      <button type="button" class="btn btn-ghost" data-action="cancel">Cancel</button>
      ${isNew ? '' : html`<button type="button" class="btn btn-danger-ghost" data-action="zone-delete" data-testid="zone-delete">${icon('trash')} Delete</button>`}
    </div>
  </form>`;
}

/* ---------- quick places ---------- */

export function placeListView({ places, canEdit, filter, q }) {
  const shown = places.filter((p) => (filter === 'quick' ? p.quick : filter === 'outside' ? !p.inService : true)
    && (!q || `${p.name} ${p.address}`.toLowerCase().includes(q.toLowerCase())));
  const outside = places.filter((p) => !p.inService).length;
  return html`<section class="card">
    <div class="card-title-row"><h2 class="card-title">Places</h2>${canEdit ? html`<button type="button" class="btn btn-primary btn-sm" data-action="place-new" data-testid="place-new">${icon('plus')} Add place</button>` : ''}</div>
    <p class="hint">Starred places appear as <strong>Popular places</strong> when a customer taps a pickup or drop-off box, before typing anything. All places here are also found by search.</p>
    <div class="amap-filter">
      <input type="search" placeholder="Filter places" value="${q}" data-action="place-q" aria-label="Filter places" data-testid="place-q">
      <div class="chips" role="group" aria-label="Show">
        ${[['all', 'All'], ['quick', 'Quick'], ['outside', `Outside area${outside ? ` (${outside})` : ''}`]].map(([k, l]) => html`<button type="button" class="chip ${filter === k ? 'active' : ''}" aria-pressed="${String(filter === k)}" data-action="place-filter" data-f="${k}">${l}</button>`)}
      </div>
    </div>
    <ul class="amap-list" data-testid="place-list">${shown.length ? shown.map((p) => html`<li data-testid="${`place-${p.id}`}">
      ${canEdit ? html`<button type="button" class="icon-btn amap-star ${p.quick ? 'on' : ''}" data-action="place-star" data-id="${p.id}" aria-pressed="${String(p.quick)}" aria-label="${p.quick ? `Remove ${p.name} from quick places` : `Add ${p.name} to quick places`}" data-testid="${`star-${p.id}`}">${icon('star')}</button>`
        : html`<span class="amap-star ${p.quick ? 'on' : ''}" aria-hidden="true">${icon('star')}</span>`}
      <button type="button" class="amap-item" data-action="place-focus" data-id="${p.id}">
        <span><strong>${p.name}</strong><small>${p.kind === 'area' ? 'Area' : 'Landmark'}${p.address ? ` · ${p.address}` : ''}${p.inService ? '' : ' · '}${p.inService ? '' : html`<b class="warn">outside service area</b>`}</small></span>
      </button>
      ${canEdit ? html`<button type="button" class="btn btn-ghost btn-sm" data-action="place-edit" data-id="${p.id}" data-testid="${`place-edit-${p.id}`}">${icon('pencil')}<span class="sr-only">Edit ${p.name}</span></button>` : ''}
    </li>`) : html`<li class="muted amap-empty">No places match.</li>`}</ul>
  </section>
  ${searchTester()}`;
}

export function placeFormView({ place, kinds, errors = {}, isNew }) {
  return html`<form class="card stack" data-testid="place-form" novalidate>
    <div class="card-title-row"><h2 class="card-title">${isNew ? 'New place' : 'Edit place'}</h2></div>
    <p class="hint">${place.lat == null ? 'Click the map on the exact spot.' : 'Click the map or drag the pin to adjust.'} It must be inside a service area.</p>
    <div class="field ${errors.name ? 'has-error' : ''}">
      <label for="p-name">Name<span class="req" aria-hidden="true"> *</span></label>
      <input id="p-name" name="name" value="${place.name}" maxlength="120" placeholder="e.g. Tanauan Bus Terminal" data-testid="place-name">
      ${err(errors, 'name')}
    </div>
    <div class="field ${errors.kind ? 'has-error' : ''}">
      <label for="p-kind">Type</label>
      <select id="p-kind" name="kind" data-testid="place-kind">${Object.entries(kinds).map(([k, l]) => html`<option value="${k}" ${place.kind === k ? raw('selected') : ''}>${l}</option>`)}</select>
      ${err(errors, 'kind')}
    </div>
    <div class="field ${errors.address ? 'has-error' : ''}">
      <label for="p-address">Address</label>
      <input id="p-address" name="address" value="${place.address}" maxlength="190" placeholder="Street, barangay, town" data-testid="place-address">
      <p class="hint">Filled from the pin; edit it if needed.</p>
      ${err(errors, 'address')}
    </div>
    <div class="field ${errors.lat ? 'has-error' : ''}">
      <label>Pin</label>
      <p class="amap-coords" data-testid="place-pin">${place.lat == null ? 'Not set yet' : `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`}</p>
      <input type="hidden" name="lat" value="${place.lat ?? ''}">
      ${err(errors, 'lat')}
    </div>
    <div class="field">
      <label class="check"><input type="checkbox" name="quick" ${place.quick ? raw('checked') : ''} data-testid="place-quick"><span><strong>Quick search place</strong><small class="muted block">Shown under “Popular places” before the customer types.</small></span></label>
    </div>
    <div class="field ${errors.quickSort ? 'has-error' : ''}">
      <label for="p-sort">Order in Popular places</label>
      <input id="p-sort" name="quickSort" type="number" min="0" max="999" value="${place.quickSort}" data-testid="place-sort">
      <p class="hint">Lower numbers come first.</p>
      ${err(errors, 'quickSort')}
    </div>
    <div class="form-actions amap-actions">
      <button type="submit" class="btn btn-primary" data-testid="place-save">${icon('check')} Save place</button>
      <button type="button" class="btn btn-ghost" data-action="cancel">Cancel</button>
      ${isNew ? '' : html`<button type="button" class="btn btn-danger-ghost" data-action="place-delete" data-testid="place-delete">${icon('trash')} Delete</button>`}
    </div>
  </form>`;
}

/* ---------- try it like a customer ---------- */

function searchTester() {
  return html`<section class="card amap-test">
    <h2 class="card-title">Try a customer search</h2>
    <p class="hint">See what customers get when they type a pickup or drop-off.</p>
    <input type="search" placeholder="e.g. plaza, school, Palo" data-action="test-q" aria-label="Test search" data-testid="test-q">
    <ul class="amap-results" data-test-results data-testid="test-results"></ul>
  </section>`;
}

export function testResults(list, { loading, ms } = {}) {
  if (loading) return html`<li class="muted">Searching…</li>`;
  if (!list) return '';
  if (!list.length) return html`<li class="muted">No places found inside the service areas.</li>`;
  return html`${list.map((p) => html`<li><strong>${p.name}</strong><small>${p.kind === 'osm' ? 'Map' : p.kind} · ${p.address || ''}</small></li>`)}${ms != null ? html`<li class="muted small">${list.length} result${list.length === 1 ? '' : 's'} in ${ms} ms</li>` : ''}`;
}
