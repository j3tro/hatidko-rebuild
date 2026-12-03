// Cross-tab sync for the demo: customer, driver and vendor tabs (or simulator
// frames) share bookings, catalog changes and presence over a BroadcastChannel.
// Messages live in memory only; nothing is written to localStorage or a server.
const CHANNEL = 'hatidko-demo-sync';
const PEER_TTL = 70000; // background tabs are throttled, so keep peers for a while

export const TAB_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const syncAvailable = typeof BroadcastChannel === 'function';

const bc = syncAvailable ? new BroadcastChannel(CHANNEL) : null;
const handlers = new Map();
const peers = new Map(); // tab -> { at, presence, visible }
const presenceListeners = new Set();
let myPresence = null;

export function send(type, payload) {
  bc?.postMessage({ type, from: TAB_ID, payload });
}

export function on(type, fn) {
  if (!handlers.has(type)) handlers.set(type, new Set());
  handlers.get(type).add(fn);
  return () => handlers.get(type).delete(fn);
}

function emit(type, payload, msg) {
  handlers.get(type)?.forEach((fn) => fn(payload, msg));
  handlers.get('*')?.forEach((fn) => fn(msg));
}

if (bc) {
  bc.onmessage = (e) => {
    const m = e.data;
    if (!m || m.from === TAB_ID) return;
    if (m.to && m.to !== TAB_ID) return;
    emit(m.type, m.payload, m);
  };
}

/* ---------- presence & leader election ---------- */
const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
const presenceKey = () => JSON.stringify([...alivePeers()].map(([t, p]) => [t, p.presence]));

function beat() { send('hb', { presence: myPresence, visible: visible() }); }

on('hb', (p, m) => {
  const before = presenceKey();
  peers.set(m.from, { at: Date.now(), presence: p?.presence || null, visible: p?.visible !== false });
  if (presenceKey() !== before) presenceListeners.forEach((fn) => fn());
});
on('bye', (_, m) => { peers.delete(m.from); presenceListeners.forEach((fn) => fn()); });

function alivePeers() {
  const now = Date.now();
  for (const [t, p] of peers) if (now - p.at > PEER_TTL) peers.delete(t);
  return peers;
}

/** Announce what this tab is doing (e.g. an online driver). null = nothing. */
export function setPresence(p) {
  const same = JSON.stringify(p) === JSON.stringify(myPresence);
  myPresence = p;
  if (!same) { beat(); presenceListeners.forEach((fn) => fn()); }
}

/** Presence of every live tab, this one included. */
export function presences() {
  const list = [...alivePeers()].map(([tab, p]) => p.presence && { ...p.presence, tab }).filter(Boolean);
  if (myPresence) list.unshift({ ...myPresence, tab: TAB_ID });
  return list;
}

export const peerCount = () => alivePeers().size;
export const onPresence = (fn) => { presenceListeners.add(fn); return () => presenceListeners.delete(fn); };

/** One tab runs the simulator bots: the lowest id among visible tabs. */
export function isLeader() {
  const vis = [...alivePeers()].filter(([, p]) => p.visible).map(([t]) => t);
  const pool = visible() ? [TAB_ID, ...vis] : (vis.length ? vis : [TAB_ID]);
  return pool.sort()[0] === TAB_ID;
}

if (bc) {
  setInterval(beat, 2000);
  document.addEventListener('visibilitychange', beat);
  window.addEventListener('pagehide', () => send('bye'));
  beat();
}
