// Other customers, drawn as people (EXPLORATORY MOCK-UP: see docs/presence.md). Not wired to
// the presence room yet: `fakeCrowd()` makes up a crowd from the plan (browsing the shelves,
// walking an aisle, crouched at the capsule machines, on the lounge's couches, queuing at the
// till, hanging about by the door), so the look and the rules can be judged. `?people` turns
// it on:
//
//   ?people              the crowd, with the shelf gaps, the held tapes and the cashier
//   &hold=0 / &gaps=0    without the held tapes / the shelf gaps
//   &rules=0             without the crowd rules (everyone shown, even where it'd look odd)
//   &crowd=N             how many browsing the sales floor (default 16)
//
// A shopper is PS1-era blocky but jointed (thighs, shins, upper arms, forearms and head each
// turn on their own pivot), so they walk, stand about (breathing, shifting their weight,
// looking round), hold a tape out in both hands, crouch at a machine and sit on a couch. Each
// part is one instanced mesh for the whole crowd (ten draw calls, any crowd size), shading
// baked into vertex colours, so they need no lights and look the same in HD and PS1 Mode.
// Anyone within a foot of you dissolves away (a dither, like the era's games); arrivals and
// departures dissolve the same way.
//
// Who's shown: at most MAX, and the crowd rules keep the busy spots from looking silly (one
// player per machine, one per seat, two at the till, nobody standing about in the doorway).
// In the real thing the presence room would choose, with the same rules.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash, rng } from './util.js';
import { slotMatrix, slotNormal, roomAt } from './layout.js';
import { atlasMaterial } from './tapes.js';
import { seatPlan } from './seats.js';
import { MachineRoom } from './machines.js';
import { STATE, tapeKey } from './presence-wire.js';

export const MAX = 50;
const NEAR = 0.3; // metres (a foot): closer than this, they're gone
const FADE_FROM = 0.6; // metres: they start dissolving here
const GRACE = 10; // seconds someone gone from the room stays (a dropped connection's back by then), before they dissolve
const SHIRTS = [0xd8423a, 0x3a6fd8, 0x2f9e5a, 0xe8b830, 0x8a4fc8, 0xe8e4da, 0x2a2a30, 0xe07a2a, 0x3ab8c8, 0xc84f8a, 0x6a8a3a, 0x9a2a4a];
const PANTS = [0x34466e, 0x2a2a30, 0x5a4a3a, 0x4a5a6a, 0x3a5a8a, 0x6a6a5a];
const SKIN = [0xf2d0b0, 0xe0b090, 0xc08a60, 0x8a5a3a, 0x5a3a24];
const HAIR = [0x2a1c14, 0x0e0c0c, 0x6a4424, 0xc89a50, 0x8a3a1a, 0x9a9a9a];
const CAPS = [0xc8302a, 0x2a4ab8, 0x1a1a1e, 0x2a8a4a];
const LIGHT = { top: 1, side: 0.78, front: 0.9, bottom: 0.55 };

