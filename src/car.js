// Your car, parked out front: a boxy early-90s sedan, life size, that you can get into, and
// a display case for your prizes: figurines on the dash and the back shelf, pins on the
// seats, stickers in the windows and on the bumper (the spots are SPOTS; what's where is
// kept in this browser, CarDecor). The same car can be built more than once (the drive-in
// has one too); they share the decor. Once you're in: its views, or a free look round (CarSeat).
// Car space: nose toward +x, up +y, the driver's side toward -z, wheels on y = 0.
import * as THREE from 'three';
import { prizeModel } from './prize-models.js';
import { Batcher } from './fixtures.js';
import { HeadLook, HEAD } from './head-look.js';

const L = 4.6;
const W = 1.8;
const BUMPER = 0.12; // how far the bumpers stand out from the body's ends
const IN = W / 2 - 0.06; // the inside of the side panels
const BELT = 0.96; // the body's top edge along the cabin (the side windows start here)
const ROOF = 1.42;
const ROOF_IN = 1.36; // the roof's underside (the headliner)
const COWL = 0.9; // the foot of the windscreen
const TAIL = -1.9; // the foot of the back window
const RAKE = 0.44 / 0.85; // the windscreen's (and the back window's) rise per metre
/** Where the windscreen (A) and back window (C) lines are at height y. */
const aX = (y) => COWL - (y - BELT) / RAKE;
const cX = (y) => TAIL + (y - BELT) / RAKE;
const AXLES = [-1.32, 1.38];
const ARCH = 0.39; // wheel-arch radius, round the hub at TYRE
const TYRE = 0.32;
const SILL = 0.24; // the body's bottom edge
const FLOOR = 0.32; // the carpet's top
const DASH_TOP = 0.94;
const SHELF_Y = 0.97; // the parcel shelf under the back window
// seats: the front face's foot (x, y), how far it leans back (radians), its height, thickness and width
const FRONT_SEAT = { x: -0.6, y: 0.52, lean: 0.22, h: 0.6, t: 0.14, w: 0.5 };
const BACK_SEAT = { x: -1.32, y: 0.5, lean: 0.12, h: 0.47, t: 0.14, w: 1.2 };
const HEADREST = { gap: 0.03, h: 0.2, t: 0.1, w: 0.26 };
const SEAT_Z = 0.4; // the front seats' (and the steering wheel's) distance from the middle

/** A point on a seat back's front face, `k` of the way up it, `out` metres in front of it: [x, y]. */
function onSeat(s, k, out = 0, from = 0) {
  const ux = -Math.sin(s.lean);
  const uy = Math.cos(s.lean);
  const up = from + k * s.h;
  return [s.x + ux * up + uy * out, s.y + uy * up - ux * out];
}
const headrestAt = (k, out) => onSeat(FRONT_SEAT, 0, out, FRONT_SEAT.h + HEADREST.gap + k * HEADREST.h);

// the back window, halfway up (stickers go just inside it, facing out)
const BACK_GLASS = { x: (TAIL + cX(ROOF_IN)) / 2, y: (BELT + ROOF_IN) / 2, slope: Math.atan(RAKE) };
const backSticker = (z) => {
  const n = [-Math.sin(BACK_GLASS.slope), Math.cos(BACK_GLASS.slope)]; // (its outward normal)
  return [BACK_GLASS.x - n[0] * 0.02, BACK_GLASS.y - n[1] * 0.02, z];
};
const SIDE_GLASS = IN - 0.015; // the side windows' plane (in the middle of the frame round them)

/**
 * Where prizes go: id, the kind of prize, which decorating view shows it, position and
 * facing (yaw about +y, then `tilt` about the prize's own x, in car space), and the size
 * it's shown at (metres). Figurines stand on the dash (clear of the steering wheel) and
 * the back shelf, facing back; pins are on the seats, facing forward; stickers are inside
 * the glass, or on the back bumper, facing out.
 */
