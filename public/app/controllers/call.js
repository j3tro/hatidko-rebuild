// Voice calls over LiveKit, available on every screen of every app.
//
// Signalling is HatidKo's own: the server stores the call (ringing → active →
// ended) and /sync tells the other side within ~2 s. Audio is LiveKit: each
// side gets a short-lived room token from the server and publishes only the
// microphone. Phone numbers are never exchanged.
import { escapeHtml } from '../core/html.js';
import { state, subscribe } from '../core/store.js';
import { go } from '../core/router.js';
import { syncNow } from '../core/sync.js';
import { requestCall, answerCall, hangUpCall, callToken, currentCall, chatHref } from '../core/comms.js';
import { SERVICE_NAMES } from '../models/bookings.js';
import { callScreenView } from '../views/comms.js';
import { toast } from './ui.js';

const ENDED = ['ended', 'missed', 'declined', 'cancelled'];
/** Browsers allow vibration only after the user has tapped the page. */
const vibrate = (p) => { try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); } catch { /* unsupported */ } };

let el = null;        // overlay root
let pill = null;      // minimised "on call" bar
let call = null;      // server call object we are handling
let phase = null;     // starting | ringing_out | ringing_in | connecting | active | rejoin | ended…
let note = '';
let room = null;
let muted = false;
let minimized = false;
let since = 0;        // when the call became active (local clock)
let tick = null;
let closeTimer = null;
let joining = false;
let assignedAt = 0;   // local time we took this call (sync may lag behind it)
let dismissed = new Set(); // ended calls already shown (don't reopen from sync)
const audioBox = document.createElement('div');
audioBox.hidden = true;

/* ---------- sounds (generated, no audio files) ---------- */
let actx = null;
let ringTimer = null;
function beep(freqs, ms, gain = 0.08) {
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const g = actx.createGain();
    g.gain.value = gain;
    g.connect(actx.destination);
    const t = actx.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.02);
    g.gain.setValueAtTime(gain, t + ms / 1000 - 0.04); g.gain.linearRampToValueAtTime(0, t + ms / 1000);
    freqs.forEach((f) => { const o = actx.createOscillator(); o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + ms / 1000); });
  } catch { /* audio not available */ }
}
function startRing(kind) {
  stopRing();
  const play = () => {
    if (kind === 'in') { beep([659], 180); setTimeout(() => beep([880], 260), 220); vibrate([300, 150, 300]); }
    else beep([425], 1000, 0.05); // ringback
  };
  play();
  ringTimer = setInterval(play, kind === 'in' ? 2000 : 4000);
}
function stopRing() { const was = ringTimer; clearInterval(ringTimer); ringTimer = null; if (was) vibrate(0); }

/* ---------- LiveKit ---------- */
let sdk = null;
function loadSdk(src) {
  if (window.LivekitClient) return Promise.resolve(window.LivekitClient);
  sdk ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => (window.LivekitClient ? resolve(window.LivekitClient) : reject(new Error('sdk')));
    s.onerror = () => { sdk = null; reject(new Error('sdk')); };
    document.head.append(s);
  });
  return sdk;
}

async function connect(join) {
  if (joining || room) return true;
  joining = true;
  try {
    const LK = await loadSdk(join.clientJs);
    const r = new LK.Room({ adaptiveStream: false, dynacast: false, audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    r.on(LK.RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== 'audio') return;
      const a = track.attach();
      audioBox.append(a);
      a.play?.().catch(() => {});
    });
    r.on(LK.RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((a) => a.remove()));
    r.on(LK.RoomEvent.ParticipantConnected, () => { if (call?.status === 'active') setPhase('active'); });
    r.on(LK.RoomEvent.Reconnecting, () => { if (phase === 'active') setNote('Reconnecting…'); });
    r.on(LK.RoomEvent.Reconnected, () => setNote(''));
    r.on(LK.RoomEvent.Disconnected, () => {
      if (room !== r) return;
      room = null;
      audioBox.replaceChildren();
      // Dropped while the call is still live (network, room closed): the server tells us what happened.
      if (call && !ENDED.includes(phase)) syncNow();
    });
    room = r;
    await r.connect(join.url, join.token);
    await r.localParticipant.setMicrophoneEnabled(!muted);
    await r.startAudio?.().catch(() => {});
    return true;
  } catch (err) {
    const denied = err?.name === 'NotAllowedError' || /permission|denied/i.test(err?.message || '');
    toast(denied ? 'Allow microphone access to make HatidKo calls.' : 'Could not connect the call. Check your internet connection.', 'error');
    await hangUp(denied ? 'failed' : 'failed');
    return false;
  } finally {
    joining = false;
  }
}