/** A box with its shading baked into vertex colours (lit from above, a little from the front). */
function box(w, h, d, x, y, z, color = 0xffffff, rot = null) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  if (rot) g.rotateZ(rot);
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
const THIGH = 0.44; // metres, hip to knee
const SHOULDER = { x: 0.235, y: 1.42 }; // (57 cm across: was 66, wider than the capsule machines are apart)
const ELBOW = 0.26; // metres below the shoulder
const NECK = 1.49;
const PARTS = {
  // the torso (shirt): a belt, a band across the chest, a collar
  torso: () => merge(box(0.38, 0.5, 0.24, 0, 1.21, 0), box(0.4, 0.06, 0.26, 0, 0.97, 0, 0x2a2a2a), box(0.385, 0.05, 0.245, 0, 1.31, 0, 0xc8c8c8), box(0.2, 0.04, 0.2, 0, 1.47, 0, 0xe0e0e0)),
  // a thigh from the hip (trousers), with half the seat
  thigh: () => merge(box(0.19, 0.14, 0.23, 0, -0.02, 0), box(0.15, 0.44, 0.165, 0, -0.22, 0)),
  // a shin from the knee, with a turn-up and a shoe
  shin: () => merge(box(0.15, 0.42, 0.16, 0, -0.2, 0), box(0.16, 0.04, 0.17, 0, -0.41, 0, 0xb0b0b0), box(0.14, 0.08, 0.28, 0, -0.44, 0.05, 0x1e1e22)),
  // the upper arm from the shoulder (a short sleeve)
  sleeve: () => merge(box(0.11, 0.28, 0.14, 0, -0.12, 0)),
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
  // the same head dozing: eyes shut (two dark slits), brows down, the mouth fallen open
  dozing: () => merge(
    box(0.1, 0.07, 0.1, 0, 0.02, 0),
    box(0.22, 0.25, 0.23, 0, 0.165, 0),
    box(0.04, 0.05, 0.05, 0, 0.15, 0.125, 0xd8d8d8),
    box(0.045, 0.008, 0.01, -0.052, 0.185, 0.118, 0x141414),
    box(0.045, 0.008, 0.01, 0.052, 0.185, 0.118, 0x141414),
    box(0.05, 0.012, 0.01, -0.052, 0.21, 0.118, 0x3a2a20),
    box(0.05, 0.012, 0.01, 0.052, 0.21, 0.118, 0x3a2a20),
    box(0.04, 0.03, 0.01, 0, 0.08, 0.118, 0x4a1a1a),
    box(0.03, 0.06, 0.05, -0.115, 0.165, 0),
    box(0.03, 0.06, 0.05, 0.115, 0.165, 0),
  ),
  // three haircuts, from the neck too (tinted per person)
  short: () => merge(box(0.24, 0.07, 0.25, 0, 0.31, -0.005), box(0.24, 0.16, 0.05, 0, 0.23, -0.115), box(0.02, 0.07, 0.18, -0.118, 0.255, -0.02), box(0.02, 0.07, 0.18, 0.118, 0.255, -0.02), box(0.22, 0.04, 0.03, 0, 0.29, 0.115)),
  long: () => merge(box(0.245, 0.08, 0.255, 0, 0.31, -0.005), box(0.25, 0.36, 0.06, 0, 0.15, -0.12), box(0.025, 0.27, 0.19, -0.122, 0.18, -0.02), box(0.025, 0.27, 0.19, 0.122, 0.18, -0.02), box(0.22, 0.05, 0.03, 0, 0.285, 0.115)),
  cap: () => merge(box(0.25, 0.1, 0.255, 0, 0.32, -0.005), box(0.21, 0.025, 0.13, 0, 0.285, 0.17), box(0.06, 0.02, 0.06, 0, 0.375, 0), box(0.24, 0.08, 0.05, 0, 0.22, -0.115, 0x2a1c14)),
  // the cashier's moose hat: a brown knit hat, two big moose ears sticking out sideways (pale
  // inside), and a pair of big felt antlers, the broad flat paddles of a moose's, with tines
  // along their top edges (its own colours: not tinted)
  moose: () => merge(
    box(0.25, 0.11, 0.255, 0, 0.32, -0.005, 0x5a3a22),
    box(0.26, 0.035, 0.265, 0, 0.27, -0.005, 0x4a2e1a),
    box(0.035, 0.15, 0.08, -0.165, 0.3, 0.03, 0x5a3a22, 1.05),
    box(0.012, 0.1, 0.055, -0.158, 0.3, 0.056, 0xd8b890, 1.05),
    box(0.035, 0.15, 0.08, 0.165, 0.3, 0.03, 0x5a3a22, -1.05),
    box(0.012, 0.1, 0.055, 0.158, 0.3, 0.056, 0xd8b890, -1.05),
    ...[-1, 1].flatMap((side) => [
      box(0.04, 0.1, 0.04, side * 0.085, 0.41, -0.01, 0xc8a46a, -side * 0.5), // the stem
      box(0.24, 0.13, 0.03, side * 0.235, 0.5, -0.02, 0xc8a46a, side * 0.38), // the paddle
      box(0.2, 0.025, 0.035, side * 0.225, 0.44, -0.02, 0xa8844a, side * 0.38), // (its shaded underside)
      ...[0, 1, 2, 3].map((k) => box(0.03, 0.07, 0.028, side * (0.14 + k * 0.058), 0.555 + k * 0.022, -0.02, 0xc8a46a, side * 0.1)), // tines
    ]),
  ),
};
const HAIRCUTS = ['short', 'long', 'cap'];

/** Makes a material dissolve each instance by its `aFade` attribute (1 shown, 0 gone). */
export function addFade(material) {
  material.onBeforeCompile = (s) => {
    s.vertexShader = `attribute float aFade;\nvarying float vFade;\n${s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvFade = aFade;')}`;
    // a 4×4 ordered dither: the screen-door fade of the era
    s.fragmentShader = `varying float vFade;\nfloat bb_bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }\nfloat bb_bayer4(vec2 a) { return bb_bayer2(0.5 * a) * 0.25 + bb_bayer2(a); }\n${s.fragmentShader.replace('void main() {', 'void main() {\n\tif (vFade < 0.999 && vFade <= bb_bayer4(gl_FragCoord.xy)) discard;')}`;
  };
  return material;
}

// The poses, as joint angles (radians): how far the body drops, the lean, the thighs and the
// knees, and the arms (upper arm forward, out, elbow bend). Walking and idling add to these.
const POSES = {
  stand: { drop: 0, lean: 0, thigh: 0, knee: 0, arm: 0, out: -0.06, elbow: -0.15, nod: 0.1 },
  hold: { drop: 0, lean: 0, thigh: 0, knee: 0, arm: -0.55, out: 0.38, elbow: -1.05, nod: 0.35 },
  crouch: { drop: 0.355, lean: 0.28, thigh: -1.45, knee: 1.95, arm: -0.95, out: 0.12, elbow: -0.55, nod: 0.15 }, // (on the balls of their feet: toes on the floor, heels up)
  sit: { drop: 0.4, lean: 0, thigh: -1.48, knee: 1.58, arm: -0.5, out: 0.1, elbow: -0.7, nod: 0.05 }, // (hips on the cushion, thighs just clear of its front edge, feet on the floor)
  cashier: { drop: 0, lean: 0.05, thigh: 0, knee: 0, arm: -0.4, out: 0.1, elbow: -0.9, nod: 0.15 },
};

// What the people on the couches get up to (People.sitting()), most often just watching.
const MOODS = ['watch', 'watch', 'watch', 'fidget', 'laugh', 'around', 'glance', 'glance', 'doze'];
const MOOD_TIME = 14; // seconds, each
const QUICK = new Set(['look', 'nod', 'tilt', 'slide']); // (eased quickly; the rest, slumping and dropping off, slowly)
const BLINK = 4.3; // seconds between blinks (about)

