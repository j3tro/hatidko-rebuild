// Booking chat (customer ⇄ rider, plus the store on marketplace orders).
// Messages are saved on the server; this screen polls for new ones every
// 1.5 s while open (sync also flags new messages app-wide).
import { $ } from '../core/html.js';
import { state, subscribe } from '../core/store.js';
import { go } from '../core/router.js';
import { getMessages, sendMessage, lastMessageId, setOpenThread } from '../core/comms.js';
import { getBooking, statusLabel, SERVICE_NAMES } from '../models/bookings.js';
import { chatScreenView, messagesView, quickReplies } from '../views/comms.js';
import { placeCall } from './call.js';
import { toast, requireAuth } from './ui.js';

const POLL_MS = 1500;

function backPath(app, id) {
  if (app === 'driver') {
    const b = getBooking(id);
    return b && !['completed', 'cancelled', 'no_rider_found'].includes(b.status) ? '/driver/active' : '/driver/trips';
  }
  if (app === 'vendor') return '/vendor/orders';
  return `/booking/${id}`;
}

/** Route handler factory: one per app (customer, driver, vendor). */
export const mountChat = (app) => (root, { params }) => {
  const id = params.id;
  if (app === 'customer') { if (!requireAuth(`#/chat/${id}`)) return undefined; } else if (state.session?.role !== app) { go(`/${app}/signin`, null, { replace: true }); return undefined; }

  document.body.classList.add('chat-mode');
  setOpenThread(id);
  let me = null;
  let parties = [];
  let msgs = [];
  let lastId = 0;
  let reads = {};
  let closed = null;
  let callsOn = false;
  let pending = [];
  let destroyed = false;
  let timer = null;
  let busy = false;
  let shell = false;
  let seq = 0;

  root.innerHTML = '<div class="chat-screen"><div class="chat-boot"><span class="map-spinner" aria-hidden="true"></span><span>Opening chat…</span></div></div>';

  const peers = () => parties.filter((p) => p.party !== me);
  const log = () => $('[data-chat-log]', root);

  function drawShell() {
    const b = getBooking(id);
    const others = peers();
    const one = others.length === 1 ? others[0] : null;
    const title = one ? one.name : others.length ? (b?.service === 'order' ? 'Order chat' : 'Booking chat') : 'Chat';
    const service = SERVICE_NAMES[b?.service] || 'Booking';
    root.innerHTML = String(chatScreenView({
      title,
      subtitle: one ? `${one.label} · ${service} ${id}` : `${others.map((p) => `${p.name} (${p.label})`).join(' · ')}`,
      initial: (one?.name || title)[0],
      tags: others.some((p) => p.bot) ? ['Simulated'] : [],
      callable: callsOn ? others : [],
      quick: quickReplies(me, b),
      bookingLink: `#${backPath(app, id)}`,
      stage: b ? `${statusLabel(b)} · ${id}` : `Booking ${id}`,
    }));
    shell = true;
    wire();
  }

  function drawList(forceBottom = false) {
    const el = log();
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    const seenId = Math.max(0, ...Object.values(reads));
    el.innerHTML = String(messagesView(msgs, { me, multi: parties.length > 2, seenId, pending }));
    if (forceBottom || near) el.scrollTop = el.scrollHeight;
    const why = $('[data-chat-closed]', root);
    why.hidden = !closed;
    why.textContent = closed || '';
    $('[data-chat-form]', root).classList.toggle('is-closed', Boolean(closed));
    $('#chat-input', root).disabled = Boolean(closed);
    $('[data-chat-quick]', root).hidden = Boolean(closed);
    updateSend();
  }

  const updateSend = () => { const t = $('#chat-input', root); $('.chat-send', root).disabled = Boolean(closed) || !t.value.trim(); };

  async function load(force = false) {
    if (busy && !force) return;
    busy = true;
    const my = ++seq;
    const r = await getMessages(id, lastId);
    busy = false;
    if (destroyed || my !== seq) return;
    if (!r.ok) {
      if (!shell) root.innerHTML = `<div class="chat-screen"><div class="chat-boot is-error"><strong>Chat unavailable</strong><span>${r.error || 'This booking was not found.'}</span><a class="btn btn-primary" href="#${backPath(app, id)}">Go back</a></div></div>`;
      return;
    }
    const first = !shell;
    me = r.me;
    const partiesChanged = JSON.stringify(r.parties) !== JSON.stringify(parties) || r.calls !== callsOn;
    parties = r.parties; reads = r.reads || {}; closed = r.closed; callsOn = r.calls;
    const known = new Set(msgs.map((m) => m.id));
    const fresh = r.messages.filter((m) => !known.has(m.id));
    if (fresh.length) { msgs = [...msgs, ...fresh].sort((a, b) => a.id - b.id); lastId = Math.max(lastId, ...fresh.map((m) => m.id)); }
    if (first || partiesChanged) { const draft = $('#chat-input', root)?.value || ''; drawShell(); if (draft) $('#chat-input', root).value = draft; }
    drawList(first || fresh.some((m) => m.from === me));
    if (first) $('#chat-input', root)?.focus({ preventScroll: true });
  }

  async function send(text, key = `p${Date.now()}`) {
    const body = text.trim();
    if (!body || closed) return;
    const existing = pending.find((p) => p.key === key);
    if (existing) existing.failed = false; else pending.push({ key, body, failed: false });
    drawList(true);
    const r = await sendMessage(id, body);
    if (destroyed) return;
    if (r.ok) {
      pending = pending.filter((p) => p.key !== key);
      if (!msgs.some((m) => m.id === r.message.id)) msgs = [...msgs, r.message].sort((a, b) => a.id - b.id);
      drawList(true);
      setTimeout(() => load(), 400);
    } else {
      const p = pending.find((x) => x.key === key);
      if (r.status === 409 || r.status === 422) { pending = pending.filter((x) => x.key !== key); toast(r.error, 'error'); load(true); } else if (p) p.failed = true;
      drawList();
    }
  }

  function call(to) {
    const p = peers().find((x) => x.party === to) || peers()[0];
    if (!p) return;
    if (p.bot) { toast(`${p.name} is a simulated ${p.label.toLowerCase()}, so voice calls are not available. Send a message instead.`, 'info'); return; }
    placeCall(id, p.party);
  }

  function wire() {
    const form = $('[data-chat-form]', root);
    const input = $('#chat-input', root);
    const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 132)}px`; updateSend(); };
    input.addEventListener('input', grow);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value;
      if (!text.trim()) return;
      input.value = '';
      grow();
      send(text);
      input.focus();
    });
  }

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    if (a === 'chat-back') { if (history.length > 1) history.back(); else go(backPath(app, id)); }
    if (a === 'chat-quick') send(t.dataset.text);
    if (a === 'chat-retry') { const p = pending.find((x) => x.key === t.dataset.key); if (p) send(p.body, p.key); }
    if (a === 'chat-call') {
      const menu = $('[data-call-menu]', root);
      if (menu) { menu.hidden = !menu.hidden; return; }
      call(peers()[0]?.party);
    }
    if (a === 'chat-call-to') { $('[data-call-menu]', root).hidden = true; call(t.dataset.to); }
  });
  const onKey = (e) => { if (e.key === 'Escape') { const m = $('[data-call-menu]', root); if (m && !m.hidden) m.hidden = true; } };
  document.addEventListener('keydown', onKey);

  // New message flagged by sync → fetch now instead of waiting for the next poll.
  const unsub = subscribe(() => { if (lastMessageId(id) > lastId) load(); });
  const loop = async () => { await load(); if (!destroyed) timer = setTimeout(loop, document.visibilityState === 'hidden' ? POLL_MS * 4 : POLL_MS); };
  loop();

  return () => {
    destroyed = true;
    clearTimeout(timer);
    unsub();
    document.removeEventListener('keydown', onKey);
    setOpenThread(null);
    document.body.classList.remove('chat-mode');
  };
};