function disconnect() {
  const r = room;
  room = null;
  audioBox.replaceChildren();
  try { r?.disconnect(); } catch { /* */ }
}

/* ---------- screen ---------- */
function ensureDom() {
  if (el) return;
  el = document.createElement('div');
  el.className = 'call-screen';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'call-name');
  el.dataset.testid = 'call-screen';
  el.hidden = true;
  pill = document.createElement('button');
  pill.type = 'button';
  pill.className = 'call-pill';
  pill.hidden = true;
  pill.dataset.testid = 'call-pill';
  document.body.append(el, pill, audioBox);
  el.addEventListener('click', onClick);
  pill.addEventListener('click', () => { minimized = false; render(); });
}

const elapsed = () => { const s = Math.max(0, Math.round((Date.now() - since) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function render() {
  ensureDom();
  if (!call && !phase) { el.hidden = true; pill.hidden = true; document.body.classList.remove('call-open'); return; }
  const sub = call ? `${call.peer.label} · ${SERVICE_NAMES[call.service] || 'Booking'} ${call.bookingId}` : 'HatidKo voice call';
  const show = !minimized;
  el.hidden = !show;
  document.body.classList.toggle('call-open', show);
  if (show) {
    const focusAccept = phase === 'ringing_in' && !el.querySelector('[data-call="accept"]');
    el.innerHTML = String(callScreenView({ phase, peer: call?.peer, sub, muted, note, elapsed: elapsed() }));
    if (focusAccept) el.querySelector('[data-call="accept"]')?.focus();
  }
  pill.hidden = show || ENDED.includes(phase) || !call;
  if (!pill.hidden) pill.innerHTML = `<span class="call-pill-dot"></span><span>${phase === 'active' ? 'On call' : 'Calling'} · ${escapeHtml(call.peer.name)}</span><strong>${phase === 'active' ? elapsed() : ''}</strong><span class="call-pill-open">Open</span>`;
}

function setPhase(p) {
  if (phase === p) return;
  phase = p;
  if (p === 'ringing_in') startRing('in');
  else if (p === 'ringing_out') startRing('out');
  else stopRing();
  if (p === 'active') { since = call?.answeredAt && Math.abs(Date.now() - call.answeredAt) < 3600e3 ? Math.min(Date.now(), call.answeredAt) : Date.now(); }
  clearInterval(tick);
  if (p === 'active') tick = setInterval(() => { const s = el?.querySelector('[data-call-status]'); if (s && !note) s.textContent = elapsed(); if (!pill.hidden) render(); }, 1000);
  document.title = p === 'ringing_in' ? `Incoming call · HatidKo` : document.title.replace(/^Incoming call · /, '');
  render();
}
function setNote(t) { note = t; render(); }

/** Show the end state briefly, then close. */
function finish(endPhase, text = '') {
  stopRing();
  disconnect();
  clearInterval(tick);
  if (call) dismissed.add(call.id);
  minimized = false;
  note = text;
  phase = null;
  setPhase(endPhase);
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => { call = null; phase = null; note = ''; muted = false; render(); }, 2200);
}

async function hangUp(endPhase) {
  const c = call;
  if (!c) { finish(endPhase || 'ended'); return; }
  const wasActive = phase === 'active';
  const label = phase === 'ringing_in' ? 'declined' : (phase === 'ringing_out' || phase === 'starting') ? 'cancelled' : 'ended';
  finish(endPhase || label, wasActive ? `Call ended · ${elapsed()}` : '');
  if (c.id) { await hangUpCall(c.id); syncNow(); }
}

async function onClick(e) {
  const t = e.target.closest('[data-call]');
  if (!t) return;
  const act = t.dataset.call;
  if (act === 'min') { minimized = true; render(); }
  if (act === 'mute') { muted = !muted; try { await room?.localParticipant.setMicrophoneEnabled(!muted); } catch { /* */ } render(); }
  if (act === 'chat' && call) { minimized = true; render(); location.hash = chatHref(call.bookingId); }
  if (act === 'end' || act === 'decline') await hangUp();
  if (act === 'accept' && call) {
    stopRing();
    setPhase('connecting');
    const r = await answerCall(call.id);
    if (!r.ok) { finish(r.call?.status && ENDED.includes(r.call.status) ? r.call.status : 'ended', r.error); return; }
    call = r.call;
    if (await connect(r.join)) setPhase('active');
  }
  if (act === 'rejoin' && call) {
    setPhase('connecting');
    const r = await callToken(call.id);
    if (!r.ok) { finish('ended', r.error); return; }
    call = r.call;
    if (await connect(r.join)) setPhase('active');
  }
}

/* ---------- public ---------- */

/** Start a call from any screen: `to` is driver | customer | vendor. */
export async function placeCall(bookingId, to) {
  if (call && !ENDED.includes(phase)) { minimized = false; render(); toast('You are already on a call.', 'info'); return; }
  clearTimeout(closeTimer);
  call = null; muted = false; note = ''; minimized = false;
  phase = null;
  setPhase('starting');
  // Ask for the microphone before the other phone rings.
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
  } catch (err) {
    finish('failed', !window.isSecureContext ? 'Calls need a secure (https) connection.' : err?.name === 'NotAllowedError' ? 'Microphone access is blocked. Allow it in your browser settings.' : 'No microphone was found.');
    return;
  }
  const r = await requestCall(bookingId, to);
  if (!r.ok) { finish(r.reason === 'busy' ? 'busy' : 'failed', r.error); return; }
  call = r.call;
  assignedAt = Date.now();
  setPhase('ringing_out');
  if (!(await connect(r.join))) return;
  if (call?.status === 'active') setPhase('active');
}

/** Follow the server's call state (from /sync). Called once from main.js. */
export function initCalls() {
  ensureDom();
  subscribe(() => {
    if (!state.session) { if (call) finish('ended'); return; }
    const c = currentCall();
    // Someone is calling me.
    if (c && c.direction === 'in' && c.status === 'ringing' && !dismissed.has(c.id) && (!call || ENDED.includes(phase))) {
      clearTimeout(closeTimer);
      call = c; muted = false; note = ''; minimized = false; phase = null; assignedAt = Date.now();
      setPhase('ringing_in');
      return;
    }
    // A live call exists but this page is not in it (reload, second tab).
    if (c && c.status === 'active' && !call && !dismissed.has(c.id)) {
      call = c; phase = null; minimized = false; assignedAt = Date.now();
      setPhase('rejoin');
      return;
    }
    if (!call || !call.id) return;
    if (c && c.id === call.id) {
      call = { ...call, ...c };
      if (c.status === 'active' && (phase === 'ringing_out' || phase === 'starting')) setPhase('active');
      if (ENDED.includes(c.status) && !ENDED.includes(phase)) {
        const text = c.status === 'ended' && phase === 'active' ? `Call ended · ${elapsed()}` : c.status === 'declined' ? `${call.peer.name} declined the call` : c.status === 'missed' ? (call.direction === 'in' ? 'Missed call' : 'No answer') : c.status === 'cancelled' ? (call.direction === 'in' ? 'Missed call' : 'Call cancelled') : '';
        finish(c.status === 'ended' ? 'ended' : c.status === 'cancelled' && call.direction === 'in' ? 'missed' : c.status, text);
      }
    } else if (!c && !ENDED.includes(phase) && phase !== 'starting' && phase !== 'connecting' && Date.now() - assignedAt > 6000) {
      finish('ended');
    }
  });
  window.addEventListener('pagehide', () => { if (room) disconnect(); });
}

/** Leave any call when signing out. */
export function endAnyCall() { if (call && !ENDED.includes(phase)) hangUp(); }

/** Open the chat for a booking from a button handler. */
export const openChat = (bookingId) => go(chatHref(bookingId).slice(1));
