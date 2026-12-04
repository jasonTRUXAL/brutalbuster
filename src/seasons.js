// Seasonal decorations, put up by the calendar (calendar.js): Halloween in October, the
// winter holidays from December to Twelfth Night, Valentine's in early February. Each is
// a few batched props plus one instanced string of twinkling lights, so a season costs
// a handful of draw calls. All of it sits round the shop front, the counter, the endcaps'
// tops and up by the ceiling, where it's in nobody's way. The door wreaths are built into
// the door leaves (`doors.leaves` from store.js), so they swing open with them.
import * as THREE from 'three';
import { DIM, BRAND } from './config.js';
import { Batcher, signPlane } from './fixtures.js';
import { panelTexture, toTexture } from './textures.js';
import { SEASON_BANNERS, signLines } from './store-settings.js';
import { FONT } from './fonts.js';
import { makeCanvas, rng } from './util.js';

const THEMES = {
  halloween: { lights: ['#ff7a00', '#9b4dff', '#ff7a00', '#3ddc84'], banner: SEASON_BANNERS.halloween, bannerBg: '#2a0f3d', bannerBorder: '#ff7a00' },
  winter: { lights: ['#ff3b3b', '#3ddc84', '#ffc61a', '#29b6f6', '#fff4e2'], banner: SEASON_BANNERS.winter, bannerBg: '#0f3d24', bannerBorder: '#ff3b3b' },
  valentine: { lights: ['#ff4fa3', '#ff1744', '#ffd1e3'], banner: SEASON_BANNERS.valentine, bannerBg: '#5a0f2e', bannerBorder: '#ffd1e3' },
};

/**
 * Put up `season`'s decorations under `root`, adding any footprints to `colliders`.
 * Returns { group, update(dt, t, camera) } (the twinkle, falling snow), or null for no season.
 */
