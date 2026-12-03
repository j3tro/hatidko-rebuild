import { html, icon } from '../core/html.js';
import { peso, dateTime } from '../core/format.js';
import { pageHead, field, alertBox } from './components.js';

const LEGACY = [
  { path: '/wallet', icon: 'wallet', title: 'HatidKo Wallet', body: 'Check balance and top up through GCash.' },
  { path: '/track', icon: 'link', title: 'Track a delivery link', body: 'Follow a delivery using its tracking code.' },
  { path: '/history', icon: 'history', title: 'My Activity', body: 'Bookings, orders, ratings and receipts.' },
  { path: '/profile', icon: 'user', title: 'Profile and saved places', body: 'Your details and favorite addresses.' },
  { path: '/market?tab=food', icon: 'bowl', title: 'Food delivery', body: 'Meals from local kitchens (Marketplace → Food).' },
  { path: '/market?tab=items', icon: 'store', title: 'Shop items', body: 'Gadgets, home, beauty and more (Marketplace → Items).' },
];
const CONCEPTS = [
  { icon: 'calendar', title: 'Pasundo (scheduled pickup)', body: 'Book a recurring school or office pickup ahead of time.' },
  { icon: 'receipt', title: 'Bills Pay', body: 'Pay electricity, water and internet bills through a rider.' },
];

export function servicesView() {
  return html`${pageHead('Other Services', { sub: 'More ways HatidKo can help', back: '#/' })}
  <section class="section">
    <h2 class="label-head">Available in HatidKo</h2>
    <ul class="svc-list">${LEGACY.map((s) => html`<li><a class="svc" href="#${s.path}"><span class="svc-ico">${icon(s.icon)}</span><span><strong>${s.title}</strong><small>${s.body}</small></span>${icon('chev')}</a></li>`)}</ul>
  </section>
  <section class="section">
    <h2 class="label-head">Coming soon <span class="concept-badge">Demo concept</span></h2>
    <ul class="svc-list">${CONCEPTS.map((s) => html`<li><button type="button" class="svc is-concept" data-action="concept" data-name="${s.title}"><span class="svc-ico">${icon(s.icon)}</span><span><strong>${s.title} <span class="concept-badge">Demo concept</span></strong><small>${s.body}</small></span>${icon('chev')}</button></li>`)}</ul>
    <p class="hint">Demo concepts are proposals and are not part of the legacy HatidKo app.</p>
  </section>
  <section class="section">
    <h2 class="label-head">Partner apps</h2>
    <ul class="svc-list">
      <li><a class="svc" href="#/driver" data-testid="open-driver"><span class="svc-ico">${icon('ride')}</span><span><strong>Driver app</strong><small>Go online, accept requests, earnings</small></span>${icon('chev')}</a></li>
      <li><a class="svc" href="#/vendor" data-testid="open-vendor"><span class="svc-ico">${icon('store')}</span><span><strong>Vendor app</strong><small>Orders, menu, sales and store status</small></span>${icon('chev')}</a></li>
      <li><a class="svc" href="simulator.html" target="_top" data-testid="open-simulator"><span class="svc-ico">${icon('monitor')}</span><span><strong>Simulator</strong><small>Customer, vendor and driver side by side, live</small></span>${icon('chev')}</a></li>
    </ul>
  </section>
  <section class="section">
    <h2 class="label-head">About this prototype</h2>
    <ul class="svc-list">
      <li><a class="svc" href="#/credits"><span class="svc-ico">${icon('image')}</span><span><strong>Photo credits</strong><small>Sources and licences for every photo</small></span>${icon('chev')}</a></li>
      <li><button type="button" class="svc" data-action="reset" data-testid="reset-demo"><span class="svc-ico">${icon('refresh')}</span><span><strong>Reset demo</strong><small>Clear cart, bookings and sign-in in every open HatidKo tab</small></span>${icon('chev')}</button></li>
    </ul>
  </section>`;
}

