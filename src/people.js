// Other customers, drawn as people (EXPLORATORY MOCK-UP: see docs/presence.md). Not wired to
// the presence room yet: `fakeCrowd()` makes up a crowd from the plan (some browsing at the
// shelves, some walking an aisle), so the look can be judged. `?people` turns it on:
//
//   ?people              low-poly shoppers, some holding a tape (its real cover, at arm's
//                        length), with a gap on the shelf where it came from
//   &hold=0 / &gaps=0    without the held tapes / the shelf gaps
//   &crowd=N             how many on the sales floor (default 16)
//
// A shopper is PS1-era blocky but jointed: legs, upper arms, forearms and head each turn on
// their own pivot, so they walk (arms swinging against the legs), stand about (breathing,
// shifting their weight, looking round), and hold a tape out in both hands to read it. Each
// part is one instanced mesh for the whole crowd (eight draw calls, any crowd size), with
// its shading baked into vertex colours, so they need no lights and look the same in HD and
// PS1 Mode. Anyone within a foot of you dissolves away (a dither, like the era's games), so
// you never see the inside of someone's head; arrivals and departures dissolve the same way.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash, rng } from './util.js';
import { slotMatrix, slotNormal, roomAt } from './layout.js';
import { coverCanvas, coverData } from './covers.js';

const MAX = 100;
const NEAR = 0.3; // metres (a foot): closer than this, they're gone
const FADE_FROM = 0.6; // metres: they start dissolving here
const SHIRTS = [0xd8423a, 0x3a6fd8, 0x2f9e5a, 0xe8b830, 0x8a4fc8, 0xe8e4da, 0x2a2a30, 0xe07a2a, 0x3ab8c8, 0xc84f8a, 0x6a8a3a, 0x9a2a4a];
const PANTS = [0x34466e, 0x2a2a30, 0x5a4a3a, 0x4a5a6a, 0x3a5a8a, 0x6a6a5a];
const SKIN = [0xf2d0b0, 0xe0b090, 0xc08a60, 0x8a5a3a, 0x5a3a24];
const HAIR = [0x2a1c14, 0x0e0c0c, 0x6a4424, 0xc89a50, 0x8a3a1a, 0x9a9a9a];
const CAPS = [0xc8302a, 0x2a4ab8, 0x1a1a1e, 0x2a8a4a];
const LIGHT = { top: 1, side: 0.78, front: 0.9, bottom: 0.55 };

/** A box with its shading baked into vertex colours (lit from above, a little from the front). */
function box(w, h, d, x, y, z, color = 0xffffff) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  const n = g.attributes.normal;
  const c = new THREE.Color(color);
  const cols = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const k = n.getY(i) > 0.5 ? LIGHT.top : n.getY(i) < -0.5 ? LIGHT.bottom : Math.abs(n.getZ(i)) > 0.5 ? LIGHT.front : LIGHT.side;
    cols.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.deleteAttribute('uv');
  return g;
}
const merge = (...parts) => mergeGeometries(parts);

