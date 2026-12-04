// Reusable location UI shared by the customer, driver and vendor apps:
//  - wirePlaceInput(): search-as-you-type suggestions under any address input
//    (current location, saved places, HatidKo stores, landmarks, OSM).
//  - pickLocation(): full-screen centre-pin map to place a pin exactly.
import { escapeHtml, $ } from '../core/html.js';
import { api } from '../core/api.js';
import { state } from '../core/store.js';
import { createMap, markerElement, mapConfig } from '../core/map.js';
import { searchPlaces, reverseGeocode, currentPosition, lastPosition, rememberPosition } from '../core/places.js';
import { fmtDistance, distance } from '../core/geo.js';

const KIND_ICON = { saved: 'pin', store: 'store', landmark: 'star', area: 'grid', osm: 'pin', current: 'locate', quick: 'star' };
const KIND_LABEL = { saved: 'Saved', store: 'Store', landmark: 'Landmark', area: 'District', osm: 'Map', current: '', quick: 'Popular' };
const ico = (n) => `<svg class="i" aria-hidden="true"><use href="#i-${n}"></use></svg>`;

/* ---------- saved places (customer) ---------- */
let savedPromise = null;
let savedFor = null;
export function savedPlaces() {
  const key = state.session?.role === 'customer' ? state.session.customerKey : null;
  if (!key) return Promise.resolve([]);
  if (savedFor !== key) { savedFor = key; savedPromise = null; }
  savedPromise ||= api.get('places').then((r) => (r.ok ? r.places.filter((p) => p.lat != null) : []));
  return savedPromise;
}
export const forgetSavedPlaces = () => { savedPromise = null; };

/* ---------- suggestions under an input ---------- */
const NONE = 'No matching places in the HatidKo service area. Try another name, or set the pin on the map.';

/**
 * Turn `input` into a place search box. `onPick({ ll, label, name, kind, storeId })`.
 * Options: current (offer "Use my current location"), near() → [lat,lng] bias,
 * onType() when the user edits the text (pin no longer matches).
 * Returns a cleanup function.
 */
