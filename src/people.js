// Other customers, drawn as people (EXPLORATORY MOCK-UP: see docs/presence.md). Not wired to
// the presence room yet: `fakeCrowd()` makes up a crowd from the plan (some browsing at the
// shelves, some walking an aisle), so the looks can be compared. `?people` turns it on:
//
//   ?people              low-poly shoppers; members as their prize figurines; some holding a
//                        tape (its real cover), with a gap on the shelf where it came from
//   ?people=shoppers     shoppers only (no figurines)
//   &hold=0 / &gaps=0    without the held tapes / the shelf gaps
//   &crowd=N             how many on the sales floor (default 16)
//
// Shoppers are three instanced meshes (shirts, heads, legs): three draw calls for any crowd.
// Their shading is baked into vertex colours, like outside.js, so they need no lights and
// look the same in PS1 Mode. Figurines are one mesh each here (a real version would
// instance each kind).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash, rng } from './util.js';
import { slotMatrix, slotNormal, roomAt } from './layout.js';
import { coverCanvas, coverData } from './covers.js';
import { prizeModel } from './prize-models.js';
import { FILLER_PRIZES } from './rewards.js';

const MAX = 100;
const SHIRTS = [0xd8423a, 0x3a6fd8, 0x2f9e5a, 0xe8b830, 0x8a4fc8, 0xe8e4da, 0x2a2a30, 0xe07a2a, 0x3ab8c8, 0xc84f8a];
const SKIN = [0xf2d0b0, 0xe0b090, 0xc08a60, 0x8a5a3a, 0x5a3a24];
const LIGHT = { top: 1, side: 0.78, front: 0.9, bottom: 0.55 };

