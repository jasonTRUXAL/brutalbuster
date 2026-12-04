// The membership card: tokens for coming back each day (with a streak bonus that tops
// out), for watching tapes in the lounge, and the card's rental history. Kept as one small
// JSON record in the `storage` you hand it. Every token that changes hands goes through
// earn(), which also keeps a short log. It's only ever changed through economy.js: in the
// browser for a guest, and by the store's Worker for a member (the server's copy is the
// real one).
// Pure apart from the storage and clock you pass in: the unit tests drive it directly, and
// the Worker runs it too (on UTC, so it's told the member's time zone: `tz`).

export const REWARDS = {
  WELCOME: 25, // the first visit ever
  // A head start on top of the welcome, for trying things out while the store was being
  // built: retired for the launch (0). Set it above 0 to bring it back.
  EXPLORER: 0,
  VISIT: 10, // the first visit each day (the visitor's own midnight)
  STREAK_STEP: 5, // + this for each day in a row after the first…
  STREAK_CAP: 25, // …up to this much (day 6 onwards: 10 + 25 = 35 a day)
  // one-off bonuses on reaching a streak
  MILESTONES: { 7: 50, 30: 200, 100: 500, 365: 1500 },
  WATCH_MINUTES: 5, // a token for every 5 minutes a tape plays in the lounge…
  WATCH_DAILY_CAP: 12, // …up to an hour's worth a day
  DRIVEIN: 10, // a night at the drive-in: once a day, after this many minutes of its feature
  DRIVEIN_MINUTES: 5,
  FINISH: 5, // watching a tape to the end
  FINISH_DAILY_CAP: 3,
  RETURN: 1, // returning a rented tape through the drop box, on time (one you didn't rent pays nothing)
  RETURN_DAILY_CAP: 5,
};

const KEY = 'bb.member';
const HISTORY = 40;
const LOG = 30;
const STAMPS = 28;

const formats = new Map();
/** The wall-clock date and time at `now` in time zone `tz` (or this computer's own, if none). */
function wall(now, tz) {
  if (!tz) {
    const d = new Date(now);
    return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes(), s: d.getSeconds() };
  }
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formats.set(tz, f);
  }
  const o = {};
  for (const p of f.formatToParts(new Date(now))) o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}

/** True if `tz` is a time zone this JavaScript knows ('America/Chicago'). */
export function validZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try {
    wall(0, tz);
    return true;
  } catch {
    return false;
  }
}

/** The visitor's local calendar day, as 'YYYY-MM-DD' (in time zone `tz`, if given). */
export function dayKey(now, tz) {
  const d = wall(now, tz);
  return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
}

/** Whole days from one day key to another. */
export function daysBetween(a, b) {
  const n = (k) => {
    const [y, m, d] = k.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
  };
  return Math.round(n(b) - n(a));
}

/**
 * When a tape rented at `now` is due back: the end of the next day, 11:59:59 PM, the
 * visitor's own time (rent it at 8 PM Monday, it's due by midnight Tuesday).
 */
export function dueFor(now, tz) {
  const d = new Date(now);
  if (!tz) return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 23, 59, 59, 999).getTime();
  // (that wall-clock time in `tz`: its offset from UTC, checked again at the answer in
  // case the clocks change in between)
  const w = wall(now, tz);
  const target = Date.UTC(w.y, w.m - 1, w.d + 1, 23, 59, 59, 999);
  const offset = (t) => {
    const x = wall(t, tz);
    return Date.UTC(x.y, x.m - 1, x.d, x.h, x.mi, x.s) - Math.floor(t / 1000) * 1000;
  };
  const guess = target - offset(now);
  return target - offset(guess);
}

/**
 * A member's card number, from their Twitch account: when they started following the
 * channel (or, if they don't, when they joined Twitch) as YYMM, their Twitch user id (unique
 * to them) as ten digits, and a check digit (Luhn's, as on a credit card): 15 digits, set
 * out 4-6-5 like an American Express card. "1608 002512 17234".
 */
