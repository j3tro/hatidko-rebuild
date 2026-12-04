// Chat and call screens (pure templates). Shared by the customer, driver and
// vendor apps; controllers/chat.js and controllers/call.js fill them in.
import { html, raw, icon } from '../core/html.js';

const TIME = new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });
export const clock = (ts) => TIME.format(new Date(ts));
function dayLabel(ts) {
  const d = new Date(ts); const t = new Date();
  const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return DAY.format(d);
}

/** Call log line from the viewer's side (the message is stored as the caller's). */
function callText(m, iCalled) {
  const dur = m.body.match(/(\d+:\d{2})$/)?.[1];
  if (dur) return iCalled ? `You called · ${dur}` : `${m.name} called · ${dur}`;
  if (/^Missed|^Cancelled/.test(m.body)) return iCalled ? (m.body.startsWith('Missed') ? 'No answer' : 'Call cancelled') : `Missed call from ${m.name}`;
  if (/^Declined/.test(m.body)) return iCalled ? 'Call declined' : `You declined ${m.name}'s call`;
  return m.body;
}

/** Quick replies per role and booking stage. */
export function quickReplies(me, b) {
  const service = b?.service;
  if (me === 'driver') {
    if (b?.status === 'in_progress') return ['Papunta na po tayo sa drop-off.', 'Traffic po, konting delay lang.', 'Nandito na po ako sa drop-off.'];
    if (service === 'pabili') return ['Nasa store na po ako.', 'Out of stock po yung isa. Ano po ang kapalit?', 'Nabili ko na po, papunta na.'];
    return ['On my way po!', 'Nandito na po ako sa pickup.', 'Saan po kayo banda? Ano po ang suot ninyo?', 'Traffic po, konting delay lang.'];
  }
  if (me === 'vendor') return ['Inihahanda na po ang order ninyo.', 'Ready na po for pickup.', 'Pasensya na, out of stock po ang isang item.'];
  if (service === 'order') return ['Hello po! Kumusta ang order ko?', 'Paki-dagdag po ng utensils.', 'Salamat po!'];
  return ['Nasaan na po kayo?', 'Nandito na po ako sa pickup point.', 'Pakitawagan po ako pagdating.', 'Salamat po!'];
}

export function chatScreenView({ title, subtitle, initial, tags = [], callable = [], quick = [], bookingLink, stage }) {
  return html`<div class="chat-screen" data-testid="chat">
    <header class="chat-head">
      <button type="button" class="icon-btn chat-back" data-action="chat-back" aria-label="Back">${icon('back')}</button>
      <span class="chat-avatar" aria-hidden="true">${initial}</span>
      <div class="chat-who">
        <h1 data-testid="chat-title">${title}</h1>
        <small>${subtitle}${tags.map((t) => html` <span class="sim-tag">${t}</span>`)}</small>
      </div>
      ${callable.length ? html`<button type="button" class="icon-btn chat-call" data-action="chat-call" aria-label="${callable.length === 1 ? `Voice call ${callable[0].name}` : 'Voice call'}" data-testid="chat-call">${icon('phone')}</button>` : ''}
    </header>
    ${callable.length > 1 ? html`<div class="chat-call-menu" data-call-menu hidden role="menu">${callable.map((p) => html`
      <button type="button" role="menuitem" data-action="chat-call-to" data-to="${p.party}">${icon('phone')}<span><strong>${p.name}</strong><small>${p.label}</small></span></button>`)}</div>` : ''}
    <a class="chat-context" href="${bookingLink}">${icon('info')}<span>${stage}</span>${icon('chev')}</a>
    <ol class="chat-log" role="log" aria-live="polite" aria-label="Messages" data-chat-log data-testid="chat-log">
      <li class="chat-loading"><span class="map-spinner sm" aria-hidden="true"></span> Loading messages…</li>
    </ol>
    <p class="chat-closed" data-chat-closed hidden role="status"></p>
    <div class="chat-quick" role="group" aria-label="Quick replies" data-chat-quick>${quick.map((q) => html`<button type="button" class="chip" data-action="chat-quick" data-text="${q}">${q}</button>`)}</div>
    <div class="chat-attach-preview" data-attach-preview hidden data-testid="chat-photo-preview"></div>
    <form class="chat-compose" data-chat-form novalidate>
      <div class="chat-tools">
        <button type="button" class="icon-btn chat-tool" data-action="chat-photo" aria-label="Send a photo from your device" title="Photo" data-testid="chat-photo">${icon('image')}</button>
        <button type="button" class="icon-btn chat-tool" data-action="chat-camera" aria-label="Take a photo with the camera" title="Camera" data-testid="chat-camera">${icon('camera')}</button>
        <input type="file" id="chat-photo-file" accept="image/jpeg,image/png,image/webp" hidden data-testid="chat-photo-file">
        <input type="file" id="chat-camera-file" accept="image/*" capture="environment" hidden data-testid="chat-camera-file">
      </div>
      <label class="sr-only" for="chat-input">Message</label>
      <textarea id="chat-input" name="body" rows="1" maxlength="500" placeholder="Type a message…" autocomplete="off" enterkeyhint="send" data-testid="chat-input"></textarea>
      <button type="submit" class="chat-send" aria-label="Send message" data-testid="chat-send" disabled>${icon('send')}</button>
    </form>
  </div>`;
}

