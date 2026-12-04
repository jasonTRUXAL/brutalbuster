// Outside the front door: the store is the middle of a strip mall (a wing of shops either
// side), with a sidewalk along it and round the parking lot (two rows of striped stalls
// with wheel stops, a drive aisle, a planted island with lot lights), a four-lane street
// with traffic and a crosswalk (the cars stop for you on it), and across it a gas station
// and the drive-in (drivein.js), under the painted sky. You can
// walk out into it, so the building has an outside too (its facade, with the store's
// sign), the things out here have footprints (`colliders`), and one stall by the door is
// kept for your car (`yourCar`: car.js builds it).
// Nearly everything is one unlit, vertex-coloured material with its shading baked in
// (`shaded()`), batched into a single draw call (road paint is a second, flagged as a
// decal); the glowing bits (lamps, shop windows) are another, and the light pools one more. Cars are two instanced meshes, bodies and
// lights, and the traffic drives itself (it stops for you at the crosswalk), stepped the
// same way on every load.
// setPhase() follows the sky: dim at night with the lamps and headlights on, bright by day.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { asphaltTexture, skyDomeTexture, SKY_DIP, toTexture, neonTexture } from './textures.js';
import { Batcher, tiledPlane, signPlane } from './fixtures.js';
import { makeCanvas, rng, hash, shuffle } from './util.js';
import { coverCanvas, coverData } from './covers.js';
import { DIM, BRAND } from './config.js';
import { FONT } from './fonts.js';
import { CAR_SIZE } from './car.js';
import { buildDriveIn } from './drivein.js';
import { showtime } from './calendar.js';

// Distances out from the front wall (metres, +z), and the ground's level below the
// store's floor (the curb).
const LOT = {
  walk: 2.4, // the store's sidewalk
  stall: 5.5, // stall depth
  stallW: 2.7,
  aisle: 7, // the drive aisle between the rows
  island: 2, // planted island between the lot and the street
  streetWalk: 2,
  lanes: 4,
  laneW: 3,
  ground: -0.15,
  span: 34, // stalls run this far either side of the middle
};
const ROW1 = LOT.walk;
const AISLE = ROW1 + LOT.stall;
const ROW2 = AISLE + LOT.aisle;
const ISLAND = ROW2 + LOT.stall;
const WALK2 = ISLAND + LOT.island;
const STREET = WALK2 + LOT.streetWalk;
const STREET_END = STREET + LOT.lanes * LOT.laneW;
const ACROSS = STREET_END + LOT.streetWalk;
const DRIVEWAY = { x0: 6, x1: 13 }; // the way out of the lot, through the island (and, across the street, into the drive-in and the gas station)
// The strip mall: two wings either side of the store, their shop fronts in line with
// its front, out to x = ±MALL.x (where the sidewalk's ring turns off along the lot)
const MALL = { x: 31.5, depth: 14, h: 4.4, unit: 6.8 };
// The sidewalk's ring round the ends of the lot: its lot-side edge runs at x = ±RING.x,
// and turns its corners on a radius of RING.r, so that it meets the shops' walk and the
// street's exactly (the corners start at x = ±MALL.x, where the shops end)
const RING = { x: 36.3, r: 4.8 };
// The crosswalk over the street, beside the driveway: cars stop for you on it
const CROSSWALK = { x0: 1.5, x1: 4.5 };
const STOP_BACK = 1.6; // how far before it the stop lines are

// How each part looks at each time of day: the unlit paint's brightness, the glow's,
// whether the lamps and headlights are on, and the asphalt (a lit material, like before).
const PHASES = {
  dawn: { paint: 0.55, glow: 0.7, lights: 0.55, pools: 0.4, lot: 0x9a90b0, lotGlow: 0x2a2430 },
  day: { paint: 1.0, glow: 0.38, lights: 0, pools: 0, lot: 0xc8c8d4, lotGlow: 0x6a6a72 },
  dusk: { paint: 0.42, glow: 0.9, lights: 0.85, pools: 0.7, lot: 0x9a8aa8, lotGlow: 0x221a28 },
  night: { paint: 0.24, glow: 1.0, lights: 1.0, pools: 1.0, lot: 0x8888aa, lotGlow: 0x000000 },
};

const LIGHT_DIR = new THREE.Vector3(0.35, 1, -0.55).normalize(); // (from above, and the store's side)

/**
 * A box with its shading baked into vertex colours (unlit materials don't shade):
 * faces turned toward LIGHT_DIR are brighter.
 */
function shaded(color, sx, sy, sz, x, y, z, rotY = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return bake(g, color);
}

function bake(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.normal;
  const out = new Float32Array(n.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i);
    const k = 0.55 + 0.45 * Math.max(0, v.dot(LIGHT_DIR));
    out.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

/** A flat quad at height `y`, coloured: road paint and grass (facing up), lamp lenses (`down`). */
function flat(color, w, d, x, y, z, down = false) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(down ? Math.PI / 2 : -Math.PI / 2);
  g.translate(x, y, z);
  return bake(g, color);
}

/** An upright quad facing the store (-z): shop windows, signs. */
function facing(color, w, h, x, y, z) {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateY(Math.PI);
  g.translate(x, y, z);
  return bake(g, color);
}

/** A soft round glow (white in the middle, clear at the edge), for lights and their pools. */
function glowTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return toTexture(c);
}

// ------------------------------------------------------------- cars

const CAR = { L: 4.4, W: 1.8 };
// (no black, nor anything near it: a dark car vanished into the asphalt, and at night it had nothing to catch the light)
const CAR_COLORS = [0x7a1f2b, 0x1f6f78, 0xe8e4da, 0xa8acb4, 0x2b3f86, 0x2c6a48, 0xc9b48a, 0xd39a26, 0xb0262a, 0x6a4a8e];

