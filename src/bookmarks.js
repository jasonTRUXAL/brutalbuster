// Where you stopped each tape, so the next time it goes in the VCR (or the drive-in puts
// the feature back on) it picks up from there. Nobody rewinds: a tape you stopped part way
// through just carries on, and the remote's ⏮ takes it back to the start.
//
// Kept as `bb.tapes` through the game's `storage` (account.js), like the car: with a
// member's account (so it follows them to another browser or phone), or for a guest until
// the browser closes, the same as their rental. Pure (no DOM): the storage is handed in.

export const KEY = 'bb.tapes';
export const MAX_TAPES = 50; // the most remembered; the longest-ago stopped is forgotten first
export const MIN_RESUME = 10; // s: stopped sooner than this, it starts from the beginning
export const END_MARGIN = 30; // s: stopped this close to the end (the credits), it's finished

/** `{ youtubeId: seconds }` from what's stored (anything unreadable is nothing). */
export function parseMarks(text) {
  let data;
  try {
    data = JSON.parse(text || '{}');
  } catch {
    return {};
  }
  const marks = {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) return marks;
  for (const [id, t] of Object.entries(data)) if (typeof t === 'number' && Number.isFinite(t) && t > 0) marks[id] = t;
  return marks;
}

/**
 * The marks after stopping tape `id` at `time` s of `duration` (0 if unknown): remembered
 * (moved to the newest), or forgotten if it was barely started or all but finished.
 */
export function stopAt(marks, id, time, duration = 0) {
  const next = { ...marks };
  delete next[id];
  const finished = duration > 0 && time >= duration - Math.min(END_MARGIN, duration / 10);
  if (time >= MIN_RESUME && !finished) next[id] = Math.floor(time);
  const ids = Object.keys(next);
  for (let i = 0; i < ids.length - MAX_TAPES; i++) delete next[ids[i]];
  return next;
}

/** The remembered tapes, kept in `storage` (getItem / setItem / removeItem). */
export class Bookmarks {
  constructor(storage) {
    this.storage = storage;
    this.marks = parseMarks(read(storage));
  }

  /** Where tape `id` was stopped (seconds), or 0 to start from the beginning. */
  resumeAt(id) {
    return (id && this.marks[id]) || 0;
  }

  /** Tape `id` stopped (or, every so often, is playing) at `time` of `duration`. */
  stop(id, time, duration) {
    if (!id) return;
    const next = stopAt(this.marks, id, time, duration);
    if (JSON.stringify(next) === JSON.stringify(this.marks)) return;
    this.marks = next;
    this._write();
  }

  /** It played to the end: next time, from the beginning. */
  finished(id) {
    if (!(id in this.marks)) return;
    delete this.marks[id];
    this._write();
  }

  /** Send any change now (the page is being hidden or closed). */
  flush() {
    this.storage?.flush?.({ keepalive: true });
  }

  _write() {
    try {
      if (Object.keys(this.marks).length) this.storage?.setItem(KEY, JSON.stringify(this.marks));
      else this.storage?.removeItem(KEY);
    } catch {
      // (storage refused: remembered for this visit only)
    }
  }
}

function read(storage) {
  try {
    return storage?.getItem(KEY);
  } catch {
    return null;
  }
}
