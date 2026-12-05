// JSON client for the HatidKo CodeIgniter API (/api/v1).
//
// Identity: ordinary pages use the CodeIgniter session cookie. Demo contexts
// (simulator panes and ?demo= links) keep their own demo actor token in
// sessionStorage under a per-pane key and send it as X-Demo-Actor, so two driver
// panes in one browser never overwrite each other's sign-in. The server only
// accepts demo tokens in demo mode, except admin simulator pane tokens
// (?pane=asim-…), which an admin opens from the console and which work on the
// live site too. An admin simulator pane always sends its header (the token, or
// "signed-out"), so it never falls back to the admin's own cookie session.
const BASE = new URL('api/v1/', document.baseURI);
const params = new URLSearchParams(location.search);

/** Demo context key for this page, or null for an ordinary page. */
export const DEMO_CONTEXT = params.get('pane')
  || (params.get('demo') ? `demo-${params.get('demo')}-${params.get('driver') || params.get('store') || ''}` : null);

const TOKEN_KEY = DEMO_CONTEXT ? `hatidko-actor:${DEMO_CONTEXT}` : null;
const SIGNED_OUT = 'signed-out';

function readToken() {
  try { return TOKEN_KEY ? sessionStorage.getItem(TOKEN_KEY) : null; } catch { return null; }
}
export const demoToken = () => { const t = readToken(); return t && t !== SIGNED_OUT ? t : null; };
/** True when this demo pane was signed out on purpose (don't auto sign in again). */
export const demoSignedOut = () => readToken() === SIGNED_OUT;
/** Admin simulator pane (opened from the admin console). */
export const ADMIN_PANE = Boolean(DEMO_CONTEXT && DEMO_CONTEXT.startsWith('asim-'));
const paneHeader = () => demoToken() || (ADMIN_PANE ? SIGNED_OUT : null);
export function setDemoToken(token) {
  if (!TOKEN_KEY) return;
  try { if (token) sessionStorage.setItem(TOKEN_KEY, token); else sessionStorage.setItem(TOKEN_KEY, SIGNED_OUT); } catch { /* private mode */ }
}
export function clearDemoToken() {
  try { if (TOKEN_KEY) sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}

export const NETWORK_ERROR = 'We could not reach HatidKo. Check your connection and try again.';

/** Returns the parsed JSON body with `status`; never throws. Network failures → { ok:false, network:true }. */
export async function request(method, path, body, { keepalive = false } = {}) {
  const headers = { Accept: 'application/json', 'X-HatidKo': '1' };
  const token = paneHeader();
  if (token) headers['X-Demo-Actor'] = token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(new URL(path, BASE), {
      method, headers, credentials: 'same-origin', cache: 'no-store', keepalive,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try { data = await res.json(); } catch { data = { ok: false, error: `Unexpected server response (${res.status}).` }; }
    return { ...data, ok: Boolean(data.ok) && res.ok, status: res.status };
  } catch {
    return { ok: false, network: true, status: 0, error: NETWORK_ERROR };
  }
}

/**
 * Fetch a protected file (e.g. a chat photo) with this pane's identity and
 * return an object URL for <img src>, or null. Plain <img> tags cannot send
 * the demo header, so private images go through here.
 */
export async function fetchBlobUrl(path) {
  const headers = { 'X-HatidKo': '1' };
  const token = paneHeader();
  if (token) headers['X-Demo-Actor'] = token;
  try {
    const res = await fetch(new URL(path, BASE), { headers, credentials: 'same-origin' });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body = {}) => request('POST', path, body),
  put: (path, body = {}) => request('PUT', path, body),
  del: (path) => request('DELETE', path),
};