export function buildSeason({ root, plan, season, colliders, dropBox, doors = null, cctv = false, banner = null }) {
  const theme = THEMES[season];
  if (!theme) return null;
  const { W, D, door, counter } = plan;
  const z = D / 2;
  const group = new THREE.Group();
  group.name = `season-${season}`;
  root.add(group);
  const B = new Batcher();
  const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const paint = (c) => Batcher.paint(paintMat, c);
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const glow = (c) => Batcher.paint(glowMat, c);
  const animated = [];

  // ---- a string of lights along the top of the shop window, and along the counter
  const bulbs = [];
  const head = 2.58;
  for (let x = -W / 2 + 0.2; x < W / 2 - 0.2; x += 0.22) bulbs.push([x, head - 0.06 * Math.abs(Math.sin(x * 2.2)), z - 0.1]);
  const front = counter.x - counter.depth / 2;
  for (let zz = counter.zMin + 0.1; zz < counter.zMax - 0.1; zz += 0.2) bulbs.push([front - 0.04, 1.0 - 0.04 * Math.abs(Math.sin(zz * 3)), zz]);
  const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), bulbs.length);
  const m = new THREE.Matrix4();
  const colors = theme.lights.map((c) => new THREE.Color(c));
  const dim = colors.map((c) => c.clone().multiplyScalar(0.25));
  bulbs.forEach(([x, y, zz], i) => {
    lights.setMatrixAt(i, m.makeTranslation(x, y, zz));
    lights.setColorAt(i, colors[i % colors.length]);
  });
  group.add(lights);
  // the wire, a thin dark line through the bulbs
  for (let i = 1; i < bulbs.length; i++) {
    const [ax, ay, az] = bulbs[i - 1];
    const [bx, by, bz] = bulbs[i];
    const len = Math.hypot(bx - ax, by - ay, bz - az);
    if (len > 0.4) continue; // (the gap between the window run and the counter run)
    const g = new THREE.CylinderGeometry(0.004, 0.004, len, 4);
    g.applyMatrix4(new THREE.Matrix4().lookAt(new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz), new THREE.Object3D().up).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
    g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    B.add(paint('#1a1a1a'), g);
  }
  // twinkle: now and then a few bulbs dim for a moment
  const r = rng(hashSeason(season));
  let next = 0;
  const off = new Set();
  animated.push({
    update(dt, t) {
      if (t < next) return;
      next = t + 0.25;
      for (const i of off) lights.setColorAt(i, colors[i % colors.length]);
      off.clear();
      for (let k = 0; k < Math.ceil(bulbs.length / 14); k++) {
        const i = Math.floor(r() * bulbs.length);
        off.add(i);
        lights.setColorAt(i, dim[i % dim.length]);
      }
      lights.instanceColor.needsUpdate = true;
    },
  });

  // ---- a banner over the way in
  // (its words: admin mode's Store tab can change them)
  const bannerTex = panelTexture(signLines(banner, theme.banner), { w: 1024, h: 256, bg: theme.bannerBg, border: theme.bannerBorder, font: FONT.bebas });
  group.add(signPlane(bannerTex, 2.2, 0.55, door.x, 2.95, z - 0.12, Math.PI));

  // ---- the season's own props (the shop front's floor is taken: Moose Droppings, the drop box,
  // the security gates and the gacha row; so they go on the counter and the drop box)
  const counterTop = 1.04;
  if (season === 'halloween') {
    const pumpkin = (x, y, zz, s, facing = Math.PI) => {
      const body = new THREE.SphereGeometry(s, 14, 10);
      body.scale(1, 0.78, 1);
      body.translate(x, y + s * 0.78, zz);
      B.add(paint('#ff7a00'), body);
      B.box(paint('#3b6b1e'), x, y + s * 1.62, zz, s * 0.18, s * 0.3, s * 0.18);
      faces.push([x + Math.sin(facing) * s * 0.99, y + s * 0.8, zz + Math.cos(facing) * s * 0.99, s, facing]); // (on the side it faces)
    };
    const faces = [];
    // one in the nook between the drop box and the doors' left gate, one on the drop box
    const nookX = (dropBox.x + 0.3 + door.x - door.width / 2 - 0.19) / 2;
    pumpkin(nookX, 0, z - 0.3, 0.13);
    pumpkin(dropBox.x - 0.12, 1.1, z - 0.42, 0.11);
    pumpkin(front + 0.12, counterTop, counter.zMax - 0.7, 0.12, -Math.PI / 2); // (on the counter, between the till and the door end)
    pumpkin(front + 0.14, counterTop, counter.zMax - 0.98, 0.09, -Math.PI / 2);
    // carved faces, glowing (one texture, one draw call)
    const faceTex = toTexture(jackCanvas());
    const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, toneMapped: false, depthWrite: false });
    faceMat.userData.decal = true;
    for (const [x, y, zz, s, facing] of faces) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(s * 1.2, s * 0.9), faceMat);
      f.position.set(x, y, zz);
      f.rotation.y = facing;
      group.add(f);
    }
    colliders.push({ minX: nookX - 0.15, maxX: nookX + 0.15, minZ: z - 0.45, maxZ: z });
    // cobwebs in the top corners of the shop front
    const web = new THREE.MeshBasicMaterial({ map: toTexture(webCanvas()), transparent: true, depthWrite: false, side: THREE.DoubleSide });
    web.userData.decal = true;
    for (const [x, rot] of [[-W / 2 + 0.45, Math.PI + 0.6], [W / 2 - 0.45, Math.PI - 0.6]]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), web);
      p.position.set(x, DIM.CEILING - 0.45, z - 0.35);
      p.rotation.y = rot;
      group.add(p);
    }
  } else if (season === 'winter') {
    // a tabletop tree on the counter's far end (by the wall), with lights and a star; with the
    // security monitor there (`cctv`, ?people: EXPLORATORY, docs/presence.md), the front end
    const tr = rng(77);
    const k = 0.55; // (a full tree's proportions, scaled down)
    const tx = cctv ? counter.x : (counter.x + W / 2) / 2;
    const tz = cctv ? counter.zMax - 0.35 : counter.zMin + 0.3;
    B.box(paint('#a5262b'), tx, counterTop + 0.09 * k, tz, 0.5 * k, 0.18 * k, 0.5 * k); // the pot (wrapped)
    for (const [y, rad, h] of [[0.3, 0.62, 0.8], [0.8, 0.5, 0.7], [1.25, 0.36, 0.6], [1.6, 0.22, 0.5]]) {
      const cone = new THREE.ConeGeometry(rad * k, h * k, 12);
      cone.translate(tx, counterTop + (y + h / 2) * k, tz);
      B.add(paint('#1f6b3a'), cone);
      for (let i = 0; i < Math.round(rad * 14); i++) {
        const a = tr() * Math.PI * 2;
        const yy = y + 0.1 + tr() * (h * 0.6);
        const rr = (rad * (1 - (yy - y) / h) + 0.01) * k;
        const ball = new THREE.SphereGeometry(0.022, 8, 6);
        ball.translate(tx + Math.cos(a) * rr, counterTop + yy * k, tz + Math.sin(a) * rr);
        B.add(glow(theme.lights[i % theme.lights.length]), ball);
      }
    }
    const star = new THREE.SphereGeometry(0.07, 4, 2); // (a diamond: an octahedron, indexed like the rest of the batch)
    star.translate(tx, counterTop + 2.16 * k, tz);
    B.add(glow('#ffe27a'), star);
    // presents round the tree's pot (along the counter's back piece, or along the counter)
    const gifts = cctv
      ? [[tx - 0.16, tz + 0.2, 0.15, 0.12, 0.13, '#2a5db0', '#ffd34d', 0.3], [tx + 0.17, tz - 0.22, 0.12, 0.16, 0.12, '#f2f2f2', '#d0202a', -0.2], [tx + 0.12, tz + 0.2, 0.1, 0.08, 0.1, '#1f7a3a', '#f2f2f2', 0.6]]
      : [[tx - 0.3, tz + 0.04, 0.16, 0.13, 0.14, '#2a5db0', '#ffd34d', 0.25], [tx + 0.29, tz - 0.06, 0.13, 0.17, 0.13, '#f2f2f2', '#d0202a', -0.3], [tx + 0.47, tz + 0.08, 0.11, 0.09, 0.11, '#1f7a3a', '#f2f2f2', 0.5]];
    for (const [gx, gz, w, h, d, c, ribbon, yaw] of gifts) gift(B, paintMat, gx, counterTop, gz, w, h, d, c, ribbon, yaw);

    // the strings of lights along the window and the counter ride on garland (following the
    // bulbs' scallops, just under them)
    const cg = [];
    for (let zz = counter.zMin + 0.08; zz <= counter.zMax - 0.08; zz += 0.05) cg.push([front - 0.035, 0.965 - 0.04 * Math.abs(Math.sin(zz * 3)), zz]);
    garland(B, paintMat, cg, rng(31));
    const wg = [];
    for (let x = -W / 2 + 0.15; x <= W / 2 - 0.15; x += 0.05) wg.push([x, head - 0.035 - 0.06 * Math.abs(Math.sin(x * 2.2)), z - 0.09]);
    garland(B, paintMat, wg, rng(32));

    // garland swagged across the top of each endcap that faces the door, a bow where it's
    // hung, a few lights and a candy cane hooked on one end
    const er = rng(1224);
    plan.faces.filter((f) => f.kind === 'endcap' && f.n.z > 0.5).forEach((f, i) => {
      const at = (a, y) => [f.origin.x + f.t.x * a, y, f.origin.z + 0.04];
      const L = f.length;
      const top = DIM.UNIT_H + 0.005;
      const pts = [];
      for (let a = 0.03; a <= L - 0.03 + 1e-6; a += (L - 0.06) / 24) pts.push(at(a, top - 0.085 * Math.abs(Math.sin((a / L) * Math.PI * 2))));
      garland(B, paintMat, pts, er);
      for (const a of [0.03, L / 2, L - 0.03]) bow(B, paintMat, ...at(a, top), 1, a === L / 2 ? 0.8 : 0.6);
      pts.forEach(([x, y, zz], j) => {
        if (j % 3 !== 1) return;
        const b = new THREE.SphereGeometry(0.018, 6, 4);
        b.translate(x, y - 0.03, zz + 0.02);
        B.add(glow(theme.lights[(j + i) % theme.lights.length]), b);
      });
      candyCane(B, paintMat, ...at(i % 2 ? L - 0.03 : 0.03, top - 0.01), i % 2 ? 1 : -1);
    });

    // baubles and paper snowflakes hung from the ceiling over the front of the shop, in lines
    // over the gondolas (so they never hide an aisle sign from the door), well over everyone's
    // heads and short of the counter and its TV
    const shiny = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25 });
    const fr = rng(1225);
    const zBack = Math.max(...plan.gondolas.map((g) => g.zFront)) + 0.7;
    const zFront = z - 1.1;
    const clear = (x) => plan.aisleSigns.every((a) => Math.abs(x - a.x) > 0.95);
    const xs = [...plan.gondolas.map((g) => g.x), -W / 2 + 0.55].filter((x) => x < front - 0.5 && clear(x));
    const rows = Math.max(1, Math.round((zFront - zBack) / 0.75));
    xs.forEach((x0, xi) => {
      for (let row = 0; row <= rows; row++) {
        const x = x0 + (fr() - 0.5) * 0.12;
        const zz = zBack + ((zFront - zBack) * row) / rows + (fr() - 0.5) * 0.2;
        const y = 2.55 + fr() * 0.4;
        B.box(paint('#d8d8d8'), x, (y + DIM.CEILING) / 2, zz, 0.004, DIM.CEILING - y, 0.004); // its thread
        if ((xi + row) % 2) snowflake(B, paintMat, x, y - 0.15, zz, 0.15, fr() * Math.PI);
        else bauble(B, shiny, x, y, zz, 0.06 + fr() * 0.03, ORNAMENTS[Math.floor(fr() * ORNAMENTS.length)]);
      }
    });

    // a wreath on each door leaf, hung from its top rail on a ribbon, so it swings with the door
    for (const { group: leaf, side, width, height } of doors?.leaves ?? []) {
      const LB = new Batcher();
      const wx = (-side * width) / 2;
      const wy = 1.56;
      wreath(LB, paintMat, wx, wy, -0.1, rng(side > 0 ? 11 : 12));
      LB.box(paint('#d0202a'), wx, (wy + 0.17 + height - 0.08) / 2, -0.042, 0.03, height - 0.08 - wy - 0.17, 0.005);
      LB.build(leaf);
    }
    // snow falling in the lot outside
    animated.push(snow(group, z));
  } else if (season === 'valentine') {
    // paper hearts hanging in the shop window on threads
    const heartMat = new THREE.MeshBasicMaterial({ map: toTexture(heartCanvas()), transparent: true, side: THREE.DoubleSide, toneMapped: false });
    heartMat.userData.decal = true;
    const hr = rng(214);
    const hearts = [];
    for (let x = -W / 2 + 0.6; x < W / 2 - 0.6; x += 0.7) {
      if (Math.abs(x - door.x) < door.width / 2 + 0.2) continue;
      const y = 1.6 + hr() * 0.7;
      const s = 0.16 + hr() * 0.12;
      const h = new THREE.Mesh(new THREE.PlaneGeometry(s, s), heartMat);
      h.position.set(x, y, z - 0.12);
      group.add(h);
      hearts.push({ h, phase: hr() * 6 });
      B.box(paint('#dddddd'), x, (y + s / 2 + head) / 2, z - 0.12, 0.004, head - y - s / 2, 0.004);
    }
    animated.push({
      update(dt, t) {
        for (const { h, phase } of hearts) h.rotation.y = Math.PI + Math.sin(t * 0.8 + phase) * 0.5;
      },
    });
    // a bunch of heart balloons tied to the counter, at its front end
    for (let k = 0; k < 3; k++) {
      const bx = front + 0.16 + k * 0.1;
      const by = 1.75 + k * 0.15;
      const bz = counter.zMax - 0.35 - k * 0.12;
      const b = new THREE.SphereGeometry(0.13, 12, 10);
      b.scale(1, 1.15, 0.8);
      b.translate(bx, by, bz);
      B.add(paint(['#ff1744', '#ff4fa3', '#ffd1e3'][k]), b);
      B.box(paint('#dddddd'), bx, (by + counterTop) / 2, bz, 0.004, by - counterTop, 0.004);
    }
  }

  B.build(group);
  return {
    group,
    update(dt, t, camera) {
      for (const a of animated) a.update(dt, t, camera);
    },
  };
}

