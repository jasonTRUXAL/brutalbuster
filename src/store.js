// Builds the static store: room shell, shelving, signage, checkout, entrance and lights.
// The rooms off the sales floor (hallway, lounge, Streams, Extras) come from rooms.js, and
// everything out of the front door (the building's outside, the parking lot, the street,
// traffic) from outside.js, with your car (car.js) parked there.
import * as THREE from 'three';
import { DIM, BRAND } from './config.js';
import {
  carpetTexture, vctTexture, ceilingTexture, pegboardTexture, wallTexture,
  aisleSignTexture, neonTexture, panelTexture, toTexture, neonSignTexture, skyColor,
} from './textures.js';
import { coverCanvas, coverData } from './covers.js';
import { FONT } from './fonts.js';
import { makeCanvas, rng, shuffle } from './util.js';
import { CrtScreen } from './crt.js';
import { buildPrizeCorner } from './prizes.js';
import { Batcher, tiledPlane, signPlane, batchWall, troffers, CEILING_TILE, flatGeometry, buildGondolaShell, buildFace, addPoster } from './fixtures.js';
import { buildAnnex } from './rooms.js';
import { buildSeason } from './seasons.js';
import { buildOutside } from './outside.js';
import { buildCar, carCollider } from './car.js';
import { COUNTER_SIGN, signLines, standeePick, storeSettings } from './store-settings.js';

// ------------------------------------------------------------- store

/**
 * `season` ('halloween' | 'winter' | 'valentine' | null) puts up decorations; `phase`
 * ('dawn' | 'day' | 'dusk' | 'night') is the sky outside, changed later with setPhase().
 * `boards`: hand-made Moose Droppings boards (custom.json); `tryBoard`: one admin mode is
 * trying out today.
 */