/**
 * Message list. `me` is the viewer's party; `multi` shows sender names
 * (marketplace orders have three people); `seenId` is the highest of my
 * messages the others have read.
 */
export function messagesView(list, { me, multi, seenId, pending = [] }) {
  if (!list.length && !pending.length) {
    return html`<li class="chat-empty">${icon('chat')}<strong>Say hello</strong><span>Messages stay in HatidKo. Your mobile number is never shared.</span></li>`;
  }
  const out = [];
  let lastDay = '';
  let prev = null;
  const myLast = [...list].reverse().find((m) => m.from === me && (m.kind === 'text' || m.kind === 'photo'));
  for (const m of list) {
    const day = dayLabel(m.at);
    if (day !== lastDay) { out.push(html`<li class="chat-day"><span>${day}</span></li>`); lastDay = day; prev = null; }
    if (m.kind === 'call' || m.kind === 'system') {
      const text = m.kind === 'call' ? callText(m, m.from === me) : m.body;
      const missed = /Missed|declined|No answer|cancelled/.test(text);
      out.push(html`<li class="chat-event ${missed ? 'is-missed' : ''}">${icon('phone')}<span>${text}</span><time>${clock(m.at)}</time></li>`);
      prev = null;
      continue;
    }
    const mine = m.from === me;
    const first = !prev || prev.from !== m.from || m.at - prev.at > 5 * 60000;
    out.push(html`<li class="msg ${mine ? 'mine' : 'theirs'} ${first ? 'first' : ''}" data-id="${m.id}">
      ${!mine && first && multi ? html`<span class="msg-name">${m.name}</span>` : ''}
      ${m.kind === 'photo' ? photoBubble(m) : html`<div class="bubble">${m.body}</div>`}
      <span class="msg-meta">${m.kind === 'bot' ? html`<span class="sim-tag">Simulated reply</span>` : ''}<time>${clock(m.at)}</time>${mine && myLast && m.id === myLast.id ? (seenId >= m.id ? html` · <b class="seen">Seen</b>` : ' · Sent') : ''}</span>
    </li>`);
    prev = m;
  }
  for (const p of pending) {
    out.push(html`<li class="msg mine first ${p.failed ? 'failed' : 'sending'}" data-pending="${p.key}">
      ${p.photo ? html`<div class="bubble photo-bubble"><img class="chat-photo" src="${p.photo}" alt="Photo you are sending">${p.body ? html`<span class="photo-caption">${p.body}</span>` : ''}</div>` : html`<div class="bubble">${p.body}</div>`}
      <span class="msg-meta">${p.failed ? html`<button type="button" class="link-btn" data-action="chat-retry" data-key="${p.key}">${icon('alert')} Not sent. Tap to retry</button>` : 'Sending…'}</span>
    </li>`);
  }
  return raw(out.map(String).join(''));
}