// ------------------------------------------------------------- winter props
// Built in the paint material's draw call, with a colour per vertex: `rough()` and
// `speckle()` give needles and ribbon some texture without a texture (PS1 Mode friendly).

const ORNAMENTS = ['#c8102e', '#1f7a3a', '#d4a017', '#2a5db0', '#c9ccd6', '#8e24aa'];

// 0..1 from a vertex's position: the same for every copy of a vertex (where a ring's
// seam closes), so bumps and flecks never split the surface open
function fleck(x, y, z, k = 0) {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + k * 19.3) * 43758.5453;
  return n - Math.floor(n);
}

/** Push each vertex in or out along its normal by up to `amount`: a lumpy, needly surface. */
function rough(geo, amount, k = 0) {
  const p = geo.attributes.position;
  const nr = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const d = (fleck(p.getX(i), p.getY(i), p.getZ(i), k) - 0.5) * 2 * amount;
    p.setXYZ(i, p.getX(i) + nr.getX(i) * d, p.getY(i) + nr.getY(i) * d, p.getZ(i) + nr.getZ(i) * d);
  }
  return geo;
}

/** Colour every vertex `base`, some of them flecked toward `alt`. */
function speckle(geo, base, alt, k = 0) {
  const a = new THREE.Color(base);
  const b = new THREE.Color(alt);
  const c = new THREE.Color();
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const f = fleck(p.getX(i), p.getY(i), p.getZ(i), k + 7);
    c.copy(a).lerp(b, f * f);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3(1, 1, 1);

/** A sprig of needles: a thin four-sided cone from `pos` pointing along `dir`. */
function sprig(B, paintMat, pos, dir, len, color) {
  const g = new THREE.ConeGeometry(len * 0.28, len, 4);
  g.translate(0, len / 2, 0);
  g.applyMatrix4(_m.compose(pos, _q.setFromUnitVectors(UP, dir), _s));
  B.add(paintMat, speckle(g, color, '#0d2e18'));
}

function randomDir(r) {
  const u = r() * 2 - 1;
  const a = r() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return new THREE.Vector3(s * Math.cos(a), u, s * Math.sin(a));
}

/** A rope of pine through `pts` ([x, y, z] each), bristling with sprigs. */
function garland(B, paintMat, pts, r, radius = 0.026) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const len = curve.getLength();
  const tube = new THREE.TubeGeometry(curve, Math.max(4, Math.round(len / 0.04)), radius, 5, false);
  B.add(paintMat, speckle(rough(tube, radius * 0.4), '#1d5e33', '#4a9a52'));
  for (let d = 0; d < len; d += 0.03) {
    const dir = randomDir(r);
    const pos = curve.getPointAt(d / len).addScaledVector(dir, radius * 0.6);
    sprig(B, paintMat, pos, dir, 0.045 + r() * 0.025, r() < 0.5 ? '#1f6b3a' : '#2d7d45');
  }
}

