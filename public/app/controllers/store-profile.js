// Store profile editor controller, shared by the vendor app and the admin console.
import { $ } from '../core/html.js';
import { go } from '../core/router.js';
import { readImageFile } from '../core/image.js';
import { categoriesForStore } from '../models/vendor.js';
import { storeProfileView, coverBox, categoryGrid } from '../views/store-profile.js';
import { toast, showErrors, setLoading, readForm } from './ui.js';

/**
 * `save(body)` sends only what changed; `cover` is a JPEG data URL or '' to
 * remove it. Admins (`admin: true`) may also change the type while the store
 * has no products.
 */
export function storeProfileEditor(root, { store, back, save, admin = false }) {
  const values = {
    name: store.name, type: store.type, category: store.category, etaMin: store.etaMin,
    description: store.description || '', phone: store.phone || '', cover: store.photo || '',
  };
  let coverChanged = false;
  const canChangeType = admin && !(store.productIds || []).length;

  root.innerHTML = storeProfileView({ store, values, categories: categoriesForStore(values.type), back, admin, canChangeType });
  const form = $('#store-profile-form', root);
  const coverEl = $('[data-cover-box]', root);
  const coverErr = $('#cover-err', root);
  const drawCover = (busy) => { coverEl.innerHTML = String(coverBox(values.cover, { busy })); };
  const coverError = (msg) => { coverErr.textContent = msg || ''; coverErr.hidden = !msg; };

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action^=cover-]');
    if (!t) return;
    if (t.dataset.action === 'cover-file') $('#cover-file', root).click();
    if (t.dataset.action === 'cover-camera') $('#cover-camera', root).click();
    if (t.dataset.action === 'cover-remove') { values.cover = ''; coverChanged = true; coverError(''); drawCover(); }
  });

  root.addEventListener('change', async (e) => {
    if (e.target.name === 'type') {
      values.type = e.target.value;
      $('[data-cat-grid]', root).innerHTML = String(categoryGrid(categoriesForStore(values.type), ''));
      return;
    }
    if (e.target.id !== 'cover-file' && e.target.id !== 'cover-camera') return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    coverError('');
    drawCover(true);
    try {
      values.cover = await readImageFile(file, { max: 1600, quality: 0.82 });
      coverChanged = true;
    } catch (err) {
      coverError(err.message);
    }
    drawCover();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = readForm(form);
    const errors = {};
    if (d.name.length < 3 || d.name.length > 60) errors.name = 'Store name needs 3 to 60 characters.';
    if (!d.category) errors.category = 'Choose a category for your store.';
    const phone = (d.phone || '').replace(/[\s-]/g, '');
    if (phone && !/^(09\d{9}|\+639\d{9}|0\d{9,10})$/.test(phone)) errors.phone = 'Enter a PH mobile (09XXXXXXXXX) or landline number.';
    if (!showErrors(form, errors)) return;

    const body = {};
    if (d.name !== store.name) body.name = d.name;
    if (canChangeType && d.type && d.type !== store.type) body.type = d.type;
    if (d.category !== store.category || body.type) body.category = d.category;
    if (Number(d.etaMin) !== store.etaMin) body.etaMin = Number(d.etaMin);
    if (d.description !== (store.description || '')) body.description = d.description;
    if (phone !== (store.phone || '')) body.phone = phone;
    if (coverChanged) body.cover = values.cover;
    if (!Object.keys(body).length) { toast('No changes to save.', 'info'); go(back); return; }

    const btn = $('[data-testid=save-profile]', form);
    setLoading(btn, true, 'Saving…');
    const r = await save(body);
    setLoading(btn, false);
    if (!r.ok) {
      if (r.fields) showErrors(form, r.fields);
      if (r.fields?.cover) coverError(r.fields.cover);
      $('.form-alert', root).innerHTML = `<div class="alert alert-error" role="alert">${String(r.error || 'The store could not be saved.').replace(/[<>&]/g, '')}</div>`;
      return;
    }
    toast('Store saved. Customers see the changes right away.', 'success');
    go(back);
  });

  return null;
}