export function memberNumber(twitchId, since) {
  const d = new Date(since);
  const yymm = `${String(d.getUTCFullYear() % 100).padStart(2, '0')}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const body = `${yymm}${String(twitchId).replace(/\D/g, '').slice(-10).padStart(10, '0')}`;
  return `${body}${luhn(body)}`;
}

/** The digit that makes `digits` + it pass Luhn's check. */
export function luhn(digits) {
  let sum = 0;
  [...digits].reverse().forEach((ch, i) => {
    let n = Number(ch);
    if (i % 2 === 0) n *= 2; // (every other one from the right, counting the check digit to come)
    sum += n > 9 ? n - 9 : n;
  });
  return String((10 - (sum % 10)) % 10);
}

/** A card number as printed: 4-6-5 for a member's 15 digits, 4-4 for a guest's 8. */
export const cardNumber = (no) => (String(no).length === 15 ? String(no).replace(/(\d{4})(\d{6})(\d{5})/, '$1 $2 $3') : String(no).replace(/(\d{4})(\d{4})/, '$1 $2'));

/** What a day's visit adds for the streak (on top of REWARDS.VISIT). */
export const streakBonus = (streak) => Math.min(REWARDS.STREAK_CAP, Math.max(0, streak - 1) * REWARDS.STREAK_STEP);

function fresh(now, random) {
  return {
    v: 1,
    memberNo: String(Math.floor(random() * 9e7) + 1e7),
    since: new Date(now).toISOString(),
    tokens: 0,
    earned: 0,
    visits: 0,
    streak: 0,
    best: 0,
    lastDay: null,
    stamps: [], // the days you came in (the latest STAMPS)
    today: null, // { day, watchSec, watchTokens, finishes, returns }
    rental: null, // the tape you have out: { id, title, slot, at, due (ms) }. One at a time.
    watchSec: 0, // all time
    finished: 0,
    history: [], // { id, title, area, at, watchSec, finished } newest first
    log: [], // { at, kind, amount, note } newest first
  };
}

export class Membership {
  /**
   * `storage` is localStorage or anything like it (getItem / setItem). It may throw (a
   * private window): then the card still works for this visit, it just isn't kept.
   */
  constructor({ storage = null, random = Math.random, tz = undefined } = {}) {
    this.storage = storage;
    this.random = random;
    this.tz = tz; // (the member's time zone, where that isn't this computer's: the Worker)
    this.state = null;
    this.onEarn = null; // (event) — for the toast
    this.onCapped = null; // (kind: 'watch' | 'drivein' | 'finish' | 'return') — tried to earn past the day's cap
    this.onChange = null;
    this._capped = new Set(); // (said once a day per visit: kept on this copy only, not saved)
    this._overCap = {}; // seconds watched since the day's cap, by where
  }

  load(now = Date.now()) {
    let s = null;
    try {
      s = JSON.parse(this.storage?.getItem(KEY) || 'null');
    } catch {
      s = null;
    }
    this.state = s?.v === 1 ? { ...fresh(now, this.random), ...s } : fresh(now, this.random);
    return this;
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.state));
    } catch {
      // private browsing / storage full: keep going without it
    }
    this.onChange?.(this.state);
  }

  _today(now) {
    const day = dayKey(now, this.tz);
    if (this.state.today?.day !== day) this.state.today = { day, watchSec: 0, watchTokens: 0, finishes: 0, returns: 0 };
    return this.state.today;
  }

  /** Once per visit and day: you tried to earn `kind` past today's cap. */
  _cap(kind, now) {
    const key = `${dayKey(now, this.tz)}:${kind}`;
    if (this._capped.has(key)) return;
    this._capped.add(key);
    this.onCapped?.(kind);
  }

  /**
   * Today's progress on each capped way to earn (for the card): { visit, watch, drivein,
   * finish, return }, each { n, cap }.
   */
  todayCounts(now = Date.now()) {
    const s = this.state;
    const day = dayKey(now, this.tz);
    const t = s.today?.day === day ? s.today : {};
    return {
      visit: { n: s.lastDay === day ? 1 : 0, cap: 1 },
      watch: { n: t.watchTokens || 0, cap: REWARDS.WATCH_DAILY_CAP },
      drivein: { n: t.driveIn ? 1 : 0, cap: 1 },
      finish: { n: t.finishes || 0, cap: REWARDS.FINISH_DAILY_CAP },
      return: { n: t.returns || 0, cap: REWARDS.RETURN_DAILY_CAP },
    };
  }

  /** Add (or, with a negative amount, spend) tokens, and say so. */
  earn(amount, kind, note, now) {
    const s = this.state;
    s.tokens = Math.max(0, s.tokens + amount);
    if (amount > 0) s.earned += amount;
    s.log.unshift({ at: new Date(now).toISOString(), kind, amount, note });
    s.log.length = Math.min(s.log.length, LOG);
    const event = { kind, amount, note, tokens: s.tokens };
    this.onEarn?.(event);
    return event;
  }

  /**
   * Walking in. The first time each day it pays out the visit, the streak bonus and any
   * streak milestone; later the same day it does nothing. Returns what was earned.
   */
  visit(now = Date.now()) {
    const s = this.state;
    const day = dayKey(now, this.tz);
    if (s.lastDay === day) return [];
    const events = [];
    if (s.visits === 0) {
      events.push(this.earn(REWARDS.WELCOME, 'welcome', 'Welcome to the club', now));
      if (REWARDS.EXPLORER) events.push(this.earn(REWARDS.EXPLORER, 'explorer', 'Explorer’s head start', now));
    }
    const gap = s.lastDay ? daysBetween(s.lastDay, day) : null;
    s.streak = gap === 1 ? s.streak + 1 : 1;
    s.best = Math.max(s.best, s.streak);
    s.visits++;
    s.lastDay = day;
    s.stamps = [day, ...s.stamps.filter((d) => d !== day)].slice(0, STAMPS);
    const bonus = streakBonus(s.streak);
    events.push(this.earn(REWARDS.VISIT + bonus, 'visit', s.streak > 1 ? `Day ${s.streak} in a row` : 'Daily visit', now));
    const milestone = REWARDS.MILESTONES[s.streak];
    if (milestone) events.push(this.earn(milestone, 'milestone', `${s.streak}-day streak!`, now));
    this.save();
    return events;
  }

  /**
   * A tape went into the lounge's VCR: it goes on the card's rental history (the same
   * entry as its checkout, if you rented it at the counter first).
   */
  rent(video, now = Date.now()) {
    const s = this.state;
    const top = s.history[0];
    if (top?.id === video.id && top.checkedOut && !top.watched) {
      top.watched = true;
      this.save();
      return;
    }
    s.history.unshift({ id: video.id, title: video.title, area: video.area || null, at: new Date(now).toISOString(), watchSec: 0, finished: false, watched: true });
    s.history.length = Math.min(s.history.length, HISTORY);
    this.save();
  }

  /**
   * Checked out at the counter: it's yours until it's back in the drop box (`slot` is
   * where it came from, so it can be put in your hands on your next visit). It goes on
   * the rental history, with a slip. Returns the rental.
   */
  checkout(video, slot = -1, now = Date.now()) {
    const s = this.state;
    s.checkouts = (s.checkouts || 0) + 1;
    s.rental = { id: video.id, title: video.title, slot, at: new Date(now).toISOString(), due: dueFor(now, this.tz) };
    s.history.unshift({ id: video.id, title: video.title, area: video.area || null, at: new Date(now).toISOString(), watchSec: 0, finished: false, checkedOut: true, watched: false });
    s.history.length = Math.min(s.history.length, HISTORY);
    this.save();
    return s.rental;
  }

  /** The tape you have out (or null). */
  get rental() {
    return this.state.rental || null;
  }

  /** True if the tape you have out is past its due time. */
  overdue(now = Date.now()) {
    return Boolean(this.state.rental && now > this.state.rental.due);
  }

  /**
   * `seconds` of a film played (not paused): the tape in the lounge's VCR, or (`where`
   * 'drivein') the drive-in's feature. In the lounge, every REWARDS.WATCH_MINUTES of it, up
   * to the day's cap, is a token; the drive-in pays its own bonus instead, once a day, after
   * REWARDS.DRIVEIN_MINUTES. Saved now and then, not every frame.
   */
  watch(seconds, now = Date.now(), where = 'lounge') {
    const s = this.state;
    const t = this._today(now);
    let event = null;
    if (where === 'drivein') {
      t.driveSec = (t.driveSec || 0) + seconds;
      if (!t.driveIn && t.driveSec >= REWARDS.DRIVEIN_MINUTES * 60) {
        t.driveIn = true;
        event = this.earn(REWARDS.DRIVEIN, 'drivein', 'A night at the drive-in', now);
      } else if (t.driveIn) this._watchedOver('drivein', seconds, REWARDS.DRIVEIN_MINUTES, now);
    } else {
      t.watchSec += seconds;
      s.watchSec += seconds; // (the card's "in the lounge")
      if (s.history[0]) s.history[0].watchSec += seconds;
      const due = Math.min(REWARDS.WATCH_DAILY_CAP, Math.floor(t.watchSec / (REWARDS.WATCH_MINUTES * 60)));
      if (due > t.watchTokens) {
        event = this.earn(due - t.watchTokens, 'watch', `${REWARDS.WATCH_MINUTES} minutes in the lounge`, now);
        t.watchTokens = due;
      } else if (t.watchTokens >= REWARDS.WATCH_DAILY_CAP) this._watchedOver('watch', seconds, REWARDS.WATCH_MINUTES, now);
    }
    if (event || (this._unsaved = (this._unsaved || 0) + seconds) >= 15) {
      this._unsaved = 0;
      this.save();
    }
    return event;
  }

  /** Watching past the day's cap: said once another token's worth has gone by. */
  _watchedOver(kind, seconds, minutes, now) {
    this._overCap[kind] = (this._overCap[kind] || 0) + seconds;
    if (this._overCap[kind] >= minutes * 60) this._cap(kind, now);
  }

  /** The tape in the VCR played to the end. */
  finish(video, now = Date.now()) {
    const s = this.state;
    const t = this._today(now);
    const h = s.history.find((e) => e.id === video.id);
    if (h) h.finished = true;
    s.finished++;
    let event = null;
    if (t.finishes < REWARDS.FINISH_DAILY_CAP) {
      t.finishes++;
      event = this.earn(REWARDS.FINISH, 'finish', 'Watched to the end', now);
    } else this._cap('finish', now);
    this.save();
    return event;
  }

  /**
   * A tape went back through the drop box. Only the one you rented counts: on time, it
   * pays REWARDS.RETURN (a few times a day); late, nothing, and it's noted on the card.
   * Returns { rented, late, event }.
   */
  returned(video, now = Date.now()) {
    const s = this.state;
    if (s.rental?.id !== video.id) return { rented: false, late: false, event: null };
    const late = now > s.rental.due;
    s.rental = null;
    const h = s.history.find((e) => e.id === video.id && e.checkedOut);
    if (h) h.late = late;
    let event = null;
    if (late) {
      s.late = (s.late || 0) + 1;
      event = this.earn(0, 'late', 'Late return', now);
    } else {
      const t = this._today(now);
      if (t.returns < REWARDS.RETURN_DAILY_CAP) {
        t.returns++;
        event = this.earn(REWARDS.RETURN, 'return', 'Be kind, rewind', now);
      } else this._cap('return', now);
    }
    this.save();
    return { rented: true, late, event };
  }

  /** Forget the rental without returning it (its tape isn't in the store any more). */
  forgetRental() {
    if (!this.state.rental) return;
    this.state.rental = null;
    this.save();
  }

  /** Spend tokens (the prize corner, later). False if there aren't enough. */
  spend(amount, note, now = Date.now()) {
    if (this.state.tokens < amount) return false;
    this.earn(-amount, 'spend', note, now);
    this.save();
    return true;
  }
}