/**
 * A ribbon bow at (x, y, z), facing `facing` along z (-1: toward -z): two loops, a knot
 * and two tails, all thin enough to sit in front of whatever it's tied to.
 */
function bow(B, paintMat, x, y, z, facing = -1, s = 1, color = '#d0202a') {
  const dz = facing * 0.01 * s;
  for (const side of [-1, 1]) {
    const loop = new THREE.TorusGeometry(0.03 * s, 0.009 * s, 4, 10);
    loop.scale(1.25, 0.7, 0.5);
    loop.rotateZ(side * 0.35);
    loop.translate(x + side * 0.036 * s, y + 0.008 * s, z + dz);
    B.add(paintMat, speckle(loop, color, '#ff6b6b', 3));
    const tail = new THREE.BoxGeometry(0.022 * s, 0.085 * s, 0.004 * s);
    tail.translate(0, -0.04 * s, 0);
    tail.rotateZ(side * 0.32);
    tail.translate(x + side * 0.008 * s, y - 0.006 * s, z + dz * 0.6);
    B.add(paintMat, speckle(tail, color, '#8a0f18', 4));
  }
  const knot = new THREE.BoxGeometry(0.026 * s, 0.024 * s, 0.018 * s);
  knot.translate(x, y, z + dz * 1.4);
  B.add(paintMat, speckle(knot, '#a8141e', color, 5));
}

