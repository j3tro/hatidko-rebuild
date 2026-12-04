// Admin console: products (badges, real counts and ratings) and review moderation.
import { $, $$, html, icon } from '../core/html.js';
import {
  listProducts, getAdminProduct, saveBadges, saveBadgeRules, recalculateProducts, moderateReview, deleteReview,
} from '../models/admin.js';
import { adminProductsView, productRows, productMatches, sortProducts, adminProductView } from '../views/admin-products.js';
import { toast, confirmDialog, formDialog, requireRole, showErrors, setLoading, readForm } from './ui.js';

const failed = (root, msg) => {
  root.innerHTML = String(html`<div class="alert alert-error" role="alert">${icon('alert')}<div>${msg || 'Could not load this page.'}</div></div>`);
};
const filters = { q: '', f: 'all', type: '', sort: 'ordered' };
const PAGE = 60;

export function mountAdminProducts(root) {
  if (!requireRole('admin')) return;
  let data = null;
  let shown = PAGE;
  let alive = true;
  const draw = () => {
    if (!data) return;
    const list = sortProducts(data.products.filter((p) => productMatches(p, filters, data.rules)), filters.sort);
    $('[data-product-list]', root).innerHTML = String(productRows(list, data.products.length, { rules: data.rules, canEdit: data.canEdit, shown }));
  };
  const load = async () => {
    const r = await listProducts();
    if (!alive) return;
    if (!r.ok) { failed(root, r.error); return; }
    const first = !data;
    data = r;
    if (first) {
      root.innerHTML = adminProductsView({ f: filters, rules: r.rules, canEdit: r.canEdit });
      wire();
    }
    draw();
  };
  root.innerHTML = '<div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading…</div>';
  load();

  function wire() {
    $('#pr-q', root).addEventListener('input', (e) => { filters.q = e.target.value; shown = PAGE; draw(); });
    $('#pr-sort', root).addEventListener('change', (e) => { filters.sort = e.target.value; draw(); });
    const form = $('[data-testid=badge-rules-form]', root);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = readForm(form);
      const btn = $('[data-testid=save-rules]', form);
      setLoading(btn, true, 'Saving…');
      const r = await saveBadgeRules({ popularMin: Number(d.popularMin), newDays: Number(d.newDays) });
      setLoading(btn, false);
      if (!r.ok) { showErrors(form, Object.fromEntries(Object.entries(r.fields || {}).filter(([, v]) => v))); toast(r.error, 'error'); return; }
      data.rules = r.rules;
      showErrors(form, {});
      toast('Badge rules saved. Customers see them after their next reload.', 'success');
      draw();
    });
    root.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-action]');
      if (!t) return;
      const a = t.dataset.action;
      if (a === 'filter') {
        filters.f = t.dataset.f;
        shown = PAGE;
        $$('[data-action=filter]', root).forEach((c) => { c.classList.toggle('active', c === t); c.setAttribute('aria-pressed', String(c === t)); });
        draw();
      }
      if (a === 'more') { shown += PAGE; draw(); }
      if (a === 'feature') {
        const p = data.products.find((x) => x.id === t.dataset.id);
        t.disabled = true;
        const r = await saveBadges(p.id, { featured: !p.featured });
        t.disabled = false;
        if (!r.ok) { toast(r.error, 'error'); return; }
        Object.assign(p, r.product);
        toast(p.featured ? `${p.name} is featured.` : `${p.name} is no longer featured.`, 'success');
        draw();
      }
      if (a === 'recalc') {
        t.disabled = true;
        const r = await recalculateProducts();
        t.disabled = false;
        if (!r.ok) { toast(r.error, 'error'); return; }
        toast('Ordered counts and ratings recalculated from real orders and reviews.', 'success');
        load();
      }
    });
  }
  return () => { alive = false; };
}

/**
 * Hide / show / delete buttons of an admin review list. `reload()` redraws
 * the page afterwards (averages change at once).
 */
export function wireReviewActions(root, reload) {
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action^=review-]');
    if (!t) return;
    const id = Number(t.dataset.id);
    let r;
    if (t.dataset.action === 'review-hide') {
      const d = await formDialog({ title: 'Hide this review?', body: 'Customers no longer see it and it stops counting toward the rating. You can show it again later.', confirm: 'Hide review',
        fields: [{ name: 'reason', label: 'Reason (for the admin log)', value: '', attrs: 'maxlength="190" required minlength="3"' }] });
      if (!d) return;
      r = await moderateReview(id, true, d.reason);
    }
    if (t.dataset.action === 'review-show') r = await moderateReview(id, false);
    if (t.dataset.action === 'review-delete') {
      if (!(await confirmDialog({ title: 'Delete this review?', body: 'It is removed for good and the rating is recalculated.', confirm: 'Delete review', danger: true }))) return;
      r = await deleteReview(id);
    }
    if (!r) return;
    toast(r.ok ? 'Review updated. The rating was recalculated.' : r.error, r.ok ? 'success' : 'error');
    if (r.ok) reload();
  });
}

export function mountAdminProduct(root, { params }) {
  if (!requireRole('admin')) return;
  const pid = params.id;
  let alive = true;
  const render = (r) => {
    root.innerHTML = adminProductView({ p: r.product, reviews: r.reviews, breakdown: r.breakdown, audit: r.audit, rules: r.rules, canEdit: r.canEdit });
    const form = $('[data-testid=badges-form]', root);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = readForm(form);
      const body = { featured: Boolean(d.featured), featuredSort: Number(d.featuredSort || 0), newUntil: d.newUntil || '' };
      const btn = $('[data-testid=save-badges]', form);
      setLoading(btn, true, 'Saving…');
      const res = await saveBadges(pid, body);
      setLoading(btn, false);
      if (!res.ok) { if (res.fields) showErrors(form, res.fields); toast(res.error, 'error'); return; }
      toast('Badges saved. Customers see them right away.', 'success');
      render(res);
    });
  };
  const load = async () => {
    const r = await getAdminProduct(pid);
    if (!alive) return;
    if (!r.ok) { failed(root, r.status === 404 ? 'This product no longer exists.' : r.error); return; }
    render(r);
  };
  root.innerHTML = '<div class="admin-loading" role="status"><span class="load-dots"><i></i><i></i><i></i></span> Loading…</div>';
  load();
  wireReviewActions(root, load);
  return () => { alive = false; };
}
