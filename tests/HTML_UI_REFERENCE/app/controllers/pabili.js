import { $, $$ } from '../core/html.js';
import { go } from '../core/router.js';
import { peso } from '../core/format.js';
import { PABILI, simulateRoute, pabiliCharges } from '../models/pricing.js';
import { isSignedIn } from '../models/session.js';
import { pabiliFormView, pabiliReviewView, itemRow } from '../views/pabili.js';
import { readForm, showErrors, toast } from './ui.js';
import { routeErrors, confirmBooking } from './booking-shared.js';

const blank = () => ({ items: [{ name: '', qty: 1 }], store: '', pickup: '', dropoff: '', budget: '', notes: '', payment: 'cash' });
let draft = blank();

const collectItems = (root) => $$('[data-row]', root).map((row) => ({
  name: $('input[name=item]', row).value.trim(),
  qty: Math.max(1, Number($('input[name=qty]', row).value) || 1),
}));

export function mountPabili(root, { query }) {
  if (query.step === 'review' && draft.dropoff) return review(root);
  root.innerHTML = pabiliFormView(draft);
  const form = $('#pabili-form', root);
  const list = $('#items', root);

  const renumber = () => {
    const items = collectItems(root);
    list.innerHTML = items.map((it, i) => itemRow(it, i)).join('');
    $('#item-count', root).textContent = `${items.length}/${PABILI.maxItems} items`;
    $('[data-action=add-item]', root).disabled = items.length >= PABILI.maxItems;
  };

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    if (t.dataset.action === 'add-item') {
      const items = collectItems(root);
      if (items.length >= PABILI.maxItems) { toast(`You can add up to ${PABILI.maxItems} items per Pabili.`, 'error'); return; }
      items.push({ name: '', qty: 1 });
      list.innerHTML = items.map((it, i) => itemRow(it, i)).join('');
      renumber();
      $(`#item-${items.length - 1}`, root).focus();
    }
    if (t.dataset.action === 'remove-item') {
      const rows = $$('[data-row]', root);
      if (rows.length === 1) { $('input[name=item]', rows[0]).value = ''; return; }
      t.closest('[data-row]').remove();
      renumber();
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = readForm(form);
    const items = collectItems(root).filter((it) => it.name);
    const errors = routeErrors(d, { fromMsg: 'Enter the store area or pickup point.', toMsg: 'Enter your delivery address.' });
    const budget = d.budget === '' ? 0 : Number(d.budget);
    const itemsErr = $('#items-err', root);
    itemsErr.hidden = items.length > 0;
    itemsErr.textContent = items.length ? '' : 'Add at least one item to your shopping list.';
    if (d.payment === 'gcash' && !(budget > 0)) errors.budget = 'An estimated item budget is required when using Pabili GCash.';
    if (budget < 0) errors.budget = 'Budget cannot be negative.';
    if (budget > PABILI.maxPurchase) errors.budget = `The estimated item budget exceeds the current Pabili maximum of ${peso(PABILI.maxPurchase)}.`;
    const ok = showErrors(form, errors);
    if (!items.length) { $('#item-0', root)?.focus(); return; }
    if (!ok) return;
    draft = { ...draft, ...d, budget, items };
    go('/pabili', { step: 'review' });
  });
}

function review(root) {
  const route = simulateRoute(draft.pickup, draft.dropoff);
  root.innerHTML = pabiliReviewView(draft, route, isSignedIn());
  $('[data-action=confirm]', root).addEventListener('click', () => {
    const c = pabiliCharges(route.km, draft.budget);
    confirmBooking({
      root, service: 'pabili', reviewHash: '#/pabili?step=review',
      data: { items: draft.items.map((i) => `${i.name} × ${i.qty}`), store: draft.store, pickup: draft.pickup, dropoff: draft.dropoff, budget: draft.budget, notes: draft.notes, payment: draft.payment, km: route.km, minutes: route.minutes, charges: c, total: c.total },
      onDone: () => { draft = blank(); },
    });
  });
}

export const resetPabiliDraft = () => { draft = blank(); };
