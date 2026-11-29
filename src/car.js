// Your car, parked out front: a boxy early-90s hatchback you can get into, and a display
// case for your prizes: figurines on the dash, pins on the seat backs, stickers on the
// windows (the spots are SPOTS; what's where is kept in this browser, CarDecor). The same
// car can be built more than once (the drive-in has one too); they share the decor.
// Car space: nose toward +x, up +y, the driver's side toward -z, wheels on y = 0.
import * as THREE from 'three';
import { prizeModel } from './prize-models.js';
import { Batcher } from './fixtures.js';

const L = 4.2;
const W = 1.76;
const SILL = 0.82; // the body's top edge (the windows start here)
const ROOF = 1.42;
const BUMPER = 0.14; // how far the bumpers stand out from the body's ends
const CABIN = { x0: -1.25, x1: 0.75 }; // front of the rear window to the foot of the windscreen
const DASH = { x: 0.52, y: 0.86 }; // the middle of the dashboard's top (figurines stand on it)
const WHEEL_X = 0.24; // the steering wheel
const BACK_GLASS = { x: CABIN.x0 + ((ROOF - SILL) * Math.tan(0.5)) / 2, y: (ROOF + SILL) / 2 }; // the back window's middle

/**
 * Where prizes go: id, the kind of prize, position and facing (yaw about +y, then `tilt`
 * about the prize's own x, in car space), and the size it's shown at (metres). Figurines
 * stand on the passenger's half of the dash (clear of the steering wheel), facing back;
 * pins are on the seat backs, facing forward; stickers are inside the glass, facing out.
 */
export const SPOTS = [
  ...[-0.1, 0.16, 0.42, 0.68].map((z, i) => ({ id: `dash-${i + 1}`, label: `Dashboard ${i + 1}`, type: 'figurine', at: [DASH.x - 0.07, DASH.y + 0.005, z], yaw: -Math.PI / 2, size: 0.15 })),
  { id: 'seat-driver', label: "Driver's seat", type: 'pin', at: [-0.19, 1.1, -0.4], yaw: Math.PI / 2, size: 0.12 },
  { id: 'seat-passenger', label: 'Passenger seat', type: 'pin', at: [-0.19, 1.1, 0.4], yaw: Math.PI / 2, size: 0.12 },
  { id: 'seat-back-left', label: 'Back seat, left', type: 'pin', at: [-0.87, 1.1, -0.09], yaw: Math.PI / 2, size: 0.1 },
  { id: 'seat-back-right', label: 'Back seat, right', type: 'pin', at: [-0.87, 1.1, 0.09], yaw: Math.PI / 2, size: 0.1 },
  { id: 'window-back-left', label: 'Back window, left', type: 'sticker', at: [BACK_GLASS.x + 0.014, BACK_GLASS.y - 0.007, -0.4], yaw: -Math.PI / 2, tilt: -0.5, size: 0.32 },
  { id: 'window-back-right', label: 'Back window, right', type: 'sticker', at: [BACK_GLASS.x + 0.014, BACK_GLASS.y - 0.007, 0.4], yaw: -Math.PI / 2, tilt: -0.5, size: 0.32 },
  { id: 'window-left-front', label: "Driver's window", type: 'sticker', at: [-0.1, 1.12, -W / 2 + 0.065], yaw: Math.PI, size: 0.28 },
  { id: 'window-left-back', label: 'Left back window', type: 'sticker', at: [-0.7, 1.12, -W / 2 + 0.065], yaw: Math.PI, size: 0.28 },
  { id: 'window-right-front', label: 'Passenger window', type: 'sticker', at: [-0.1, 1.12, W / 2 - 0.065], yaw: 0, size: 0.28 },
  { id: 'window-right-back', label: 'Right back window', type: 'sticker', at: [-0.7, 1.12, W / 2 - 0.065], yaw: 0, size: 0.28 },
];

/** Where your eyes are in the driver's seat, and where you're looking (car space). */
export const DRIVER = { eye: [-0.08, 1.24, -0.4], look: [4, 1.0, -0.4] };

/**
 * The views when you're decorating: from the driver's seat (the dash), from the dash
 * looking back (the seats), and from outside, behind the car's left corner (the windows).
 */