/**
 * A door wreath centred on (x, y, z) and facing -z: a lumpy ring of pine with sprigs all
 * round, holly berries, a few baubles and a bow seated on its bottom.
 */
function wreath(B, paintMat, x, y, z, r) {
  const R = 0.15;
  const T = 0.045;
  const ring = new THREE.TorusGeometry(R, T, 6, 22);
  ring.scale(1, 1, 0.75);
  ring.translate(x, y, z);
  B.add(paintMat, speckle(rough(ring, 0.012), '#1d5e33', '#3f8f4a'));
  const onTube = (a, phi, lift) => {
    // a point `lift` out from the tube's surface at angle `a` round the ring and `phi` round
    // the tube (0 outward, π/2 toward the front, π inward)
    const n = new THREE.Vector3(Math.cos(a) * Math.cos(phi), Math.sin(a) * Math.cos(phi), -Math.sin(phi) * 0.75);
    return { pos: new THREE.Vector3(x + Math.cos(a) * R, y + Math.sin(a) * R, z).addScaledVector(n.clone().normalize(), T * 0.8 + lift), n: n.normalize() };
  };
  for (let i = 0; i < 90; i++) {
    const { pos, n } = onTube((i / 90) * Math.PI * 2 + r() * 0.1, -0.3 + r() * 3.3, -0.012);
    sprig(B, paintMat, pos, n.add(randomDir(r).multiplyScalar(0.5)).normalize(), 0.032 + r() * 0.02, i % 3 ? '#1f6b3a' : '#3a8f4e');
  }
  // holly berries in threes, round the top and sides (the bow has the bottom)
  for (const a of [0.5, 1.35, 2.25, 3.0, -0.35, 3.75]) {
    for (let k = 0; k < 3; k++) {
      const { pos } = onTube(a + (k - 1) * 0.1, 1.25 + (k % 2) * 0.35, 0.012);
      const b = new THREE.SphereGeometry(0.014, 6, 4);
      b.translate(pos.x, pos.y, pos.z);
      B.add(paintMat, speckle(b, '#c8102e', '#ff5050', k));
    }
  }
  for (const [a, c] of [[0.95, '#d4a017'], [2.65, '#c9ccd6'], [-0.85, '#d4a017'], [4.1, '#c9ccd6']]) {
    const { pos } = onTube(a, 1.4, 0.018);
    const b = new THREE.SphereGeometry(0.022, 8, 6);
    b.translate(pos.x, pos.y, pos.z);
    B.add(paintMat, speckle(b, c, '#ffffff', 2));
  }
  bow(B, paintMat, x, y - R - 0.01, z - T * 0.75 - 0.02, -1, 1.25);
}