/** A photo message: the image is loaded privately by the controller (data-photo-id). */
function photoBubble(m) {
  return html`<div class="bubble photo-bubble">
    ${m.photo ? html`<button type="button" class="chat-photo-btn" data-action="chat-view-photo" data-photo-id="${m.id}" aria-label="${`Photo from ${m.name}. Open full screen`}">
      <img class="chat-photo is-loading" alt="Photo from ${m.name}" data-photo-img="${m.id}"></button>` : html`<span class="muted">Photo unavailable</span>`}
    ${m.body ? html`<span class="photo-caption">${m.body}</span>` : ''}
  </div>`;
}

/** Selected photo waiting to be sent (caption = the text box). */
export function attachPreview(src) {
  return html`<img src="${src}" alt="Selected photo">
    <span><strong>Photo ready to send</strong><small>Add a caption below (optional), then tap Send.</small></span>
    <button type="button" class="icon-btn" data-action="chat-photo-clear" aria-label="Remove photo" data-testid="chat-photo-clear">${icon('x')}</button>`;
}

/* ---------- call ---------- */

const STATUS_TEXT = {
  starting: 'Starting call…', ringing_out: 'Calling…', ringing_in: 'Incoming voice call', connecting: 'Connecting…',
  active: '', rejoin: 'Call in progress on this booking', ended: 'Call ended', missed: 'No answer', declined: 'Call declined',
  cancelled: 'Call cancelled', busy: 'Line busy', failed: 'Call failed',
};

export function callScreenView({ phase, peer, sub, muted, note, elapsed }) {
  const status = phase === 'active' ? elapsed : (note || STATUS_TEXT[phase] || '');
  const ringing = phase === 'ringing_in' || phase === 'ringing_out' || phase === 'starting';
  const ended = ['ended', 'missed', 'declined', 'cancelled', 'busy', 'failed'].includes(phase);
  return html`<div class="call-card phase-${phase}">
    <button type="button" class="call-min" data-call="min" aria-label="Minimize call" ${ended || phase === 'ringing_in' ? raw('hidden') : ''}>${icon('chev')}</button>
    <div class="call-peer">
      <span class="call-avatar ${ringing ? 'is-ringing' : ''} ${phase === 'active' ? 'is-live' : ''}" aria-hidden="true"><span>${(peer?.name || '?')[0]}</span></span>
      <h2 id="call-name">${peer?.name || 'HatidKo call'}</h2>
      <p class="call-sub">${sub}</p>
      <p class="call-status" aria-live="polite" data-call-status>${status}</p>
    </div>
    <p class="call-privacy">${icon('shield')} Your mobile number stays private.</p>
    <div class="call-actions">
      ${phase === 'ringing_in' ? html`
        <button type="button" class="call-btn decline" data-call="decline" data-testid="call-decline"><span>${icon('hangup')}</span>Decline</button>
        <button type="button" class="call-btn accept" data-call="accept" data-testid="call-accept"><span>${icon('phone')}</span>Accept</button>`
      : phase === 'rejoin' ? html`
        <button type="button" class="call-btn decline" data-call="end"><span>${icon('hangup')}</span>End</button>
        <button type="button" class="call-btn accept" data-call="rejoin"><span>${icon('phone')}</span>Rejoin</button>`
      : ended ? '' : html`
        <button type="button" class="call-btn ghost ${muted ? 'on' : ''}" data-call="mute" aria-pressed="${String(Boolean(muted))}" data-testid="call-mute"><span>${icon(muted ? 'mic-off' : 'mic')}</span>${muted ? 'Unmute' : 'Mute'}</button>
        <button type="button" class="call-btn ghost" data-call="chat"><span>${icon('chat')}</span>Message</button>
        <button type="button" class="call-btn decline" data-call="end" data-testid="call-end"><span>${icon('hangup')}</span>${phase === 'ringing_out' || phase === 'starting' ? 'Cancel' : 'End'}</button>`}
    </div>
  </div>`;
}
