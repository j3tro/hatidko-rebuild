// Ranked horizontal bar chart in plain HTML: one series, one hue, the value
// at the tip of each bar, a tooltip on hover/focus and a screen-reader table.
import { html, icon } from '../core/html.js';

/**
 * rows: [{ label, sub?, value, href?, tip: [lines] }] (already ranked, largest first).
 * unit: (n) => 'N bookings' for the accessible label and table.
 */
export function hbarChart({ id, title, sub, rows, unit, emptyText = 'Nothing here yet.' }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const any = rows.some((r) => r.value > 0);
  const row = (r, i) => {
    const pct = r.value ? Math.max(1.5, (r.value / max) * 100) : 0;
    const label = `${i + 1}. ${r.label}: ${unit(r.value)}${r.tip?.length ? `, ${r.tip.join(', ')}` : ''}`;
    const inner = html`<span class="hchart-rank" aria-hidden="true">${i + 1}</span>
      <span class="hchart-label"><span class="hchart-name">${r.label}</span>${r.sub ? html`<small>${r.sub}</small>` : ''}</span>
      <span class="hchart-track" aria-hidden="true"><span class="hchart-bar" style="${`width:${pct.toFixed(1)}%`}"></span><b class="hchart-val">${r.value}</b></span>`;
    const tip = [r.label, unit(r.value), ...(r.tip || [])].join('\n');
    return html`<li>${r.href
      ? html`<a class="hchart-row" href="${r.href}" data-tip="${tip}" aria-label="${label}" data-testid="${`${id}-row`}">${inner}</a>`
      : html`<div class="hchart-row" tabindex="0" data-tip="${tip}" aria-label="${label}" data-testid="${`${id}-row`}">${inner}</div>`}</li>`;
  };
  return html`<section class="card hchart" data-testid="${`chart-${id}`}" data-chart>
    <div class="hchart-head"><h3 class="card-title">${title}</h3>${sub ? html`<p class="muted">${sub}</p>` : ''}</div>
    ${any ? html`<ol class="hchart-rows">${rows.map(row)}</ol>
      <div class="hchart-tip" role="tooltip" hidden></div>
      <div class="sr-only"><table><caption>${title}</caption><thead><tr><th scope="col">Rank</th><th scope="col">Name</th><th scope="col">Value</th><th scope="col">Details</th></tr></thead>
        <tbody>${rows.map((r, i) => html`<tr><td>${i + 1}</td><th scope="row">${r.label}</th><td>${unit(r.value)}</td><td>${(r.tip || []).join(', ')}</td></tr>`)}</tbody></table></div>`
    : html`<p class="hchart-empty muted">${icon('info')} ${emptyText}</p>`}
  </section>`;
}

/** Tooltips for every chart under root (event delegation: wire once). */
export function wireChartTips(root) {
  const show = (row) => {
    const card = row.closest('[data-chart]');
    const tip = card?.querySelector('.hchart-tip');
    if (!tip) return;
    const [head, ...rest] = row.dataset.tip.split('\n');
    tip.replaceChildren();
    const b = document.createElement('strong'); b.textContent = head; tip.append(b);
    rest.forEach((l) => { const s = document.createElement('span'); s.textContent = l; tip.append(s); });
    tip.hidden = false;
    const bar = row.querySelector('.hchart-track').getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const left = Math.min(Math.max(8, bar.left - box.left), box.width - tip.offsetWidth - 8);
    let top = r.bottom - box.top + 6;
    if (top + tip.offsetHeight > box.height - 4) top = r.top - box.top - tip.offsetHeight - 6;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const hide = (row) => { const tip = row.closest('[data-chart]')?.querySelector('.hchart-tip'); if (tip) tip.hidden = true; };
  root.addEventListener('mouseover', (e) => { const row = e.target.closest('.hchart-row'); if (row) show(row); });
  root.addEventListener('mouseout', (e) => { const row = e.target.closest('.hchart-row'); if (row && !row.contains(e.relatedTarget)) hide(row); });
  root.addEventListener('focusin', (e) => { const row = e.target.closest('.hchart-row'); if (row) show(row); });
  root.addEventListener('focusout', (e) => { const row = e.target.closest('.hchart-row'); if (row) hide(row); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') root.querySelectorAll('.hchart-tip').forEach((t) => { t.hidden = true; }); });
}