export function wirePlaceInput(input, { onPick, onType, current = false, near = () => lastPosition() } = {}) {
  const wrap = input.closest('.field') || input.parentElement;
  wrap.classList.add('place-field');
  const pop = document.createElement('div');
  pop.className = 'place-pop';
  pop.hidden = true;
  const listId = `${input.id || 'place'}-list`;
  pop.innerHTML = `<ul role="listbox" id="${listId}"></ul>`;
  input.after(pop);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('list');
  const ul = pop.firstElementChild;
  let options = [];
  let active = -1;
  let timer = null;
  let seq = 0;

  const close = () => { pop.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; input.removeAttribute('aria-activedescendant'); };
  const render = (title, footer = '') => {
    const here = near();
    let lastGroup = null;
    ul.innerHTML = (title ? `<li class="place-title" role="presentation">${escapeHtml(title)}</li>` : '') + options.map((o, i) => {
      const head = o.group && o.group !== lastGroup ? `<li class="place-title" role="presentation">${escapeHtml(o.group)}</li>` : '';
      lastGroup = o.group || lastGroup;
      return head + optionHtml(o, i, here);
    }).join('') + (footer ? `<li class="place-title place-more" role="presentation">${escapeHtml(footer)}</li>` : '');
    const wasHidden = pop.hidden;
    pop.hidden = !options.length && !title;
    input.setAttribute('aria-expanded', String(!pop.hidden));
    if (!pop.hidden) fitPop(wasHidden);
  };

  /**
   * Keep the list inside the visible area: above the bottom menu and any sticky
   * action bar (e.g. "Review booking"). If the box sits too low, scroll the page
   * up first so the list has room, then cap its height to what is left.
   */
  const bottomLimit = () => {
    let limit = window.visualViewport?.height || window.innerHeight;
    document.querySelectorAll('.bottom-nav:not([hidden]), .sticky-cta').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height && r.top > input.getBoundingClientRect().bottom) limit = Math.min(limit, r.top);
    });
    return limit;
  };
  const fitPop = (opening) => {
    let room = bottomLimit() - input.getBoundingClientRect().bottom - 10;
    if (opening && room < 240 && !input.closest('.picker')) {
      const top = document.getElementById('topbar')?.getBoundingClientRect().bottom || 0;
      const shift = input.getBoundingClientRect().top - top - 12;
      if (shift > 0) { window.scrollBy({ top: shift, behavior: 'instant' }); room = bottomLimit() - input.getBoundingClientRect().bottom - 10; }
    }
    pop.style.maxHeight = `${Math.max(150, Math.min(360, room))}px`;
  };
  const optionHtml = (o, i, here) => {
      const m = here && o.lat != null ? distance(here, [o.lat, o.lng]) : null;
      return `<li role="option" id="${listId}-${i}" class="place-opt ${i === active ? 'active' : ''}" data-i="${i}" aria-selected="${i === active}">
        <span class="place-ico k-${o.kind}">${ico(KIND_ICON[o.kind] || 'pin')}</span>
        <span class="place-text"><strong>${escapeHtml(o.name)}</strong><small>${escapeHtml(o.address || '')}</small></span>
        <span class="place-meta">${m != null ? fmtDistance(m) : ''}${KIND_LABEL[o.kind] ? `<em>${KIND_LABEL[o.kind]}</em>` : ''}</span></li>`;
  };

  // Before typing: current location, saved places, then the admin's quick-search places (no request needed).
  const base = async () => {
    const [saved, cfg] = await Promise.all([savedPlaces(), mapConfig()]);
    const savedNames = new Set(saved.map((p) => p.label.toLowerCase()));
    return [
      ...(current ? [{ kind: 'current', name: 'Use my current location', address: 'GPS · most accurate for pickup' }] : []),
      ...saved.slice(0, 4).map((p) => ({ kind: 'saved', name: p.label, address: p.address, lat: p.lat, lng: p.lng, group: 'Saved places' })),
      ...(cfg.quickPlaces || []).filter((p) => !savedNames.has(p.name.toLowerCase())).slice(0, 8)
        .map((p) => ({ ...p, kind: 'quick', group: 'Popular places' })),
    ];
  };

  const lookup = async () => {
    const q = input.value.trim();
    const my = ++seq;
    if (q.length < 2) { options = await base(); if (my === seq) render(options.length ? '' : null); return; }
    if (!options.length || pop.hidden) { ul.innerHTML = '<li class="place-title" role="presentation">Searching…</li>'; pop.hidden = false; }
    // 1) Local places answer at once; 2) the online map only when there are few, inside the service area.
    const fast = await searchPlaces(q, near(), { local: true });
    if (my !== seq) return;
    const more = q.length >= 3 && (!Array.isArray(fast) || fast.length < 4);
    if (Array.isArray(fast)) { options = fast; active = -1; render(fast.length || more ? '' : NONE, more ? 'Searching the map…' : ''); }
    if (!more) return;
    const res = await searchPlaces(q, near());
    if (my !== seq) return;
    if (!Array.isArray(res)) { if (!options.length) render(res.error); else render(''); return; }
    options = res;
    active = -1;
    render(res.length ? '' : NONE);
  };

  const pick = async (o) => {
    close();
    if (o.kind === 'current') {
      input.value = 'Locating you…';
      try {
        const f = await currentPosition();
        rememberPosition(f.ll);
        const a = await reverseGeocode(f.ll);
        input.value = a.label;
        onPick?.({ ll: f.ll, label: a.label, name: a.label, kind: 'current', accuracy: f.accuracy });
      } catch (err) {
        input.value = '';
        onPick?.({ error: err.message });
      }
      return;
    }
    input.value = o.name;
    onPick?.({ ll: [o.lat, o.lng], label: o.address ? `${o.name}` : o.name, name: o.name, address: o.address, kind: o.kind, storeId: o.storeId });
  };

  const onInput = () => { onType?.(); clearTimeout(timer); timer = setTimeout(lookup, 260); };
  const onFocus = () => { if (!input.value.trim()) lookup(); };
  const onKey = (e) => {
    if (pop.hidden) { if (e.key === 'ArrowDown') { lookup(); e.preventDefault(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % Math.max(1, options.length);
      render();
      input.setAttribute('aria-activedescendant', `${listId}-${active}`);
      $(`#${listId}-${active}`, ul)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && active >= 0 && options[active]) { e.preventDefault(); pick(options[active]); } else if (e.key === 'Escape') close();
  };
  // Pick on tap/click (not on touch-down), so a finger can scroll the list.
  // A mouse press is still prevented from stealing focus from the input.
  const onDown = (e) => { if (e.pointerType === 'mouse' && e.target.closest('.place-opt')) e.preventDefault(); };
  const onClick = (e) => { const li = e.target.closest('.place-opt'); if (li) pick(options[Number(li.dataset.i)]); };
  const onDoc = (e) => { if (!wrap.contains(e.target)) close(); };

  input.addEventListener('input', onInput);
  input.addEventListener('focus', onFocus);
  input.addEventListener('keydown', onKey);
  pop.addEventListener('pointerdown', onDown);
  pop.addEventListener('click', onClick);
  document.addEventListener('pointerdown', onDoc);
  return () => { document.removeEventListener('pointerdown', onDoc); clearTimeout(timer); pop.remove(); };
}

/* ---------- full-screen pin picker ---------- */

/**
 * Opens a full-screen map with a fixed centre pin. Resolves
 * { ll, label, address: { street, barangay, city, province, postalCode } } or null.
 * Options: title, kind (pickup|dropoff|store|home), initial { ll, label }, confirm (button text),
 * near ([lat,lng] to start at when there is no initial pin).
 */
export function pickLocation({ title = 'Set location', kind = 'pickup', initial = null, confirm = 'Confirm location', near = null } = {}) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const el = document.createElement('div');
    el.className = 'picker';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'picker-title');
    el.innerHTML = `
      <div class="picker-map" data-testid="picker-map"></div>
      <div class="picker-pin kind-${kind}" aria-hidden="true"></div>
      <div class="picker-pin-shadow" aria-hidden="true"></div>
      <header class="picker-head">
        <button type="button" class="map-fab" data-act="close" aria-label="Close">${ico('back')}</button>
        <div class="picker-search field">
          <h2 id="picker-title" class="sr-only">${escapeHtml(title)}</h2>
          <label class="sr-only" for="picker-q">Search for a place</label>
          ${ico('search')}<input id="picker-q" type="search" placeholder="Search a place or street" autocomplete="off" enterkeyhint="search">
        </div>
      </header>
      <button type="button" class="map-fab picker-locate" data-act="locate" aria-label="Use my current location">${ico('locate')}</button>
      <section class="picker-sheet" aria-live="polite">
        <p class="picker-kicker">${escapeHtml(title)}</p>
        <strong class="picker-addr" data-testid="picker-address">Move the map to place the pin</strong>
        <small class="picker-sub">Drag the map so the pin sits exactly on the spot.</small>
        <p class="picker-warn" hidden></p>
        <button type="button" class="btn btn-primary btn-block btn-lg" data-act="confirm" data-testid="picker-confirm" disabled>${escapeHtml(confirm)}</button>
      </section>`;
    document.body.append(el);
    document.body.classList.add('picker-open');
    const addrEl = $('.picker-addr', el);
    const subEl = $('.picker-sub', el);
    const warnEl = $('.picker-warn', el);
    const btn = $('[data-act=confirm]', el);
    const pinEl = $('.picker-pin', el);
    let map = null;
    let current = null; // { ll, label, address }
    let revSeq = 0;
    let revTimer = null;

    const finish = (value) => {
      clearTimeout(revTimer);
      unwire();
      map?.destroy();
      el.remove();
      document.body.classList.remove('picker-open');
      document.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape' && !e.target.closest('.place-pop:not([hidden])')) finish(null); };
    document.addEventListener('keydown', onKey);

    const lookup = async () => {
      if (!map) return;
      const ll = map.center();
      const my = ++revSeq;
      addrEl.textContent = 'Finding address…';
      btn.disabled = true;
      const a = await reverseGeocode(ll);
      if (my !== revSeq) return;
      current = { ll, label: a.label, address: { street: a.street || '', barangay: a.barangay || '', city: a.city || '', province: a.province || '', postalCode: a.postalCode || '' } };
      addrEl.textContent = a.label;
      subEl.textContent = [a.barangay, a.city, a.province].filter(Boolean).join(', ') || `${ll[0].toFixed(5)}, ${ll[1].toFixed(5)}`;
      warnEl.hidden = a.inService !== false;
      warnEl.textContent = a.inService === false ? 'This spot is outside the HatidKo service area (the green circles on the map).' : '';
      btn.disabled = a.inService === false;
    };

    const unwire = wirePlaceInput($('#picker-q', el), {
      near: () => (map ? map.center() : near),
      onPick: (p) => {
        if (p.error) { warnEl.hidden = false; warnEl.textContent = p.error; return; }
        $('#picker-q', el).blur();
        map?.map.flyTo({ center: [p.ll[1], p.ll[0]], zoom: 17, duration: 700 });
      },
      current: false,
    });

    el.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') finish(null);
      if (act === 'confirm' && current) finish(current);
      if (act === 'locate') {
        const b = e.target.closest('[data-act]');
        b.classList.add('busy');
        try {
          const f = await currentPosition();
          rememberPosition(f.ll);
          map?.map.flyTo({ center: [f.ll[1], f.ll[0]], zoom: 17, duration: 700 });
          map?.marker('me', f.ll, { kind: 'user' });
          map?.accuracy(f.ll, Math.min(f.accuracy || 0, 300));
        } catch (err) { warnEl.hidden = false; warnEl.textContent = err.message; }
        b.classList.remove('busy');
      }
    });

    const start = initial?.ll || near || lastPosition();
    createMap($('.picker-map', el), { center: start || undefined, zoom: start ? 17 : 13, compass: true }).then((m) => {
      if (!el.isConnected) { m.destroy(); return; }
      map = m;
      m.on('movestart', () => { pinEl.classList.add('lift'); btn.disabled = true; });
      m.on('moveend', () => { pinEl.classList.remove('lift'); clearTimeout(revTimer); revTimer = setTimeout(lookup, 250); });
      m.ready.then(() => {
        mapConfig().then((cfg) => { if (cfg.zones?.length) m.circles('service-zones', cfg.zones); });
        if (initial?.label) { addrEl.textContent = initial.label; }
        lookup();
        if (!start) $('#picker-q', el).focus();
      });
    }).catch(() => { addrEl.textContent = 'The map could not load. Close this and type the address instead.'; });
    setTimeout(() => (start ? btn : $('#picker-q', el)).focus?.(), 60);
  });
}

/** Static mini map element for confirmations (pin at ll). */
export function pinPreviewElement(kind) { return markerElement(kind); }