// The body, feet at the origin, facing +z, about 1.75 m tall. Each part about its own pivot
// (white is tinted per person: shirt, trousers, skin or hair; anything else keeps its colour).
const HIP = 0.92;
const SHOULDER = { x: 0.27, y: 1.42 };
const ELBOW = 0.26; // metres below the shoulder
const NECK = 1.49;
const PARTS = {
  // the torso (shirt): a belt, a band across the chest, a collar
  torso: () => merge(box(0.42, 0.5, 0.24, 0, 1.21, 0), box(0.44, 0.06, 0.26, 0, 0.97, 0, 0x2a2a2a), box(0.425, 0.05, 0.245, 0, 1.31, 0, 0xc8c8c8), box(0.2, 0.04, 0.2, 0, 1.47, 0, 0xe0e0e0)),
  // a leg from the hip (trousers), with half the seat, a turn-up and a shoe
  leg: () => merge(box(0.21, 0.14, 0.23, 0, -0.02, 0), box(0.15, 0.84, 0.16, 0, -0.46, 0), box(0.16, 0.04, 0.17, 0, -0.85, 0, 0xb0b0b0), box(0.14, 0.08, 0.28, 0, -0.88, 0.05, 0x1e1e22)),
  // the upper arm from the shoulder (a short sleeve)
  sleeve: () => merge(box(0.12, 0.28, 0.14, 0, -0.12, 0)),
  // the forearm and hand, from the elbow (skin)
  forearm: () => merge(box(0.09, 0.27, 0.1, 0, -0.13, 0), box(0.1, 0.1, 0.07, 0, -0.31, 0.01, 0xf0f0f0)),
  // the head from the neck (skin): a face with eyes, brows, a nose, a mouth and ears
  head: () => merge(
    box(0.1, 0.07, 0.1, 0, 0.02, 0),
    box(0.22, 0.25, 0.23, 0, 0.165, 0),
    box(0.04, 0.05, 0.05, 0, 0.15, 0.125, 0xd8d8d8),
    box(0.04, 0.03, 0.01, -0.052, 0.19, 0.118, 0x141414),
    box(0.04, 0.03, 0.01, 0.052, 0.19, 0.118, 0x141414),
    box(0.05, 0.012, 0.01, -0.052, 0.222, 0.118, 0x3a2a20),
    box(0.05, 0.012, 0.01, 0.052, 0.222, 0.118, 0x3a2a20),
    box(0.07, 0.016, 0.01, 0, 0.085, 0.118, 0x7a3a3a),
    box(0.03, 0.06, 0.05, -0.115, 0.165, 0),
    box(0.03, 0.06, 0.05, 0.115, 0.165, 0),
  ),
  // three haircuts, from the neck too (tinted per person)
  short: () => merge(box(0.24, 0.07, 0.25, 0, 0.31, -0.005), box(0.24, 0.16, 0.05, 0, 0.23, -0.115), box(0.02, 0.07, 0.18, -0.118, 0.255, -0.02), box(0.02, 0.07, 0.18, 0.118, 0.255, -0.02), box(0.22, 0.04, 0.03, 0, 0.29, 0.115)),
  long: () => merge(box(0.245, 0.08, 0.255, 0, 0.31, -0.005), box(0.25, 0.36, 0.06, 0, 0.15, -0.12), box(0.025, 0.27, 0.19, -0.122, 0.18, -0.02), box(0.025, 0.27, 0.19, 0.122, 0.18, -0.02), box(0.22, 0.05, 0.03, 0, 0.285, 0.115)),
  cap: () => merge(box(0.25, 0.1, 0.255, 0, 0.32, -0.005), box(0.21, 0.025, 0.13, 0, 0.285, 0.17), box(0.06, 0.02, 0.06, 0, 0.375, 0), box(0.24, 0.08, 0.05, 0, 0.22, -0.115, 0x2a1c14)),
};
const STYLES = ['short', 'long', 'cap'];

/** A vertex-coloured material that dissolves each instance by its `aFade` (1 shown, 0 gone). */
function fadeMaterial() {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = `attribute float aFade;\nvarying float vFade;\n${s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvFade = aFade;')}`;
    // a 4×4 ordered dither: the screen-door fade of the era
    s.fragmentShader = `varying float vFade;\nfloat bb_bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }\nfloat bb_bayer4(vec2 a) { return bb_bayer2(0.5 * a) * 0.25 + bb_bayer2(a); }\n${s.fragmentShader.replace('void main() {', 'void main() {\n\tif (vFade < 0.999 && vFade <= bb_bayer4(gl_FragCoord.xy)) discard;')}`;
  };
  return m;
}