export function walletView(wallet, notice) {
  return html`${pageHead('HatidKo Wallet', { back: '#/services' })}
  <div class="stack">
    <section class="wallet-card"><small>Available balance (demo)</small><strong data-testid="wallet-balance">${peso(wallet.balance)}</strong></section>
    ${notice ? alertBox('success', notice) : ''}
    <form class="card form" id="topup-form" novalidate>
      <h2 class="card-title">Top up via GCash</h2>
      <div class="chips-row">${[100, 200, 500, 1000].map((a) => html`<button type="button" class="chip" data-action="amount" data-amount="${a}">${peso(a)}</button>`)}</div>
      ${field({ id: 'amount', label: 'Amount (₱)', type: 'number', required: true, hint: 'Minimum ₱50, maximum ₱10,000.', attrs: 'min="50" max="10000" inputmode="decimal"' })}
      ${field({ id: 'reference', label: 'GCash reference number', required: true, placeholder: '13-digit reference', hint: 'Demo only. Any 13 digits work.', attrs: 'inputmode="numeric" maxlength="13"' })}
      <p class="hint">HatidKo checks the GCash reference, then adds the money to your wallet.</p>
      <button class="btn btn-primary btn-block" type="submit">Submit top-up</button>
    </form>
    <section class="card" data-wallet-activity><h2 class="card-title">Wallet activity</h2>
      ${wallet.logs.length ? html`<ul class="plain-list" data-testid="wallet-logs">${wallet.logs.map((l) => html`<li><span>${l.type === 'adjustment' ? (l.amount < 0 ? 'Deducted by HatidKo' : 'Added by HatidKo') : 'Wallet top-up'} · ${peso(Math.abs(l.amount))}
          <small class="muted block">${dateTime(l.at)}${l.note && (l.type === 'adjustment' || l.status === 'Rejected') ? ` · ${l.note}` : ''}</small></span>
        <span class="pill pill-${l.status === 'Approved' ? 'ok' : l.status === 'Rejected' ? 'bad' : 'live'}">${l.status === 'Pending verification' ? 'Waiting for approval' : l.status}</span></li>`)}</ul>` : html`<p class="muted">No top-ups yet.</p>`}
    </section>
  </div>`;
}

export function trackView(result, code) {
  return html`${pageHead('Track a delivery', { back: '#/services' })}
  <form class="card form" id="track-form" novalidate>
    ${field({ id: 'code', label: 'Tracking code', value: code || '', placeholder: 'e.g. PD-SEED2', required: true, hint: 'Find it in your SMS or booking details. Try PD-SEED2.' })}
    <button class="btn btn-primary btn-block" type="submit">Track</button>
  </form>
  ${result === 'missing' ? alertBox('error', 'We could not find a delivery with that code. Check the code and try again.') : ''}`;
}

export function profileView(session, places) {
  return html`${pageHead('Profile', { back: '#/services' })}
  <div class="stack">
    <section class="card profile-card"><span class="avatar lg">${session.firstName[0]}</span><div><strong>${session.firstName} ${session.lastName}</strong><small class="muted block">${session.contact}</small><small class="muted block">Customer · Active</small></div></section>
    <section class="card"><h2 class="card-title">Saved places</h2>
      <ul class="plain-list" data-testid="saved-places">${places.map((p, i) => html`<li><span>${icon('pin')} <strong>${p.label}</strong> <small class="muted">${p.address}</small></span><button class="icon-btn" type="button" data-action="del-place" data-i="${i}" aria-label="${`Delete ${p.label}`}">${icon('trash')}</button></li>`)}</ul>
      <form id="place-form" class="form" novalidate>
        <div class="grid-2">${field({ id: 'label', label: 'Label', placeholder: 'Home, Work…', required: true })}${field({ id: 'address', label: 'Address', placeholder: 'Street, barangay, city', required: true, attrs: 'list="places"' })}</div>
        <button class="btn btn-soft btn-block" type="submit">${icon('plus')} Save place</button>
      </form>
    </section>
  </div>`;
}

export function creditsView(photos) {
  const list = Object.entries(photos);
  return html`${pageHead('Photo credits', { sub: `${list.length} photos from Wikimedia Commons`, back: '#/services' })}
  <p class="muted pad">Photos represent product categories and storefronts. Vendors and products are fictional demo data. The HatidKo logo is copied from the legacy project's assets.</p>
  <ul class="credit-list">${list.map(([slot, p]) => html`<li>
    <img src="${p.file}" alt="" loading="lazy" width="64" height="64">
    <div><strong>${p.title.replace(/^File:/, '')}</strong><small>${p.author} · <a href="${p.licenseUrl || p.source}" target="_blank" rel="noopener">${p.license}</a> · <a href="${p.source}" target="_blank" rel="noopener">Source</a></small><small class="muted">Used for: ${slot}</small></div>
  </li>`)}</ul>`;
}