export const VIEWS = {
  // (each framed a little to the left: on a wide screen the panel is on the right)
  dash: { eye: [-0.16, 1.26, 0.05], look: [DASH.x, DASH.y + 0.02, 0.5] },
  seats: { eye: [0.52, 1.34, 0], look: [-0.75, 0.98, -0.4] }, // (the back seat's pins show between the front seats)
  windows: { eye: [-3.1, 1.5, -2.2], look: [-0.6, 1.05, 0.7] },
  drive: { eye: DRIVER.eye, look: DRIVER.look }, // (at the drive-in: looking at the screen)
};
export const VIEW_OF = { figurine: 'dash', pin: 'seats', sticker: 'windows' };

/** The car's half length and half width (metres). */
export const CAR_SIZE = { L, W };

/** A footprint for the player to bump into, at world position x, z with yaw `yaw`. */
export function carCollider(x, z, yaw) {
  const along = Math.abs(Math.cos(yaw)) > 0.5;
  const hx = along ? L / 2 + BUMPER + 0.05 : W / 2 + 0.05;
  const hz = along ? W / 2 + 0.05 : L / 2 + BUMPER + 0.05;
  return { minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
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
  const trim = Batcher.paint(body, 0x1a1a1e);
  const seat = Batcher.paint(body, 0x4a3a48);
  const tyre = Batcher.paint(body, 0x111114);
  const plate = Batcher.paint(body, 0xf4ecd8);
  const m = new THREE.Matrix4();
  const e = new THREE.Euler();
  /** A box at x, y, z, turned by rz about the car's width (pillars, the seat backs). */
  const box = (mat, sx, sy, sz, x, y, z, rz = 0) => B.boxAt(mat, m.makeRotationFromEuler(e.set(0, 0, rz)).setPosition(x, y, z), 0, 0, 0, sx, sy, sz);
  const midCabin = (CABIN.x0 + CABIN.x1) / 2;
  // body: the lower shell, bonnet, boot and door tops (open on top over the cabin, so you see in)
  box(paint, L, 0.42, W, 0, 0.5, 0);
  box(paint, L / 2 - CABIN.x1, 0.12, W, (L / 2 + CABIN.x1) / 2, SILL - 0.06, 0);
  box(paint, CABIN.x0 + L / 2, 0.12, W, (CABIN.x0 - L / 2) / 2, SILL - 0.06, 0);
  for (const s of [-1, 1]) box(paint, CABIN.x1 - CABIN.x0, 0.12, 0.06, midCabin, SILL - 0.06, s * (W / 2 - 0.03));
  // bumpers, standing well out from the body's ends and sides, and a rubbing strip along
  // each side (a face a cm from one of the body's would flicker in PS1 Mode)
  box(trim, 0.18, 0.22, W + 0.1, L / 2 + BUMPER - 0.09, 0.36, 0);
  box(trim, 0.18, 0.22, W + 0.1, -L / 2 - BUMPER + 0.09, 0.36, 0);
  box(trim, 1.9, 0.06, W + 0.06, 0, 0.46, 0); // (between the wheels, which stand out further)
  // the cabin: pillars and roof
  const ph = ROOF - SILL;
  for (const s of [-1, 1]) {
    const z = s * (W / 2 - 0.06);
    box(paint, 0.07, ph / Math.cos(0.75), 0.07, CABIN.x1 - ph * Math.tan(0.75) / 2, (ROOF + SILL) / 2, z, 0.75); // A pillar (the windscreen's slope)
    box(paint, 0.16, ph / Math.cos(0.5), 0.07, CABIN.x0 + ph * Math.tan(0.5) / 2, (ROOF + SILL) / 2, z, -0.5); // C pillar
    box(paint, 0.06, ph, 0.06, -0.42, (ROOF + SILL) / 2, z); // B pillar
  }
  const roof0 = CABIN.x0 + ph * Math.tan(0.5);
  const roof1 = CABIN.x1 - ph * Math.tan(0.75);
  box(paint, roof1 - roof0 + 0.08, 0.06, W - 0.08, (roof0 + roof1) / 2, ROOF, 0);
  // glass: windscreen, back window, side windows
  const pane = (w, h, x, y, z, ry, rx = 0) => {
    const g = new THREE.PlaneGeometry(w, h);
    g.applyMatrix4(m.makeRotationFromEuler(e.set(rx, ry, 0, 'YXZ')).setPosition(x, y, z));
    B.add(glass, g);
  };
  pane(W - 0.14, ph / Math.cos(0.75), CABIN.x1 - ph * Math.tan(0.75) / 2, (ROOF + SILL) / 2, 0, Math.PI / 2, -0.75);
  pane(W - 0.14, ph / Math.cos(0.5), CABIN.x0 + ph * Math.tan(0.5) / 2, (ROOF + SILL) / 2, 0, -Math.PI / 2, -0.5);
  for (const s of [-1, 1]) pane(roof1 - roof0, ph - 0.03, (roof0 + roof1) / 2, (ROOF + SILL) / 2, s * (W / 2 - 0.05), 0);
  // inside: floor, dashboard and steering wheel, seats
  box(trim, CABIN.x1 - CABIN.x0, 0.04, W - 0.12, midCabin, 0.72, 0);
  box(trim, 0.44, DASH.y - 0.73, W - 0.12, DASH.x, (DASH.y + 0.71) / 2, 0);
  box(Batcher.paint(body, 0x34343e), 0.44, 0.012, W - 0.13, DASH.x, DASH.y, 0); // its top
  // the steering wheel, roughly: a square rim on a column
  for (const [y, h, dz, w] of [[1.1, 0.04, 0, 0.32], [0.82, 0.04, 0, 0.32], [0.96, 0.32, -0.15, 0.04], [0.96, 0.32, 0.15, 0.04]]) box(trim, 0.04, h, w, WHEEL_X, y, -0.4 + dz);
  box(trim, DASH.x - 0.22 - WHEEL_X, 0.05, 0.05, (DASH.x - 0.22 + WHEEL_X) / 2, 0.92, -0.4);
  const chair = (x, z, wide, back = 0.52) => {
    box(seat, 0.5, 0.12, wide, x, 0.8, z);
    box(seat, 0.12, back, wide, x - 0.27, 0.86 + back / 2, z, 0.1);
  };
  chair(0.0, -0.4, 0.52, 0.46);
  chair(0.0, 0.4, 0.52, 0.46);
  chair(-0.68, 0, W - 0.2, 0.4); // the back bench (low: the back window slopes over it)
  // wheels (eight-sided), lights, a number plate
  for (const x of [-1.32, 1.3]) for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.31, 0.31, 0.22, 10).rotateX(Math.PI / 2);
    g.translate(x, 0.31, s * (W / 2 - 0.04)); // (standing 7 cm out from the body's side)
    B.add(tyre, g);
  }
  for (const s of [-1, 1]) {
    box(Batcher.paint(lit, 0xfff2d2), 0.04, 0.14, 0.34, L / 2 + 0.01, 0.62, s * 0.58);
    box(Batcher.paint(lit, 0xc8221e), 0.04, 0.12, 0.3, -L / 2 - 0.01, 0.64, s * 0.6);
  }
  box(plate, 0.04, 0.12, 0.42, -L / 2 - BUMPER - 0.02, 0.4, 0); // (on the bumper)
  B.build(car);
  for (const c of car.children) if (c.material === glass) c.renderOrder = 3;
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
 * (the driver's seat first), between them, and back out again.
 */
export class CarSeat {
  constructor() {
    this.car = null;
    this.tween = null;
    this.view = null;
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
    if (this.tall && !lookAt) look.y -= 0.5 * pos.distanceTo(look);
    return { pos, quat: new THREE.Quaternion().setFromRotationMatrix(_m.lookAt(pos, look, UP)) };
  }

  enter(car, camera, view = 'dash', lookAt = null) {
    if (this.busy) return;
    this.car = car;
    this.tall = camera.aspect < 1;
    this.standing = { pos: camera.position.clone(), quat: camera.quaternion.clone() };
    this.view = view;
    this.tween = { from: this.standing, to: this.pose(view, lookAt), t: 0 };
  }

  setView(view, camera) {
    if (!this.car || view === this.view || !VIEWS[view]) return;
    this.view = view;
    this.tween = { from: { pos: camera.position.clone(), quat: camera.quaternion.clone() }, to: this.pose(view), t: 0 };
  }

  exit(camera, onDone) {
    if (!this.car) return;
    this.tween = { from: { pos: camera.position.clone(), quat: camera.quaternion.clone() }, to: this.standing, t: 0, onDone, leaving: true };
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
    if (!tw) return;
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
    }
  }
}