export function buildStore(scene, plan, catalog, { cctv = false, season = null, phase = 'night', boards = [], tryBoard = null, droppingsPool = null, feature = null, settings = storeSettings() } = {}) {
  const { W, D, faces, gondolas, counter } = plan;
  const root = new THREE.Group();
  root.name = 'store';
  scene.add(root);
  const B = new Batcher();
  const animated = [];
  const extraColliders = [];
  // Posters, the standee and the lounge screen show box art too; they're painted before
  // thumbnails finish loading, so remember them and repaint when a tape's thumbnail arrives.
  const art = new Map(); // video id -> [{ material, width }]
  const trackArt = (videoId, material, width) => {
    if (!art.has(videoId)) art.set(videoId, []);
    art.get(videoId).push({ material, width });
  };

  // ---- materials
  const mat = {
    shelf: new THREE.MeshStandardMaterial({ color: 0x1c2458, roughness: 0.55, metalness: 0.25 }),
    lip: new THREE.MeshStandardMaterial({ color: BRAND.yellow, roughness: 0.45, metalness: 0.1 }),
    peg: new THREE.MeshStandardMaterial({ map: pegboardTexture(), roughness: 0.8 }),
    plinth: new THREE.MeshStandardMaterial({ color: 0x0b0e22, roughness: 0.7 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xc4c8d4, roughness: 0.3, metalness: 0.85 }),
    wall: new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.9 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x15132e, roughness: 0.6 }),
    counter: new THREE.MeshStandardMaterial({ color: 0x1a2258, roughness: 0.5, metalness: 0.1 }),
    counterTop: new THREE.MeshStandardMaterial({ color: 0xd9d3c3, roughness: 0.35 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1b1b22, roughness: 0.5, metalness: 0.2 }),
    gate: new THREE.MeshStandardMaterial({ color: 0xa9adb8, roughness: 0.35, metalness: 0.6 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x2b2b33, roughness: 0.4, metalness: 0.7 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x8fb6e0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), // (seen from the lot too; one pass: it's flat)
  };
  mat.peg.map.wrapS = mat.peg.map.wrapT = THREE.RepeatWrapping;
  mat.wall.map.wrapS = THREE.RepeatWrapping;

  // ---- floor and ceiling. The textures are shared with the rooms off the sales floor,
  // so the geometry carries world-metre UVs instead of each texture repeating its own way.
  const tex = { carpet: carpetTexture(), vct: vctTexture(), ceiling: ceilingTexture() };
  for (const t of Object.values(tex)) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  mat.carpet = new THREE.MeshStandardMaterial({ map: tex.carpet, roughness: 0.95 });
  mat.vct = new THREE.MeshStandardMaterial({ map: tex.vct, roughness: 0.4, metalness: 0.05 });
  mat.ceiling = new THREE.MeshStandardMaterial({ map: tex.ceiling, roughness: 0.95 });
  const vctDepth = 3.4;
  B.add(mat.carpet, flatGeometry(-W / 2, W / 2, -D / 2, D / 2 - vctDepth, 0, 0.5)); // one carpet tile = 2m
  B.add(mat.vct, flatGeometry(-W / 2, W / 2, D / 2 - vctDepth, D / 2, 0, 1 / 0.6));
  B.box(mat.chrome, 0, 0.003, D / 2 - vctDepth, W, 0.006, 0.04); // transition strip
  // and where the tiles meet the hallway's carpet
  const hz0 = Math.max(plan.hall.z0, D / 2 - vctDepth);
  if (plan.hall.z1 > hz0) B.box(mat.chrome, -W / 2, 0.003, (hz0 + plan.hall.z1) / 2, 0.04, 0.006, plan.hall.z1 - hz0);

  // ---- ceiling with light troffers
  B.add(mat.ceiling, flatGeometry(-W / 2, W / 2, -D / 2, D / 2, DIM.CEILING, 1 / CEILING_TILE, { down: true }));

  const aisleXs = plan.aisleSigns.map((a) => a.x);
  const lightZs = [];
  for (let z = D / 2 - 1.6; z > -D / 2 + 0.8; z -= 2.4) lightZs.push(z);
  root.add(...troffers(mat.chrome, aisleXs.flatMap((x) => lightZs.map((z) => [x, DIM.CEILING, z]))));

  // ---- walls, with the openings to the hallway and the Extras room
  for (const w of plan.walls) if (w.room === 'main') batchWall(B, mat.wall, w, plan.walls);

  const doors = buildFrontWall(root, B, mat, plan, tex); // (its doors open as you come up to them, once unlocked)
  animated.push(doors);
  const outside = buildOutside(root, plan, catalog.store, feature, { catalog, trackArt });
  animated.push(outside); // (the traffic)
  extraColliders.push(...outside.colliders);
  // your car, in its stall out front
  const car = buildCar();
  const yc = outside.yourCar;
  car.position.set(yc.x, -0.15, yc.z);
  car.rotation.y = yc.yaw;
  car.name = 'your-car';
  outside.group.add(car);
  car.updateMatrixWorld(true);
  extraColliders.push(carCollider(yc.x, yc.z, yc.yaw));

  // ---- shelving
  for (const g of gondolas) buildGondolaShell(B, mat, g);
  for (const face of faces) buildFace(root, B, mat, face);

  // ---- hanging aisle markers
  for (const a of plan.aisleSigns) {
    const tex = aisleSignTexture(a.number, a.labels);
    const y = 2.72;
    root.add(signPlane(tex, 1.5, 0.586, a.x, y, a.z + 0.013, 0));
    root.add(signPlane(tex, 1.5, 0.586, a.x, y, a.z - 0.013, Math.PI));
    B.box(mat.trim, a.x, y, a.z, 1.54, 0.62, 0.02);
    for (const dx of [-0.6, 0.6]) B.box(mat.chrome, a.x + dx, (y + 0.31 + DIM.CEILING) / 2, a.z, 0.012, DIM.CEILING - y - 0.31, 0.012);
  }

  // ---- neon: New Releases over the back wall (centred on its shelving, which stops at the Extras door)
  const nr = neonTexture('NEW RELEASES', BRAND.yellow, { font: FONT.bungee, size: 150 });
  const nrH = 0.62;
  const nrX = plan.dims.backStartX + plan.dims.backLen / 2;
  root.add(signPlane(nr, nrH * nr.userData.aspect, nrH, nrX, 2.86, -D / 2 + 0.03, 0, { additive: true }));

  // ---- checkout counter, entrance, decor
  const register = buildCounter(root, B, mat, plan, catalog, animated, settings);
  const dropBox = buildEntrance(root, B, mat, plan, catalog, extraColliders, trackArt, animated, settings);
  const decorations = buildSeason({ root, plan, season, colliders: extraColliders, dropBox, doors, cctv, banner: season ? settings.seasons[season] : null });
  if (decorations) animated.push(decorations);
  const setPhase = (p) => {
    outside.setPhase(p);
    scene.background = new THREE.Color(skyColor(p)); // (above the roofs, looking back from the lot)
  };
  setPhase(phase);
  const prizes = buildPrizeCorner({ root, B, mat, plan, colliders: extraColliders, animated, boards, tryBoard, droppingsPool });
  buildPosters(root, plan, catalog, trackArt);
  // (the annex's furniture footprints are in plan.colliders already: see planAnnex)
  const annex = buildAnnex({ scene, root, mat, plan, catalog, trackArt, animated });

  B.build(root);

  // ---- lighting
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x232046, 1.25));
  const lightPositions = [];
  // a modest grid of fill lights (every point light costs per-pixel work everywhere)
  const cols = Math.min(4, Math.max(2, Math.round(W / 6)));
  const rows = Math.min(Math.floor(8 / cols), Math.max(2, Math.round(D / 6)));
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    lightPositions.push([-W / 2 + (W * (i + 0.5)) / cols, DIM.CEILING - 0.3, -D / 2 + (D * (j + 0.5)) / rows]);
  }
  for (const [x, y, z] of lightPositions) {
    const l = new THREE.PointLight(0xfff4e2, 5.5, 0, 1.6);
    l.position.set(x, y, z);
    scene.add(l);
  }
  // warm wash from the neon / counter area
  const warm = new THREE.PointLight(0xff4fa3, 2.2, 7, 1.8);
  warm.position.set(W / 2 - 0.8, 2.6, (counter.zMin + counter.zMax) / 2);
  scene.add(warm);

  return {
    root,
    colliders: [...plan.colliders, ...extraColliders],
    prizes,
    annex,
    register, // { x, z, front, show(lines, alarm) }: the checkout's register and its screen
    car, // your car (car.js), parked out front
    driveIn: outside.driveIn, // { screen, car, carAt, feature }: the drive-in (drivein.js)
    outside: outside.group,
    lot: outside.lot, // (exploratory: the stalls and parked cars, for other customers' cars)
    traffic: outside.traffic, // the cars on the street: { x, v, lane } each
    dropBox, // { x, z }: the returns box by the door (its slot faces into the store)
    doors, // the front doors: { locked, rattle() } (main.js locks them till you've found the keys)
    season,
    get phase() {
      return outside.phase;
    },
    /** The sky outside the window: 'dawn' | 'day' | 'dusk' | 'night'. */
    setPhase,
    update(dt, t, camera) {
      for (const a of animated) a.update(dt, t, camera);
    },
    /**
     * The Store tab's pictures for the floor ({ carpet, tile, mat }: files), each swapped in
     * as it loads (`load(file)` gives an image, or null); what's painted in code otherwise.
     */
    applyFloors(floor, load) {
      for (const [k, t] of [['carpet', tex.carpet], ['tile', tex.vct], ['mat', tex.mat]]) {
        if (!floor?.[k] || !t) continue;
        load(floor[k]).then((img) => {
          if (!img) return;
          // (painted over the canvas it had, at its size: the graphics card keeps a texture's
          // size, and a picture of another size only replaced its corner)
          const c = t.image;
          const s = Math.max(c.width / img.width, c.height / img.height);
          const ctx = c.getContext('2d');
          ctx.clearRect(0, 0, c.width, c.height);
          ctx.drawImage(img, (img.width - c.width / s) / 2, (img.height - c.height / s) / 2, c.width / s, c.height / s, 0, 0, c.width, c.height);
          t.needsUpdate = true;
        });
      }
    },
    /** Repaint posters / standee for a tape whose thumbnail just loaded. */
    refreshArt(video) {
      for (const { material, width } of art.get(video.id) || []) {
        const old = material.map;
        material.map = toTexture(coverCanvas(coverData(video, catalog.aisleById.get(video.aisle), catalog.store), width));
        old?.dispose();
      }
    },
  };
}