export class People {
  constructor({ plan, catalog, tapes, scene, hold = true, gaps = true }) {
    Object.assign(this, { plan, catalog, tapes, hold, gaps });
    this.group = new THREE.Group();
    this.group.name = 'people';
    scene.add(this.group);
    const mesh = (part, n) => {
      const geo = PARTS[part]();
      geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1));
      const m = new THREE.InstancedMesh(geo, fadeMaterial(), n);
      m.count = 0;
      m.frustumCulled = false;
      m.name = `people: ${part}`;
      this.group.add(m);
      return m;
    };
    this.parts = {
      torso: mesh('torso', MAX),
      leg: mesh('leg', MAX * 2),
      sleeve: mesh('sleeve', MAX * 2),
      forearm: mesh('forearm', MAX * 2),
      head: mesh('head', MAX),
      short: mesh('short', MAX),
      long: mesh('long', MAX),
      cap: mesh('cap', MAX),
    };
    this.people = [];
    this.held = new Map(); // person id → the tape in their hands
    this.time = 0;
    this.m = new THREE.Matrix4();
    this.part = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.v = new THREE.Vector3();
    this.w = new THREE.Vector3();
    this.elbow = new THREE.Matrix4();
    this.s = new THREE.Vector3();
    this.one = new THREE.Vector3(1, 1, 1);
    this.c = new THREE.Color();
  }

  /** The crowd to show: [{ id, x, z, yaw, walk: null | { ax, az, bx, bz, speed }, slot }]. */
  set(people) {
    for (const p of this.people) if (p.slot != null && this.gaps) this.tapes.show(p.slot);
    this.people = people.slice(0, MAX);
    for (const p of this.people) {
      p.fade ??= 0; // (everyone dissolves in)
      if (p.slot != null && this.gaps) this.tapes.hide(p.slot);
      if (p.slot != null && this.hold && !this.held.has(p.id)) this.held.set(p.id, this.tapeFor(p.slot));
    }
  }

  /** A VHS box with the slot's real cover, for someone to hold (the cover both sides). */
  tapeFor(slotIndex) {
    const v = this.plan.slots[slotIndex].video;
    const tex = new THREE.CanvasTexture(coverCanvas(coverData(v, this.catalog.aisleById?.get(v.aisle), this.catalog.store), 160));
    tex.colorSpace = THREE.SRGBColorSpace;
    const side = new THREE.MeshBasicMaterial({ color: 0x18181c });
    const front = new THREE.MeshBasicMaterial({ map: tex });
    front.userData.thumbnail = true; // (sharp in PS1 Mode, like every cover)
    const tape = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.19, 0.03), [side, side, side, side, front, front]);
    this.group.add(tape);
    return tape;
  }

  /** Puts instance `i` of a part at `pivot` in the current body (this.m), turned by rx, ry, rz. */
  place(mesh, i, pivot, rx, ry, rz, fade, color) {
    this.e.set(rx, ry, rz, 'YXZ');
    this.part.compose(pivot, this.q.setFromEuler(this.e), this.one).premultiply(this.m);
    mesh.setMatrixAt(i, this.part);
    mesh.geometry.attributes.aFade.array[i] = fade;
    if (color !== undefined) mesh.setColorAt(i, this.c.setHex(color));
  }

  /** Where everyone is and what they're doing, this frame. `visibleRooms`: only those rooms' people are drawn. */
  update(dt, camera, visibleRooms) {
    this.time += dt;
    const T = this.time;
    const P = this.parts;
    const counts = { short: 0, long: 0, cap: 0 };
    let n = 0;
    for (const p of this.people) {
      // where they are now: walkers pace their stretch of aisle, there and back
      let x = p.x, z = p.z, yaw = p.yaw, moving = false;
      if (p.walk) {
        const w = p.walk;
        const len = Math.hypot(w.bx - w.ax, w.bz - w.az);
        const t = (T * w.speed + p.id * 1.7) % (2 * len);
        const k = t < len ? t / len : 2 - t / len;
        x = w.ax + (w.bx - w.ax) * k;
        z = w.az + (w.bz - w.az) * k;
        yaw = Math.atan2(w.bx - w.ax, w.bz - w.az) + (t < len ? 0 : Math.PI);
        moving = true;
      }
      p.now = { x, z, yaw }; // (for the security monitor)
      // dissolve away within a foot of you (and in, when they arrive)
      const d = Math.hypot(camera.position.x - x, camera.position.z - z);
      const want = Math.max(0, Math.min(1, (d - NEAR) / (FADE_FROM - NEAR)));
      p.fade += Math.sign(want - p.fade) * Math.min(Math.abs(want - p.fade), dt * 3);
      const shown = (!visibleRooms || visibleRooms.has(roomAt(this.plan, { x, z }))) && p.fade > 0.01;
      const tape = this.held.get(p.id);
      if (tape) tape.visible = shown && p.fade > 0.5;
      if (!shown || n >= MAX) continue;

      // the body: a bob in the step, or breathing and a slow shift of weight standing still
      const r = p.id * 2.39;
      const step = T * 7.5 + r;
      const bob = moving ? Math.abs(Math.sin(step)) * 0.035 : 0;
      const sway = moving ? 0 : Math.sin(T * 0.6 + r) * 0.025;
      this.m.makeRotationY(yaw).setPosition(x, bob, z);
      this.e.set(0, 0, sway);
      this.part.compose(this.v.set(0, 0, 0), this.q.setFromEuler(this.e), this.s.set(1, 1 + (moving ? 0 : Math.sin(T * 1.7 + r) * 0.008), 1));
      this.m.multiply(this.part);
      const f = p.fade;
      const shirt = SHIRTS[p.id % SHIRTS.length];
      const skin = SKIN[(p.id * 7) % SKIN.length];
      this.place(P.torso, n, this.v.set(0, 0, 0), 0, 0, 0, f, shirt);

      // legs: a stride walking; standing, one knee a little looser than the other
      const stride = moving ? Math.sin(step) * 0.5 : 0;
      for (const [k, side] of [[0, -1], [1, 1]]) {
        this.place(P.leg, n * 2 + k, this.v.set(side * 0.1, HIP, 0), stride * side + (moving ? 0 : side * sway * 2), 0, 0, f, PANTS[(p.id * 3) % PANTS.length]);
      }

      // arms: swinging against the legs; holding a tape, elbows bent and both hands out in
      // front at chest height, holding it up to read
      const holding = tape && !moving;
      for (const [k, side] of [[0, -1], [1, 1]]) {
        const rx = holding ? -0.55 : moving ? -stride * side * 0.8 : Math.sin(T * 1.1 + r + side) * 0.04;
        const rz = holding ? -side * 0.38 : side * 0.06;
        const bend = holding ? -1.05 : moving ? -0.35 : -0.15;
        this.place(P.sleeve, n * 2 + k, this.v.set(side * SHOULDER.x, SHOULDER.y, 0), rx, 0, rz, f, shirt);
        // (the forearm hangs from the elbow, at the end of the upper arm just placed)
        this.e.set(bend, 0, 0, 'YXZ');
        this.part.multiply(this.elbow.compose(this.w.set(0, -ELBOW, 0), this.q.setFromEuler(this.e), this.one));
        P.forearm.setMatrixAt(n * 2 + k, this.part);
        P.forearm.geometry.attributes.aFade.array[n * 2 + k] = f;
        P.forearm.setColorAt(n * 2 + k, this.c.setHex(skin));
      }

      // the head: looking down at the tape, or round the shelves now and then
      const look = holding || moving ? 0 : Math.sin(T * 0.37 + r) * 0.6 * Math.max(0, Math.sin(T * 0.21 + r * 3));
      const nod = holding ? 0.35 : moving ? 0.05 : 0.1 + Math.sin(T * 0.5 + r) * 0.05;
      this.place(P.head, n, this.v.set(0, NECK, 0), nod, look, 0, f, skin);
      const style = STYLES[(p.id * 5) % STYLES.length];
      const hair = style === 'cap' ? CAPS[p.id % CAPS.length] : HAIR[(p.id * 11) % HAIR.length];
      this.place(P[style], counts[style]++, this.v.set(0, NECK, 0), nod, look, 0, f, hair);

      if (tape) {
        // between the hands, tipped up to read
        tape.position.set(0, 1.24, 0.42).applyMatrix4(this.m);
        tape.rotation.set(-0.5, yaw - 0.6, 0, 'YXZ'); // (turned a little, so the cover shows past them)
      }
      n++;
    }
    for (const [name, mesh] of Object.entries(P)) {
      mesh.count = name in counts ? counts[name] : name === 'torso' || name === 'head' ? n : n * 2;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.geometry.attributes.aFade.needsUpdate = true;
    }
  }
}