// (labelled within their view's tab, so just which one: "Left", not "Back shelf, left")
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const SPOTS = [
  ...[-0.08, 0.1, 0.28, 0.46, 0.64].map((z, i) => ({ id: `dash-${i + 1}`, label: `${i + 1}`, type: 'figurine', view: 'dash', at: [0.56, DASH_TOP, z], yaw: -Math.PI / 2, size: 0.14 })),
  ...[['left', -0.45], ['middle', 0], ['right', 0.45]].map(([side, z]) => ({ id: `shelf-${side}`, label: cap(side), type: 'figurine', view: 'shelf', at: [-1.58, SHELF_Y, z], yaw: -Math.PI / 2, size: 0.12 })),
  ...[['driver', -1, 'Driver'], ['passenger', 1, 'Passenger']].flatMap(([id, s, name]) => [
    { id: `seat-${id}`, label: name, type: 'pin', view: 'seats', at: [...onSeat(FRONT_SEAT, 0.55, 0.006), s * SEAT_Z], yaw: Math.PI / 2, tilt: -FRONT_SEAT.lean, size: 0.16 },
    { id: `headrest-${id}`, label: `${name} headrest`, type: 'pin', view: 'seats', at: [...headrestAt(0.5, -0.01 + 0.005), s * SEAT_Z], yaw: Math.PI / 2, tilt: -FRONT_SEAT.lean, size: 0.11 },
  ]),
  ...[['left', -0.42], ['middle', 0], ['right', 0.42]].map(([side, z]) => ({ id: `seat-back-${side}`, label: cap(side), type: 'pin', view: 'back', at: [...onSeat(BACK_SEAT, 0.5, 0.006), z], yaw: Math.PI / 2, tilt: -BACK_SEAT.lean, size: 0.14 })),
  ...[['left', -0.5], ['middle', 0], ['right', 0.5]].map(([side, z]) => ({ id: `window-back-${side}`, label: `Rear ${side}`, type: 'sticker', view: 'windows', at: backSticker(z), yaw: -Math.PI / 2, tilt: BACK_GLASS.slope - Math.PI / 2, size: 0.28 })),
  { id: 'window-left-front', label: 'Driver', type: 'sticker', view: 'windows', at: [0, 1.16, -SIDE_GLASS + 0.02], yaw: Math.PI, size: 0.3 },
  { id: 'window-left-back', label: 'Behind driver', type: 'sticker', view: 'windows', at: [-0.8, 1.15, -SIDE_GLASS + 0.02], yaw: Math.PI, size: 0.3 },
  { id: 'window-right-front', label: 'Passenger', type: 'sticker', view: 'windows', at: [0, 1.16, SIDE_GLASS - 0.02], yaw: 0, size: 0.3 },
  { id: 'window-right-back', label: 'Behind passenger', type: 'sticker', view: 'windows', at: [-0.8, 1.15, SIDE_GLASS - 0.02], yaw: 0, size: 0.3 },
  { id: 'bumper-left', label: 'Bumper left', type: 'sticker', view: 'windows', at: [-L / 2 - BUMPER - 0.02, 0.35, -0.45], yaw: -Math.PI / 2, size: 0.2 },
  { id: 'bumper-right', label: 'Bumper right', type: 'sticker', view: 'windows', at: [-L / 2 - BUMPER - 0.02, 0.35, 0.45], yaw: -Math.PI / 2, size: 0.2 },
];

/**
 * The views when you're in it: decorating, from the driver's seat (the dash), from the dash
 * looking back (the front seats), from behind the front seats (the back seat), and from
 * outside behind it (the back shelf, through the back window; the windows and bumper,
 * from its left corner). At the drive-in you sit back low in the driver's seat ('drive'),
 * so the roof's front edge is above the top of the screen (from there it's about 47° up;
 * the screen's top is about 39°).
 */
export const VIEWS = {
  // (each framed a little to the left: on a wide screen the panel is on the right)
  dash: { eye: [-0.3, 1.24, -0.02], look: [0.56, 1.02, 0.4] },
  seats: { eye: [0.38, 1.2, 0], look: [-0.65, 0.92, -0.28] },
  back: { eye: [-0.72, 1.31, 0], look: [-1.38, 0.8, -0.1] },
  shelf: { eye: [-3.3, 1.5, -0.2], look: [-1.6, 1.02, 0.25] },
  windows: { eye: [-3.3, 1.65, -2.1], look: [-0.9, 1.0, 0.3] },
  drive: { eye: [-0.25, 0.96, -0.3], look: [6, 3, -0.3] },
  free: { eye: [-0.3, 1.2, -0.3], look: [6, 1.0, -0.3] }, // the driver's seat, looking down the road: look round from there
};
/** The views you can look round from (HeadLook); the rest are held still, framed on their spots. */
export const LOOK_VIEWS = new Set(['free', 'drive']);