/** A box with its shading baked into vertex colours (lit from above, a little from the front). */
function shadedBox(w, h, d, x, y, z, color) {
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

// The shopper, feet at the origin, facing +z, about 1.72 m tall. Low-poly on purpose: the
// background customers of a 90s game.
function shirtGeometry() {
  return mergeGeometries([
    shadedBox(0.4, 0.56, 0.22, 0, 1.2, 0, 0xffffff), // torso
    shadedBox(0.1, 0.52, 0.12, -0.26, 1.2, 0, 0xffffff), // arms
    shadedBox(0.1, 0.52, 0.12, 0.26, 1.2, 0, 0xffffff),
  ]);
}
function headGeometry() {
  return mergeGeometries([
    shadedBox(0.1, 0.08, 0.1, 0, 1.51, 0, 0xffffff), // neck
    shadedBox(0.2, 0.23, 0.21, 0, 1.6, 0, 0xffffff), // face
    shadedBox(0.08, 0.08, 0.08, -0.26, 0.9, 0.0, 0xffffff), // hands
    shadedBox(0.08, 0.08, 0.08, 0.26, 0.9, 0.0, 0xffffff),
    shadedBox(0.22, 0.07, 0.23, 0, 1.735, -0.01, 0x2a1c14), // hair
    shadedBox(0.22, 0.16, 0.05, 0, 1.64, -0.11, 0x2a1c14),
  ]);
}
// one leg, hanging from the hip (the origin), with its shoe
function legGeometry() {
  return mergeGeometries([shadedBox(0.14, 0.84, 0.15, 0, -0.44, 0, 0x34466e), shadedBox(0.13, 0.07, 0.25, 0, -0.865, 0.04, 0x1e1e22)]);
}

const basic = () => new THREE.MeshBasicMaterial({ vertexColors: true });

export class People {
  constructor({ plan, catalog, tapes, scene, hold = true, gaps = true, figurines = true }) {
    Object.assign(this, { plan, catalog, tapes, hold, gaps, figurines });
    this.group = new THREE.Group();
    this.group.name = 'people';
    scene.add(this.group);
    const mesh = (geo, n) => {
      const m = new THREE.InstancedMesh(geo, basic(), n);
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    this.shirts = mesh(shirtGeometry(), MAX);
    this.heads = mesh(headGeometry(), MAX);
    this.legs = mesh(legGeometry(), MAX * 2);
    this.people = [];
    this.held = new Map(); // person id → the tape mesh in their hands
    this.figures = new Map(); // person id → their figurine
    this.m = new THREE.Matrix4();
    this.leg = new THREE.Matrix4();
    this.c = new THREE.Color();
    this.time = 0;
  }

  /** The crowd to show: [{ id, x, z, yaw, walk: null | { ax, az, bx, bz, speed }, member, slot }]. */
  async set(people) {
    for (const p of this.people) if (p.slot != null && this.gaps) this.tapes.show(p.slot);
    this.people = people.slice(0, MAX);
    for (const p of this.people) {
      if (p.slot != null && this.gaps) this.tapes.hide(p.slot);
      if (p.slot != null && this.hold && !this.held.has(p.id)) this.held.set(p.id, this.tapeFor(p.slot));
      if (p.member && this.figurines && !this.figures.has(p.id)) this.figures.set(p.id, await this.figurineFor(p));
    }
  }

  /** A VHS box with the slot's real cover, for someone to hold (the cover both sides, so it reads from anywhere). */
  tapeFor(slotIndex) {
    const v = this.plan.slots[slotIndex].video;
    const tex = new THREE.CanvasTexture(coverCanvas(coverData(v, this.catalog.aisleById?.get(v.aisle), this.catalog.store), 160));
    tex.colorSpace = THREE.SRGBColorSpace;
    const side = new THREE.MeshBasicMaterial({ color: 0x18181c });
    const front = new THREE.MeshBasicMaterial({ map: tex });
    front.userData.thumbnail = true; // (sharp in PS1 Mode, like every cover)
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.19, 0.03), [side, side, side, side, front, front]);
    this.group.add(box);
    return box;
  }

  /** One of the prize figurines, life-size (about 1.5 m): how a member could appear. */
  async figurineFor(p) {
    const figs = FILLER_PRIZES.filter((f) => f.type === 'figurine');
    const model = await prizeModel(figs[p.id % figs.length]);
    if (!model) return null;
    const box = new THREE.Box3().setFromObject(model);
    const s = 1.5 / Math.max(0.01, box.max.y - box.min.y);
    const holder = new THREE.Group();
    model.scale.setScalar(s);
    model.position.y = -box.min.y * s;
    holder.add(model);
    this.group.add(holder);
    return holder;
  }

  update(dt, visibleRooms) {
    this.time += dt;
    let n = 0;
    for (const p of this.people) {
      // where they are now: walkers pace their stretch of aisle, there and back
      let x = p.x, z = p.z, yaw = p.yaw, moving = false;
      if (p.walk) {
        const w = p.walk;
        const len = Math.hypot(w.bx - w.ax, w.bz - w.az);
        const t = (this.time * w.speed + p.id * 1.7) % (2 * len);
        const k = t < len ? t / len : 2 - t / len;
        x = w.ax + (w.bx - w.ax) * k;
        z = w.az + (w.bz - w.az) * k;
        yaw = Math.atan2(w.bx - w.ax, w.bz - w.az) + (t < len ? 0 : Math.PI);
        moving = true;
      }
      p.now = { x, z, yaw }; // (for the security monitor)
      const shown = !visibleRooms || visibleRooms.has(roomAt(this.plan, { x, z }));
      const fig = this.figures.get(p.id);
      if (fig) {
        // a figurine glides like a game piece, with a little hop when it walks
        fig.visible = shown;
        fig.position.set(x, moving ? Math.abs(Math.sin(this.time * 7 + p.id)) * 0.06 : 0, z);
        fig.rotation.y = yaw;
      }
      const tape = this.held.get(p.id);
      if (tape) {
        tape.visible = shown && !fig;
        // held up in the right hand, out to the side and turned half towards the aisle, so
        // whoever comes along it can see what it is
        const rx = -Math.cos(yaw), rz = Math.sin(yaw); // (their right)
        tape.position.set(x + Math.sin(yaw) * 0.22 + rx * 0.3, 1.3, z + Math.cos(yaw) * 0.22 + rz * 0.3);
        tape.rotation.set(-0.25, yaw - 0.9, 0, 'YXZ');
      }
      if (fig || !shown || n >= MAX) continue;
      const bob = moving ? Math.abs(Math.sin(this.time * 7 + p.id)) * 0.035 : 0;
      this.m.makeRotationY(yaw).setPosition(x, bob, z);
      this.shirts.setMatrixAt(n, this.m);
      this.heads.setMatrixAt(n, this.m);
      this.shirts.setColorAt(n, this.c.setHex(SHIRTS[p.id % SHIRTS.length]));
      this.heads.setColorAt(n, this.c.setHex(SKIN[(p.id * 7) % SKIN.length]));
      const swing = moving ? Math.sin(this.time * 7 + p.id) * 0.45 : 0;
      for (const [i, side] of [[0, -1], [1, 1]]) {
        this.leg.makeRotationX(swing * side).setPosition(side * 0.09, 0.9, 0);
        this.legs.setMatrixAt(n * 2 + i, this.leg.premultiply(this.m));
      }
      n++;
    }
    for (const mesh of [this.shirts, this.heads]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.legs.count = n * 2;
    this.legs.instanceMatrix.needsUpdate = true;
  }
}

/**
 * A made-up crowd for the mock-up: people browsing the sales floor's shelves (standing
 * 0.7 m out, facing a tape: some of them holding it) and walking along them, plus a few in
 * the other rooms and out on the lot (for the security monitor).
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
      member: r() < 0.3,
      slot: !walking && r() < 0.45 ? index : null,
    });
  }
  // a few elsewhere: anywhere inside the other rooms, and on the lot
  for (const room of plan.rooms.filter((q) => q.id !== 'main' && q.id !== 'hall')) {
    const k = 1 + Math.floor(r() * 3);
    for (let i = 0; i < k; i++) {
      people.push({ id: people.length + 100, x: room.x0 + 0.6 + r() * (room.x1 - room.x0 - 1.2), z: room.z0 + 0.6 + r() * (room.z1 - room.z0 - 1.2), yaw: r() * 6.28, walk: null, member: false, slot: null });
    }
  }
  // and a few out on the lot, by the cars
  const o = plan.outside;
  for (let i = 0; i < 4; i++) people.push({ id: people.length + 100, x: -12 + r() * 24, z: o.z0 + 3 + r() * 9, yaw: r() * 6.28, walk: null, member: false, slot: null });
  return people;
}
