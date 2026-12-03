// The game's side of tokens and prizes. Everything that earns, spends or wins goes through
// an Economy, which runs economy.js's rules:
//   - for a guest, right here (their progress is theirs alone, and gone with the browser);
//   - for a member, on the store's Worker (POST /api/act), whose copy is the real one.
//
// For a member, bookkeeping (the day's visit, rentals, lounge watching) is worked out here
// as well, straight away, so the card and toasts don't wait on the network: it's the same
// rules on the same card, so it comes out the same, and once the server has caught up its
// copy replaces this one. Prize-corner plays wait for the server's answer (it rolls the
// dice), and so does admin mode's Testing tab.
import { act } from './economy.js';

const API = new URL('api/act', location.href);
const SEND_AFTER = 400; // ms: bookkeeping close together goes up as one request
const WATCH_EVERY = 20; // s of lounge watching sent at a time
const zone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

export class Economy {
  /**
   * `member` (membership.js) and `collection` (rewards.js) are this browser's copies;
   * `remote`: true for a member (the server decides). `context()` gives economy.js's ctx
   * for deciding here: { pools(day), sets, prizes, board(day) }.
   */
  constructor({ member, collection, remote = false, context }) {
    this.member = member;
    this.collection = collection;
    this.remote = remote;
    this.context = context;
    this.onEarn = null; // (event): a toast
    this.onError = null; // (message): saving keeps failing
    this.onSynced = null; // (): the server's copy just replaced this one
    this.queue = []; // [{ action, resolve, local }] waiting to go to the server
    this.sending = false;
    this.timer = 0;
    this.failures = 0;
    this.watched = 0; // seconds watched not yet sent…
    this.watchedWhere = 'lounge'; // …and where
    if (remote && typeof window !== 'undefined') {
      const now = () => this.flush({ keepalive: true });
      document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && now());
      window.addEventListener('pagehide', now);
    }
  }

  _ctx() {
    const c = this.context();
    return {
      now: Date.now(),
      rand: Math.random,
      seed: () => crypto.getRandomValues(new Uint32Array(1))[0],
      admin: true, // (a guest's own copy: admin mode may set it however it likes)
      ...c,
    };
  }

  _local(action) {
    const r = act(this.member, this.collection, action, this._ctx());
    for (const e of r.events) this.onEarn?.(e);
    return r;
  }

  /**
   * Bookkeeping: the day's visit, a tape in the VCR or watched to the end, a checkout or
   * return. Returns its result here and now ({ rental }, { rented, late }, …).
   */
  do(action) {
    const r = this._local(action);
    if (this.remote) this._queue(action, true);
    return r;
  }

  /** `seconds` of a film playing (every frame): in the lounge, or `where` 'drivein'. */
  watch(seconds, where = 'lounge') {
    this.member.watch(seconds, Date.now(), where); // (its tokens come through member.onEarn, as ever)
    if (!this.remote) return;
    if (where !== this.watchedWhere) this._sendWatched(); // (each place's time goes up on its own)
    this.watchedWhere = where;
    this.watched += seconds;
    if (this.watched >= WATCH_EVERY) this._sendWatched();
  }

  _sendWatched() {
    if (this.watched <= 0) return;
    const action = { type: 'watch', seconds: Math.round(this.watched * 10) / 10 };
    if (this.watchedWhere === 'drivein') action.where = 'drivein';
    this._queue(action, true);
    this.watched = 0;
  }

  /** True if there's enough on the card for `price` (as far as this copy knows). */
  canAfford(price) {
    return this.member.state.tokens >= price;
  }

  /**
   * A prize-corner play ({ type: 'play', machine, aim?, day? }): a promise of what it
   * wins ({ prize, count, seed?, slot? }) or { error }.
   */
  play(action) {
    if (!this.remote) return Promise.resolve(this._local(action));
    return this._ask(action);
  }

  /** Turn in a whole set for one of its premium prizes: a promise of { prize, count, set } or { error }. */
  turnIn(set) {
    const action = { type: 'turnIn', set };
    if (!this.remote) return Promise.resolve(this._local(action));
    return this._ask(action);
  }

  /** Admin mode's Testing tab: { op, arg }. */
  admin(op, arg) {
    const action = { type: 'admin', op, arg };
    if (!this.remote) return Promise.resolve(this._local(action));
    return this._ask(action);
  }

  /** Something only the server can decide: sent now, and its toasts shown once it answers. */
  _ask(action) {
    this._sendWatched(); // (so the card's up to date first)
    return new Promise((resolve) => {
      this.queue.push({ action, resolve, local: false });
      this.flush();
    });
  }

  _queue(action, local) {
    this.queue.push({ action, resolve: null, local });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), SEND_AFTER);
  }

  /** Send what's waiting (one request at a time, in order). */
  async flush({ keepalive = false } = {}) {
    clearTimeout(this.timer);
    if (keepalive) this._sendWatched();
    if (this.sending || !this.queue.length) return;
    const batch = this.queue.splice(0, 20);
    this.sending = true;
    let answer = null;
    try {
      const res = await fetch(API, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tz: zone(), actions: batch.map((b) => b.action) }),
        keepalive,
      });
      if (res.ok) answer = await res.json();
    } catch {
      answer = null;
    }
    this.sending = false;
    if (!answer?.results) {
      // plays aren't sent again (one that did go through shows up once the next answer's in);
      // bookkeeping is, later and later
      for (const b of batch) if (b.resolve) b.resolve({ error: 'Couldn’t reach the store. Try again.', events: [] });
      const again = batch.filter((b) => !b.resolve);
      this.queue.unshift(...again);
      this.failures++;
      if (this.failures === 3) this.onError?.('Couldn’t save your progress. Still trying…');
      if (this.queue.length) this.timer = setTimeout(() => this.flush(), Math.min(60000, 1000 * 2 ** this.failures));
      return;
    }
    this.failures = 0;
    batch.forEach((b, i) => {
      const r = answer.results[i] || { error: 'No answer', events: [] };
      if (!b.local) for (const e of r.events || []) this.onEarn?.(e);
      b.resolve?.(r);
    });
    // the server's copy is the real one: once nothing else is on its way, it replaces this one
    if (!this.queue.length) this._adopt(answer.save);
    else this.flush();
  }

  _adopt(save) {
    try {
      const member = JSON.parse(save?.['bb.member'] || 'null');
      if (member?.v === 1) {
        this.member.state = { ...this.member.state, ...member };
        this.member.save();
      }
      const prizes = JSON.parse(save?.['bb.prizes'] || 'null');
      if (prizes?.items) {
        this.collection.items = prizes.items;
        this.collection._save();
      }
      this.onSynced?.();
    } catch {
      // (a garbled answer: keep this copy until the next one)
    }
  }
}
