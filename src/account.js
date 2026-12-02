// Who's visiting, and where their progress is kept. Members sign in with Twitch, and their
// progress is kept with their account by the store's Worker (worker/index.js), so it
// carries over to any browser or phone: the car and front-door keys (SAVE_KEYS in
// saves.js) are saved from here, and the membership card and prizes (SERVER_KEYS) are the
// server's to change (economy-client.js). Guests keep it all in sessionStorage: it lasts
// while the tab's open and is gone once the browser closes.
//
// Either way the game sees the same thing it always has: a `storage` with getItem /
// setItem / removeItem. Where there's no API (the old GitHub Pages address, `npm run dev`
// without the Worker) there's no sign-in, and everyone's a guest.
import { fetchEarly } from './util.js';
import { SAVE_KEYS, SERVER_KEYS } from './saves.js';

const API = new URL('api/', location.href);
const SAVE_DELAY = 1500; // ms: changes close together go up as one save

/**
 * Asks the server who this is. Resolves to
 *   { available, user: { id, login, name, avatar, admin } | null, storage }
 * and never throws: anything unexpected means no accounts, everyone's a guest.
 */
export async function loadAccount() {
  forgetOldSaves();
  let me = null;
  try {
    const res = await fetchEarly(new URL('me', API), { cache: 'no-store', credentials: 'same-origin' });
    // (a static host answers with a 404, or with the store's own page)
    if (res.ok && (res.headers.get('Content-Type') || '').includes('application/json')) me = await res.json();
  } catch {
    me = null;
  }
  const user = me?.user || null;
  return {
    available: Boolean(me && (me.signIn || user)),
    user,
    storage: user ? new AccountStorage(me.save) : guestStorage(),
  };
}

/** Off to Twitch to sign in, coming back to this page (and tape). */
export function signIn() {
  const back = `${location.pathname}${location.search}`;
  location.href = new URL(`auth/login?${new URLSearchParams({ return: back })}`, API).href;
}

/** Sign this browser out, then start again as a guest. */
export async function signOut(storage) {
  await storage?.flush?.();
  try {
    await fetch(new URL('auth/logout', API), { method: 'POST', credentials: 'same-origin' });
  } catch {
    // (offline: the page reloads signed in, and they can try again)
  }
  location.reload();
}

// Progress used to be kept in localStorage; it was only ever development play, so it's
// cleared rather than carried into an account.
function forgetOldSaves() {
  try {
    for (const key of [...SAVE_KEYS, ...SERVER_KEYS]) localStorage.removeItem(key);
  } catch {
    // (storage blocked)
  }
}

/** A guest's progress: this tab, until the browser closes. */
function guestStorage() {
  try {
    const s = window.sessionStorage;
    s.getItem('bb.member'); // (throws if it's blocked)
    return s;
  } catch {
    return new AccountStorage({}, { save: false }); // (blocked: it lasts this page)
  }
}

/**
 * A member's progress: held in memory, read from /api/me at load, and every change sent to
 * /api/save a moment later (and straight away when the page is hidden or closed).
 */
export class AccountStorage {
  constructor(saved = {}, { save = true } = {}) {
    this.data = new Map(Object.entries(saved || {}));
    this.pending = new Map(); // key → value, or null to remove it
    this.save = save;
    this.timer = 0;
    this.failures = 0;
    this.onError = null; // (message) — e.g. a toast when saving keeps failing
    if (save && typeof document !== 'undefined') {
      const now = () => this.flush({ keepalive: true });
      document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && now());
      window.addEventListener('pagehide', now);
    }
  }

  getItem(key) {
    return this.data.has(key) ? this.data.get(key) : null;
  }

  setItem(key, value) {
    const v = String(value);
    if (this.data.get(key) === v) return;
    this.data.set(key, v);
    this._queue(key, v);
  }

  removeItem(key) {
    if (!this.data.has(key)) return;
    this.data.delete(key);
    this._queue(key, null);
  }

  _queue(key, value) {
    if (!this.save || !SAVE_KEYS.includes(key)) return;
    this.pending.set(key, value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY);
  }

  /** Send what's changed. On failure it's kept and tried again, later and later. */
  async flush({ keepalive = false } = {}) {
    clearTimeout(this.timer);
    if (!this.pending.size) return true;
    const sent = new Map(this.pending);
    this.pending.clear();
    const body = { set: {}, remove: [] };
    for (const [k, v] of sent) {
      if (v === null) body.remove.push(k);
      else body.set[k] = v;
    }
    let ok = false;
    try {
      const res = await fetch(new URL('save', API), {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        keepalive,
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    if (ok) {
      this.failures = 0;
      return true;
    }
    // (put back whatever hasn't changed again since, and try later)
    for (const [k, v] of sent) if (!this.pending.has(k)) this.pending.set(k, v);
    this.failures++;
    if (this.failures === 3) this.onError?.('Couldn’t save your progress. Still trying…');
    this.timer = setTimeout(() => this.flush(), Math.min(60000, SAVE_DELAY * 2 ** this.failures));
    return false;
  }
}