/**
 * A made-up crowd for the mock-up: people browsing the sales floor's shelves (standing
 * 0.75 m out, facing a tape: some of them holding it) and walking along them, plus a few in
 * the other rooms (for the security monitor). Nobody's outside: the store only shows people
 * in the store.
 */
export function fakeCrowd(plan, { count = 16, seed = 'crowd' } = {}) {
  const r = rng(hash(seed));
  const main = plan.slots.map((s, i) => [s, i]).filter(([s]) => s.face && !s.box && roomAt(plan, s.face.origin) === 'main');
  const people = [];
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  for (let id = 1; people.length < count && id < count * 20; id++) {
    const [slot, index] = main[Math.floor(r() * main.length)];
    pos.setFromMatrixPosition(slotMatrix(slot, m));
    const nrm = slotNormal(slot);
    const x = pos.x + nrm.x * 0.75;
    const z = pos.z + nrm.z * 0.75;
    if (people.some((p) => Math.hypot(p.x - x, p.z - z) < 1.2)) continue; // (not on top of each other)
    const walking = r() < 0.35;
    const t = { x: -nrm.z, z: nrm.x }; // along the shelf
    const reach = 1 + r() * 1.5;
    people.push({
      id,
      x,
      z,
      yaw: Math.atan2(-nrm.x, -nrm.z), // facing the shelf
      walk: walking ? { ax: x - t.x * reach, az: z - t.z * reach, bx: x + t.x * reach, bz: z + t.z * reach, speed: 0.9 + r() * 0.5 } : null,
      slot: !walking && r() < 0.45 ? index : null,
    });
  }
  for (const room of plan.rooms.filter((q) => q.id !== 'main' && q.id !== 'hall')) {
    const k = 1 + Math.floor(r() * 3);
    for (let i = 0; i < k; i++) {
      people.push({ id: people.length + 100, x: room.x0 + 0.6 + r() * (room.x1 - room.x0 - 1.2), z: room.z0 + 0.6 + r() * (room.z1 - room.z0 - 1.2), yaw: r() * 6.28, walk: null, slot: null });
    }
  }
  return people;
}