export class People {
  constructor({ plan, catalog, tapes, scene, hold = true, gaps = true, rules = true }) {
    Object.assign(this, { plan, catalog, tapes, hold, gaps, rules });
    this.group = new THREE.Group();
    this.group.name = 'people';
    scene.add(this.group);
    const cap = MAX + 4; // (and the staff)
    const mesh = (part, n) => {
      const geo = PARTS[part]();
      geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1));
      const m = new THREE.InstancedMesh(geo, addFade(new THREE.MeshBasicMaterial({ vertexColors: true })), n);
      m.count = 0;
      m.frustumCulled = false;
      m.name = `people: ${part}`;
      this.group.add(m);
      return m;
    };
    this.parts = {
      torso: mesh('torso', cap),
      thigh: mesh('thigh', cap * 2),
      shin: mesh('shin', cap * 2),
      sleeve: mesh('sleeve', cap * 2),
      forearm: mesh('forearm', cap * 2),
      head: mesh('head', cap),
      dozing: mesh('dozing', cap),
      short: mesh('short', cap),
      long: mesh('long', cap),
      cap: mesh('cap', cap),
      moose: mesh('moose', 4),
    };
    this.people = [];
    this.staff = [];
    this.held = new Map(); // person id → the tape in their hands: { page, rect } (its cover's atlas cell)
    // the held tapes, all drawn at once: the cases in one draw call, and their covers (front
    // and back, the shelves' own cover pages) in one per atlas page in use
    const TAPE = [0.135, 0.19, 0.03];
    this.heldCases = new THREE.InstancedMesh(new THREE.BoxGeometry(...TAPE), new THREE.MeshBasicMaterial({ color: 0x18181c }), cap);
    this.heldCases.count = 0;
    this.heldCases.frustumCulled = false;
    this.group.add(this.heldCases);
    const face = () => new THREE.PlaneGeometry(TAPE[0] * 0.97, TAPE[1] * 0.97).translate(0, 0, TAPE[2] / 2 + 0.001);
    this.coverGeo = mergeGeometries([face(), face().rotateY(Math.PI)]);
    this.heldCovers = new Map(); // atlas page → its instanced mesh
    this.time = 0;
    this.m = new THREE.Matrix4();
    this.body = new THREE.Matrix4();
    this.part = new THREE.Matrix4();
    this.joint = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.v = new THREE.Vector3();
    this.w = new THREE.Vector3();
    this.s = new THREE.Vector3();
    this.one = new THREE.Vector3(1, 1, 1);
    this.c = new THREE.Color();
    this.shownCount = 0;
  }

  /**
   * The crowd: [{ id, x, z, yaw, walk: null | { ax, az, bx, bz, speed }, slot, pose, at }],
   * `pose` 'stand' (default), 'crouch' (at a machine: `at` is which), 'sit' (`at`: the seat),
   * or 'queue' (at the till). `staff`: the same, always shown and never counted (the cashier).
   * `machines`: the prize corner's [{ x, z, yaw, crouch }], where a player's shown at each.
   * A crowd member with `turns` ([[start, end, machine]], seconds) plays to that timetable
   * (the 300-player simulation: cornerCrowd()).
   */
  /**
   * The real thing: everyone in the presence room (presence.js's `others`), followed every
   * frame, instead of a made-up crowd. A person is keyed by their look (their browser's own
   * number), so a reconnect is the same person, and keeps their place in the list (so
   * whoever's shown stays shown). Someone gone from the room stays where they were for
   * GRACE, then dissolves. `reserved`: the tapes you've got (main.js keeps it): someone
   * else putting the same one back doesn't fill the gap yours left.
   */
  follow(presence, staff, machines) {
    this.set([], staff, machines);
    this.source = presence;
    this.reserved = new Set();
  }

  /** The presence room's latest, into the crowd: where everyone is, and what they're doing. */
  sync(dt) {
    const src = this.source;
    const now = performance.now() / 1000;
    const seen = new Set();
    for (const o of src.others.values()) {
      const w = o.to;
      const key = w.look ? `look:${w.look}` : `id:${o.id}`;
      if (seen.has(key)) continue; // (the same browser twice, in two tabs: one person)
      seen.add(key);
      let p = this.byId.get(key);
      if (!p) {
        p = { id: key, fade: 0, walk: null, slot: null, num: w.look || o.id };
        this.byId.set(key, p);
        this.people.push(p);
      }
      p.lost = 0;
      const q = src.at(o, now);
      p.x = q.x;
      p.z = q.z;
      p.yaw = q.yaw;
      p.moving = q.moving;
      const slot = w.state === STATE.HOLD ? this.slotFor(w.arg) : null;
      if (slot !== p.slot) this.retape(p, slot);
      p.pose = w.state === STATE.MACHINE ? (this.machines[w.arg]?.crouch ? 'crouch' : 'play') : w.state === STATE.SIT ? 'sit' : w.state === STATE.QUEUE ? 'queue' : w.state === STATE.OUT ? 'away' : null;
      p.at = w.arg;
      p.since = this.time - w.age - (now - o.at); // (when they started, on our clock)
    }
    // gone from the room: where they were for a moment, then they dissolve and go
    for (const p of this.people) {
      if (seen.has(p.id)) continue;
      p.moving = false;
      p.lost = (p.lost || 0) + dt;
      if (p.lost > GRACE) p.pose = 'gone';
    }
    const left = this.people.filter((p) => p.pose === 'gone' && p.fade <= 0.01);
    for (const p of left) {
      this.retape(p, null);
      this.byId.delete(p.id);
    }
    if (left.length) this.people = this.people.filter((p) => !left.includes(p));
  }

  /**
   * The shelf slot of a tape from the wire (tapeKey: its video id's hash), or null if this
   * store hasn't got it (a catalogue a restock apart): they're shown empty-handed. A video
   * shelved twice (a stream in its year and in a box) is the one on the open shelf.
   */
  slotFor(key) {
    if (!this.slotByTape) {
      this.slotByTape = new Map();
      this.plan.slots.forEach((s, i) => {
        const k = tapeKey(s.video.id);
        if (!this.slotByTape.has(k) || (this.plan.slots[this.slotByTape.get(k)].box && !s.box)) this.slotByTape.set(k, i);
      });
    }
    return this.slotByTape.get(key) ?? null;
  }

  /** Someone's tape: the one they've taken (its gap on the shelf), or none (it's back). */
  retape(p, slot) {
    if (p.slot != null) {
      if (this.gaps && !this.reserved?.has(p.slot) && ![...this.people].some((q) => q !== p && q.slot === p.slot)) this.tapes.show(p.slot);
      this.held.delete(p.id);
    }
    p.slot = slot;
    if (slot != null) {
      if (this.gaps) this.tapes.hide(slot);
      if (this.hold) this.held.set(p.id, this.tapeFor(slot));
    }
  }

  set(people, staff = [], machines = []) {
    for (const p of this.people) if (p.slot != null && this.gaps) this.tapes.show(p.slot);
    this.people = people;
    this.staff = staff;
    this.byId = new Map(people.map((p) => [p.id, p]));
    // the prize corner's rules (machines.js): the capsule machines (one always free for you,
    // and never two side by side), and Moose Droppings (on its own)
    this.machines = machines;
    const gachas = machines.map((g, i) => i).filter((i) => machines[i].crouch);
    const boards = machines.map((g, i) => i).filter((i) => !machines[i].crouch);
    this.rooms = [
      { idx: gachas, room: new MachineRoom(gachas.length, { apart: true }) },
      { idx: boards, room: new MachineRoom(boards.length, { cap: boards.length }) },
    ].filter((r) => r.idx.length);
    this.atMachine = new Map();
    this.log = []; // (what happened at the machines, and when: for the simulation's timeline)
    for (const p of [...people, ...staff]) {
      p.fade ??= 0; // (everyone dissolves in)
      if (p.slot != null && this.gaps) this.tapes.hide(p.slot);
      if (p.slot != null && this.hold && !this.held.has(p.id)) this.held.set(p.id, this.tapeFor(p.slot));
    }
  }

  /** The tape from `slotIndex`, for someone to hold: its cover's cell in the shelves' atlas (both sides). */
  tapeFor(slotIndex) {
    const cell = this.tapes.atlas.cell(this.plan.slots[slotIndex].video.id);
    if (!this.heldCovers.has(cell.page)) {
      const geo = this.coverGeo.clone();
      geo.setAttribute('aUvRect', new THREE.InstancedBufferAttribute(new Float32Array(this.heldCases.instanceMatrix.count * 4), 4));
      const mesh = new THREE.InstancedMesh(geo, atlasMaterial(this.tapes.atlas.texture(cell.page)), this.heldCases.instanceMatrix.count);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.heldCovers.set(cell.page, mesh);
    }
    return { page: cell.page, rect: cell.uvRect };
  }

  /**
   * The crowd rules: who's shown. Nobody standing about in the doorway (walking through's
   * fine); one player per machine; one per seat; two queuing at the till; then the first
   * MAX of the rest. (A real version keeps whoever's already shown, so nobody pops out while
   * you watch: see docs/presence.md.)
   */
  choose(mySeat = -1) {
    const { door, D } = this.plan;
    // the lounge: taken seats stay taken, and one's always left for you (seats.js)
    const seats = this.plan.lounge?.seats || [];
    const sitters = this.people.filter((p) => p.pose === 'sit');
    this.seating = this.rules ? seatPlan(sitters.map((p) => ({ id: p.id, seat: p.at })), seats.length, mySeat) : new Map(sitters.map((p) => [p.id, p.at]));
    this.seatsTaken = new Set(this.seating.values());
    let queue = 0;
    let shown = 0;
    for (const p of this.people) {
      let ok = true;
      if (this.rules) {
        const doorway = !p.walk && !p.pose && Math.abs(p.x - door.x) < 2.6 && p.z > D / 2 - 3;
        if (doorway) ok = false;
        else if (p.pose === 'sit') ok = this.seating.has(p.id);
        else if (p.pose === 'crouch' || p.pose === 'play' || p.exit) ok = this.atMachine.has(p.id) || Boolean(p.exit); // (machines.js)
        else if (p.pose === 'away' || p.pose === 'gone') ok = false; // (outside, or between turns in the simulation; or gone)
        else if (p.pose === 'queue') ok = queue++ < 2;
      }
      p.shown = ok && shown < MAX;
      if (p.shown) shown++;
    }
    this.shownCount = shown;
  }

  /**
   * The prize corner, this frame: the timetabled players' turns, then who's shown at which
   * machine (machines.js), and getting them there: whoever's moved over stands up, steps across
   * and crouches down again; whoever's turn has ended stands up, steps back and dissolves.
   */
  corner(dt, T, camera) {
    for (const p of this.people) {
      if (!p.turns) continue;
      while (p.k < p.turns.length - 1 && T >= p.turns[p.k][1]) p.k++;
      const [start, end, machine] = p.turns[p.k];
      p.pose = T >= start && T < end ? 'crouch' : 'away';
      p.at = machine;
      p.since = start;
    }
    if (!this.rooms?.length) return;
    // the machine you're at or heading for: within 2.5 m and in front of you (or right by you)
    let mine = -1;
    let best = 2.5;
    this.v.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const fl = Math.hypot(this.v.x, this.v.z) || 1;
    this.machines.forEach((g, i) => {
      const dx = g.x - camera.position.x;
      const dz = g.z - camera.position.z;
      const d = Math.hypot(dx, dz);
      const facing = (dx * this.v.x + dz * this.v.z) / (fl * (d || 1));
      if (d < best && (d < 0.9 || facing > 0.85)) {
        best = d;
        mine = i;
      }
    });
    this.mine = mine;
    this.atMachine.clear();
    for (const { idx, room } of this.rooms) {
      const players = this.people.filter((p) => (p.pose === 'crouch' || p.pose === 'play') && idx.includes(p.at)).map((p) => ({ id: p.id, at: idx.indexOf(p.at), since: p.since ?? 0 }));
      for (const e of room.update(players, T, idx.indexOf(mine))) {
        this.log.push({ ...e, T, machine: idx[e.machine], from: e.from === undefined ? undefined : idx[e.from] });
        const p = this.byId.get(e.id);
        if (e.type === 'leave' && p?.spot) p.exit = { t: 0, yaw: this.machines[idx[e.machine]].yaw };
      }
      room.shown.forEach((id, k) => id !== null && this.atMachine.set(id, idx[k]));
    }
    // getting there
    for (const p of this.people) {
      const m = this.atMachine.get(p.id);
      const sp = p.spot;
      if (m === undefined && !p.exit) {
        if (sp && p.fade <= 0.01) p.spot = null; // (dissolved where they were)
        if (sp) sp.moving = false;
        continue;
      }
      if (m !== undefined) {
        const g = this.machines[m];
        if (!sp || p.fade <= 0.01) {
          p.spot = { x: g.x, z: g.z, yaw: g.yaw, kneel: g.crouch ? 1 : 0, moving: false }; // (they dissolve in, already playing)
          p.exit = null;
          continue;
        }
        p.exit = null;
        const dx = g.x - sp.x;
        const dz = g.z - sp.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.02) {
          // up, and over
          sp.kneel = Math.max(0, sp.kneel - dt * 2.5);
          sp.moving = sp.kneel < 0.15;
          if (sp.moving) {
            const step = Math.min(d, dt * 1.0);
            sp.x += (dx / d) * step;
            sp.z += (dz / d) * step;
            sp.yaw = Math.atan2(dx, dz);
          }
        } else {
          // and down again
          sp.moving = false;
          sp.yaw = g.yaw;
          sp.kneel = g.crouch ? Math.min(1, sp.kneel + dt * 2.5) : 0;
        }
      } else {
        // their turn's over: up, a step or two back, and gone
        const e = p.exit;
        e.t += dt;
        sp.kneel = Math.max(0, sp.kneel - dt * 2.5);
        sp.moving = sp.kneel < 0.15;
        if (sp.moving) {
          sp.yaw = e.yaw + Math.PI;
          sp.x += Math.sin(sp.yaw) * dt * 0.9;
          sp.z += Math.cos(sp.yaw) * dt * 0.9;
        }
        e.fade = Math.max(0, Math.min(1, 1.6 - e.t * 0.7));
        if (e.fade <= 0) {
          p.exit = null;
          p.spot = null;
        }
      }
    }
  }

  /** A pose part way between two (`k`: 0 is `a`, 1 is `b`). */
  lerpPose(a, b, k) {
    if (k <= 0.01) return a;
    if (k >= 0.99) return b;
    const out = (this.blendPose ??= {});
    for (const key in a) out[key] = a[key] + (b[key] - a[key]) * k;
    out.folded = k > 0.5;
    return out;
  }

  /**
   * What someone on the couch is up to: a mood every 14 s or so (from their id and the clock,
   * so every screen agrees), eased into, plus the odd shift of weight and fidget. Returns
   * their eased offsets: { look, nod, roll (head), lean, tilt (body), slide, knee0, knee1,
   * arm, elbow, doze, breathe }.
   */
  sitting(p, dt, T, x, z, yaw, camera) {
    const id = String(p.id);
    const off = (hash(`mood-off:${id}`) % 1000) / 1000 * MOOD_TIME;
    const k = Math.floor((T + off) / MOOD_TIME);
    const t = (T + off) % MOOD_TIME; // (into this mood)
    const mood = MOODS[hash(`mood:${id}:${k}`) % MOODS.length];
    const r = hash(`fidget:${id}`) % 997;
    const side = r % 2 ? 1 : -1;
    // the angles to the screen and to you, from where they face
    const turn = (tx, tz) => {
      const a = Math.atan2(tx - x, tz - z) - yaw;
      return Math.max(-1.35, Math.min(1.35, Math.atan2(Math.sin(a), Math.cos(a))));
    };
    const s = this.plan.lounge.screen;
    const screen = turn(s.x, s.z) * 0.85;
    const you = camera.position;
    const near = Math.hypot(you.x - x, you.z - z) < 5;
    const want = { look: screen, nod: -0.06, roll: 0, lean: 0, tilt: 0, slide: 0, arm: 0, elbow: 0, doze: 0, breathe: 0.01, laugh: 0, fidget: 0 };
    if (mood === 'around') {
      // looking round the room, at the posters, at the door
      want.look = Math.sin(t * 0.55 + r) * 1.1;
      want.nod = -0.08 + Math.sin(t * 0.31 + r) * 0.14;
    } else if (mood === 'glance' && near && t > 4 && t < 7.5) {
      // a look over at you, a little nod, then back to the film
      want.look = turn(you.x, you.z);
      want.nod = 0.06 * Math.sin((t - 4) * 1.8);
      want.roll = side * 0.08;
    } else if (mood === 'doze') {
      // nodded off: chin down, head lolled to one side, slumped, arms gone slack, breathing slow
      want.look = side * 0.25;
      want.nod = 0.55;
      want.roll = side * 0.35;
      want.lean = -0.08;
      want.tilt = side * 0.05;
      want.arm = 0.2;
      want.elbow = 0.3;
      want.doze = 1;
      want.breathe = 0.022;
    } else if (mood === 'laugh') {
      // watching, and something's funny: head back, shoulders going
      const fit = Math.max(0, Math.sin(t * 0.9)) ** 2;
      want.nod = -0.06 - fit * 0.2;
      want.lean = -0.04 * fit;
      want.laugh = fit;
    } else if (mood === 'fidget') {
      want.fidget = 1; // (watching, one knee going)
    }
    let settle = 0;
    if (mood !== 'doze') {
      // now and then they shift their weight, from one hip to the other, with a little settle
      const shift = Math.sin(T * 0.09 + r);
      want.tilt = Math.sign(shift) * 0.04;
      want.slide = Math.sign(shift) * 0.025;
      settle = Math.max(0, 1 - Math.abs(shift) * 8);
    }
    // ease towards it: the head and the body's shifts quickly, slumping (and dropping off) slowly
    const a = (p.act ??= { ...want });
    const quick = 1 - Math.exp(-dt * 4);
    const slow = 1 - Math.exp(-dt * 1.2);
    for (const key in want) a[key] += (want[key] - a[key]) * (QUICK.has(key) ? quick : slow);
    // the quick wiggles go on top, eased only in how much
    const bounce = Math.max(0, Math.sin(T * 11 + r)) * 0.12 * a.fidget;
    return {
      ...a,
      tilt: a.tilt + Math.sin(T * 16) * 0.03 * a.laugh + Math.sin(T * 13) * 0.03 * settle,
      knee0: side < 0 ? bounce : 0,
      knee1: side > 0 ? bounce : 0,
    };
  }

  /** Puts instance `i` of a part at `pivot` in `frame` (a matrix), turned by rx, ry, rz. Leaves it in this.part. */
  place(mesh, i, frame, pivot, rx, ry, rz, fade, color) {
    this.e.set(rx, ry, rz, 'YXZ');
    this.part.compose(pivot, this.q.setFromEuler(this.e), this.one).premultiply(frame);
    mesh.setMatrixAt(i, this.part);
    mesh.geometry.attributes.aFade.array[i] = fade;
    if (color !== undefined) mesh.setColorAt(i, this.c.setHex(color));
  }

  /** Hangs the next joint off the part just placed (this.part): `drop` below its pivot, turned by `rx`. */
  hang(mesh, i, drop, rx, fade, color) {
    this.e.set(rx, 0, 0, 'YXZ');
    this.part.multiply(this.joint.compose(this.w.set(0, -drop, 0), this.q.setFromEuler(this.e), this.one));
    mesh.setMatrixAt(i, this.part);
    mesh.geometry.attributes.aFade.array[i] = fade;
    mesh.setColorAt(i, this.c.setHex(color));
  }

  /** Where everyone is and what they're doing, this frame. `visibleRooms`: only those rooms' people are drawn. */
  update(dt, camera, visibleRooms, mySeat = -1) {
    this.time += dt;
    if (this.source) this.sync(dt);
    this.corner(dt, this.time, camera);
    this.choose(mySeat);
    const T = this.time;
    const P = this.parts;
    const counts = { head: 0, dozing: 0, short: 0, long: 0, cap: 0, moose: 0 };
    let cases = 0;
    for (const cover of this.heldCovers.values()) cover.count = 0;
    let n = 0;
    for (const p of [...this.staff, ...this.people]) {
      // where they are now: walkers pace their stretch of aisle, there and back
      let x = p.x, z = p.z, yaw = p.yaw, moving = Boolean(p.moving);
      if (p.pose === 'sit' && this.seating?.has(p.id)) {
        // on the seat they're shown in: hips just in front of the back cushions, facing the screen
        const seat = this.plan.lounge.seats[this.seating.get(p.id)];
        x = seat.x - 0.11;
        z = seat.z;
        yaw = -Math.PI / 2;
      }
      if (p.spot) ({ x, z, yaw, moving } = p.spot); // (at the prize corner: corner())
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
      const staff = this.staff.includes(p);
      const num = p.num ?? (typeof p.id === 'number' ? p.id : 3); // (their look: live, their browser's own number)
      // the cashier keeps an eye on you while you're near the till
      let look = 0;
      if (staff) {
        const toYou = Math.atan2(camera.position.x - x, camera.position.z - z) - yaw;
        const a = Math.atan2(Math.sin(toYou), Math.cos(toYou));
        if (Math.hypot(camera.position.x - x, camera.position.z - z) < 4.5 && Math.abs(a) < 1.4) look = a * 0.8;
      }
      p.now = { x, z, yaw }; // (for the security monitor)
      // dissolve away within a foot of you (and in, when they arrive; out, when not chosen)
      const d = Math.hypot(camera.position.x - x, camera.position.z - z);
      const want = staff || p.shown ? Math.min(Math.max(0, Math.min(1, (d - NEAR) / (FADE_FROM - NEAR))), p.exit ? p.exit.fade ?? 1 : 1) : 0;
      p.fade += Math.sign(want - p.fade) * Math.min(Math.abs(want - p.fade), dt * 3);
      const shown = (!visibleRooms || visibleRooms.has(roomAt(this.plan, { x, z }))) && p.fade > 0.01;
      const tape = this.held.get(p.id);
      const holding = tape && !moving && !p.pose;
      if (!shown) continue;

      // the body: a bob in the step, or breathing and a slow shift of weight standing still
      const pose = p.spot ? this.lerpPose(POSES.stand, POSES.crouch, p.spot.kneel) : POSES[staff ? 'cashier' : holding ? 'hold' : p.pose === 'crouch' || p.pose === 'sit' ? p.pose : 'stand'];
      const r = num * 2.39;
      const step = T * 7.5 + r;
      const still = !moving && pose === POSES.stand;
      const bob = moving ? Math.abs(Math.sin(step)) * 0.035 : 0;
      // seated, what they're up to: watching, looking round, glancing at you, dozing, shifting about
      const act = pose === POSES.sit ? this.sitting(p, dt, T, x, z, yaw, camera) : null;
      const sway = still ? Math.sin(T * 0.6 + r) * 0.025 : act ? act.tilt : 0;
      const slide = act ? act.slide : 0; // (sideways along the seat)
      this.m.makeRotationY(yaw).setPosition(x + Math.cos(yaw) * slide, bob - pose.drop, z - Math.sin(yaw) * slide);
      // (the upper body leans from the hips: the torso, arms and head hang off this)
      this.e.set(pose.lean + (act ? act.lean : 0) + (staff ? Math.max(0, Math.sin(T * 0.4)) * 0.08 : 0), 0, sway, 'YXZ');
      const breathe = still ? Math.sin(T * 1.7 + r) * 0.008 : act ? Math.sin(T * (act.doze > 0.5 ? 1.1 : 1.7) + r) * act.breathe : 0;
      this.body
        .copy(this.m)
        .multiply(this.joint.makeTranslation(0, HIP, 0))
        .multiply(this.part.compose(this.v.set(0, 0, 0), this.q.setFromEuler(this.e), this.s.set(1, 1 + breathe, 1)))
        .multiply(this.joint.makeTranslation(0, -HIP, 0));
      const f = p.fade;
      const shirt = staff ? 0x1e6a5a : SHIRTS[num % SHIRTS.length];
      const skin = SKIN[(num * 7) % SKIN.length];
      const pants = staff ? 0x2a2a30 : PANTS[(num * 3) % PANTS.length];
      this.place(P.torso, n, this.body, this.v.set(0, 0, 0), 0, 0, 0, f, shirt);

      // legs: a stride walking; standing, one knee a little looser than the other
      const stride = moving ? Math.sin(step) * 0.5 : 0;
      const folded = pose === POSES.sit || pose === POSES.crouch || pose.folded;
      for (const [k, side] of [[0, -1], [1, 1]]) {
        const thigh = pose.thigh + stride * side + (still ? side * sway * 2 : 0);
        const knee = pose.knee + (moving ? Math.max(0, -Math.sin(step) * side) * 0.6 : 0) + (act ? act[`knee${k}`] : 0);
        this.place(P.thigh, n * 2 + k, this.m, this.v.set(side * 0.1, HIP, 0), thigh, 0, folded ? side * 0.08 : 0, f, pants);
        this.hang(P.shin, n * 2 + k, THIGH, knee, f, pants);
      }

      // arms: swinging against the legs; holding a tape, elbows bent and both hands out in
      // front at chest height; crouched, out to the machine's crank; seated, on the knees;
      // the cashier, on the till (tapping at it now and then)
      for (const [k, side] of [[0, -1], [1, 1]]) {
        const tap = staff && Math.sin(T * 0.4) > 0.3 ? Math.max(0, Math.sin(T * 9 + side)) * 0.12 : 0;
        const rx = pose.arm + (moving ? -stride * side * 0.8 : still ? Math.sin(T * 1.1 + r + side) * 0.04 : 0) - tap;
        this.place(P.sleeve, n * 2 + k, this.body, this.v.set(side * SHOULDER.x, SHOULDER.y, 0), rx + (act ? act.arm : 0), 0, -side * pose.out, f, shirt);
        this.hang(P.forearm, n * 2 + k, ELBOW, pose.elbow + (moving ? -0.2 : 0) + (act ? act.elbow : 0), f, skin);
      }

      // the head: looking down at the tape, at the machine, or round the shelves now and then;
      // seated, as they're up to. Everyone blinks now and then (the dozing face, for a moment)
      if (still) look = Math.sin(T * 0.37 + r) * 0.6 * Math.max(0, Math.sin(T * 0.21 + r * 3));
      if (act) look = act.look;
      const nod = pose.nod + (still ? Math.sin(T * 0.5 + r) * 0.05 : 0) + (act ? act.nod : 0);
      const roll = act ? act.roll : 0;
      const shut = (act && act.doze > 0.5) || (T + r * 1.3) % BLINK < 0.13;
      const face = shut ? 'dozing' : 'head';
      this.place(P[face], counts[face]++, this.body, this.v.set(0, NECK, 0), nod, look, roll, f, skin);
      const style = staff ? 'moose' : HAIRCUTS[(num * 5) % HAIRCUTS.length];
      const hair = staff ? 0xffffff : style === 'cap' ? CAPS[num % CAPS.length] : HAIR[(num * 11) % HAIR.length];
      this.place(P[style], counts[style]++, this.body, this.v.set(0, NECK, 0), nod, look, roll, f, hair);

      if (tape && holding && f > 0.5) {
        // between the hands, tipped up to read, turned a little so the cover shows past them
        this.e.set(-0.5, yaw - 0.6, 0, 'YXZ');
        this.part.compose(this.v.set(0, 1.24, 0.42).applyMatrix4(this.body), this.q.setFromEuler(this.e), this.one);
        this.heldCases.setMatrixAt(cases++, this.part);
        const cover = this.heldCovers.get(tape.page);
        cover.setMatrixAt(cover.count, this.part);
        cover.geometry.attributes.aUvRect.setXYZW(cover.count++, ...tape.rect);
      }
      n++;
    }
    this.heldCases.count = cases;
    this.heldCases.visible = cases > 0; // (an empty instanced mesh is no draw call)
    this.heldCases.instanceMatrix.needsUpdate = true;
    for (const cover of this.heldCovers.values()) {
      cover.visible = cover.count > 0;
      cover.instanceMatrix.needsUpdate = true;
      cover.geometry.attributes.aUvRect.needsUpdate = true;
    }
    for (const [name, mesh] of Object.entries(P)) {
      mesh.count = name in counts ? counts[name] : name === 'torso' ? n : n * 2;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.geometry.attributes.aFade.needsUpdate = true;
    }
  }
}

