// Admin: service areas and quick-search places on one map.
// Zones are circles (centre + radius); places are pins. Clicking the map sets
// the centre / pin of whatever is being edited; the panel shows lists or forms.
import { $ } from '../core/html.js';
import { createMap } from '../core/map.js';
import { reverseGeocode, searchPlaces } from '../core/places.js';
import { adminMapView, zoneListView, zoneFormView, placeListView, placeFormView, testResults } from '../views/admin-map.js';
import { can, getMapSettings, saveZone, deleteZone, savePlace, deletePlace } from '../models/admin.js';
import { toast, confirmDialog, showErrors, setLoading, requireRole } from './ui.js';

export function mountAdminMap(root, { query }) {
  if (!requireRole('admin')) return undefined;
  const tab = query.tab === 'places' ? 'places' : 'zones';
  const canEdit = can('map.manage');
  let data = null;
  let map = null;
  let alive = true;
  let mode = 'list';      // list | zone | place
  let draft = null;       // zone or place being edited
  let errors = {};
  const ui = { filter: 'all', q: '', selected: null };
  let testSeq = 0;
  let testTimer = null;

  root.innerHTML = '<div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading…</div>';
  const panel = () => $('[data-panel]', root);
  const hint = (t) => { const h = $('[data-amap-hint]', root); if (h) h.textContent = t; };

  /* ---------- map drawing ---------- */
  function drawMap() {
    if (!map || !data) return;
    const zones = data.zones.map((z) => (mode === 'zone' && draft?.id === z.id ? { ...z, ...draft } : z));
    if (mode === 'zone' && draft && !draft.id && draft.lat != null) zones.push({ ...draft, id: 'draft' });
    map.circles('zones', zones.filter((z) => z.lat != null), { selected: mode === 'zone' ? (draft?.id || 'draft') : ui.selected });

    const keep = new Set();
    if (tab === 'places' || mode === 'place') {
      data.places.forEach((p) => {
        if (mode === 'place' && draft?.id === p.id) return;
        const id = `pl-${p.id}`;
        keep.add(id);
        map.marker(id, [p.lat, p.lng], { kind: 'stop', tone: p.quick ? 'orange' : 'blue', small: true, title: p.name, onClick: () => focusPlace(p.id) });
      });
    }
    map.pruneMarkers('pl-', keep);
    const edit = mode !== 'list' && draft?.lat != null;
    if (edit) {
      map.marker('draft', [draft.lat, draft.lng], { kind: mode === 'zone' ? 'dropoff' : 'stop', tone: 'orange', draggable: canEdit, title: 'Drag to adjust', onDragEnd: (ll) => setPoint(ll) });
    } else if (map.hasMarker('draft')) map.removeMarker('draft');
    hint(mode === 'zone' ? 'Click the map to set the centre of the service area.' : mode === 'place' ? 'Click the map to set the place pin.' : tab === 'zones' ? 'Green circles: where customers can book.' : 'Orange pins: quick places · blue: other places.');
  }

  function fitAll() {
    if (!map || !data) return;
    const pts = [];
    data.zones.forEach((z) => {
      const dLat = z.radius / 110574;
      const dLng = z.radius / (111320 * Math.cos((z.lat * Math.PI) / 180));
      pts.push([z.lat - dLat, z.lng - dLng], [z.lat + dLat, z.lng + dLng]);
    });
    if (!pts.length) data.places.forEach((p) => pts.push([p.lat, p.lng]));
    map.fit(pts, { padding: 30, maxZoom: 15 });
  }

  /* ---------- panel ---------- */
  function renderPanel() {
    const el = panel();
    if (!el || !data) return;
    if (mode === 'zone') el.innerHTML = String(zoneFormView({ zone: draft, limits: data.limits, errors, isNew: !draft.id }));
    else if (mode === 'place') el.innerHTML = String(placeFormView({ place: draft, kinds: data.kinds, errors, isNew: !draft.id }));
    else if (tab === 'zones') el.innerHTML = String(zoneListView({ zones: data.zones, canEdit, maxZones: data.limits.maxZones }));
    else el.innerHTML = String(placeListView({ places: data.places, canEdit, filter: ui.filter, q: ui.q }));
    if (mode !== 'list' && Object.keys(errors).length) showErrors($('form', el), errors);
    drawMap();
  }

  function render() {
    root.innerHTML = String(adminMapView({ tab, counts: { zones: data.zones.length, quick: data.places.filter((p) => p.quick).length } }));
    renderPanel();
    createMap($('[data-amap]', root), { cooperative: false, rotate: false, compass: false }).then((m) => {
      if (!alive) { m.destroy(); return; }
      map = m;
      m.on('click', (e) => { if (mode !== 'list' && canEdit) setPoint([e.lngLat.lat, e.lngLat.lng]); });
      m.ready.then(() => { drawMap(); fitAll(); });
    }).catch(() => hint('The map could not load. Reload the page to try again.'));
  }

  const refreshCounts = () => {
    root.querySelectorAll('[role=tab] .count').forEach((c, i) => { c.textContent = String(i === 0 ? data.zones.length : data.places.filter((p) => p.quick).length); });
  };

  async function setPoint(ll) {
    draft = { ...draft, lat: Number(ll[0].toFixed(6)), lng: Number(ll[1].toFixed(6)) };
    errors = {};
    const coords = $(mode === 'zone' ? '[data-testid=zone-centre]' : '[data-testid=place-pin]', root);
    if (coords) coords.textContent = `${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`;
    drawMap();
    if (mode === 'place') {
      const a = await reverseGeocode([draft.lat, draft.lng]);
      const addr = $('#p-address', root);
      if (addr && mode === 'place' && !addr.dataset.typed) { addr.value = a.label.startsWith('Pinned location') ? '' : a.label; draft.address = addr.value; }
      if (a.inService === false) toast('That spot is outside every service area. Move the pin inside a green circle.', 'error');
    }
  }

  const openZone = (z) => {
    mode = 'zone'; errors = {};
    draft = z ? { ...z } : { id: null, name: '', lat: map ? Number(map.center()[0].toFixed(6)) : null, lng: map ? Number(map.center()[1].toFixed(6)) : null, radius: 3000, active: true };
    renderPanel();
    if (z && map) map.fit([[z.lat, z.lng]], { maxZoom: 13 });
    $('#z-name', root)?.focus();
  };
  const openPlace = (p) => {
    mode = 'place'; errors = {};
    draft = p ? { ...p } : { id: null, name: '', kind: 'landmark', address: '', lat: null, lng: null, quick: true, quickSort: (data.places.filter((x) => x.quick).length + 1) };
    renderPanel();
    if (p && map) map.map.flyTo({ center: [p.lng, p.lat], zoom: 17, duration: 500 });
    $('#p-name', root)?.focus();
  };
  const closeForm = () => { mode = 'list'; draft = null; errors = {}; renderPanel(); };

  function focusPlace(id) {
    const p = data.places.find((x) => x.id === id);
    if (!p || !map) return;
    map.map.flyTo({ center: [p.lng, p.lat], zoom: 17, duration: 500 });
    const li = root.querySelector(`[data-testid=place-${id}]`);
    li?.scrollIntoView({ block: 'nearest' });
    li?.classList.add('flash'); setTimeout(() => li?.classList.remove('flash'), 900);
  }

  async function submitZone(form) {
    const body = { name: form.name.value.trim(), lat: draft.lat, lng: draft.lng, radius: Math.round(Number(form.radius.value) * 1000), active: form.active.checked };
    const btn = $('[data-testid=zone-save]', form);
    setLoading(btn, true, 'Saving…');
    const res = await saveZone(draft.id, body);
    setLoading(btn, false);
    if (!res.ok) { errors = res.fields || {}; draft = { ...draft, ...body }; renderPanel(); toast(res.error, 'error'); return; }
    data = res;
    toast(`${body.name} saved. Customers' searches and bookings use it right away.`, 'success');
    ui.selected = res.saved;
    closeForm(); refreshCounts();
  }

  async function submitPlace(form) {
    const body = { name: form.name.value.trim(), kind: form.kind.value, address: form.address.value.trim(), lat: draft.lat, lng: draft.lng, quick: form.quick.checked, quickSort: Number(form.quickSort.value) || 0 };
    const btn = $('[data-testid=place-save]', form);
    setLoading(btn, true, 'Saving…');
    const res = await savePlace(draft.id, body);
    setLoading(btn, false);
    if (!res.ok) { errors = res.fields || {}; draft = { ...draft, ...body }; renderPanel(); toast(res.error, 'error'); return; }
    data = res;
    toast(`${body.name} saved.`, 'success');
    closeForm(); refreshCounts();
  }

  /* ---------- events ---------- */
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.matches('[data-testid=zone-form]')) submitZone(e.target);
    if (e.target.matches('[data-testid=place-form]')) submitPlace(e.target);
  });
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'z-radius-range') { draft.radius = Number(t.value); $('#z-radius', root).value = (draft.radius / 1000).toFixed(1); drawMap(); }
    if (t.id === 'z-radius') { const m = Math.round(Number(t.value) * 1000); if (m >= data.limits.minRadius && m <= data.limits.maxRadius) { draft.radius = m; $('#z-radius-range', root).value = m; drawMap(); } }
    if (t.id === 'p-address') t.dataset.typed = '1';
    if (t.dataset.action === 'place-q') {
      ui.q = t.value;
      renderPanel();
      const i = $('[data-action=place-q]', root); i.focus(); i.setSelectionRange(i.value.length, i.value.length);
    }
    if (t.dataset.action === 'test-q') {
      clearTimeout(testTimer);
      const q = t.value.trim();
      const out = $('[data-test-results]', root);
      if (q.length < 2) { out.innerHTML = ''; return; }
      testTimer = setTimeout(async () => {
        const my = ++testSeq;
        out.innerHTML = String(testResults(null, { loading: true }));
        const t0 = performance.now();
        const res = await searchPlaces(`${q} `.trim(), null);
        if (my !== testSeq || !alive) return;
        out.innerHTML = String(testResults(Array.isArray(res) ? res : [], { ms: Math.round(performance.now() - t0) }));
      }, 300);
    }
  });
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t || !data) return;
    const id = Number(t.dataset.id);
    const a = t.dataset.action;
    if (a === 'zone-new') openZone(null);
    if (a === 'zone-edit') openZone(data.zones.find((z) => z.id === id));
    if (a === 'zone-focus') {
      const z = data.zones.find((x) => x.id === id);
      ui.selected = id; drawMap();
      const d = z.radius / 110574;
      map?.fit([[z.lat - d, z.lng - d], [z.lat + d, z.lng + d]], { padding: 30, maxZoom: 15 });
    }
    if (a === 'place-new') openPlace(null);
    if (a === 'place-edit') openPlace(data.places.find((p) => p.id === id));
    if (a === 'place-focus') focusPlace(id);
    if (a === 'place-filter') { ui.filter = t.dataset.f; renderPanel(); }
    if (a === 'cancel') closeForm();
    if (a === 'place-star') {
      const p = data.places.find((x) => x.id === id);
      t.disabled = true;
      const res = await savePlace(id, { quick: !p.quick, quickSort: p.quick ? p.quickSort : data.places.filter((x) => x.quick).length + 1 });
      t.disabled = false;
      if (!res.ok) { toast(res.error, 'error'); return; }
      data = res; renderPanel(); refreshCounts();
      toast(p.quick ? `${p.name} removed from quick places.` : `${p.name} added to quick places.`, 'success');
      root.querySelector(`[data-testid=star-${id}]`)?.focus();
    }
    if (a === 'zone-delete') {
      if (!await confirmDialog({ title: `Delete ${draft.name}?`, body: 'Customers will not be able to book inside this circle any more (unless another area covers it).', confirm: 'Delete area', danger: true })) return;
      const res = await deleteZone(draft.id);
      if (!res.ok) { toast(res.error, 'error'); return; }
      data = res; toast('Service area deleted.', 'info'); closeForm(); refreshCounts();
    }
    if (a === 'place-delete') {
      if (!await confirmDialog({ title: `Delete ${draft.name}?`, body: 'It disappears from search and quick places.', confirm: 'Delete place', danger: true })) return;
      const res = await deletePlace(draft.id);
      if (!res.ok) { toast(res.error, 'error'); return; }
      data = res; toast('Place deleted.', 'info'); closeForm(); refreshCounts();
    }
  });

  (async () => {
    const res = await getMapSettings();
    if (!alive) return;
    if (!res.ok) { root.innerHTML = `<div class="alert alert-error" role="alert">${String(res.error || 'Could not load map settings.').replace(/[<>&]/g, '')}</div>`; return; }
    data = res;
    render();
  })();

  return () => { alive = false; clearTimeout(testTimer); map?.destroy(); };
}