// ------------------------------------------------------------- front wall

function buildFrontWall(root, B, mat, plan, tex) {
  const { W, D, door } = plan;
  const z = D / 2;
  const sill = 0.5;
  const head = 2.62;
  const H = DIM.CEILING;
  const dx0 = door.x - door.width / 2;
  const dx1 = door.x + door.width / 2;

  // solid parts (interior face = wall material)
  B.box(mat.trim, (-W / 2 + dx0) / 2, sill / 2, z + 0.08, dx0 + W / 2, sill, 0.16);
  B.box(mat.trim, (dx1 + W / 2) / 2, sill / 2, z + 0.08, W / 2 - dx1, sill, 0.16);
  B.box(mat.trim, 0, (head + H) / 2, z + 0.08, W, H - head, 0.16);
  B.box(mat.frame, 0, head - 0.03, z + 0.02, W, 0.06, 0.08);

  // window glass + mullions
  const glass = (x0, x1, y0, y1) => {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), mat.glass);
    g.position.set((x0 + x1) / 2, (y0 + y1) / 2, z + 0.04);
    g.rotation.y = Math.PI;
    g.renderOrder = 2;
    root.add(g);
  };
  const mullion = (x, y0, y1) => B.box(mat.frame, x, (y0 + y1) / 2, z + 0.04, 0.07, y1 - y0, 0.09);
  const pane = (x0, x1) => {
    const n = Math.max(1, Math.round((x1 - x0) / 1.8));
    for (let i = 0; i < n; i++) glass(x0 + ((x1 - x0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n, sill, head - 0.06);
    for (let i = 0; i <= n; i++) mullion(x0 + ((x1 - x0) * i) / n, sill, head);
  };
  pane(-W / 2, dx0);
  pane(dx1, W / 2);
  // the sill rail under the windows (not across the doorway)
  B.box(mat.frame, (-W / 2 + dx0) / 2, sill, z + 0.04, dx0 + W / 2, 0.05, 0.1);
  B.box(mat.frame, (dx1 + W / 2) / 2, sill, z + 0.04, W / 2 - dx1, 0.05, 0.1);

  // door: frame and transom, and two glass leaves with push bars, hung on the frame's
  // sides; they swing out as you come up to them (from either side) and close behind you,
  // unless they're locked
  const dh = door.height;
  glass(dx0, dx1, dh, head - 0.06);
  B.box(mat.frame, door.x, dh, z + 0.04, door.width, 0.07, 0.1);
  for (const x of [dx0, dx1]) B.box(mat.frame, x, dh / 2, z + 0.04, 0.07, dh, 0.1);
  const leaves = [-1, 1].map((s) => {
    const leaf = new THREE.Group();
    const w = door.width / 2 - 0.035;
    leaf.position.set(s < 0 ? dx0 + 0.035 : dx1 - 0.035, 0, z + 0.04);
    const along = -s; // (from the hinge toward the middle)
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.06, dh - 0.12), mat.glass);
    pane.position.set((along * w) / 2, dh / 2, 0);
    pane.renderOrder = 2;
    leaf.add(pane);
    const LB = new Batcher(); // (a leaf is three draw calls: glass, frame, bars)
    for (const x of [0.025, w - 0.025]) LB.box(mat.frame, along * x, dh / 2, 0, 0.05, dh - 0.04, 0.06); // stiles
    for (const y of [0.05, dh - 0.06]) LB.box(mat.frame, (along * w) / 2, y, 0, w, y < 1 ? 0.1 : 0.05, 0.06); // rails
    for (const zz of [-0.07, 0.07]) LB.box(mat.chrome, (along * w) / 2, 1.05, zz, w - 0.25, 0.04, 0.04); // push bars, both sides
    LB.build(leaf);
    root.add(leaf);
    return { leaf, s, w };
  });
  let open = 0;
  let shake = 0; // (a locked door rattling in its frame when you try it)
  const doors = {
    locked: false,
    // each leaf's group (decorations hung on it swing with it), the side it's hinged on
    // (-1 left, 1 right) and its width; its local x runs from the hinge (x = 0) toward the
    // middle as -side, its z is the glass (negative is inside the shop)
    leaves: leaves.map(({ leaf, s, w }) => ({ group: leaf, side: s, width: w, height: dh })),
    rattle() {
      shake = 0.35;
    },
    update(dt, t, camera) {
      const p = camera?.position;
      const near = !this.locked && p && Math.abs(p.x - door.x) < door.width / 2 + 0.6 && Math.abs(p.z - z) < 1.8;
      open += ((near ? 1 : 0) - open) * Math.min(1, dt * (near ? 6 : 2.5));
      const k = open * open * (3 - 2 * open);
      shake = Math.max(0, shake - dt);
      const jiggle = shake > 0 ? Math.sin(shake * 90) * 0.012 * (shake / 0.35) : 0;
      for (const { leaf, s } of leaves) leaf.rotation.y = s * (jiggle - 1.35 * k);
    },
  };
  // doormat
  const matTex = (tex.mat = toTexture(doormatCanvas()));
  const mt = new THREE.Mesh(tiledPlane(door.width - 0.1, 1.2), new THREE.MeshStandardMaterial({ map: matTex, roughness: 1 }));
  mt.material.userData.decal = true;
  mt.rotation.x = -Math.PI / 2;
  mt.position.set(door.x, 0.004, z - 0.7);
  root.add(mt);
  return doors;
}