/** The cashier: behind the till, facing the shop floor, in the uniform and the moose hat. */
export function cashier(register) {
  return { id: 'cashier', x: register.x + 0.62, z: register.z, yaw: -Math.PI / 2, walk: null, slot: null };
}

/**
 * A made-up crowd for the mock-up: people browsing the sales floor's shelves (some holding
 * a tape) and walking along them; at the prize corner (more than one at a machine, to show
 * the rule); on the lounge's couches (two on one seat, ditto); queuing at the till (three);
 * standing about in the doorway (four); and a few in the other rooms. Nobody's outside.
 * `machines`: [{ x, z, yaw, crouch }], where a player stands at each.
 */
export function fakeCrowd(plan, { count = 16, seed = 'crowd', machines = [], players = true, register = null } = {}) {
  const r = rng(hash(seed));
  const main = plan.slots.map((s, i) => [s, i]).filter(([s]) => s.face && !s.box && roomAt(plan, s.face.origin) === 'main');
  const people = [];
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const free = (x, z, gap = 1.2) => !people.some((p) => Math.hypot(p.x - x, p.z - z) < gap) && !machines.some((g) => Math.hypot(g.x - x, g.z - z) < 1.4);
  let id = 1;
  for (let tries = 0; people.length < count && tries < count * 20; tries++) {
    const [slot, index] = main[Math.floor(r() * main.length)];
    pos.setFromMatrixPosition(slotMatrix(slot, m));
    const nrm = slotNormal(slot);
    const x = pos.x + nrm.x * 0.75;
    const z = pos.z + nrm.z * 0.75;
    if (!free(x, z) || z > plan.D / 2 - 3) continue; // (not on top of each other, nor in the doorway)
    const walking = r() < 0.35;
    const t = { x: -nrm.z, z: nrm.x }; // along the shelf
    const reach = 1 + r() * 1.5;
    people.push({
      id: id++,
      x,
      z,
      yaw: Math.atan2(-nrm.x, -nrm.z), // facing the shelf
      walk: walking ? { ax: x - t.x * reach, az: z - t.z * reach, bx: x + t.x * reach, bz: z + t.z * reach, speed: 0.9 + r() * 0.5 } : null,
      slot: !walking && r() < 0.45 ? index : null,
    });
  }
  // the prize corner: one playing at each machine, and a second at the first two
  if (players) machines.forEach((g, i) => {
    for (let k = 0; k < (i < 2 ? 2 : 1); k++) people.push({ id: id++, x: g.x + k * 0.12, z: g.z, yaw: g.yaw, walk: null, slot: null, pose: g.crouch ? 'crouch' : 'play', at: i });
  });
  // the lounge: someone sat down in every seat (so on your screen one waits, and its seat's
  // yours), and one more who sat down when it was full
  const seats = plan.lounge?.seats || [];
  [1, 4, 0, 3, 5, 2, 4].forEach((s) => {
    const seat = seats[s];
    if (seat) people.push({ id: id++, x: seat.x, z: seat.z, yaw: -Math.PI / 2, walk: null, slot: null, pose: 'sit', at: s });
  });
  // the till: three queuing
  if (register) for (let k = 0; k < 3; k++) people.push({ id: id++, x: register.front - 0.55 - k * 0.75, z: register.z + 0.05, yaw: Math.PI / 2, walk: null, slot: null, pose: 'queue' });
  // the doorway: four standing about
  for (let k = 0; k < 4; k++) people.push({ id: id++, x: plan.door.x - 1.6 + k * 1.05, z: plan.D / 2 - 1.2 - (k % 2) * 0.8, yaw: r() * 6.28, walk: null, slot: null });
  // and a few in the other rooms
  for (const room of plan.rooms.filter((q) => q.id === 'streams' || q.id === 'extras')) {
    for (let i = 0; i < 2; i++) people.push({ id: id++, x: room.x0 + 0.8 + r() * (room.x1 - room.x0 - 1.6), z: room.z0 + 0.8 + r() * (room.z1 - room.z0 - 1.6), yaw: r() * 6.28, walk: null, slot: null });
  }
  return people;
}

