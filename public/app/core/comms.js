// Chat and call plumbing shared by the customer, driver and vendor apps.
// The server keeps every message and the call state; /sync brings
// `comms: { chat: { [bookingId]: { unread, last } }, call }` every ~2 s.
import { api, fetchBlobUrl } from './api.js';
import { state, subscribe } from './store.js';

export const getMessages = (bookingId, after = 0) => api.get(`comms/${encodeURIComponent(bookingId)}/messages?after=${after}`);
export const sendMessage = (bookingId, body, photo) => api.post(`comms/${encodeURIComponent(bookingId)}/messages`, photo ? { body, photo } : { body });

/** Chat photos are private to the booking's parties: load once, keep the object URL. */
const photoCache = new Map();
export function chatPhotoUrl(bookingId, messageId) {
  const key = `${bookingId}/${messageId}`;
  if (!photoCache.has(key)) {
    const p = fetchBlobUrl(`comms/${encodeURIComponent(bookingId)}/photos/${messageId}`);
    photoCache.set(key, p);
    p.then((url) => { if (!url) photoCache.delete(key); });
  }
  return photoCache.get(key);
}
export const requestCall = (bookingId, to) => api.post(`comms/${encodeURIComponent(bookingId)}/calls`, to ? { to } : {});
export const answerCall = (id) => api.post(`comms/calls/${id}/answer`, {});
export const hangUpCall = (id) => api.post(`comms/calls/${id}/hangup`, {});
export const callToken = (id) => api.get(`comms/calls/${id}/token`);

export const unread = (bookingId) => state.comms?.chat?.[bookingId]?.unread || 0;
export const lastMessageId = (bookingId) => state.comms?.chat?.[bookingId]?.last || 0;
export const currentCall = () => state.comms?.call || null;

/** Chat page for the signed-in app. */
export function chatHref(bookingId) {
  const r = state.session?.role;
  return `#${r === 'driver' ? '/driver' : r === 'vendor' ? '/vendor' : ''}/chat/${encodeURIComponent(bookingId)}`;
}

/** Chat currently open on screen (no "new message" toast for it). */
let openThread = null;
export const setOpenThread = (id) => { openThread = id; };

/**
 * Keep unread badges on every chat button current, without re-rendering pages:
 * buttons carry `data-chat-for="<bookingId>"`.
 */
function paintBadges() {
  document.querySelectorAll('[data-chat-for]').forEach((btn) => {
    const n = unread(btn.dataset.chatFor);
    let dot = btn.querySelector('.chat-badge');
    if (!n) { dot?.remove(); btn.removeAttribute('data-unread'); return; }
    if (!dot) { dot = document.createElement('span'); dot.className = 'chat-badge'; btn.append(dot); }
    dot.textContent = n > 9 ? '9+' : String(n);
    btn.dataset.unread = String(n);
    const base = btn.dataset.label || btn.getAttribute('aria-label') || 'Messages';
    btn.dataset.label = base;
    btn.setAttribute('aria-label', `${base} (${n} unread)`);
  });
}

let seen = {};
let primed = false;
let started = false;
let notify = () => {};

/** Called once from main.js. `onNew(bookingId, count)` announces new messages. */
export function initComms(onNew) {
  if (started) return;
  started = true;
  notify = onNew || notify;
  let raf = 0;
  subscribe(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(paintBadges); // after the page has re-rendered
    const chat = state.comms?.chat || {};
    for (const [id, c] of Object.entries(chat)) {
      const was = seen[id] || 0;
      if (primed && c.last > was && c.unread && id !== openThread) notify(id, c.unread);
      seen[id] = Math.max(was, c.last);
    }
    if (!state.session) { seen = {}; }
  });
  // Pages rendered between syncs (route changes) get their badges too.
  window.addEventListener('hashchange', () => setTimeout(paintBadges, 0));
}

/** First sync sets the baseline, so old unread messages don't pop a toast. */
export function primeComms() {
  for (const [id, c] of Object.entries(state.comms?.chat || {})) seen[id] = c.last;
  primed = true;
}