function doormatCanvas() {
  const c = makeCanvas(512, 320);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#121a3d';
  ctx.fillRect(0, 0, 512, 320);
  ctx.strokeStyle = BRAND.yellow;
  ctx.lineWidth = 12;
  ctx.strokeRect(14, 14, 484, 292);
  ctx.fillStyle = BRAND.yellow;
  ctx.font = `120px ${FONT.bebas}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('WELCOME', 256, 165);
  return c;
}

// ------------------------------------------------------------- checkout counter

function buildCounter(root, B, mat, plan, catalog, animated, settings) {
  const { W, counter } = plan;
  const { store } = catalog;
  const len = counter.zMax - counter.zMin;
  const cz = (counter.zMin + counter.zMax) / 2;
  const front = counter.x - counter.depth / 2;

  B.box(mat.counter, counter.x, 0.5, cz, counter.depth, 1.0, len);
  B.box(mat.lip, front - 0.001, 0.12, cz, 0.01, 0.06, len);
  // the top, and the return leg to the wall at the back end. Nothing overlaps (two faces in one
  // plane fought in PS1 Mode, where vertices snap), and the top is cut where the return's meets
  // it, so the pieces share their corners exactly and no crack opens along the seams.
  const back = counter.x + counter.depth / 2;
  const topX0 = front - 0.08;
  const topX1 = back + 0.02;
  const z0 = counter.zMin - 0.03;
  const zCut = counter.zMin + 0.63;
  const z1 = counter.zMax + 0.03;
  const top = (x0, x1, za, zb) => B.box(mat.counterTop, (x0 + x1) / 2, 1.02, (za + zb) / 2, x1 - x0, 0.04, zb - za);
  top(topX0, topX1, z0, zCut);
  top(topX0, topX1, zCut, z1);
  top(topX1, W / 2, z0, zCut);
  B.box(mat.counter, (back + W / 2) / 2, 0.5, counter.zMin + 0.3, W / 2 - back, 1.0, 0.6);

  // front panel signage
  // (kept clear of the candy rack at the far end)
  const panel = panelTexture(signLines(settings.counter, COUNTER_SIGN), { w: 1024, h: 256, bg: BRAND.navy }); // (admin mode's Store tab can change it)
  const panelW = Math.min(2.4, len - 1.3);
  const panelZ = Math.min(cz, (counter.zMin + 0.15 + counter.zMax - 1.15) / 2);
  root.add(signPlane(panel, panelW, panelW / 4, front - 0.006, 0.58, panelZ, -Math.PI / 2));

  // register
  const rz = (counter.zMin + counter.zMax) / 2 - 0.2; // (towards the counter's middle, not jammed at its end)
  B.box(mat.dark, counter.x, 1.11, rz, 0.4, 0.16, 0.44); // (sunk a cm into the top, not resting on its plane)
  B.box(mat.dark, counter.x + 0.08, 1.33, rz, 0.06, 0.26, 0.36);
  // its screen: a point-of-sale readout (main.js says what's on it). A line is a string or
  // [left, right]; the first is the title bar (inverted), '-' a rule.
  const SW = 384;
  const SH = 288;
  const scr = makeCanvas(SW, SH);
  const sctx = scr.getContext('2d');
  const scrTex = toTexture(scr);
  // (`alarm`: red, for an overdue rental)
  const showOnRegister = (lines, alarm = false) => {
    const bg = alarm ? '#1f0303' : '#031a07';
    const fg = alarm ? '#ff4a3a' : '#39ff6a';
    sctx.fillStyle = bg;
    sctx.fillRect(0, 0, SW, SH);
    sctx.font = `27px ${FONT.vt}`;
    sctx.textBaseline = 'middle';
    const row = 33;
    lines.slice(0, 8).forEach((l, i) => {
      const y = 22 + i * row + (i ? 6 : 0);
      if (i === 0) {
        sctx.fillStyle = fg;
        sctx.fillRect(6, y - 15, SW - 12, 30);
      }
      sctx.fillStyle = i === 0 ? bg : fg;
      if (l === '-') {
        sctx.globalAlpha = 0.5;
        sctx.fillRect(12, y, SW - 24, 2);
        sctx.globalAlpha = 1;
        return;
      }
      const [left, right] = Array.isArray(l) ? l : [l, ''];
      const max = SW - 28 - (right ? sctx.measureText(` ${right}`).width : 0);
      let text = String(left);
      while (text.length > 1 && sctx.measureText(text).width > max) text = text.slice(0, -1);
      if (text !== String(left)) text = `${text.slice(0, -1)}…`;
      sctx.textAlign = 'left';
      sctx.fillText(text, 14, y);
      if (right) {
        sctx.textAlign = 'right';
        sctx.fillText(String(right), SW - 14, y);
      }
    });
    scrTex.needsUpdate = true;
  };
  showOnRegister([['BRUTALBUSTER POS', ''], ['MEMBER', '—'], '-', '> BRING A TAPE UP_']);
  const screen = signPlane(scrTex, 0.3, 0.22, counter.x + 0.045, 1.35, rz, -Math.PI / 2);
  root.add(screen);

  // candy rack at the counter front
  const candy = makeCanvas(256, 256);
  const cctx = candy.getContext('2d');
  const r = rng(5);
  cctx.fillStyle = '#222';
  cctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 6; i++) {
    cctx.fillStyle = ['#ff3b3b', '#ffc61a', '#3d7bff', '#3ddc84', '#ff4fa3', '#ff7a00'][Math.floor(r() * 6)];
    cctx.fillRect(6 + i * 41, 8 + row * 62, 36, 50);
    cctx.fillStyle = 'rgba(255,255,255,.7)';
    cctx.fillRect(10 + i * 41, 18 + row * 62, 28, 6);
  }
  const candyZ = counter.zMax - 0.7;
  B.box(mat.chrome, front - 0.2, 0.45, candyZ, 0.36, 0.9, 0.7);
  root.add(signPlane(toTexture(candy), 0.68, 0.84, front - 0.381, 0.47, candyZ, -Math.PI / 2));

  // overhead CRT, facing the sales floor
  const crt = new CrtScreen(catalog);
  animated.push(crt);
  const tvX = front + 0.1;
  const tvZ = cz;
  B.box(mat.dark, tvX + 0.2, 2.5, tvZ, 0.5, 0.48, 0.62);
  B.box(mat.chrome, tvX + 0.2, (2.74 + DIM.CEILING) / 2, tvZ, 0.04, DIM.CEILING - 2.74, 0.04);
  const tv = signPlane(crt.texture, 0.5, 0.375, tvX - 0.052, 2.5, tvZ, -Math.PI / 2);
  crt.position = new THREE.Vector3(tvX - 0.052, 2.5, tvZ);
  tv.material.userData.thumbnail = true; // it plays thumbnails: sharp in PS1 Mode
  root.add(tv);

  // neon store logo on the wall behind the counter
  const logo = neonTexture(store.name, BRAND.cyan, { font: FONT.monoton, size: 170, subtitle: store.subtitle, subColor: BRAND.magenta });
  const lh = 1.05;
  const lw = Math.min(len + 1.4, lh * logo.userData.aspect);
  root.add(signPlane(logo, lw, lw / logo.userData.aspect, W / 2 - 0.03, 2.55, cz, -Math.PI / 2, { additive: true }));
  return { x: counter.x, z: rz, front, show: showOnRegister };
}

// ------------------------------------------------------------- entrance decor

function buildEntrance(root, B, mat, plan, catalog, colliders, trackArt, animated, settings) {
  const { W, D, door } = plan;
  const z = D / 2;

  // security gates
  for (const dx of [-door.width / 2 - 0.15, door.width / 2 + 0.15]) {
    const x = door.x + dx;
    B.box(mat.gate, x, 0.78, z - 0.75, 0.07, 1.56, 0.5);
    B.box(mat.plinth, x, 0.02, z - 0.75, 0.14, 0.04, 0.56);
    colliders.push({ minX: x - 0.08, maxX: x + 0.08, minZ: z - 1.02, maxZ: z - 0.48 });
  }
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.075, 1.3, 0.02), new THREE.MeshBasicMaterial({ color: 0x29e7ff, toneMapped: false }));
  for (const dx of [-door.width / 2 - 0.15, door.width / 2 + 0.15]) {
    const l = led.clone();
    l.position.set(door.x + dx, 0.85, z - 0.75);
    root.add(l);
  }

  // return drop box
  const rx = door.x - door.width / 2 - 1.0;
  B.box(mat.counter, rx, 0.55, z - 0.45, 0.6, 1.1, 0.5);
  B.box(mat.dark, rx, 0.95, z - 0.705, 0.42, 0.06, 0.01);
  root.add(signPlane(panelTexture(['RETURNS'], { w: 512, h: 192 }), 0.52, 0.2, rx, 0.7, z - 0.701, Math.PI));
  colliders.push({ minX: rx - 0.32, maxX: rx + 0.32, minZ: z - 0.72, maxZ: z });
  const dropBox = { x: rx, z: z - 0.705 };

  // A neon OPEN 24 HOURS sign hanging in the window. It faces the street, so from inside
  // it reads back to front. It hums (a slight waver in its brightness), and every few
  // seconds the 24 HOURS tube sputters, the way an old one does.
  const lines = ['OPEN', '24 HOURS'];
  const lit = neonSignTexture(lines, { mirror: true });
  const sputter = neonSignTexture(lines, { mirror: true, lit: { bottom: false } });
  const oh = 0.46;
  const ow = oh * 2.4;
  const ox = Math.min(door.x + door.width / 2 + 1.3, W / 2 - 1);
  const oy = 1.95;
  // (double-sided: its back face is the texture un-mirrored, so it reads right from the lot)
  const openSign = signPlane(lit, ow, oh, ox, oy, z - 0.02, Math.PI, { additive: true, doubleSided: true });
  root.add(openSign);
  buildNeonMount(B, mat, ox, oy, z);
  const OFF = [[6.0, 6.07], [6.16, 6.21], [6.3, 6.36], [6.5, 6.53]]; // (seconds into each 9 s)
  animated.push({
    update(dt, t) {
      const s = t % 9;
      const map = OFF.some(([a, b]) => s >= a && s < b) ? sputter : lit;
      if (openSign.material.map !== map) openSign.material.map = map;
      openSign.material.color.setScalar(0.93 + 0.05 * Math.sin(t * 7.3) + 0.02 * Math.sin(t * 31));
    },
  });

  // cardboard standee promoting the newest upload (or, set in admin mode's Store tab, the
  // most popular or a staff pick)
  const promo = standeePick(catalog.videos, settings);
  const pick = promo?.video;
  if (pick) {
    const d = coverData(pick, catalog.aisleById.get(pick.aisle), catalog.store);
    const tex = toTexture(coverCanvas(d, 384));
    const sx = -W / 2 + DIM.WALL_UNIT + 1.0;
    const szz = plan.zFront + 1.3;
    const stand = new THREE.Group();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.49), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }));
    trackArt(pick.id, face.material, 384);
    face.material.userData.thumbnail = 'masked'; // its video picture sharp in PS1 Mode
    face.position.y = 0.2 + 0.745;
    stand.add(face);
    const backing = new THREE.Mesh(new THREE.BoxGeometry(0.87, 1.51, 0.01), new THREE.MeshStandardMaterial({ color: 0x8a7a5e, roughness: 1 }));
    backing.position.set(0, 0.945, -0.007);
    stand.add(backing);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.2, 0.3), mat.counter);
    base.position.set(0, 0.1, 0);
    stand.add(base);
    const flag = signPlane(panelTexture([promo.flag], { w: 512, h: 128, bg: BRAND.magenta, border: '#fff' }), 0.85, 0.2, 0, 0.1, 0.153, 0);
    stand.add(flag);
    stand.position.set(sx, 0, szz);
    stand.rotation.y = 0.55;
    stand.userData.videoId = pick.id;
    root.add(stand);
    colliders.push({ minX: sx - 0.45, maxX: sx + 0.45, minZ: szz - 0.35, maxZ: szz + 0.35 });
    stand.updateMatrixWorld();
  }
  return dropBox;
}

/**
 * What holds the window's neon up, so it isn't floating: the black steel frame the tubes
 * are clipped to (round the whole sign, with a rail between the lines), two chains from hooks
 * in the window head, the transformer on the frame and its cord, slack down to the sill
 * and into an outlet under the window. All batched into the store's own materials.
 */
function buildNeonMount(B, mat, ox, oy, z) {
  const fz = z + 0.01; // between the tubes (z - 0.02) and the glass (z + 0.04)
  const bar = 0.014;
  // The border tube (see neonSignTexture()) runs ±0.504 m across and ±0.182 m up and down
  // the sign's middle; the frame goes round it a few cm out, so the whole sign is inside.
  const bx = 0.504;
  const by = 0.182;
  const sx = 0.535;
  const top = oy + 0.215;
  const bottom = oy - 0.215;
  const mid = oy - 0.068; // between the lines of lettering
  for (const y of [top, mid, bottom]) B.box(mat.dark, ox, y, fz, sx * 2 + bar, bar, bar);
  for (const s of [-1, 1]) B.box(mat.dark, ox + s * sx, (top + bottom - 0.1 * (s > 0)) / 2, fz, bar, top - bottom + 0.1 * (s > 0), bar);
  // clips from the frame in to the border tube, and posts out from the middle rail to the letters
  const tz = z - 0.005;
  for (const dx of [-0.3, 0.3]) {
    for (const s of [-1, 1]) B.box(mat.chrome, ox + dx, oy + s * (by + 0.215) / 2, tz, 0.008, 0.215 - by + 0.01, 0.006);
  }
  for (const s of [-1, 1]) B.box(mat.chrome, ox + s * (bx + sx) / 2, oy, tz, sx - bx + 0.01, 0.008, 0.006);
  for (const dx of [-0.12, 0.12]) B.box(mat.chrome, ox + dx, mid, fz - 0.016, 0.006, 0.006, 0.02);

  // chains, link by link (alternate links turned a quarter), up to eye hooks in the head
  const head = 2.56; // (the underside of the window head's frame)
  for (const s of [-1, 1]) {
    const x = ox + s * (sx - 0.08);
    const pitch = 0.021;
    for (let y = top + bar / 2 + pitch / 2, i = 0; y < head - 0.012; y += pitch, i++) {
      if (i % 2) B.box(mat.chrome, x, y, fz, 0.003, 0.027, 0.011);
      else B.box(mat.chrome, x, y, fz, 0.011, 0.027, 0.003);
    }
    B.box(mat.chrome, x, head - 0.006, fz, 0.02, 0.012, 0.02);
  }

  // the transformer, hung off the right-hand stile below the sign
  const tx = ox + sx;
  const ty = bottom - 0.12;
  B.box(mat.dark, tx, ty, fz, 0.07, 0.15, 0.05);
  B.box(mat.chrome, tx, ty + 0.081, fz, 0.074, 0.012, 0.054); // its end caps
  B.box(mat.chrome, tx, ty - 0.081, fz, 0.074, 0.012, 0.054);
  // its cord: slack down to the sill rail, along it, over the edge and into the outlet
  const sill = 0.525;
  const P = (dx, y, dz) => new THREE.Vector3(tx + dx, y, z + dz);
  const path = new THREE.CatmullRomCurve3([
    P(0, ty - 0.087, 0.01), P(0.01, ty - 0.35, 0.005), P(0.04, 1.0, -0.005), P(0.09, 0.66, -0.01),
    P(0.16, sill + 0.03, -0.006), P(0.3, sill + 0.007, 0.0), P(0.42, sill - 0.01, -0.02),
    P(0.44, sill - 0.08, -0.023), P(0.44, 0.34, -0.019),
  ]);
  B.add(mat.dark, new THREE.TubeGeometry(path, 48, 0.004, 5, false));
  B.box(mat.counterTop, tx + 0.44, 0.3, z - 0.01, 0.07, 0.115, 0.02); // the outlet's plate
  B.box(mat.dark, tx + 0.44, 0.33, z - 0.03, 0.026, 0.03, 0.022); // the plug
}

// ------------------------------------------------------------- posters

function buildPosters(root, plan, catalog, trackArt) {
  const { W, D, zFront, door, dims } = plan;
  const pool = shuffle(catalog.videos, rng(1234));
  if (!pool.length) return;
  let k = 0;
  const next = () => pool[k++ % pool.length];
  const ph = 0.82;
  const pw = ph * (160 / 280);
  const poster = (x, y, z, rotY, w = pw, h = ph) => addPoster(root, next(), catalog, trackArt, x, y, z, rotY, w, h);
  const y = 2.88;
  // (the left wall skips the hallway, which has its neon sign over it)
  const clearOfHall = (z) => z < dims.hall.z0 - 0.4 || z > dims.hall.z1 + 0.4;
  for (let z = -D / 2 + 1.5; z < D / 2 - 1.2; z += 2.2) if (clearOfHall(z)) poster(-W / 2 + 0.01, y, z, Math.PI / 2);
  for (let z = -D / 2 + 1.5; z < zFront - 0.3; z += 2.2) poster(W / 2 - 0.01, y, z, -Math.PI / 2);
  // window poster beside the door, facing in (the left-hand window is behind the Moose Droppings stall)
  const big = 1.2;
  poster(door.x - door.width / 2 - 1.0, 1.55, D / 2 - 0.03, Math.PI, big * (160 / 280), big);
}