/**
 * The simulation (`?corner=300`): `n` people all playing the capsule machines when you
 * arrive, each going from turn to turn (1, 3, 5 or 10 minutes, at a machine picked at random)
 * with a break of 10 to 90 s between, for `span` seconds. Ids from `from`.
 */
export function cornerCrowd(n, machines, { from = 1000, span = 900, seed = 'corner' } = {}) {
  const r = rng(hash(seed));
  const gachas = machines.map((g, i) => i).filter((i) => machines[i].crouch);
  const LENGTHS = [60, 180, 300, 600];
  const people = [];
  for (let i = 0; i < n; i++) {
    const turns = [];
    // part way through a turn when you sign on: a long one's likelier to be under way (picked
    // in proportion to its length), then the turns after it at random
    const pick = r() * LENGTHS.reduce((a, b) => a + b);
    let len = LENGTHS.find((_, i) => pick < LENGTHS.slice(0, i + 1).reduce((a, b) => a + b));
    let t = -r() * len;
    while (t < span) {
      turns.push([t, t + len, gachas[Math.floor(r() * gachas.length)]]);
      t += len + 10 + r() * 80;
      len = LENGTHS[Math.floor(r() * 4)];
    }
    const g = machines[turns[0][2]];
    people.push({ id: from + i, x: g.x, z: g.z, yaw: g.yaw, walk: null, slot: null, pose: 'crouch', at: turns[0][2], turns, k: 0 });
  }
  return people;
}