/** A present: a box with a ribbon round it both ways and a little bow on top. */
function gift(B, paintMat, x, y, z, w, h, d, color, ribbon, yaw) {
  const parts = [
    [new THREE.BoxGeometry(w, h, d), color],
    [new THREE.BoxGeometry(w + 0.004, h + 0.004, 0.022), ribbon],
    [new THREE.BoxGeometry(0.022, h + 0.004, d + 0.004), ribbon],
  ];
  for (const [g, c] of parts) {
    g.rotateY(yaw);
    g.translate(x, y + h / 2, z);
    B.add(paintMat, speckle(g, c, c, 0));
  }
  // the bow, turned to lie on the lid
  const tmp = new Batcher();
  bow(tmp, paintMat, 0, 0, 0, -1, 0.55, ribbon);
  for (const g of tmp.lists.get(paintMat)) {
    g.rotateX(Math.PI / 2);
    g.rotateY(yaw);
    g.translate(x, y + h + 0.006, z);
    B.add(paintMat, g);
  }
}

/** A candy cane hanging from (x, y, z), its hook curling toward `dir` (±1 along x). */
function candyCane(B, paintMat, x, y, z, dir) {
  const r = 0.03;
  const pts = [new THREE.Vector3(x - dir * r, y - 0.2, z), new THREE.Vector3(x - dir * r, y - 0.05, z)];
  for (let k = 0; k <= 6; k++) {
    const a = Math.PI - (k / 6) * Math.PI * 0.95;
    pts.push(new THREE.Vector3(x + dir * r * Math.cos(a), y + r * Math.sin(a) - 0.02, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = 48;
  const radial = 6;
  const g = new THREE.TubeGeometry(curve, segs, 0.009, radial, false);
  // spiral stripes, by where each vertex is along and round the tube
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let v = 0; v < g.attributes.position.count; v++) {
    const i = Math.floor(v / (radial + 1));
    const j = v % (radial + 1);
    const red = ((i / segs) * 9 + j / radial) % 1 < 0.45;
    col.set(red ? [0.8, 0.05, 0.1] : [0.95, 0.95, 0.93], v * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  B.add(paintMat, g);
}

/** A glass bauble on its cap, hanging at (x, y, z) by the top of its cap. */
function bauble(B, mat, x, y, z, rad, color) {
  const ball = new THREE.SphereGeometry(rad, 10, 8);
  ball.translate(x, y - 0.025 - rad, z);
  B.add(mat, speckle(ball, color, '#ffffff', 9));
  const cap = new THREE.CylinderGeometry(rad * 0.22, rad * 0.22, 0.028, 6);
  cap.translate(x, y - 0.014, z);
  B.add(mat, speckle(cap, '#d4a017', '#fff1a8'));
}

/** A paper snowflake (six branched arms) centred on (x, y, z), turned `yaw` about the vertical. */
function snowflake(B, paintMat, x, y, z, rad, yaw) {
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const arm = (len, w, at, ang) => {
      const g = new THREE.BoxGeometry(w, len, 0.006);
      g.translate(0, len / 2, 0);
      g.rotateZ(ang);
      g.translate(-Math.sin(a) * at, Math.cos(a) * at, 0);
      g.applyMatrix4(m);
      B.add(paintMat, speckle(g, '#eef4ff', '#bcd4ff', k));
    };
    arm(rad, 0.016, 0, a);
    for (const side of [-1, 1]) arm(rad * 0.38, 0.012, rad * 0.55, a + side * 0.8);
  }
}

function hashSeason(s) {
  return [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
}

/**
 * Falling snow outdoors, wherever you are out there: a few hundred points in a box that
 * wraps round the camera (each flake's x and z are kept modulo the box, so walking moves
 * the box, not the flakes), and hidden over the building (`z0`, the shop front's line),
 * so none falls indoors.
 */
function snow(group, z0) {
  const N = 600;
  const R = 12; // the box's half-width round the camera, metres
  const H = 7;
  const home = new Float32Array(N * 3); // each flake's own position, before wrapping
  const pos = new Float32Array(N * 3); // where it's drawn
  const r = rng(1225);
  for (let i = 0; i < N; i++) home.set([(r() - 0.5) * 2 * R, r() * H, z0 + (r() - 0.5) * 2 * R], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.05, transparent: true, opacity: 0.85, depthWrite: false }));
  pts.frustumCulled = false;
  group.add(pts);
  const wrap = (v, c) => c + ((((v - c + R) % (2 * R)) + 2 * R) % (2 * R)) - R;
  const cam = { x: 0, z: z0 + 6 };
  return {
    update(dt, t, camera) {
      if (camera) {
        cam.x = camera.position.x;
        cam.z = camera.position.z;
      }
      // indoors and well back from the window, none of it's in view
      pts.visible = cam.z > z0 - R;
      if (!pts.visible) return;
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        let y = home[k + 1] - dt * (0.5 + (i % 7) * 0.06);
        if (y < 0) y += H;
        home[k + 1] = y;
        home[k] += Math.sin(t * 0.7 + i) * dt * 0.08;
        const x = wrap(home[k], cam.x);
        const z = wrap(home[k + 2], cam.z);
        pos[k] = x;
        pos[k + 1] = z > z0 + 0.6 ? y : -50; // (over the building: out of sight below the ground)
        pos[k + 2] = z;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

function jackCanvas() {
  const c = makeCanvas(128, 96);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffd34d';
  ctx.shadowColor = '#ffae00';
  ctx.shadowBlur = 8;
  const tri = (pts) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
  };
  tri([[26, 40], [50, 40], [38, 18]]);
  tri([[78, 40], [102, 40], [90, 18]]);
  ctx.beginPath();
  ctx.moveTo(20, 56);
  for (let i = 0; i <= 8; i++) ctx.lineTo(20 + i * 11, i % 2 ? 66 : 56);
  ctx.lineTo(108, 70);
  ctx.quadraticCurveTo(64, 96, 20, 70);
  ctx.closePath();
  ctx.fill();
  return c;
}

function webCanvas() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.strokeStyle = 'rgba(235,235,245,.55)';
  ctx.lineWidth = 1.5;
  for (let k = 0; k <= 6; k++) {
    const a = (k / 6) * (Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 256, Math.sin(a) * 256);
    ctx.stroke();
  }
  for (let ring = 1; ring <= 6; ring++) {
    const rr = ring * 38;
    ctx.beginPath();
    for (let k = 0; k <= 6; k++) {
      const a = (k / 6) * (Math.PI / 2);
      const x = Math.cos(a) * rr * 0.9;
      const y = Math.sin(a) * rr * 0.9;
      if (k) ctx.quadraticCurveTo(Math.cos(a - Math.PI / 24) * rr * 0.86, Math.sin(a - Math.PI / 24) * rr * 0.86, x, y);
      else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  return c;
}

function heartCanvas() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  ctx.fillStyle = BRAND.magenta;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(64, 112);
  ctx.bezierCurveTo(8, 72, 6, 30, 36, 22);
  ctx.bezierCurveTo(52, 18, 62, 30, 64, 40);
  ctx.bezierCurveTo(66, 30, 76, 18, 92, 22);
  ctx.bezierCurveTo(122, 30, 120, 72, 64, 112);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  return c;
}
