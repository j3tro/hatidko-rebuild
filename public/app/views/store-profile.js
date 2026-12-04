// Store profile editor (cover photo, name, category, prep time, description,
// phone). Shared by the vendor app (own store) and the admin console (any store,
// plus type and suspension).
import { html, icon, raw } from '../core/html.js';
import { pageHead } from './components.js';

const PREP = [5, 10, 15, 20, 25, 30, 45, 60, 90];

/** Wide cover preview with "Choose file" and "Use camera" (rear camera on phones). */
export function coverBox(cover, { busy = false } = {}) {
  return html`<div class="cover-preview ${cover ? '' : 'is-empty'}" data-testid="cover-preview">
      ${cover ? html`<img src="${cover}" alt="Store cover photo">` : html`<span>${icon('image')}<small>${busy ? 'Loading photo…' : 'No cover photo yet'}</small></span>`}
    </div>
    <div class="img-btns">
      <button type="button" class="btn btn-soft btn-sm" data-action="cover-file" data-testid="cover-pick">${icon('upload')} Choose file</button>
      <button type="button" class="btn btn-soft btn-sm" data-action="cover-camera" data-testid="cover-take">${icon('camera')} Use camera</button>
      ${cover ? html`<button type="button" class="link-btn" data-action="cover-remove" data-testid="cover-remove">Remove</button>` : ''}
    </div>`;
}

export function categoryGrid(categories, current) {
  return html`<div class="cat-grid" data-testid="profile-category">${categories.map((c) => html`<label class="cat-opt">
      <input type="radio" name="category" value="${c.key}" ${c.key === current ? raw('checked') : ''} data-testid="${`profile-cat-${c.key}`}">
      <span>${icon(c.icon)}${c.label}</span>
    </label>`)}</div>`;
}

export function storeProfileView({ store, values, categories, back, admin = false, canChangeType = false }) {
  const prep = PREP.includes(Number(values.etaMin)) ? PREP : [...PREP, Number(values.etaMin)].sort((a, b) => a - b);
  const typeOpt = (v, label, ico) => html`<label class="cat-opt type-opt">
      <input type="radio" name="type" value="${v}" ${values.type === v ? raw('checked') : ''} ${canChangeType ? '' : raw('disabled')} data-testid="${`profile-type-${v}`}">
      <span>${icon(ico)}<strong>${label}</strong></span>
    </label>`;
  return html`${pageHead('Edit store', { back: `#${back}`, sub: `${store.name} · ${store.id}` })}
  <form class="prod-form" id="store-profile-form" novalidate data-testid="store-profile-form">
    <div class="form-alert" aria-live="assertive"></div>
    <section class="card stack cover-card">
      <div><strong>Cover photo</strong><p class="hint">Shown at the top of the storefront and on store cards. A wide photo of the shop front or best dishes works best.</p></div>
      <div data-cover-box>${coverBox(values.cover)}</div>
      <input type="file" id="cover-file" accept="image/jpeg,image/png,image/webp" hidden data-testid="cover-file">
      <input type="file" id="cover-camera" accept="image/*" capture="environment" hidden data-testid="cover-camera">
      <p class="err" id="cover-err" hidden></p>
    </section>
    <section class="card stack">
      <div class="field">
        <label for="sp-name">Store name<span class="req" aria-hidden="true"> *</span></label>
        <input id="sp-name" name="name" type="text" value="${values.name}" maxlength="60" data-testid="profile-name" autocomplete="organization">
        <p class="err" hidden></p>
      </div>
      ${admin ? html`<fieldset class="field cat-field">
        <legend>Store type</legend>
        <div class="cat-grid type-grid" data-testid="profile-type">${typeOpt('food', 'Food', 'bowl')}${typeOpt('item', 'Items', 'bag')}</div>
        <p class="hint">${canChangeType ? 'Every product must match the store type.' : 'Remove all products to change the type.'}</p>
        <p class="err" hidden></p>
      </fieldset>` : ''}
      <fieldset class="field cat-field">
        <legend>Store category<span class="req" aria-hidden="true"> *</span></legend>
        <div data-cat-grid>${categoryGrid(categories, values.category)}</div>
        <p class="err" hidden></p>
      </fieldset>
      <div class="field">
        <label for="sp-eta">Usual preparation time</label>
        <select id="sp-eta" name="etaMin" data-testid="profile-eta">${prep.map((m) => html`<option value="${m}" ${String(values.etaMin) === String(m) ? raw('selected') : ''}>${m} minutes</option>`)}</select>
        <p class="err" hidden></p>
      </div>
      <div class="field">
        <label for="sp-description">About the store</label>
        <textarea id="sp-description" name="description" rows="3" maxlength="300" placeholder="e.g. Home-cooked Waray dishes since 1998. Best seller: kinilaw." data-testid="profile-description">${values.description}</textarea>
        <p class="hint">Optional, up to 300 characters. Shown on the storefront.</p>
        <p class="err" hidden></p>
      </div>
      <div class="field">
        <label for="sp-phone">Store phone</label>
        <input id="sp-phone" name="phone" type="tel" inputmode="tel" value="${values.phone}" maxlength="16" placeholder="09XXXXXXXXX" data-testid="profile-phone" autocomplete="tel">
        <p class="hint">Optional. Shown on the storefront so customers can call.</p>
        <p class="err" hidden></p>
      </div>
    </section>
    <div class="form-actions">
      <button type="submit" class="btn btn-primary btn-block" data-testid="save-profile">${icon('check')} Save store</button>
      <a class="btn btn-ghost btn-block" href="#${back}">Cancel</a>
    </div>
  </form>`;
}