/** A boxy early-90s sedan, nose to +x, wheels on y = 0. White parts take the instance's colour. */
function carGeometry() {
  const BODY = 0xffffff;
  const parts = [
    shaded(BODY, CAR.L, 0.55, CAR.W, 0, 0.55, 0), // body
    shaded(0x0b0d12, 2.3, 0.48, CAR.W - 0.14, -0.25, 1.06, 0), // glasshouse
    shaded(BODY, 2.0, 0.07, CAR.W - 0.18, -0.3, 1.33, 0), // roof
    // bumpers: standing well out from the body's ends and sides (flush with it, their faces
    // would lie in its faces' planes and flicker)
    shaded(0x2a2a2e, 0.2, 0.22, CAR.W + 0.1, CAR.L / 2 + 0.06, 0.38, 0),
    shaded(0x2a2a2e, 0.2, 0.22, CAR.W + 0.1, -CAR.L / 2 - 0.06, 0.38, 0),
  ];
  // (the tyres stand 6 cm out from the body's sides, for the same reason)
  for (const x of [-1.35, 1.35]) for (const z of [-0.84, 0.84]) parts.push(shaded(0x0a0a0c, 0.62, 0.62, 0.24, x, 0.31, z));
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

/**
 * A car's lights, for an additive glow material: head- and tail-light dots on both
 * sides (they're seen side-on from the store), a glare off each end, and the
 * headlights' pool on the road ahead.
 */
function carLightsGeometry() {
  const parts = [];
  const quad = (color, w, h, x, y, z, flatOnGround = false) => {
    const g = new THREE.PlaneGeometry(w, h);
    if (flatOnGround) g.rotateX(-Math.PI / 2);
    g.translate(x, y, z);
    parts.push(bake(g, color));
  };
  const head = 0xfff1d0;
  const tail = 0xff2a22;
  for (const z of [-CAR.W / 2 - 0.03, CAR.W / 2 + 0.03]) {
    quad(head, 0.5, 0.32, CAR.L / 2 - 0.05, 0.66, z);
    quad(tail, 0.42, 0.28, -CAR.L / 2 + 0.05, 0.68, z);
  }
  quad(0x9a8a6a, 2.6, 1.3, CAR.L / 2 + 0.8, 0.66, 0); // glare ahead
  quad(0x7a1410, 1.6, 0.9, -CAR.L / 2 - 0.4, 0.68, 0); // and behind
  quad(0x4a4232, 7, 3.2, CAR.L / 2 + 3.6, 0.06, 0, true); // light on the road
  return mergeGeometries(parts);
}

// ------------------------------------------------------------- the view

/**
 * Builds it all in front of the store (z = D/2 is the front wall) into `root`. `store`
 * is the catalog's store (its name goes up on the signs); `feature` is tonight's film at
 * the drive-in (a video, or null).
 * Returns { phase, setPhase(phase), update(dt, t), colliders, yourCar: { x, z, yaw },
 * driveIn: { screen, car, carAt, feature } }.
 */
export function buildOutside(root, plan, store = {}, feature = null, { catalog = null, trackArt = null } = {}) {
  const { W, D, door } = plan;
  const z0 = D / 2;
  /** A tree at (x, z): a conifer or a round one, its size and tint from `rand`. */
  const tree = (x, z, rand) => {
    const s = 0.8 + rand() * 0.6;
    const pine = rand() < 0.45;
    const trunkH = (pine ? 1.2 : 1.8) * s;
    B.add(paint, shaded(0x4a3626, 0.32 * s, trunkH - g, 0.32 * s, x, (trunkH + g) / 2, z));
    const leaf = [0x1f3d22, 0x2a4a26, 0x23452e, 0x34502a][Math.floor(rand() * 4)];
    if (pine) {
      for (const [r, h, y] of [[2.0, 3.0, 1.2], [1.4, 2.4, 2.9]]) {
        const c = new THREE.ConeGeometry(r * s, h * s, 7);
        c.rotateY(rand() * 3);
        c.translate(x, trunkH + y * s, z);
        B.add(paint, bake(c, leaf));
      }
    } else {
      const b = new THREE.SphereGeometry(2.1 * s, 7, 5);
      b.scale(1, 0.85, 1);
      b.translate(x, trunkH + 1.5 * s, z);
      B.add(paint, bake(b, leaf));
    }
  };
  const group = new THREE.Group();
  group.name = 'outside';
  root.add(group);
  const B = new Batcher();
  const paint = new THREE.MeshBasicMaterial({ vertexColors: true });
  // paint on the ground (lines, the grass, the drive-in's gravel), and the lamps' pools of
  // light: drawn straight after the asphalt (renderOrder) and without a depth test, so
  // they're always on it, and everything drawn after them still covers them. (As decals,
  // PS1 Mode's wobble either sank them into the asphalt or, lifted enough not to, showed
  // them through curbs and tyres when seen low across the lot.)
  const ON_GROUND = { asphalt: -10, marks: -9, pools: -8 };
  const marks = new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false });
  // lit panels a few cm in front of what they're on (windows, lamp lenses): decals
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  glow.userData.decal = true;
  const glowMap = glowTexture();
  // (additive, but in the opaque pass, so it's drawn before what stands on the ground)
  const pools = new THREE.MeshBasicMaterial({ map: glowMap, vertexColors: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false });
  const g = LOT.ground;
  const Z = (d) => z0 + d; // a distance out from the front wall, as world z

  // ---- the ground: asphalt from the shops' curb to the back of the drive-in (lit by the store's lights, so
  // the lot by the windows is brighter at night)
  const asphalt = asphaltTexture();
  asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
  const groundW = 170;
  const groundD = plan.outside.z1 - z0 + 6;
  asphalt.repeat.set(groundW / 3, groundD / 3);
  const lotMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 1, color: 0x8888aa, emissiveMap: asphalt, emissive: 0x000000 });
  const ground = new THREE.Mesh(tiledPlane(groundW, groundD, 3), lotMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, g, Z(groundD / 2));
  ground.renderOrder = ON_GROUND.asphalt;
  group.add(ground);

  // ---- the store's sidewalk, its curb, and the street's two sidewalks
  const CONCRETE = 0x8d8c88;
  // (its top is a hair below the store's floor: level with it, its back face would lie in
  // the plane of the front wall's inside, and flicker along the bottom of it)
  const WALK_Y = -0.003;
  const walk = (x0, x1, d0, d1) => B.add(paint, shaded(CONCRETE, x1 - x0, WALK_Y - g, d1 - d0, (x0 + x1) / 2, (g + WALK_Y) / 2, Z((d0 + d1) / 2)));
  const bld = plan.building;
  walk(-MALL.x, MALL.x, 0, LOT.walk); // (along the store and the mall's wings)
  for (const [d0, d1] of [[WALK2, STREET], [STREET_END, ACROSS]]) {
    // (a gap where the lot's driveway meets the street)
    walk(-90, DRIVEWAY.x0, d0, d1);
    walk(DRIVEWAY.x1, 90, d0, d1);
  }
  B.add(paint, shaded(0xb9b39a, 2 * MALL.x, 0.02, 0.18, 0, 0.002, Z(LOT.walk - 0.09))); // the curb's painted edge
  // the sidewalk round the ends of the lot, from the shops' walk to the street's: one
  // smooth band each side, as wide as each walk where it meets it, level with them
  // ringEdges(): its two edges as [x, d] points, the lot side's (inner) and the woods'
  // (outer), each corner turned about the same centre, so the band's even all round
  const ringEdges = () => {
    const { x: xi, r: R } = RING;
    const cx = xi - R;
    const front = { d: LOT.walk + R, wide: LOT.walk }; // (the corner by the shops)
    const street = { d: WALK2 - R, wide: STREET - WALK2 }; // (and the one by the street)
    const inner = [];
    const outer = [];
    const N = 16;
    for (let k = 0; k <= N; k++) {
      const a = -Math.PI / 2 + ((Math.PI / 2) * k) / N;
      inner.push([cx + R * Math.cos(a), front.d + R * Math.sin(a)]);
      outer.push([cx + (R + front.wide) * Math.cos(a), front.d + (R + front.wide) * Math.sin(a)]);
    }
    for (let k = 0; k <= N; k++) {
      const a = ((Math.PI / 2) * k) / N;
      inner.push([cx + R * Math.cos(a), street.d + R * Math.sin(a)]);
      outer.push([cx + (R + street.wide) * Math.cos(a), street.d + (R + street.wide) * Math.sin(a)]);
    }
    return { inner, outer };
  };
  const ring = ringEdges();
  /** A raised band between two edges ([x, d] points, mirrored by `side`): its top, and its sides down to the ground. */
  const band = (inner, outer, side, top) => {
    const pos = [];
    const nrm = [];
    const idx = [];
    const quad = (a, b, c, d, n) => {
      const i = pos.length / 3;
      for (const v of [a, b, c, d]) pos.push(...v);
      for (let k = 0; k < 4; k++) nrm.push(...n);
      // (wound to face n)
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] >= 0) idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
      else idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
    };
    const P = ([x, d], y) => [side * x, y, Z(d)];
    for (let k = 1; k < inner.length; k++) {
      const [i0, i1, o0, o1] = [inner[k - 1], inner[k], outer[k - 1], outer[k]];
      quad(P(i0, top), P(o0, top), P(o1, top), P(i1, top), [0, 1, 0]);
      for (const [e0, e1, sgn] of [[o0, o1, 1], [i0, i1, -1]]) {
        // (its edge's face, turned out from the band)
        const dx = side * (e1[0] - e0[0]);
        const dz = e1[1] - e0[1];
        const l = Math.hypot(dx, dz) || 1;
        let n = [dz / l, 0, -dx / l];
        const [from, to] = sgn > 0 ? [inner[k], outer[k]] : [outer[k], inner[k]]; // (pointing out of the band, this side)
        const across = [side * (to[0] - from[0]), to[1] - from[1]];
        if (n[0] * across[0] + n[2] * across[1] < 0) n = [-n[0], 0, -n[2]];
        quad(P(e0, top), P(e1, top), P(e1, g), P(e0, g), n);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    geo.setIndex(idx);
    return geo;
  };
  for (const side of [-1, 1]) B.add(paint, bake(band(ring.inner, ring.outer, side, WALK_Y), CONCRETE));
  const colliders = [];
  const block = (x0, x1, za, zb) => colliders.push({ minX: x0, maxX: x1, minZ: Math.min(za, zb), maxZ: Math.max(za, zb) });
  const post = (x, z, r = 0.15) => block(x - r, x + r, z - r, z + r);

  // ---- the woods beyond the ring, either side of the lot (and beside the shops): grass
  // and trees, and you can't go in. ringEdge(d) is the ring's outside edge at d (|x|).
  const ringEdge = (d) => {
    if (d <= 0) return MALL.x;
    // (along the outer edge's points, which climb in d)
    const o = ring.outer;
    for (let k = 1; k < o.length; k++) {
      if (o[k][1] >= d) {
        const t = (d - o[k - 1][1]) / (o[k][1] - o[k - 1][1] || 1);
        return o[k - 1][0] + (o[k][0] - o[k - 1][0]) * t;
      }
    }
    return o[o.length - 1][0];
  };
  const GRASS = 0x2f4a2a;
  const WOODS = { d0: -MALL.depth, d1: WALK2, far: 88 };
  for (const side of [-1, 1]) {
    const shape = new THREE.Shape();
    // (round the ring's outside edge, up to where it meets the street's walk)
    const pts = [[MALL.x, WOODS.d0], ...ring.outer.filter(([, d]) => d < WOODS.d1), [ringEdge(WOODS.d1), WOODS.d1]];
    pts.push([WOODS.far, WOODS.d1], [WOODS.far, WOODS.d0]);
    // (the shape's y is -z, so it lies flat facing up once turned)
    pts.forEach(([x, d], i) => (i ? shape.lineTo(side * x, -Z(d)) : shape.moveTo(side * x, -Z(d))));
    const lawn = new THREE.ShapeGeometry(shape);
    lawn.rotateX(-Math.PI / 2);
    lawn.translate(0, g + 0.007, 0);
    B.add(marks, bake(lawn, GRASS));
    // (blocked off in strips, along the ring's edge)
    for (let d = 0; d < WOODS.d1; d += 0.6) {
      const e = Math.min(ringEdge(d), ringEdge(Math.min(d + 0.6, WOODS.d1)));
      if (side < 0) block(-WOODS.far, -e, Z(d), Z(d + 0.6));
      else block(e, WOODS.far, Z(d), Z(d + 0.6));
    }
  }
  const rw = rng(hash('woods'));
  for (const side of [-1, 1]) {
    for (let d = WOODS.d0 + 2; d < WOODS.d1 - 1; d += 4.2) {
      for (let x = 0; x < 50; x += 4.6) {
        const tx = ringEdge(Math.max(0, d)) + 2 + x + (rw() - 0.5) * 3;
        const td = d + (rw() - 0.5) * 3;
        // (its crown clear of the sidewalk: the ring's furthest out within its reach)
        const clear = Math.max(...[-2.5, 0, 2.5].map((k) => ringEdge(Math.min(WOODS.d1, td + k)))) + 2.4;
        if (rw() < 0.28 || td > WOODS.d1 - 1.2 || tx < clear) continue;
        tree(side * tx, Z(td), rw);
      }
    }
  }

  buildFacade(B, paint, plan, root, { store, catalog, trackArt });
  block(bld.x0 - 0.3, -W / 2, z0, z0 + 0.4); // (the lounge wing's front, and its pilasters)

  // ---- stalls: white lines, a concrete wheel stop at the head of each, and parked cars
  const LINE = 0xe6e2d6;
  const parked = [];
  // (EXPLORATORY, docs/presence.md: every stall another customer's car could take: not yours,
  // and not the few right in front of the door, kept clear for the view out)
  const stalls = [];
  const r = rng(hash('parking-lot'));
  const stallXs = [];
  // (the first row stops where the sidewalk ring turns off the shops' walk)
  for (let x = -LOT.span; x <= LOT.span + 1e-6; x += LOT.stallW) if (Math.abs(x) <= MALL.x) stallXs.push(x);
  // your car: the first row, the stall about 3 m to the right of the door, the nearest
  // that's just out of the way of the view out (nose to the wheel stop, like the others)
  const centres = stallXs.slice(0, -1).map((x) => x + LOT.stallW / 2);
  const mine = centres.reduce((a, b) => (Math.abs(b - door.x - 2.9) < Math.abs(a - door.x - 2.9) ? b : a));
  const yourCar = { x: mine, z: Z(ROW1 + 0.55 + 0.35 + CAR_SIZE.L / 2), yaw: Math.PI / 2 };
  // the second row leaves the driveway clear: its stalls run out either side of it instead
  const out = (from, to, step) => {
    const xs = [];
    for (let x = from; step > 0 ? x <= to + 1e-6 : x >= to - 1e-6; x += step) xs.push(x);
    return xs;
  };
  const row2 = [out(DRIVEWAY.x0, -LOT.span - 1, -LOT.stallW).reverse(), out(DRIVEWAY.x1, LOT.span + 1, LOT.stallW)];
  for (const [d0, head, groups] of [[ROW1, ROW1, [stallXs]], [ROW2, ROW2 + LOT.stall, row2]]) {
    const mid = d0 + LOT.stall / 2;
    for (const xs of groups) for (const x of xs) B.add(marks, flat(LINE, 0.12, LOT.stall, x, g + 0.006, Z(mid)));
    for (const x of groups.flatMap((xs) => xs.slice(0, -1).map((x0) => x0 + LOT.stallW / 2))) {
      const stop = head === ROW1 ? head + 0.55 : head - 0.55;
      B.add(paint, shaded(0xa7a49c, 1.7, 0.12, 0.2, x, g + 0.06, Z(stop)));
      // about a third of the stalls are taken (none right in front of the door: the view out)
      const into = head === ROW1 ? -1 : 1; // nose toward the wheel stop
      const pose = { x, z: Z(stop - into * (0.35 + CAR.L / 2)), yaw: into < 0 ? Math.PI / 2 : -Math.PI / 2 };
      if (Math.abs(x - door.x) > 4 && !(head === ROW1 && x === mine)) stalls.push(pose);
      if (Math.abs(x - door.x) > 4 && r() < 0.36 && !(head === ROW1 && x === mine)) {
        parked.push({ ...pose, color: CAR_COLORS[Math.floor(r() * CAR_COLORS.length)], lot: true });
      }
    }
  }
  // ---- the island: a curb with grass and shrubs, and the lot's lights on it
  // (between the ring's two sides: beyond them it's the woods)
  const islandEnd = MALL.x + 0.2; // (where the ring's corner starts)
  for (const [x0, x1] of [[-islandEnd, DRIVEWAY.x0], [DRIVEWAY.x1, islandEnd]]) {
    B.add(paint, shaded(0xa09d95, x1 - x0, -g + 0.02, LOT.island, (x0 + x1) / 2, (g + 0.02) / 2, Z(ISLAND + LOT.island / 2)));
    // (a bed of grass standing a little proud of the curb: on the ground's paint, under the
    // curb, it'd be hidden; a flat layer on the curb's top would flicker in PS1 Mode)
    B.add(paint, shaded(GRASS, x1 - x0 - 0.3, 0.05, LOT.island - 0.3, (x0 + x1) / 2, 0.025, Z(ISLAND + LOT.island / 2)));
  }
  const rs = rng(hash('shrubs'));
  for (let x = -islandEnd + 1; x < islandEnd - 1; x += 3.2 + rs() * 2) {
    if (x > DRIVEWAY.x0 - 1 && x < DRIVEWAY.x1 + 1) continue;
    if (x > CROSSWALK.x0 - 0.8 && x < CROSSWALK.x1 + 0.8) continue; // (the way over to the crosswalk)
    const s = 0.7 + rs() * 0.5;
    B.add(paint, shaded(0x1f3a22, s * 1.3, s * 0.8, s, x, s * 0.4, Z(ISLAND + LOT.island / 2 + (rs() - 0.5) * 0.6)));
  }
  const lamp = (x, d, height, armTo) => {
    // pole, arm out over the lot or road, and a shoebox head that glows underneath
    B.add(paint, shaded(0x3a3c44, 0.18, height, 0.18, x, height / 2, Z(d)));
    post(x, Z(d));
    const len = Math.abs(armTo);
    B.add(paint, shaded(0x3a3c44, 0.1, 0.1, len, x, height - 0.1, Z(d + armTo / 2)));
    B.add(paint, shaded(0x2c2e34, 0.55, 0.22, 0.9, x, height - 0.15, Z(d + armTo)));
    B.add(glow, flat(0xffe0a8, 0.45, 0.75, x, height - 0.29, Z(d + armTo), true));
    B.add(glow, facing(0xffe0a8, 0.45, 0.06, x, height - 0.26, Z(d + armTo) - 0.48)); // its lit edge, seen from the store
    const pool = tiledPlane(height * 1.9, height * 1.9, 2);
    pool.rotateX(-Math.PI / 2);
    pool.translate(x, g, Z(d + armTo));
    B.add(pools, bake(pool, 0x6a5232));
  };
  for (const x of [-18, 0, 18]) lamp(x, ISLAND + LOT.island / 2, 7.5, -4.5);
  for (const x of [-40, -16, 16, 40]) lamp(x, STREET_END + 1, 8, -3);

  // ---- the street: a double yellow line down the middle, dashed lanes, white edges
  const centre = STREET + (LOT.lanes * LOT.laneW) / 2;
  for (const dz of [-0.12, 0.12]) B.add(marks, flat(0xe0b020, 180, 0.1, 0, g + 0.006, Z(centre + dz)));
  for (const d of [STREET + 0.35, STREET_END - 0.35]) B.add(marks, flat(LINE, 180, 0.12, 0, g + 0.006, Z(d)));
  const cw = CROSSWALK;
  const cwx = (cw.x0 + cw.x1) / 2;
  for (const lane of [1, 3]) {
    for (let x = -88; x < 88; x += 9) {
      if (x + 1.5 > cw.x0 - 3 && x - 1.5 < cw.x1 + 3) continue; // (not across the crosswalk)
      B.add(marks, flat(LINE, 3, 0.12, x, g + 0.006, Z(STREET + lane * LOT.laneW)));
    }
  }
  // the crosswalk: zebra bars, and a stop line across each side's lanes before it
  for (let d = STREET + 0.75; d < STREET_END - 0.5; d += 1.1) B.add(marks, flat(LINE, cw.x1 - cw.x0, 0.55, cwx, g + 0.007, Z(d)));
  B.add(marks, flat(LINE, 0.35, (LOT.lanes / 2) * LOT.laneW - 0.3, cw.x1 + STOP_BACK, g + 0.006, Z(STREET + (LOT.lanes / 4) * LOT.laneW))); // (the near side's traffic goes -x)
  B.add(marks, flat(LINE, 0.35, (LOT.lanes / 2) * LOT.laneW - 0.3, cw.x0 - STOP_BACK, g + 0.006, Z(STREET_END - (LOT.lanes / 4) * LOT.laneW)));

  // ---- the strip mall: a wing either side of the store, its shops facing the lot, under
  // a fascia and a canopy over the walk (lit windows and signs; a couple of units empty)
  const SIGNS = [0xff3b6b, 0x2ee6ff, 0xffc61a, 0x3ddc84, 0xff7a00, 0xb388ff];
  const WINDOWS = [0xffe2a8, 0xcfe8ff, 0xfff0d0, 0xffd6a0];
  /**
   * A row of shops `len` long, its fronts facing `face` (0: +z, Math.PI / 2: +x), the
   * middle of its front at (x, z). Units are numbered from `from` (-1 or 1: that end, in
   * its own frame), and units `empty` and `empty + 2` are dark. `k0` shifts the signs'
   * colours. Returns its footprint's corners, for a collider.
   */
  const shops = (len, x, z, face, { from = 1, empty = 2, k0 = 0 } = {}) => {
    const m = new THREE.Matrix4().makeRotationY(face).setPosition(x, 0, z);
    const put = (mat, geo) => B.add(mat, geo.applyMatrix4(m));
    // (in its own frame: the front at z = 0, the building back to -depth; the boxes are
    // shaded before they're turned, so their light is the row's own, which is fine)
    put(paint, shaded(0x5a4a44, len, MALL.h - g, MALL.depth, 0, (MALL.h + g) / 2, -MALL.depth / 2));
    put(paint, shaded(0x3d3436, len, 0.9, 0.5, 0, MALL.h - 0.25, 0.25)); // fascia
    put(paint, shaded(0x6a6460, len, 0.15, 2.0, 0, 3.1, 1.0)); // canopy over the walk
    const units = Math.max(1, Math.round(len / MALL.unit));
    const uw = len / units;
    for (let i = 0; i < units; i++) {
      const u = from * (len / 2 - uw * (i + 0.5));
      const lit = i !== empty && i !== empty + 2;
      const k = (i + k0) % SIGNS.length;
      // the window, from 0.8 in from the unit's left edge to 0.1 short of the door: not
      // behind it, where (a decal, pulled forward more the lower it's seen) it showed
      // through the door in PS1 Mode as you walked off along the shop fronts
      const door = { x0: u + uw / 2 - 1.15, x1: u + uw / 2 - 0.25 };
      const win = { x0: u - uw / 2 + 0.8, x1: door.x0 - 0.1 };
      put(lit ? glow : paint, flat(lit ? WINDOWS[k % WINDOWS.length] : 0x1a1a22, win.x1 - win.x0, 2.4, 0, 0, 0).rotateX(Math.PI / 2).translate((win.x0 + win.x1) / 2, 1.4, 0.03));
      put(paint, shaded(0x222228, door.x1 - door.x0, 2.2, 0.12, (door.x0 + door.x1) / 2, 1.1, 0.06)); // door
      if (lit) put(glow, flat(SIGNS[k], uw * 0.62, 0.5, 0, 0, 0).rotateX(Math.PI / 2).translate(u, MALL.h - 0.25, 0.53));
    }
  };
  const front = Z(0.1); // (the shop fronts: just in front of the store's, never in its plane)
  // (each wing stops short of the store's side walls, which stand 0.32 proud of it; the
  // units by the store are numbered first, so they're always open)
  for (const [x0, x1, empty, from, k0] of [[-MALL.x, bld.x0 - 0.4, 2, 1, 0], [bld.x1 + 0.4, MALL.x, 1, -1, 3]]) {
    shops(x1 - x0, (x0 + x1) / 2, front, 0, { from, empty, k0 });
    block(x0, x1, front - MALL.depth, front + 0.05);
  }

  // ---- across the street: a gas station, by the way into the drive-in
  // gas station: a canopy on four posts, pumps, a kiosk, and a tall price sign
  const gas = { x: 22, d: ACROSS + 6 };
  for (const dx of [-5, 5]) for (const dd of [-2.5, 2.5]) {
    B.add(paint, shaded(0xd8d8dc, 0.35, 4.6, 0.35, gas.x + dx, 2.3, Z(gas.d + dd)));
    post(gas.x + dx, Z(gas.d + dd), 0.2);
  }
  B.add(paint, shaded(0xeeeeee, 15, 0.8, 8, gas.x, 5, Z(gas.d)));
  B.add(glow, facing(0xff3030, 15, 0.3, gas.x, 4.95, Z(gas.d - 4) - 0.03)); // its red band
  B.add(glow, flat(0xfffbe8, 13.5, 6.5, gas.x, 4.57, Z(gas.d), true)); // its lit underside
  // the pumps, on an island down the middle (between the canopy's posts, not under them)
  B.add(paint, shaded(0xa09d95, 7.4, 0.15 - g, 1.1, gas.x, (0.15 + g) / 2, Z(gas.d)));
  block(gas.x - 3.7, gas.x + 3.7, Z(gas.d - 0.55), Z(gas.d + 0.55));
  for (const dx of [-2.5, 2.5]) B.add(paint, shaded(0x5b6a8a, 0.8, 1.6, 0.5, gas.x + dx, 0.95, Z(gas.d)));
  B.add(paint, shaded(0x8a8478, 7, 3.4, 5, gas.x + 2, 1.7, Z(gas.d + 8)));
  block(gas.x - 1.5, gas.x + 5.5, Z(gas.d + 5.5), Z(gas.d + 10.5));
  post(gas.x + 9, Z(ACROSS + 0.8), 0.2);
  B.add(glow, facing(0xfff0c8, 4, 1.6, gas.x + 2, 1.4, Z(gas.d + 5.5) - 0.03));
  B.add(paint, shaded(0x3a3c44, 0.3, 7, 0.3, gas.x + 9, 3.5, Z(ACROSS + 0.8)));
  B.add(glow, facing(0x2050ff, 2.6, 1.6, gas.x + 9, 7.4, Z(ACROSS + 0.8) - 0.18));
  B.add(glow, facing(0xffffff, 2.4, 1.4, gas.x + 9, 5.9, Z(ACROSS + 0.8) - 0.18));
  // and a car at the pumps: alongside the island, its filler by the first pump
  parked.push({ x: gas.x - 2.5, z: Z(gas.d + 0.55 + 0.25 + CAR.W / 2), yaw: 0, color: CAR_COLORS[Math.floor(r() * CAR_COLORS.length)] });

  // ---- behind the gas station, beside the drive-in: more of the strip mall, facing a row
  // of parking (just to look at)
  const back = { x: 26.8, d0: 56, d1: 91 }; // (its shop fronts, at x)
  shops(back.d1 - back.d0, back.x, Z((back.d0 + back.d1) / 2), Math.PI / 2, { empty: 1, k0: 1 });
  block(back.x - MALL.depth, back.x + 0.05, Z(back.d0), Z(back.d1));
  B.add(paint, shaded(CONCRETE, LOT.walk, WALK_Y + 0.12 - g, back.d1 - back.d0, back.x + LOT.walk / 2, (WALK_Y + 0.12 + g) / 2, Z((back.d0 + back.d1) / 2)));
  const sx0 = back.x + LOT.walk; // the stalls: nose in to the walk
  for (let d = back.d0 + 0.5; d <= back.d1 - 0.5 + 1e-6; d += LOT.stallW) B.add(marks, flat(LINE, LOT.stall, 0.12, sx0 + LOT.stall / 2, g + 0.006, Z(d)));
  for (let d = back.d0 + 0.5 + LOT.stallW / 2; d < back.d1 - 0.5; d += LOT.stallW) {
    B.add(paint, shaded(0xa7a49c, 0.2, 0.12, 1.7, sx0 + 0.55, g + 0.06, Z(d)));
    stalls.push({ x: sx0 + 0.55 + 0.35 + CAR.L / 2, z: Z(d), yaw: Math.PI, back: true });
    if (r() < 0.45) parked.push({ x: sx0 + 0.55 + 0.35 + CAR.L / 2, z: Z(d), yaw: Math.PI, color: CAR_COLORS[Math.floor(r() * CAR_COLORS.length)], lot: true });
  }

  // ---- the street can only be crossed at the crosswalk: a curb you can't step off, along
  // both sides, but for the crosswalk's gap
  for (const [da, db] of [[STREET - 0.4, STREET], [STREET_END, STREET_END + 0.4]]) {
    block(-90, CROSSWALK.x0, Z(da), Z(db));
    block(CROSSWALK.x1, 90, Z(da), Z(db));
  }

  // ---- across the street, along the front of the drive-in (past its marquee): a planted
  // verge with a row of trees and bushes
  const verge = { x0: -88, x1: -12.7, d0: ACROSS, d1: 42 };
  B.add(marks, flat(GRASS, verge.x1 - verge.x0, verge.d1 - verge.d0, (verge.x0 + verge.x1) / 2, g + 0.007, Z((verge.d0 + verge.d1) / 2)));
  block(verge.x0, verge.x1, Z(verge.d0 + 0.3), Z(verge.d1));
  const rv = rng(hash('verge'));
  for (let x = verge.x1 - 2.5; x > verge.x0 + 2; x -= 4 + rv() * 3.5) {
    if (rv() < 0.75) tree(x, Z(verge.d0 + 1.9 + (rv() - 0.5) * 0.8), rv);
    const b = 0.8 + rv() * 0.6; // and a bush or two between
    B.add(paint, shaded(0x1f3a22, b * 1.4, b * 0.9, b, x - 2 + rv(), g + b * 0.45, Z(verge.d0 + 1 + rv() * 1.6)));
  }

  // ---- across the street, beside the gas station: the drive-in
  const driveIn = buildDriveIn(
    { B, paint, glow, marks, group, Z, g, parked, block, post, shaded, flat, colliders, carColors: CAR_COLORS },
    { feature, storeName: store.name },
  );
  driveIn.feature = feature;

  B.build(group);
  for (const o of group.children) {
    if (o.material === marks) o.renderOrder = ON_GROUND.marks;
    if (o.material === pools) o.renderOrder = ON_GROUND.pools;
  }

  // ---- the sky: a dome, painted all the way round (skyDomeTexture()), that goes where you
  // go (update()), so it's always the same distance away, and is drawn behind everything
  // (first, and without depth), so it never cuts into anything far off
  const skyMat = new THREE.MeshBasicMaterial({ map: skyDomeTexture(), fog: false, side: THREE.BackSide, depthTest: false, depthWrite: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(110, 64, 24, 0, Math.PI * 2, 0, ((90 + SKY_DIP) * Math.PI) / 180), skyMat);
  sky.rotation.y = Math.PI / 2; // (turns the sunset out over the street, at dusk)
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  group.add(sky);

  // ---- cars: the parked ones, then the traffic (a lane each way per side of the line)
  const lanes = [0, 1, 2, 3].map((i) => ({ d: STREET + LOT.laneW * (i + 0.5), dir: i < 2 ? -1 : 1, speed: [11.5, 14, 13, 10.5][i] }));
  const PER_LANE = 3;
  const RANGE = 90; // cars loop round over x in [-RANGE, RANGE]
  const traffic = [];
  const rt = rng(hash('traffic'));
  for (const lane of lanes) {
    for (let k = 0; k < PER_LANE; k++) {
      traffic.push({ lane, x0: (k / PER_LANE) * 2 * RANGE + (rt() - 0.5) * 18, color: CAR_COLORS[Math.floor(rt() * CAR_COLORS.length)] });
    }
  }
  // a parked car's footprint (the bumpers stand 0.16 out from the ends)
  const footprint = (c) => {
    const along = Math.abs(Math.cos(c.yaw)) > 0.5; // (nose along x)
    const hx = along ? CAR.L / 2 + 0.2 : CAR.W / 2 + 0.05;
    const hz = along ? CAR.W / 2 + 0.05 : CAR.L / 2 + 0.2;
    return { minX: c.x - hx, maxX: c.x + hx, minZ: c.z - hz, maxZ: c.z + hz };
  };
  for (const c of parked) colliders.push((c.box = footprint(c)));
  for (const s of stalls) s.box = footprint(s); // (for other customers' cars: lot-cars.js)
  const bodyMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const bodies = new THREE.InstancedMesh(carGeometry(), bodyMat, parked.length + traffic.length);
  bodies.name = 'cars';
  const lightMat = new THREE.MeshBasicMaterial({ map: glowMap, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const lights = new THREE.InstancedMesh(carLightsGeometry(), lightMat, traffic.length);
  lights.name = 'car-lights';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  parked.forEach((c, i) => {
    bodies.setMatrixAt(i, m.compose(p.set(c.x, g, c.z), q.setFromAxisAngle(UP, c.yaw), one));
    bodies.setColorAt(i, col.setHex(c.color));
  });
  traffic.forEach((c, i) => bodies.setColorAt(parked.length + i, col.setHex(c.color)));
  // The traffic drives itself: each car keeps its distance from the one ahead, and stops at
  // the crosswalk's stop line while you're on the crosswalk (or waiting at its curb), unless
  // it's too close to stop; then it pulls away again once you're over. Stepped by update(dt),
  // so it's the same on every load for the same steps.
  const ACCEL = 3; // m/s², pulling away
  const BRAKE = 6; // m/s², the most a car will brake for you
  const span = 2 * RANGE;
  const wrap = (x) => ((((x + RANGE) % span) + span) % span) - RANGE;
  for (const c of traffic) {
    c.x = wrap(c.x0);
    c.v = c.lane.speed;
  }
  const stopAt = (lane) => (lane.dir < 0 ? CROSSWALK.x1 + STOP_BACK : CROSSWALK.x0 - STOP_BACK);
  const onCrosswalk = (p) => !!p && p.x > CROSSWALK.x0 - 0.6 && p.x < CROSSWALK.x1 + 0.6 && p.z > Z(STREET) - 1 && p.z < Z(STREET_END) + 1;
  const drive = (dt, waiting) => {
    for (const lane of lanes) {
      const cars = traffic.filter((c) => c.lane === lane);
      for (const c of cars) {
        let vmax = lane.speed;
        // the car ahead (round the loop)
        let gap = Infinity;
        for (const o of cars) if (o !== c) gap = Math.min(gap, (((o.x - c.x) * lane.dir) % span + span) % span - CAR.L);
        vmax = Math.min(vmax, Math.sqrt(2 * BRAKE * Math.max(0, gap - 2.5)));
        if (waiting) {
          const dist = (stopAt(lane) - (c.x + (lane.dir * CAR.L) / 2)) * lane.dir; // (its nose to the line)
          const can = Math.sqrt(2 * BRAKE * Math.max(0, dist));
          if (dist > -0.5 && c.v <= can + 1) vmax = Math.min(vmax, can);
        }
        c.v = Math.max(0, Math.min(vmax, c.v + ACCEL * dt));
      }
      for (const c of cars) c.x = wrap(c.x + lane.dir * c.v * dt);
    }
  };
  const place = () => {
    traffic.forEach((c, i) => {
      m.compose(p.set(c.x, g, Z(c.lane.d)), q.setFromAxisAngle(UP, c.lane.dir > 0 ? 0 : Math.PI), one);
      bodies.setMatrixAt(parked.length + i, m);
      lights.setMatrixAt(i, m);
    });
    bodies.instanceMatrix.needsUpdate = true;
    lights.instanceMatrix.needsUpdate = true;
  };
  place();
  bodies.instanceColor.needsUpdate = true;
  // (they move about a big area: never cull them by their first bounds)
  bodies.frustumCulled = lights.frustumCulled = false;
  group.add(bodies, lights);

  const skies = new Map([['night', skyMat.map]]);
  let honked = 0;
  const outside = {
    phase: null,
    colliders,
    yourCar,
    driveIn,
    group,
    // (EXPLORATORY: the lot's stalls and its parked cars, for other customers' cars)
    lot: { stalls, parked, bodies, ground: g, colors: CAR_COLORS },
    /** 'dawn' | 'day' | 'dusk' | 'night': the sky, how lit things are, lamps and headlights. */
    setPhase(phase) {
      const P = PHASES[phase];
      if (!P || phase === outside.phase) return;
      outside.phase = phase;
      if (!skies.has(phase)) skies.set(phase, skyDomeTexture(phase));
      skyMat.map = skies.get(phase);
      lotMat.color.setHex(P.lot);
      lotMat.emissive.setHex(P.lotGlow);
      paint.color.setScalar(P.paint);
      marks.color.setScalar(P.paint);
      bodyMat.color.setScalar(P.paint * 1.1);
      glow.color.setScalar(P.glow);
      lightMat.color.setScalar(P.lights);
      lights.visible = P.lights > 0;
      pools.color.setScalar(P.pools);
      pools.visible = P.pools > 0;
      driveIn.marquee.paint(feature, showtime(phase));
      driveIn.screen.setLive(showtime(phase));
    },
    update(dt, t, camera) {
      const p = camera?.position;
      if (p) sky.position.copy(p);
      const waiting = onCrosswalk(p);
      for (let left = Math.min(dt, 0.5); left > 1e-6; left -= 0.05) drive(Math.min(left, 0.05), waiting);
      place();
      driveIn.screen.update(dt);
      // anywhere but the crosswalk, the traffic doesn't stop for you, but it does honk
      honked -= dt;
      if (!p || waiting || honked > 0 || p.z < Z(STREET) || p.z > Z(STREET_END)) return;
      for (const c of traffic) {
        const { lane } = c;
        const ahead = (p.x - c.x) * lane.dir; // (how far in front of the car you are)
        if (Math.abs(p.z - Z(lane.d)) < 2 && ahead > 0 && ahead < 14) {
          honked = 4;
          window.dispatchEvent(new CustomEvent('bb:sound', { detail: { name: 'honk' } }));
          return;
        }
      }
    },
    traffic, // (for the tests: each car's { x, v, lane })
  };
  return outside;
}

// ------------------------------------------------------------- the building, from outside

const PARAPET = 4.7; // the facade's top (it hides the roofs)

/**
 * The outside of the building: a fascia over the shop front with the store's sign, the
 * front of the lounge wing (lit poster cases between piers, under a NOW SHOWING sign and
 * the inside's magenta, yellow and cyan stripes), and the side and back walls, in the
 * inside walls' purple.
 * The walls inside are only built to be seen from inside, so without this you'd see into
 * the rooms from the lot. No face here lies in the plane of another (an inside wall, or a
 * neighbouring box's face): two surfaces at the same depth flicker as you move.
 */
function buildFacade(B, paint, plan, root, { store = {}, catalog = null, trackArt = null } = {}) {
  const { W, D, door } = plan;
  const { x0, x1, z0 } = plan.building;
  const z = D / 2;
  const H = DIM.CEILING;
  const T = 0.3; // wall thickness
  const E = 0.02; // the gap that keeps faces apart
  const WALL = 0x3a2f6b; // (the inside walls' paint)
  const PIER = 0x241d48;
  const BAND = new THREE.Color(BRAND.navy).getHex();
  const hex = (c) => new THREE.Color(c).getHex();
  // open: a face to leave off ('+x', '-x', '+z', '-z'): a wall's inside face, which would
  // stand 2 cm behind the inside walls, facing into the room, and flicker through them
  // when seen from far off (in PS1 Mode)
  const box = (color, xa, xb, ya, yb, za, zb, open = null) => {
    const geo = shaded(color, xb - xa, yb - ya, zb - za, (xa + xb) / 2, (ya + yb) / 2, (za + zb) / 2);
    if (open) {
      // (a BoxGeometry's faces are +x, -x, +y, -y, +z, -z: six indices each)
      const faces = ['+x', '-x', '+y', '-y', '+z', '-z'];
      const drop = new Set([open].flat().map((f) => faces.indexOf(f)));
      const idx = Array.from(geo.index.array).filter((_, i) => !drop.has(Math.floor(i / 6)));
      geo.setIndex(idx);
      geo.clearGroups();
    }
    B.add(paint, geo);
  };
  const g = LOT.ground;

  // the fascia across the whole front, over the shop's windows (whose own frame stops at
  // the ceiling, in front of its inside face), with a yellow stripe under it
  box(BAND, x0 - T, x1 + T, H - 0.02, PARAPET, z + 0.17, z + T);
  box(hex(BRAND.yellow), x0 - T, x1 + T, H - 0.16, H - 0.02, z + 0.17, z + 0.24);
  box(0x2a2a30, x0 - T - 0.05, x1 + T + 0.05, PARAPET, PARAPET + 0.12, z - 0.1, z + T + 0.07); // its coping
  // the side walls (standing a little proud at the front, like corner piers) and the back
  box(WALL, x0 - T - E, x0 - E, g, PARAPET, z0 - T - E, z + T + E, '+x');
  // (the right one in two: its front stands proud of the shop windows, so its inside face
  // shows from the walk there, beside the glass; the left one's is behind the lounge wing)
  box(WALL, x1 + E, x1 + T + E, g, PARAPET, z0 - T - E, z, ['-x', '+z']);
  box(WALL, x1 + E, x1 + T + E, g, PARAPET, z, z + T + E, '-z');
  box(WALL, x0 - T, x1 + T, g, PARAPET, z0 - T, z0 - E, '+z');
  // the stripes, at the height they run inside (on the front only)
  const STRIPES = [[hex(BRAND.magenta), 2.55, 2.62], [hex(BRAND.yellow), 2.47, 2.51], [hex(BRAND.cyan), 2.42, 2.44]];
  // a kick plate under the shop windows, either side of the door
  const dx0 = door.x - door.width / 2;
  const dx1 = door.x + door.width / 2;
  box(0x1d1f2a, -W / 2, dx0, g, 0.5, z + 0.16, z + 0.2);
  box(0x1d1f2a, dx1, W / 2, g, 0.5, z + 0.16, z + 0.2);
  box(hex(BRAND.magenta), -W / 2, dx0, 0.44, 0.48, z + 0.2, z + 0.24);
  box(hex(BRAND.magenta), dx1, W / 2, 0.44, 0.48, z + 0.2, z + 0.24);

  // the lounge wing's front (no windows: it's the screening room): its wall, the stripes,
  // and lit poster cases between piers
  const wx1 = -W / 2;
  box(WALL, x0 - T, wx1, g, H - 0.02, z + E, z + T, '-z');
  for (const [c, ya, yb] of STRIPES) box(c, x0 - E, wx1, ya, yb, z + T, z + T + 0.03);
  // the piers: the first against the corner, the last at the shop front's edge, each up
  // to the fascia; a case between each two
  const PW = 0.26;
  const first = x0 - E + PW / 2;
  const last = wx1 - PW / 2;
  const n = Math.max(1, Math.floor((last - first) / 2.1));
  const step = (last - first) / n;
  const pw = 1.0; // a one-sheet's proportions
  const ph = 1.48;
  const py = 1.3;
  const fz = z + T; // (the wall's front face)
  for (let i = 0; i <= n; i++) {
    const x = first + step * i;
    box(PIER, x - PW / 2, x + PW / 2, g, H - 0.02, fz, fz + 0.08);
  }
  const posters = catalog?.videos?.length ? shuffle(catalog.videos, rng(hash('facade posters'))) : [];
  const lit = []; // (the cases' backlit panels, one mesh)
  for (let i = 0; i < n; i++) {
    const x = first + step * (i + 0.5);
    // the case: a frame, a backlit panel round the poster, and the poster
    box(0x15132e, x - pw / 2 - 0.09, x + pw / 2 + 0.09, py - ph / 2 - 0.09, py + ph / 2 + 0.09, fz, fz + 0.07);
    lit.push(tiledPlane(pw + 0.06, ph + 0.06, 0.5).translate(x, py, fz + 0.09)); // (2 cm out, a decal)
    const video = posters[i % Math.max(1, posters.length)];
    if (!video) continue;
    const art = new THREE.MeshBasicMaterial({ map: toTexture(coverCanvas(coverData(video, catalog.aisleById.get(video.aisle), catalog.store), 256)) });
    art.userData.thumbnail = 'masked'; // (its video picture sharp in PS1 Mode)
    art.userData.decal = 2; // (on the lit panel, itself a decal: see ps1.js)
    trackArt?.(video.id, art, 256);
    const m = new THREE.Mesh(tiledPlane(pw, ph, 0.5), art);
    m.position.set(x, py, fz + 0.11);
    m.userData.videoId = video.id;
    root.add(m);
  }
  const litMat = new THREE.MeshBasicMaterial({ color: 0xfff4dc, toneMapped: false });
  litMat.userData.decal = true;
  root.add(new THREE.Mesh(mergeGeometries(lit), litMat));
  // NOW SHOWING over the cases, between the stripes and the fascia (in front of the piers)
  const sign = neonTexture('NOW SHOWING', BRAND.yellow, { font: FONT.bungee, size: 120 });
  const sh = 0.5;
  root.add(signPlane(sign, sh * sign.userData.aspect, sh, (first + last) / 2, 2.98, fz + 0.11, 0, { additive: true }));

  // the store's sign on the fascia: the name in neon, centred over the shop front
  if (store.name) {
    const tex = neonTexture(store.name, BRAND.cyan, { font: FONT.monoton, size: 170, subtitle: store.subtitle, subColor: BRAND.magenta });
    const h = Math.min(1.15, (W - 1) / tex.userData.aspect);
    root.add(signPlane(tex, h * tex.userData.aspect, h, 0, (H + PARAPET) / 2 + 0.02, z + T + 0.03, 0, { additive: true }));
  }
}
