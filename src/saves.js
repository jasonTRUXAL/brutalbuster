// What a member's saved progress is: the keys the game keeps (through a localStorage-like
// `storage`: membership.js, rewards.js, car.js, the front door in main.js) and how big
// each may be. Shared by the browser (account.js) and the Worker (worker/), so it's pure:
// no DOM, no Node, no Workers APIs.

/**
 * Progress the game saves as it likes: kept with your Twitch account (or, as a guest,
 * only until the browser closes). `bb.tapes` is where you stopped each tape (bookmarks.js).
 */
export const SAVE_KEYS = ['bb.car', 'bb.frontDoor', 'bb.tapes'];

/**
 * The membership card and prize collection: for a member, only the server changes these
 * (economy.js, through POST /api/act), so they can't be saved from the browser.
 */
export const SERVER_KEYS = ['bb.member', 'bb.prizes'];

/** The most one key's value may hold (characters). The membership card is a few KB. */
export const MAX_VALUE = 64 * 1024;

/**
 * A save request's body, checked: { set: { key: string }, remove: [key] }.
 * Returns { set, remove } with only the allowed keys, or { error }.
 */
export function checkSave(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'not an object' };
  const set = {};
  const remove = [];
  for (const [key, value] of Object.entries(body.set || {})) {
    if (!SAVE_KEYS.includes(key)) return { error: `unknown key ${key}` };
    if (typeof value !== 'string') return { error: `${key} isn't text` };
    if (value.length > MAX_VALUE) return { error: `${key} is too big` };
    set[key] = value;
  }
  for (const key of Array.isArray(body.remove) ? body.remove : []) {
    if (!SAVE_KEYS.includes(key)) return { error: `unknown key ${key}` };
    if (!(key in set)) remove.push(key);
  }
  if (!Object.keys(set).length && !remove.length) return { error: 'nothing to save' };
  return { set, remove };
}
