// The presence wire format (EXPLORATORY: see docs/presence.md): who else is in the store,
// as small binary WebSocket messages. Shared by the browser (presence.js) and the Worker's
// room (worker/presence.js), so pure: no DOM or Node APIs.
//
// Positions are whole centimetres in int16 (±327 m covers the store, the lot and the
// drive-in), the heading a byte (256 steps a turn). A message is the same few bytes
// whoever sends it, so a snapshot of 30 people is about 280 bytes.
//
//   browser → room   'P' x y z yaw                    8 bytes: where I am now
//   room → browser   'S' total n (id x y z yaw)×n     4 + 9n bytes: everyone (else) near you
//   room → browser   'Y' id                           3 bytes: which id is you (once, on joining)

export const TICK = 0.5; // seconds: the most often a browser sends, and a room sends snapshots
export const MAX_SHOWN = 32; // the most other people a snapshot carries
export const POS = 0x50; // 'P'
export const SNAP = 0x53; // 'S'
export const YOU = 0x59; // 'Y'

const cm = (m) => Math.max(-32768, Math.min(32767, Math.round(m * 100)));
const byteYaw = (yaw) => Math.round(((yaw / (Math.PI * 2)) % 1 + 1) * 256) & 255;

/** My position as the 8 bytes sent to the room. */
export function encodePos(x, y, z, yaw) {
  const b = new DataView(new ArrayBuffer(8));
  b.setUint8(0, POS);
  b.setInt16(1, cm(x));
  b.setInt16(3, cm(y));
  b.setInt16(5, cm(z));
  b.setUint8(7, byteYaw(yaw));
  return b.buffer;
}

/** The room's reading of a position message, or null if it isn't one. */
export function decodePos(buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength !== 8) return null;
  const b = new DataView(buf);
  if (b.getUint8(0) !== POS) return null;
  return { x: b.getInt16(1), y: b.getInt16(3), z: b.getInt16(5), yaw: b.getUint8(7) };
}

/** A snapshot: `people` are { id, x, y, z, yaw } in the wire's units (cm, yaw bytes). */
export function encodeSnap(total, people) {
  const n = Math.min(people.length, 255);
  const b = new DataView(new ArrayBuffer(4 + 9 * n));
  b.setUint8(0, SNAP);
  b.setUint16(1, Math.min(total, 65535));
  b.setUint8(3, n);
  for (let i = 0; i < n; i++) {
    const p = people[i];
    const o = 4 + 9 * i;
    b.setUint16(o, p.id);
    b.setInt16(o + 2, p.x);
    b.setInt16(o + 4, p.y);
    b.setInt16(o + 6, p.z);
    b.setUint8(o + 8, p.yaw);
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
  const n = Math.min(b.getUint8(3), (buf.byteLength - 4) / 9 | 0);
  const people = [];
  for (let i = 0; i < n; i++) {
    const o = 4 + 9 * i;
    people.push({
      id: b.getUint16(o),
      x: b.getInt16(o + 2) / 100,
      y: b.getInt16(o + 4) / 100,
      z: b.getInt16(o + 6) / 100,
      yaw: (b.getUint8(o + 8) / 256) * Math.PI * 2,
    });
  }
  return { type: 'snap', total: b.getUint16(1), people };
}
