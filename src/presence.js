// Other people in the store (EXPLORATORY: see docs/presence.md). A WebSocket to the Worker's
// presence room (worker/presence.js): where I am and what I'm doing goes up at most every
// TICK, and only when it changes; everyone else comes back as snapshots, eased between so
// they glide. With `?people` they're drawn as people (people.js reads `others`); without,
// as little floating lights, one instanced mesh (one draw call). Anything going
// wrong (no API, as on GitHub Pages and `npm run dev`; the free tier's daily limit; a
// dropped connection) just leaves the store empty of others: nothing else waits on it.
import * as THREE from 'three';
import { TICK, STATE, MOVE, decode, encodePos } from './presence-wire.js';
import { roomAt } from './layout.js';
import { joinedIn } from './arrivals.js';

const SIZE = 0.09; // the light's radius, metres
const HOVER = 1.25; // how high it floats (about chest height), metres above the floor
const MOVED = 0.08; // metres moved before a new position is worth sending
const PING = 25; // seconds between keepalives (answered without waking the room)
const TURNED = 0.5; // radians turned before it's worth sending (people face the shelf they're at)
const MAX_LIGHTS = 32;

/** This browser's look: a number picked once and kept (a device setting, like the graphics). */
function myLook() {
  try {
    let n = Number(localStorage.getItem('bb.look'));
    if (!n) localStorage.setItem('bb.look', String((n = 1 + Math.floor(Math.random() * 65535))));
    return n;
  } catch {
    return 1 + Math.floor(Math.random() * 65535);
  }
}

export class Presence {
  constructor(plan) {
    this.plan = plan;
    this.ws = null;
    this.you = 0;
    this.total = 0; // everyone in the room, you included (0 until connected)
    this.others = new Map(); // id → { from, to, at, shown }
    this.sent = null;
    this.sendClock = 0;
    this.pingClock = 0;
    this.retry = 1;
    this.look = myLook();
    this.lights = true; // (off while people.js draws them as people)
    this.stats = { up: 0, upBytes: 0, down: 0, downBytes: 0, since: performance.now() };

    const geo = new THREE.IcosahedronGeometry(SIZE, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
    // (leaves the canvas's alpha alone, so it can float in front of the lounge's video: CLAUDE.md)
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.SrcAlphaFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    mat.blendSrcAlpha = THREE.ZeroFactor;
    mat.blendDstAlpha = THREE.OneFactor;
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_LIGHTS);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'presence';
    this.m = new THREE.Matrix4();
    this.c = new THREE.Color();
  }

  /** Opens the room's WebSocket (again, after a drop, with a growing wait). */
  connect(url) {
    this.url = url;
    let ws;
    try {
      ws = new WebSocket(url);
    } catch {
      return;
    }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      this.retry = 1;
      this.baseline = true; // (the first snapshot is who was here first: arrivals.js)
      this.sent = null; // (send where we are straight away)
    };
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') return; // ('pong')
      this.stats.down++;
      this.stats.downBytes += e.data.byteLength;
      const msg = decode(e.data);
      if (msg?.type === 'you') this.you = msg.id;
      else if (msg?.type === 'snap') this.snapshot(msg);
    };
    ws.onclose = (e) => {
      this.ws = null;
      this.others.clear(); // (people.js keeps them a moment: whoever's in the next room stays)
      // moved into a busier room: rejoin at once (the lobby says which)
      if (e.code === MOVE) {
        this.retry = 1;
        setTimeout(() => this.connect(this.url), 300);
        return;
      }
      this.total = 0;
      // a room that's full or a limit that's hit: try again later, not in a loop
      setTimeout(() => this.connect(this.url), Math.min(300, (this.retry *= 2)) * 1000);
    };
    this.ws = ws;
  }

  snapshot({ total, people }) {
    this.total = total;
    const now = performance.now() / 1000;
    const seen = new Set();
    const joined = new Set(joinedIn(people.map((p) => p.id), this.others, this.baseline));
    this.baseline = false;
    for (const p of people) {
      if (p.id === this.you) continue;
      seen.add(p.id);
      const o = this.others.get(p.id);
      if (o) {
        o.from = this.at(o, now);
        o.to = p;
        o.at = now;
      } else this.others.set(p.id, { id: p.id, from: p, to: p, at: now, shown: 0, joined: joined.has(p.id) });
    }
    for (const id of this.others.keys()) if (!seen.has(id)) this.others.delete(id);
  }

  /** Where someone is now: eased from their last position to the newest over one tick. */
  at(o, now) {
    const k = Math.min(1, (now - o.at) / TICK);
    const e = k * k * (3 - 2 * k);
    return { x: o.from.x + (o.to.x - o.from.x) * e, z: o.from.z + (o.to.z - o.from.z) * e, yaw: o.to.yaw, moving: k < 1 && Math.hypot(o.to.x - o.from.x, o.to.z - o.from.z) > 0.05 };
  }

  /**
   * Every frame: send where I am and what I'm doing (`me`: { state, arg }, STATE's) if it's
   * time and something's changed, and place everyone else.
   */
  update(dt, camera, visibleRooms, me = { state: STATE.BROWSE, arg: 0 }) {
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      this.sendClock += dt;
      this.pingClock += dt;
      const p = camera.position;
      const yaw = Math.atan2(-camera.matrixWorld.elements[8], -camera.matrixWorld.elements[10]);
      const s = this.sent;
      const turn = s ? Math.abs(Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw))) : 0;
      const changed = !s || Math.hypot(p.x - s.x, p.z - s.z) > MOVED || turn > TURNED || me.state !== s.state || me.arg !== s.arg;
      if (changed && this.sendClock >= TICK) {
        ws.send(encodePos(p.x, p.z, yaw, me.state, me.arg, this.look));
        this.stats.up++;
        this.stats.upBytes += 13;
        this.sent = { x: p.x, z: p.z, yaw, state: me.state, arg: me.arg };
        this.sendClock = 0;
        this.pingClock = 0;
      } else if (this.pingClock > PING) {
        ws.send('ping');
        this.pingClock = 0;
      }
    }

    const now = performance.now() / 1000;
    let i = 0;
    for (const o of this.lights ? this.others.values() : []) {
      if (i >= MAX_LIGHTS) break;
      if (o.to.state === STATE.OUT) continue;
      const q = this.at(o, now);
      // only the rooms in view (RoomCulling's), so nobody shows through a wall that isn't drawn
      if (visibleRooms && !visibleRooms.has(roomAt(this.plan, q))) continue;
      o.shown = Math.min(1, o.shown + dt * 2); // (fades in)
      const bob = Math.sin(now * 2 + o.to.x) * 0.04;
      const scale = o.shown;
      this.m.makeScale(scale, scale, scale).setPosition(q.x, HOVER + bob, q.z);
      this.mesh.setMatrixAt(i, this.m);
      // a colour per person, from their id (the same on every screen)
      this.c.setHSL(((o.to.id ?? 0) * 0.618) % 1, 0.8, 0.65);
      this.mesh.setColorAt(i, this.c);
      i++;
    }
    this.mesh.count = i;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
