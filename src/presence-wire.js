// The presence wire format (EXPLORATORY: see docs/presence.md): who else is in the store,
// and what they're doing, as small binary WebSocket messages. Shared by the browser
// (presence.js) and the Worker's room (worker/presence.js), so pure: no DOM or Node APIs.
//
// Positions are whole centimetres in int16 (±327 m covers the store, the lot and the
// drive-in), the heading a byte (256 steps a turn). What someone's doing is a state and its
// argument (which machine or seat; a tape is its video id's hash, `tapeKey()`, so every
// screen finds the same video wherever its own catalogue shelves it, even one loaded before
// a restock); their look is a number their browser picked once and keeps (so a reconnect is
// the same person, and they look the same on every screen). A snapshot of 50 people is
// about 800 bytes.
//
//   browser → room   'P' x z yaw state arg look                       13 bytes: me, now
//   room → browser   'S' total n (id x z yaw state arg look age)×n     4 + 16n bytes: everyone
//   room → browser   'Y' id                                            3 bytes: which id is you
//
// `age`: seconds since they started doing what they're doing (the room's clock), which the
// prize corner and the couches need: who's newest at a machine, who sat down first.

export const TICK = 0.5; // seconds: the most often a browser sends, and a room sends snapshots
export const MAX_SNAP = 120; // the most people a snapshot carries (a room holds 200)
export const POS = 0x50; // 'P'
export const SNAP = 0x53; // 'S'
export const YOU = 0x59; // 'Y'
const POS_BYTES = 13;
const PERSON_BYTES = 16;

/** What someone's doing (the state byte), and what its argument is. */
export const STATE = {
  BROWSE: 0, // walking about, looking at the shelves
  HOLD: 1, // holding a tape (arg: tapeKey(its video id))
  MACHINE: 2, // playing a prize machine (arg: which, arcade.games' order)
  SIT: 3, // on a lounge couch (arg: the seat)
  QUEUE: 4, // at the till
  OUT: 5, // outside, or in their car: counted, never drawn
};

const cm = (m) => Math.max(-32768, Math.min(32767, Math.round(m * 100)));
const byteYaw = (yaw) => Math.round(((yaw / (Math.PI * 2)) % 1 + 1) * 256) & 255;
const u16 = (n) => Math.max(0, Math.min(65535, Math.round(n) || 0));
const u32 = (n) => Number(n) >>> 0;

/** A tape on the wire: its video id's 32-bit hash (FNV-1a, as util.js's `hash`). */
export function tapeKey(videoId) {
  let h = 0x811c9dc5;
  const s = String(videoId);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Me, now, as the 13 bytes sent to the room. */
export function encodePos(x, z, yaw, state = STATE.BROWSE, arg = 0, look = 0) {
  const b = new DataView(new ArrayBuffer(POS_BYTES));
  b.setUint8(0, POS);
  b.setInt16(1, cm(x));
  b.setInt16(3, cm(z));
  b.setUint8(5, byteYaw(yaw));
  b.setUint8(6, state & 255);
  b.setUint32(7, u32(arg));
  b.setUint16(11, u16(look));
  return b.buffer;
}

/** The room's reading of a position message (wire units), or null if it isn't one. */
export function decodePos(buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength !== POS_BYTES) return null;
  const b = new DataView(buf);
  if (b.getUint8(0) !== POS) return null;
  const state = b.getUint8(6);
  if (state > STATE.OUT) return null;
  return { x: b.getInt16(1), z: b.getInt16(3), yaw: b.getUint8(5), state, arg: b.getUint32(7), look: b.getUint16(11) };
}

/** A snapshot: `people` are { id, x, z, yaw, state, arg, look, age } in the wire's units. */
export function encodeSnap(total, people) {
  const n = Math.min(people.length, MAX_SNAP);
  const b = new DataView(new ArrayBuffer(4 + PERSON_BYTES * n));
  b.setUint8(0, SNAP);
  b.setUint16(1, u16(total));
  b.setUint8(3, n);
  for (let i = 0; i < n; i++) {
    const p = people[i];
    const o = 4 + PERSON_BYTES * i;
    b.setUint16(o, p.id);
    b.setInt16(o + 2, p.x);
    b.setInt16(o + 4, p.z);
    b.setUint8(o + 6, p.yaw);
    b.setUint8(o + 7, p.state);
    b.setUint32(o + 8, u32(p.arg));
    b.setUint16(o + 12, p.look);
    b.setUint16(o + 14, u16(p.age));
  }
  return b.buffer;
}

export function encodeYou(id) {
  const b = new DataView(new ArrayBuffer(3));
  b.setUint8(0, YOU);
  b.setUint16(1, id);
  return b.buffer;
}

/** The browser's reading of anything the room sends: positions back in metres and radians. */
export function decode(buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < 3) return null;
  const b = new DataView(buf);
  const type = b.getUint8(0);
  if (type === YOU) return { type: 'you', id: b.getUint16(1) };
  if (type !== SNAP || buf.byteLength < 4) return null;
  const n = Math.min(b.getUint8(3), ((buf.byteLength - 4) / PERSON_BYTES) | 0);
  const people = [];
  for (let i = 0; i < n; i++) {
    const o = 4 + PERSON_BYTES * i;
    people.push({
      id: b.getUint16(o),
      x: b.getInt16(o + 2) / 100,
      z: b.getInt16(o + 4) / 100,
      yaw: (b.getUint8(o + 6) / 256) * Math.PI * 2,
      state: b.getUint8(o + 7),
      arg: b.getUint32(o + 8),
      look: b.getUint16(o + 12),
      age: b.getUint16(o + 14),
    });
  }
  return { type: 'snap', total: b.getUint16(1), people };
}

// ---------------------------------------------------------------- rooms
// A room holds at most ROOM people, so everyone in it can be shown (people.js shows 50):
// nobody's hidden for want of room, and who's shown only changes when someone comes or
// goes. Past that, more rooms, kept even: a newcomer goes to the emptiest, and another
// room opens once they're all full, so nobody's put in a nearly empty overflow room.
// (Two in different rooms don't see each other.)
export const ROOM = 50;

/**
 * Which room a newcomer joins: `counts` is { name: people in it now }. Returns a name:
 * the emptiest room that isn't full, or a new one ("room-N") when every room is.
 */
export function pickRoom(counts, size = ROOM) {
  let best = null;
  for (const [name, n] of Object.entries(counts)) {
    if (n < size && (best === null || n < counts[best] || (n === counts[best] && name < best))) best = name;
  }
  if (best !== null) return best;
  for (let i = 1; ; i++) if (!(`room-${i}` in counts)) return `room-${i}`;
}

/**
 * Whether room `name` (with `counts[name]` people) should move into another: the fullest
 * other room with space for them all, if there's one bigger than it (so a few people
 * stranded in a room of their own join the crowd as soon as someone leaves it). Returns
 * that room's name, or null.
 */
export function mergeInto(name, counts, size = ROOM) {
  const n = counts[name] ?? 0;
  if (!n) return null;
  let best = null;
  for (const [other, m] of Object.entries(counts)) {
    // (bigger rooms take smaller; of two the same size, the later one moves: never both ways)
    if (other !== name && (m > n || (m === n && other < name)) && m + n <= size && (best === null || m > counts[best])) best = other;
  }
  return best;
}

/** The close code a room gives its sockets when they're to move (the browser rejoins at once). */
export const MOVE = 4001;