/**
 * The radio's buttons, under its display on the middle of the dash (car space: x0, x1,
 * y0, y1, z0, z1): clicked from inside, they're the same as the panel's.
 */
export const RADIO_BUTTONS = [
  { act: 'toggle', label: 'Mute', box: [0.285, 0.3, 0.62, 0.67, -0.072, -0.032] },
  { act: 'volume', label: 'Volume', box: [0.285, 0.3, 0.62, 0.67, -0.02, 0.02] },
  { act: 'next', label: 'Next track', box: [0.285, 0.3, 0.62, 0.67, 0.032, 0.072] },
];
const _inv = new THREE.Matrix4();
const _ray = new THREE.Ray();
const _rb = new THREE.Box3();
const _rh = new THREE.Vector3();

/** Which radio button of `car` the ray (world space) is on, or null. */
export function radioButtonAt(car, ray) {
  car.updateMatrixWorld();
  _ray.copy(ray).applyMatrix4(_inv.copy(car.matrixWorld).invert());
  let best = null;
  let bestD = Infinity;
  for (const b of RADIO_BUTTONS) {
    const [x0, x1, y0, y1, z0, z1] = b.box;
    _rb.min.set(x0 - 0.01, y0, z0);
    _rb.max.set(x1, y1, z1);
    const hit = _ray.intersectBox(_rb, _rh);
    const d = hit ? hit.distanceTo(_ray.origin) : Infinity;
    if (d < bestD && d < 2) [best, bestD] = [b, d];
  }
  return best;
}

/** The car's length and width (metres), bumpers aside. */
export const CAR_SIZE = { L, W };

/** A footprint for the player to bump into, at world position x, z with yaw `yaw`. */
export function carCollider(x, z, yaw) {
  const along = Math.abs(Math.cos(yaw)) > 0.5;
  const hx = along ? L / 2 + BUMPER + 0.05 : W / 2 + 0.05;
  const hz = along ? W / 2 + 0.05 : L / 2 + BUMPER + 0.05;
  return { minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
}

/** A wheel arch's edge along the body's bottom, from back to front over the top. */
function arch(xc, n = 14) {
  const a = Math.asin((TYRE - SILL) / ARCH);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = Math.PI + a - (i * (Math.PI + 2 * a)) / n;
    pts.push([xc + ARCH * Math.cos(t), TYRE + ARCH * Math.sin(t)]);
  }
  return pts;
}

/**
 * Build the car (a Group, in car space). `color` is the paint. It's three draw calls: the
 * body and cabin (one vertex-coloured material), the lights, and the glass.
 */
