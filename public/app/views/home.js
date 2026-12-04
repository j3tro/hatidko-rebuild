import { html, icon } from '../core/html.js';
import { href } from '../core/router.js';
import { productCard, storeCard, emptyState } from './components.js';
import { bookingRow } from './activity.js';

const TILES = [
  { path: '/ride', icon: 'ride', label: 'Ride', sub: 'Motor, e-bike, car', tone: 'g' },
  { path: '/pabili', icon: 'bag', label: 'Pabili', sub: 'We buy it for you', tone: 'o' },
  { path: '/market', icon: 'store', label: 'Marketplace', sub: 'Food & items', tone: 'o' },
  { path: '/padala', icon: 'box', label: 'Padala', sub: 'Send parcels', tone: 'g' },
];

export function homeView({ session, recent, stores, products, featured = [], fresh = [], getStore, qtyOf }) {
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Magandang umaga' : hour < 18 ? 'Magandang hapon' : 'Magandang gabi';
  return html`<section class="hero" data-testid="home">
    <div class="hero-text">
      <p class="eyebrow">${greet}${session ? `, ${session.firstName}` : ''}!</p>
      <h1>Saan tayo ngayon?</h1>
      <p>Rides, Pabili, Padala and local shops in one app.</p>
    </div>
    <a class="hero-search" href="${href('/market', { focus: '1' })}" data-testid="home-search">${icon('search')}<span>Search food and items…</span></a>
  </section>

  <nav class="tiles" aria-label="Services">${TILES.map((t) => html`
    <a class="tile tone-${t.tone}" href="#${t.path}"><span class="tile-ico">${icon(t.icon)}</span><strong>${t.label}</strong><small>${t.sub}</small></a>`)}
    <a class="tile tone-n" href="#/services"><span class="tile-ico">${icon('grid')}</span><strong>More</strong><small>Wallet, tracking</small></a>
  </nav>

  <section class="section">
    <div class="section-head"><h2>Recent activity</h2>${session ? html`<a href="#/history">See all</a>` : ''}</div>
    ${session
      ? (recent.length ? html`<ul class="act-list">${recent.map(bookingRow)}</ul>` : emptyState({ iconName: 'history', title: 'No bookings yet', body: 'Your rides, Pabili, Padala and orders will show up here.' }))
      : html`<div class="card cta-card"><div><strong>Sign in to see your bookings</strong><p class="muted">Track rides, parcels and orders in one place.</p></div><a class="btn btn-primary" href="${href('/signin', { next: '#/' })}">Sign In</a></div>`}
  </section>

  ${featured.length ? html`<section class="section" data-testid="home-featured">
    <div class="section-head"><h2>Featured</h2><a href="#/market">Browse</a></div>
    <div class="p-grid">${featured.map((p) => productCard(p, getStore(p.vendorId), qtyOf(p.id)))}</div>
  </section>` : ''}

  ${stores.length ? html`<section class="section">
    <div class="section-head"><h2>Featured stores</h2><a href="#/market">Browse</a></div>
    <div class="h-scroll" role="list">${stores.map((s) => html`<div role="listitem">${storeCard(s)}</div>`)}</div>
  </section>` : ''}

  ${products.length ? html`<section class="section" data-testid="home-popular">
    <div class="section-head"><h2>Most ordered</h2><a href="${href('/market', { sort: 'popular' })}">More</a></div>
    <div class="p-grid">${products.map((p) => productCard(p, getStore(p.vendorId), qtyOf(p.id)))}</div>
  </section>` : ''}

  ${fresh.length ? html`<section class="section" data-testid="home-new">
    <div class="section-head"><h2>New on HatidKo</h2><a href="${href('/market', { sort: 'newest' })}">More</a></div>
    <div class="p-grid">${fresh.map((p) => productCard(p, getStore(p.vendorId), qtyOf(p.id)))}</div>
  </section>` : ''}`;
}
