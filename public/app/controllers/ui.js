// Controller helpers shared by every page: toasts, dialogs, forms, auth guard.
import { $, $$, escapeHtml } from '../core/html.js';
import { go, currentHash } from '../core/router.js';
import { isSignedIn, role } from '../models/session.js';

let toastTimer;
export function toast(message, kind = 'info') {
  const el = $('#toast');
  el.className = `toast show toast-${kind}`;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 2800);
}

/** Accessible confirm dialog using <dialog>. Resolves true/false. */
export function confirmDialog({ title, body, confirm = 'Confirm', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const dlg = $('#dialog');
    dlg.innerHTML = `<form method="dialog" class="dlg">
      <h2 id="dlg-title">${escapeHtml(title)}</h2><p>${escapeHtml(body)}</p>
      <div class="dlg-actions">
        <button value="no" class="btn btn-ghost">${escapeHtml(cancel)}</button>
        <button value="yes" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-testid="dialog-confirm">${escapeHtml(confirm)}</button>
      </div></form>`;
    dlg.setAttribute('aria-labelledby', 'dlg-title');
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes'), { once: true });
    dlg.showModal();
  });
}

export function readForm(form) {
  const data = {};
  new FormData(form).forEach((v, k) => { data[k] = typeof v === 'string' ? v.trim() : v; });
  $$('input[type=checkbox]', form).forEach((c) => { data[c.name] = c.checked; });
  return data;
}

/** Show field errors; focuses the first invalid field. Returns true when valid. */
export function showErrors(form, errors) {
  $$('.field', form).forEach((f) => {
    f.classList.remove('has-error');
    const input = $('input,select,textarea', f);
    if (input) input.removeAttribute('aria-invalid');
    const err = $('.err', f);
    if (err) { err.hidden = true; err.textContent = ''; }
  });
  const keys = Object.keys(errors);
  keys.forEach((k) => {
    const input = form.elements[k];
    const el = input && (input.closest ? input : input[0]);
    const f = el?.closest?.('.field');
    if (!f) return;
    f.classList.add('has-error');
    el.setAttribute('aria-invalid', 'true');
    const err = $('.err', f);
    if (err) { err.hidden = false; err.textContent = errors[k]; }
  });
  if (keys.length) {
    const first = form.elements[keys[0]];
    (first?.focus ? first : first?.[0])?.focus();
  }
  return keys.length === 0;
}

export function setLoading(btn, loading, label = 'Please wait…') {
  if (!btn) return;
  if (loading) { btn.dataset.label = btn.innerHTML; btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>${escapeHtml(label)}`; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
  else { btn.innerHTML = btn.dataset.label || btn.innerHTML; btn.disabled = false; btn.removeAttribute('aria-busy'); }
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Redirect guests to Sign In and come back to `next` (defaults to this page). */
export function requireAuth(next = currentHash()) {
  if (isSignedIn()) return true;
  toast('Please sign in to continue.', 'info');
  go('/signin', { next });
  return false;
}

/** Image fallback: swap broken images for a neutral placeholder. */
export function wireImageFallbacks(root) {
  $$('img[data-fallback]', root).forEach((imgEl) => {
    if (imgEl.dataset.wired) return;
    imgEl.dataset.wired = '1';
    // Lazy photos fade in over a shimmer once they arrive (only while still loading).
    if (!(imgEl.complete && imgEl.naturalWidth > 0)) {
      imgEl.classList.add('img-wait');
      imgEl.addEventListener('load', () => imgEl.classList.remove('img-wait'), { once: true });
    }
    const swap = () => {
      const span = document.createElement('span');
      span.className = `${imgEl.className} img-fallback`;
      span.setAttribute('role', 'img');
      span.setAttribute('aria-label', imgEl.alt || 'Image unavailable');
      span.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-image"></use></svg>';
      imgEl.replaceWith(span);
    };
    if (imgEl.complete && imgEl.naturalWidth === 0 && imgEl.currentSrc) swap();
    else imgEl.addEventListener('error', swap, { once: true });
  });
}

/** Driver/vendor guard: send to that app's sign-in and come back afterwards. */
export function requireRole(app, next = currentHash()) {
  if (role() === app) return true;
  go(`/${app}/signin`, { next });
  return false;
}

/**
 * Accessible input dialog. `fields` = [{ name, label, type, value, options, hint, attrs }].
 * `validate(data)` returns { field: message }. Resolves the data, or null when cancelled.
 */
export function formDialog({ title, body = '', fields, confirm = 'Save', validate = () => ({}) }) {
  return new Promise((resolve) => {
    const dlg = $('#dialog');
    const input = (f) => f.options
      ? `<select id="dlg-${f.name}" name="${f.name}">${f.options.map((o) => `<option value="${escapeHtml(o.value ?? o)}" ${String(o.value ?? o) === String(f.value) ? 'selected' : ''}>${escapeHtml(o.label ?? o)}</option>`).join('')}</select>`
      : f.type === 'checkbox'
        ? ''
        : `<input id="dlg-${f.name}" name="${f.name}" type="${f.type || 'text'}" value="${escapeHtml(f.value ?? '')}" ${f.attrs || ''}>`;
    dlg.innerHTML = `<form class="dlg" novalidate>
      <h2 id="dlg-title">${escapeHtml(title)}</h2>${body ? `<p>${escapeHtml(body)}</p>` : ''}
      ${fields.map((f) => f.type === 'checkbox'
        ? `<div class="field"><label class="check"><input type="checkbox" name="${f.name}" id="dlg-${f.name}"> ${escapeHtml(f.label)}</label><p class="err" id="dlg-${f.name}-err" hidden></p></div>`
        : `<div class="field"><label for="dlg-${f.name}">${escapeHtml(f.label)}</label>${input(f)}${f.hint ? `<p class="hint">${escapeHtml(f.hint)}</p>` : ''}<p class="err" id="dlg-${f.name}-err" hidden></p></div>`).join('')}
      <div class="dlg-actions">
        <button type="button" value="no" class="btn btn-ghost" data-dlg="cancel">Cancel</button>
        <button type="submit" class="btn btn-primary" data-testid="dialog-confirm">${escapeHtml(confirm)}</button>
      </div></form>`;
    dlg.setAttribute('aria-labelledby', 'dlg-title');
    const form = $('form', dlg);
    let result = null;
    $('[data-dlg=cancel]', dlg).addEventListener('click', () => dlg.close());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = readForm(form);
      if (!showErrors(form, validate(data))) return;
      result = data;
      dlg.close();
    });
    dlg.addEventListener('close', () => resolve(result), { once: true });
    dlg.showModal();
    $('input,select', dlg)?.focus();
  });
}