export function buildCar(color = 0x1f6f78) {
  const car = new THREE.Group();
  car.name = 'car';
  const B = new Batcher();
  const body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 });
  const lit = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fc4e0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  const paint = Batcher.paint(body, color);
  const trim = Batcher.paint(body, 0x1a1a1e); // the dash, handles, grille
  const bumper = Batcher.paint(body, 0x6e7178); // grey plastic: light enough to see a sticker's on it after dark
  const dark = Batcher.paint(body, 0x0e0e12);
  const seat = Batcher.paint(body, 0x4a3a48);
  const carpet = Batcher.paint(body, 0x2c2a32);
  const cloth = Batcher.paint(body, 0xb4ada2); // the headliner and the sun visors
  const door = Batcher.paint(body, 0x5a4c58);
  const chrome = Batcher.paint(body, 0xb8bcc4);
  const tyre = Batcher.paint(body, 0x111114);
  // (everything merged must match: non-indexed, with normals and uvs)
  const add = (mat, g) => B.add(mat, g.index ? g.toNonIndexed() : g);
  const m = new THREE.Matrix4();
  /** A box by its extents. */
  const box = (mat, x0, x1, y0, y1, z0, z1) => add(mat, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  /** A box of size sx, sy, sz centred on x, y, z, turned by rz about the car's width. */
  const tbox = (mat, sx, sy, sz, x, y, z, rz) => add(mat, new THREE.BoxGeometry(sx, sy, sz).applyMatrix4(m.makeRotationZ(rz).setPosition(x, y, z)));
  /** A side profile (x, y points) extruded across the car from z0 to z1, with holes. */
  const slab = (mat, pts, z0, z1, holes = []) => {
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    add(mat, new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, z0));
  };

  // ---- the body. The sides are the car's silhouette with the wheel arches cut out; between
  // them, the bonnet and boot are decks over the wheel wells, and the cabin is open down
  // to the floor pan. (Faces in the same plane flicker in PS1 Mode: where two pieces meet,
  // one stands a few cm proud, or their faces point opposite ways.)
  const side = [
    [-2.3, 0.36], [-2.26, SILL], ...arch(AXLES[0]), ...arch(AXLES[1]), [2.26, SILL], [L / 2, 0.36], [L / 2, 0.74], [2.26, 0.79],
    [0.95, 0.935], [COWL, BELT], [TAIL, BELT], [-2.22, 0.95], [-L / 2, 0.88],
  ];
  for (const s of [-1, 1]) slab(paint, side, s > 0 ? IN : -W / 2, s > 0 ? W / 2 : -IN);
  slab(paint, [[COWL - 0.02, 0.72], [L / 2, 0.72], [L / 2, 0.74], [2.26, 0.785], [0.95, 0.925], [COWL - 0.02, 0.925]], -IN, IN); // bonnet
  slab(paint, [[-L / 2, 0.72], [-1.5, 0.72], [-1.5, 0.95], [TAIL, 0.95], [-2.22, 0.94], [-L / 2, 0.87]], -IN, IN); // boot (and under the parcel shelf)
  box(paint, 1.78, L / 2, 0.27, 0.72, -IN, IN); // the nose, ahead of the front wells
  box(paint, -L / 2, -1.72, 0.27, 0.72, -IN, IN); // the tail
  box(dark, AXLES[1] - 0.4, AXLES[1] + 0.4, SILL, 0.72, -IN, IN); // front wheel wells (the engine bay)
  for (const s of [-1, 1]) box(dark, AXLES[0] - 0.4, AXLES[0] + 0.4, SILL, 0.72, s > 0 ? 0.62 : -IN, s > 0 ? IN : -0.62); // the back wheel tubs
  box(dark, -1.72, AXLES[1] - 0.4, SILL, 0.29, -IN, IN); // floor pan
  box(dark, COWL - 0.08, COWL - 0.02, 0.29, 0.925, -IN, IN); // bulkhead
  box(trim, COWL - 0.04, COWL + 0.06, 0.92, BELT, -IN + 0.04, IN - 0.04); // the scuttle, under the windscreen's foot
  // bumpers (standing out from the body's ends and sides) and a rubbing strip along each side
  box(bumper, L / 2 - 0.04, L / 2 + BUMPER, 0.24, 0.46, -W / 2 - 0.02, W / 2 + 0.02);
  box(bumper, -L / 2 - BUMPER, -L / 2 + 0.04, 0.24, 0.46, -W / 2 - 0.02, W / 2 + 0.02);
  for (const s of [-1, 1]) {
    box(bumper, AXLES[0] + ARCH + 0.02, AXLES[1] - ARCH - 0.02, 0.54, 0.6, s > 0 ? W / 2 - 0.02 : -W / 2 - 0.025, s > 0 ? W / 2 + 0.025 : -W / 2 + 0.02);
    for (const x of [-0.3, -1.16]) box(trim, x - 0.06, x + 0.06, 0.84, 0.865, s > 0 ? W / 2 - 0.02 : -W / 2 - 0.02, s > 0 ? W / 2 + 0.02 : -W / 2 + 0.02); // door handles
    // the door mirror, on an arm off the windscreen's foot
    box(paint, 0.72, 0.8, 0.99, 1.09, s * (W / 2 + 0.03) - 0.07, s * (W / 2 + 0.03) + 0.07);
    box(trim, 0.74, 0.79, 1.0, 1.04, s > 0 ? W / 2 - 0.08 : -W / 2 - 0.0, s > 0 ? W / 2 : -W / 2 + 0.08);
  }
  // the front: grille between the headlights, indicators at the corners; the back: tail lights and the plate
  box(trim, L / 2 - 0.02, L / 2 + 0.03, 0.5, 0.68, -0.36, 0.36);
  const light = (c) => Batcher.paint(lit, c);
  for (const s of [-1, 1]) {
    const zz = (a, b) => (s > 0 ? [a, b] : [-b, -a]);
    box(light(0xfff2d2), L / 2 - 0.02, L / 2 + 0.03, 0.5, 0.68, ...zz(0.4, 0.78));
    box(light(0xffa030), L / 2 - 0.02, L / 2 + 0.03, 0.5, 0.58, ...zz(0.79, 0.88));
    box(light(0xc8221e), -L / 2 - 0.03, -L / 2 + 0.02, 0.66, 0.82, ...zz(0.42, 0.86));
  }
  box(Batcher.paint(body, 0xf4ecd8), -L / 2 - 0.03, -L / 2 + 0.02, 0.5, 0.62, -0.22, 0.22);
  // wheels: tyres with a hubcap
  for (const x of AXLES) for (const s of [-1, 1]) {
    add(tyre, new THREE.CylinderGeometry(TYRE, TYRE, 0.2, 24).rotateX(Math.PI / 2).translate(x, TYRE, s * (W / 2 - 0.12)));
    add(chrome, new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16).rotateX(Math.PI / 2).translate(x, TYRE, s * (W / 2 - 0.015)));
    add(trim, new THREE.CylinderGeometry(0.06, 0.06, 0.04, 10).rotateX(Math.PI / 2).translate(x, TYRE, s * (W / 2 + 0.02)));
  }

  // ---- the cabin: a frame round the side windows on each side (the pillars), the roof, glass
  const frameTop = ROOF_IN + 0.02; // (tucked under the roof's edge)
  const frontWin = [[0.78, 0.99], [aX(1.355) - 0.06, 1.355], [-0.4, 1.355], [-0.4, 0.99]];
  const backWin = [[-0.5, 0.99], [-0.5, 1.355], [-0.92, 1.355], [-1.45, 0.99]];
  for (const s of [-1, 1]) {
    slab(paint, [[COWL, BELT], [aX(frameTop), frameTop], [cX(frameTop), frameTop], [TAIL, BELT]], s > 0 ? IN - 0.04 : -IN, s > 0 ? IN : -IN + 0.04, [frontWin, backWin]);
  }
  box(paint, cX(ROOF_IN), aX(ROOF_IN), ROOF_IN, ROOF, -W / 2 + 0.03, W / 2 - 0.03);
  const pane = (w, h, x, y, z, ry, rx = 0) => add(glass, new THREE.PlaneGeometry(w, h).applyMatrix4(m.makeRotationFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')).setPosition(x, y, z)));
  const glassLen = (ROOF_IN - BELT) / Math.sin(Math.atan(RAKE));
  const tilt = Math.PI / 2 - Math.atan(RAKE);
  pane(2 * (IN - 0.04), glassLen, (COWL + aX(ROOF_IN)) / 2, (BELT + ROOF_IN) / 2, 0, Math.PI / 2, -tilt);
  pane(2 * (IN - 0.04), glassLen, (TAIL + cX(ROOF_IN)) / 2, (BELT + ROOF_IN) / 2, 0, -Math.PI / 2, -tilt);
  for (const s of [-1, 1]) {
    for (const win of [frontWin, backWin]) {
      const g = new THREE.ShapeGeometry(new THREE.Shape(win.map(([x, y]) => new THREE.Vector2(x, y))));
      add(glass, g.translate(0, 0, s * SIDE_GLASS));
    }
  }

  // ---- inside: carpet, door cards, the dash, the steering wheel, seats, the parcel shelf, the headliner
  const SIN = IN - 0.05; // (the door cards' inner faces)
  box(carpet, -1.5, COWL - 0.08, 0.29, FLOOR, -SIN, SIN);
  for (const s of [-1, 1]) {
    const zz = (a, b) => (s > 0 ? [a, b] : [-b, -a]);
    box(door, -1.5, COWL - 0.08, FLOOR - 0.03, BELT - 0.01, ...zz(SIN, IN));
    box(seat, -0.5, 0.3, 0.62, 0.68, ...zz(SIN - 0.07, SIN)); // armrest
  }
  box(trim, 0.42, COWL - 0.06, 0.5, DASH_TOP - 0.02, -SIN + 0.005, SIN - 0.005);
  box(Batcher.paint(body, 0x34343e), 0.4, COWL - 0.06, DASH_TOP - 0.02, DASH_TOP, -SIN + 0.01, SIN - 0.01); // its top
  box(trim, 0.44, 0.62, DASH_TOP, 1.0, -SEAT_Z - 0.19, -SEAT_Z + 0.19); // the instruments' hood
  box(light(0x2f7f8c), 0.42, 0.44, DASH_TOP + 0.005, 0.99, -SEAT_Z - 0.16, -SEAT_Z + 0.16); // the dials, lit
  box(trim, 0.3, 0.42, 0.45, 0.8, -0.12, 0.12); // the middle of the dash, down to the console
  box(light(0x2f8f52), 0.29, 0.3, 0.7, 0.75, -0.08, 0.08); // the radio's display, round the back (its LCD's in front, nearby: see below)
  // and its buttons (RADIO_BUTTONS): mute (two bars), volume (three rising bars) and next
  // track (a triangle and a bar)
  const glyph = light(0xffc46a);
  for (const b of RADIO_BUTTONS) box(dark, ...b.box);
  const [mx0, , my0, my1] = RADIO_BUTTONS[0].box;
  const gy = [my0 + 0.012, my1 - 0.012];
  const mid = (b) => (b.box[4] + b.box[5]) / 2;
  const mz = mid(RADIO_BUTTONS[0]);
  for (const dz of [-0.007, 0.007]) box(glyph, mx0 - 0.006, mx0, ...gy, mz + dz - 0.003, mz + dz + 0.003);
  const vz = mid(RADIO_BUTTONS[1]);
  for (const [i, h] of [0.35, 0.65, 1].entries()) box(glyph, mx0 - 0.006, mx0, gy[0], gy[0] + h * (gy[1] - gy[0]), vz + (i - 1) * 0.008 - 0.0025, vz + (i - 1) * 0.008 + 0.0025);
  const ny = (my0 + my1) / 2;
  const nz = mid(RADIO_BUTTONS[2]);
  const tri = new THREE.Shape([new THREE.Vector2(-0.01, -0.008), new THREE.Vector2(0.006, 0), new THREE.Vector2(-0.01, 0.008)]);
  add(glyph, new THREE.ExtrudeGeometry(tri, { depth: 0.006, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(mx0, ny, nz)); // (the shape's x runs along the car's z; it stands out toward you)
  box(glyph, mx0 - 0.006, mx0, ny - 0.008, ny + 0.008, nz + 0.008, nz + 0.012);
  box(trim, -0.62, 0.3, FLOOR, 0.52, -0.1, 0.1); // console
  box(trim, 0.04, 0.06, 0.52, 0.66, -0.01, 0.01); // the gear stick
  box(trim, 0.025, 0.075, 0.66, 0.71, -0.025, 0.025);
  // the steering wheel: a rim on three spokes, tipped back toward you, on a column into the dash
  const tip = 0.44;
  const hub = new THREE.Vector3(0.22, 0.82, -SEAT_Z);
  const wheel = m.clone().makeRotationZ(-tip).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2)).setPosition(hub);
  add(trim, new THREE.TorusGeometry(0.19, 0.018, 8, 28).applyMatrix4(wheel));
  add(trim, new THREE.CylinderGeometry(0.055, 0.055, 0.05, 12).rotateX(Math.PI / 2).applyMatrix4(wheel));
  for (const [sx, sy, x, y] of [[0.17, 0.03, -0.095, 0], [0.17, 0.03, 0.095, 0], [0.03, 0.17, 0, -0.095]]) add(trim, new THREE.BoxGeometry(sx, sy, 0.015).translate(x, y, 0).applyMatrix4(wheel));
  tbox(trim, 0.3, 0.05, 0.05, hub.x + 0.15 * Math.cos(tip), hub.y - 0.15 * Math.sin(tip), -SEAT_Z, -tip);
  /** A seat back (s: FRONT_SEAT or BACK_SEAT) at z, `w` wide. */
  const back = (s, z, w) => {
    const [x, y] = onSeat(s, 0.5, -s.t / 2);
    tbox(seat, s.t, s.h, w, x, y, z, s.lean);
  };
  for (const s of [-1, 1]) {
    const z = s * SEAT_Z;
    box(seat, FRONT_SEAT.x - 0.02, FRONT_SEAT.x + 0.5, FLOOR, FRONT_SEAT.y, z - FRONT_SEAT.w / 2, z + FRONT_SEAT.w / 2);
    back(FRONT_SEAT, z, FRONT_SEAT.w);
    const [hx, hy] = headrestAt(0.5, -0.01 - HEADREST.t / 2);
    tbox(seat, HEADREST.t, HEADREST.h, HEADREST.w, hx, hy, z, FRONT_SEAT.lean);
    for (const dz of [-0.07, 0.07]) {
      const [px, py] = onSeat(FRONT_SEAT, 0, -0.06, FRONT_SEAT.h + HEADREST.gap / 2);
      tbox(chrome, 0.012, HEADREST.gap + 0.04, 0.012, px, py, z + dz, FRONT_SEAT.lean);
    }
  }
  box(seat, BACK_SEAT.x - 0.02, BACK_SEAT.x + 0.46, FLOOR, BACK_SEAT.y, -BACK_SEAT.w / 2, BACK_SEAT.w / 2);
  back(BACK_SEAT, 0, BACK_SEAT.w);
  box(carpet, TAIL, -1.5, 0.95, SHELF_Y, -SIN, SIN); // the parcel shelf
  box(cloth, cX(ROOF_IN), aX(ROOF_IN), ROOF_IN - 0.015, ROOF_IN, -SIN, SIN); // headliner
  for (const s of [-1, 1]) box(Batcher.paint(body, 0xa8a196), -0.18, 0.1, ROOF_IN - 0.035, ROOF_IN - 0.015, s * SEAT_Z - 0.17, s * SEAT_Z + 0.17); // sun visors
  box(trim, 0.05, 0.065, 1.3, ROOF_IN - 0.015, -0.008, 0.008); // the mirror's stem
  box(trim, 0.03, 0.07, 1.24, 1.3, -0.12, 0.12); // and the mirror
  B.build(car);
  for (const c of car.children) if (c.material === glass) c.renderOrder = 3;
  // the radio's LCD (radio.js RadioDisplay gives it its material): its own draw call, so
  // it's only shown near the car, with the prizes; the plain display's behind it
  const lcdBox = new THREE.BoxGeometry(0.01, 0.05, 0.16).translate(0.285, 0.725, 0);
  const uv = lcdBox.attributes.uv;
  for (let i = 0; i < uv.count; i++) if (i < 4 || i >= 8) uv.setXY(i, 0.01, 0.02); // (only the face toward you, -x, shows the picture; the rest, a corner of plain LCD)
  const lcd = new THREE.Mesh(lcdBox, new THREE.MeshBasicMaterial({ color: 0x58e08a, toneMapped: false }));
  lcd.name = 'radio-lcd';
  lcd.visible = false;
  car.add(lcd);
  car.userData.radioLcd = lcd;
  car.userData.lights = lit;
  // the spots, to hang prizes on
  car.userData.spots = {};
  for (const s of SPOTS) {
    const holder = new THREE.Group();
    holder.position.set(...s.at);
    holder.rotation.set(s.tilt || 0, s.yaw, 0, 'YXZ');
    holder.userData.spot = s;
    holder.name = s.id;
    car.add(holder);
    car.userData.spots[s.id] = holder;
  }
  return car;
}

// ------------------------------------------------------------------ the decor

const KEY = 'bb.car';

/** What's on display where ({ spotId: prizeId }), kept in this browser. */
export class CarDecor {
  constructor(storage = null) {
    this.storage = storage;
    try {
      this.spots = JSON.parse(storage?.getItem(KEY) || '{}') || {};
    } catch {
      this.spots = {};
    }
  }

  set(spotId, prizeId) {
    if (prizeId) this.spots[spotId] = prizeId;
    else delete this.spots[spotId];
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.spots));
    } catch {
      // (storage blocked: it lasts this visit)
    }
  }
}

