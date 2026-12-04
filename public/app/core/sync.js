// Live sync with the server. Replaces the prototype's BroadcastChannel: every
// open app polls GET /api/v1/sync, so customer, vendor and driver apps share
// bookings across tabs, browsers and devices. The server decides what each
// signed-in actor may see; this module copies it into the store.
import { api } from './api.js';
import { state, update } from './store.js';
import { applyRates, pricingRev } from '../models/pricing.js';

const POLL_MS = 2000;
const listeners = { catalog: new Set() };
let timer = null;
let inflight = null;
let catalogRev = 0;

export const setCatalogRev = (rev) => { catalogRev = Math.max(catalogRev, Number(rev) || 0); };
/** Called with { stores, products } patches when vendors change the catalog. */
export const onCatalogChanges = (fn) => { listeners.catalog.add(fn); return () => listeners.catalog.delete(fn); };

/** Apply a sync payload (or any response carrying the same keys) to the store. */
export function applySync(p) {
  if (!p || !p.ok) return;
  const catalog = p.catalog && (Object.keys(p.catalog.stores || {}).length || Object.keys(p.catalog.products || {}).length || (p.catalog.removed || []).length) ? p.catalog : null;
  update((s) => {
    s.session = p.session || null;
    s.bookings = Array.isArray(p.bookings) ? p.bookings : [];
    s.hints = p.hints || {};
    s.presence = p.presence || [];
    if (p.sim) s.sim = p.sim;
    if (p.pricing) { applyRates(p.pricing); s.pricingRev = String(p.pricing.rev); }
    if (p.wallet) s.wallet = p.wallet;
    s.comms = p.comms || { chat: {}, call: null };
    s.admin = p.admin || { pending: { wallet: 0, credit: 0 } };
    if (p.driver) s.driver = p.driver;
    else if (s.session?.role !== 'driver') s.driver = { online: false, prefs: { ride: true, padala: true, pabili: true, order: true }, declined: [], payouts: [] };
    if (catalog) { listeners.catalog.forEach((fn) => fn(catalog)); s.catalogRev += 1; }
    s.syncedAt = Date.now();
    s.offline = false;
  });
  if (p.rev) setCatalogRev(p.rev);
}

/** Poll now (coalesces concurrent calls). Resolves with the payload. */
export function syncNow() {
  if (inflight) return inflight;
  inflight = api.get(`sync?catalogSince=${catalogRev}&pricingRev=${encodeURIComponent(pricingRev())}`).then((p) => {
    if (p.ok) applySync(p);
    else if (p.network && !state.offline) update((s) => { s.offline = true; });
    return p;
  }).finally(() => { inflight = null; });
  return inflight;
}

export function startSync() {
  if (timer) return;
  const loop = async () => {
    await syncNow();
    timer = setTimeout(loop, document.visibilityState === 'hidden' ? POLL_MS * 3 : POLL_MS);
  };
  timer = setTimeout(loop, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
}

/** Insert or replace one booking returned by a mutation, before the next poll. */
export function upsertBooking(b) {
  if (!b?.id) return;
  update((s) => {
    const i = s.bookings.findIndex((x) => x.id === b.id);
    if (i < 0) s.bookings.unshift(b); else s.bookings[i] = b;
  });
}

/** Presence of open driver/vendor apps (from the server). */
export const presences = () => state.presence || [];
