// Other customers' cars in the lot (EXPLORATORY MOCK-UP: see docs/presence.md). With
// `?people`, the lot's random decorative cars go, but for two staff cars down at the far
// end, and each customer in the store gets a car in a stall of their own:
//
// - A random stall, but the same one on every screen: each customer's id shuffles the free
//   stalls (seeded, so every browser shuffles them alike) and they take the first that's free.
// - Your own stall by the door is never in the list (outside.js leaves it out, and the few
//   kept clear for the view out of the door), so your car is always where you left it.
// - When the lot's full, a new customer just doesn't get a car.
// - A car dissolves in when its customer arrives, and theirs dissolves out when they leave
//   (the same dither as the people).
//
// - You can't walk through them: each stall's footprint is in `colliders` (the store's, which
//   the controls walk against) while a car's in it, and the decorative cars' are taken away.
//
// One more instanced mesh (one draw call).
import * as THREE from 'three';
import { hash, rng } from './util.js';
import { addFade } from './people.js';

const STAFF = 2;

export class LotCars {
  constructor(lot, colliders) {
    this.lot = lot;
    this.colliders = colliders;
    const { stalls, parked, bodies } = lot;
    // the decorative cars in the lot go, footprints and all (the drive-in's and the one at
    // the gas pump stay)
    const m = new THREE.Matrix4();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    parked.forEach((c, i) => {
      if (!c.lot) return;
      bodies.setMatrixAt(i, zero);
      const k = colliders.indexOf(c.box);
      if (k >= 0) colliders.splice(k, 1);
    });
    bodies.instanceMatrix.needsUpdate = true;
    // their cars: the same model and paint, with the fade
    const geo = bodies.geometry.clone();
    geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(stalls.length).fill(0), 1));
    this.mesh = new THREE.InstancedMesh(geo, addFade(bodies.material.clone()), stalls.length);
    this.mesh.name = 'customers-cars';
    this.mesh.frustumCulled = false;
    this.mesh.count = stalls.length;
    stalls.forEach((s, i) => {
      this.mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, lot.ground, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw), new THREE.Vector3(1, 1, 1)));
      this.mesh.setColorAt(i, new THREE.Color(0xffffff));
    });
    bodies.parent.add(this.mesh);
    this.fade = new Float32Array(stalls.length);
    this.want = new Float32Array(stalls.length);
    this.owner = new Array(stalls.length).fill(null); // stall → customer id
    // the staff park at the far end of the front lot, as staff do
    const front = stalls.map((s, i) => [s, i]).filter(([s]) => !s.back);
    front.sort((a, b) => b[0].x - a[0].x);
    this.staff = front.slice(0, STAFF).map(([, i]) => i);
    this.staff.forEach((i, k) => this.park(i, `staff-${k}`, k ? 0x3a4a5a : 0x8a2a2a, true));
  }

  park(i, id, color, now = false) {
    this.owner[i] = id;
    if (!this.colliders.includes(this.lot.stalls[i].box)) this.colliders.push(this.lot.stalls[i].box);
    this.want[i] = 1;
    if (now) this.fade[i] = 1;
    this.mesh.setColorAt(i, new THREE.Color(color));
    this.mesh.instanceColor.needsUpdate = true;
  }

  /** The customers in the store, in the order they arrived: cars for the newcomers, none for those gone. */
  set(ids) {
    const here = new Set(ids);
    this.owner.forEach((o, i) => {
      if (o !== null && !String(o).startsWith('staff') && !here.has(o)) this.want[i] = 0; // (theirs dissolves out)
    });
    const parked = new Set(this.owner.filter((o, i) => o !== null && this.want[i] > 0));
    for (const id of ids) {
      if (parked.has(id)) continue;
      // their own shuffle of the stalls: the first one free is theirs
      const r = rng(hash(`car:${id}`));
      const order = this.owner.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const stall = order.find((i) => this.owner[i] === null);
      if (stall === undefined) break; // (the lot's full: no car)
      const colors = this.lot.colors;
      this.park(stall, id, colors[hash(String(id)) % colors.length]);
    }
  }

  update(dt) {
    const a = this.mesh.geometry.attributes.aFade;
    for (let i = 0; i < this.fade.length; i++) {
      const f = this.fade[i] + Math.sign(this.want[i] - this.fade[i]) * Math.min(Math.abs(this.want[i] - this.fade[i]), dt * 1.5);
      this.fade[i] = f;
      a.array[i] = f;
      if (f === 0 && this.want[i] === 0 && this.owner[i] !== null) {
        this.owner[i] = null; // (gone: the stall's free again, to walk through too)
        const k = this.colliders.indexOf(this.lot.stalls[i].box);
        if (k >= 0) this.colliders.splice(k, 1);
      }
    }
    a.needsUpdate = true;
  }
}