/**
 * Show or hide the prizes in `car` (a figurine is several draw calls: they're only drawn
 * when you're near enough to see them).
 */
export function showPrizes(car, on) {
  if (car.userData.prizesShown === on) return;
  car.userData.prizesShown = on;
  car.userData.radioLcd.visible = on;
  for (const holder of Object.values(car.userData.spots)) holder.visible = on;
}

/** Put the prizes on display in `car` (`known`: prize id -> prize), replacing whatever was. */
export function dressCar(car, decor, known) {
  for (const s of SPOTS) {
    const holder = car.userData.spots[s.id];
    const want = decor.spots[s.id];
    if (holder.userData.showing === want) continue;
    holder.userData.showing = want;
    holder.clear();
    const prize = want && known.get(want);
    if (!prize) continue;
    prizeModel(prize).then((model) => {
      if (!model || holder.userData.showing !== want) return;
      model.scale.setScalar(s.size);
      holder.add(model);
    });
  }
}

// ------------------------------------------------------------------ getting in

const MOVE_TIME = 1.1; // seconds, getting in or out, or between views
const easeInOut = (k) => k * k * (3 - 2 * k);
const _m = new THREE.Matrix4();
const _box = new THREE.Box3();
const _hit = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * You, in a car: the camera eases from where you were standing to one of the car's VIEWS
 * (the driver's seat first), between them, and back out again. The decorating views hold
 * still, framed on their spots; from the free look and the drive-in's seat you can look
 * around (`turn()`, from dragging), within a head's turn of the view (HeadLook).
 */
export class CarSeat {
  constructor() {
    this.car = null;
    this.tween = null;
    this.view = null;
    this.head = new HeadLook();
    this.onArrive = null; // (view) => …, once the camera's there
  }

  /** Is the ray on `car` (within `far` metres)? Its distance, or null. */
  static pick(car, ray, far) {
    _box.setFromObject(car);
    if (!ray.intersectBox(_box, _hit)) return null;
    const d = _hit.distanceTo(ray.origin);
    return d <= far ? d : null;
  }

  /** A view's camera pose in the world: { pos, quat } (`lookAt`, a world point, overrides where it looks). */
  pose(name, lookAt = null) {
    const v = VIEWS[name];
    this.car.updateMatrixWorld();
    const pos = new THREE.Vector3(...v.eye).applyMatrix4(this.car.matrixWorld);
    const look = lookAt || new THREE.Vector3(...v.look).applyMatrix4(this.car.matrixWorld);
    // on a tall screen the panel covers the bottom half: look lower, so it's all above it
    if (this.tall && !lookAt && name !== 'free') look.y -= 0.5 * pos.distanceTo(look);
    return { pos, quat: new THREE.Quaternion().setFromRotationMatrix(_m.lookAt(pos, look, UP)) };
  }

  enter(car, camera, view = 'dash', lookAt = null) {
    if (this.busy) return;
    this.car = car;
    this.tall = camera.aspect < 1;
    this.standing = { pos: camera.position.clone(), quat: camera.quaternion.clone() };
    this.view = view;
    this._goTo(camera, this.pose(view, lookAt));
  }

  setView(view, camera) {
    if (!this.car || view === this.view || !VIEWS[view]) return;
    this.view = view;
    this._goTo(camera, this.pose(view));
  }

  _goTo(camera, to) {
    this.head.clear();
    this.tween = { from: { pos: camera.position.clone(), quat: camera.quaternion.clone() }, to, t: 0 };
  }

  exit(camera, onDone) {
    if (!this.car) return;
    this.head.clear();
    this.tween = { from: { pos: camera.position.clone(), quat: camera.quaternion.clone() }, to: this.standing, t: 0, onDone, leaving: true };
  }

  /** Turn your head by a drag of dx, dy pixels. */
  turn(dx, dy) {
    this.head.turn(dx, dy); // (held still unless it's a view you can look round from)
  }

  /** True while the car has the camera (in it, or getting in or out). */
  get busy() {
    return Boolean(this.car || this.tween);
  }

  get seated() {
    return Boolean(this.car && !this.tween);
  }

  update(dt, camera) {
    const tw = this.tween;
    if (!tw) {
      this.head.apply(camera);
      return;
    }
    tw.t += dt;
    const k = easeInOut(Math.min(1, tw.t / MOVE_TIME));
    camera.position.lerpVectors(tw.from.pos, tw.to.pos, k);
    camera.quaternion.slerpQuaternions(tw.from.quat, tw.to.quat, k);
    if (tw.t < MOVE_TIME) return;
    this.tween = null;
    if (tw.leaving) {
      this.car = null;
      this.view = null;
      tw.onDone?.();
    } else {
      if (LOOK_VIEWS.has(this.view)) this.head.centre(tw.to.quat, this.view === 'free' ? HEAD.car : HEAD.seat);
      this.onArrive?.(this.view);
    }
  }
}
