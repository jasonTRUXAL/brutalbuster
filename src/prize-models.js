// What a prize looks like (rewards.js says which prize): built once per prize and copied
// wherever it's shown (the capsule you open, the Moose Droppings slots, your car).
//   - sticker: the picture (a PNG with a see-through background) with a white die-cut
//     border traced round it; a premium one is foil, a rainbow sheen that shifts as it
//     turns (iridescence: not in PS1 Mode, which shows it plain);
//   - pin: the same silhouette with a metal border, given thickness (the outline is traced
//     from the picture's transparency and extruded), bevelled metal edges, a clutch behind:
//     silver, or gold for a premium one;
//   - figurine: a GLB model (glTF, e.g. exported from Blender), scaled to stand on a base;
//     the built-in ones are little 3D mascots.
// Every model is about 1 unit tall, facing +z, standing on (or centred at) the origin;
// whoever shows one scales it. A figurine's `turn` (degrees, set in admin mode for a model
// uploaded facing the wrong way) is applied here, inside the model, so every caller's own
// rotation still works on a model that faces +z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeCanvas } from './util.js';
import { toTexture } from './textures.js';
import { mascot } from './prizes.js';
import { customUrl, loadImage } from './custom.js';
import { turnOf } from './custom-check.js';

const ART = 512; // sticker / pin art canvas
const BORDER = 14; // die-cut border, in art pixels
const cache = new Map(); // prize (key()) -> Promise<Object3D> (the original; callers get clones)
const SILVER = '#c9ced8';
const GOLD = '#d9b24a';
/** A prize's look, as a cache key: the same id with a new file (or made premium) is a new look. */
const key = (prize) => `${prize.id}|${prize.file || ''}|${prize.premium ? 1 : 0}|${turnOf(prize.turn)}`;
const rim = (prize) => (prize.premium ? GOLD : SILVER);

/** A copy of the prize's model (a Promise; null if its file won't load). */
export async function prizeModel(prize) {
  const k = key(prize);
  if (!cache.has(k)) cache.set(k, build(prize).catch((err) => (console.warn(`[prizes] ${prize.id}: ${err.message}`), null)));
  const original = await cache.get(k);
  return original ? original.clone() : null;
}

async function build(prize) {
  if (prize.type === 'figurine') return turned(flatten(prize.filler ? fillerFigurine(prize.filler) : await loadFigurine(customUrl(prize.file))), turnOf(prize.turn));
  const art = await prizeArt(prize);
  if (!art) throw new Error("its picture won't load");
  return prize.type === 'pin' ? pinMesh(dieCut(art, rim(prize)), prize.premium) : stickerMesh(dieCut(art, '#ffffff'), prize.premium);
}

/** The prize's picture as a square canvas with a see-through background (or null). */
export async function prizeArt(prize) {
  const c = makeCanvas(ART, ART);
  const ctx = c.getContext('2d');
  if (prize.filler) {
    if (prize.filler === 'moose') drawMoose(ctx, ART / 2, ART / 2, 1.45);
    else mascot(ctx, prize.filler, ART / 2, ART / 2 + 10, 2.3);
    return c;
  }
  const img = await loadImage(customUrl(prize.file));
  if (!img) return null;
  const k = Math.min((ART - 2 * BORDER - 8) / img.width, (ART - 2 * BORDER - 8) / img.height);
  ctx.drawImage(img, (ART - img.width * k) / 2, (ART - img.height * k) / 2, img.width * k, img.height * k);
  return c;
}

/** A thumbnail for the collection: the die-cut art for stickers and pins (a data URL). */
export async function prizeThumb(prize) {
  if (prize.type === 'figurine') return null;
  const art = await prizeArt(prize);
  return art ? dieCut(art, prize.type === 'pin' ? rim(prize) : '#ffffff').toDataURL() : null;
}

// ------------------------------------------------------------------ stickers and pins

/** The art with a border of `color` traced round its silhouette, like a die-cut sticker. */
export function dieCut(art, color) {
  const c = makeCanvas(ART, ART);
  const ctx = c.getContext('2d');
  // the silhouette, filled with the border colour...
  const sil = makeCanvas(ART, ART);
  const s = sil.getContext('2d');
  s.drawImage(art, 0, 0);
  s.globalCompositeOperation = 'source-in';
  s.fillStyle = color;
  s.fillRect(0, 0, ART, ART);
  // ...stamped round in a circle to grow it by BORDER, then the art on top
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) ctx.drawImage(sil, Math.cos(a) * BORDER, Math.sin(a) * BORDER);
  ctx.drawImage(sil, 0, 0);
  ctx.drawImage(art, 0, 0);
  return c;
}

function stickerMesh(canvas, foil = false) {
  // (foil: a thin film over a shinier sticker, whose colours shift with the angle you see it at)
  const mat = foil
    ? new THREE.MeshPhysicalMaterial({ map: toTexture(canvas), alphaTest: 0.5, roughness: 0.22, metalness: 0.35, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [250, 900] })
    : new THREE.MeshStandardMaterial({ map: toTexture(canvas), alphaTest: 0.5, roughness: 0.55 });
  // the back: plain white paper in the same die-cut shape (the same triangles, seen from behind)
  const back = new THREE.MeshStandardMaterial({ map: toTexture(silhouette(canvas, '#f4f4f0')), alphaTest: 0.5, side: THREE.BackSide, roughness: 0.8 });
  for (const m of [mat, back]) m.userData.decal = true;
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.clearGroups();
  geo.addGroup(0, Infinity, 0);
  geo.addGroup(0, Infinity, 1);
  const mesh = new THREE.Mesh(geo, [mat, back]);
  mesh.name = 'sticker';
  return mesh;
}

/** `canvas`'s shape, filled with `color`. */
function silhouette(canvas, color) {
  const c = makeCanvas(canvas.width, canvas.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/** An enamel pin: the die-cut silhouette extruded, the art on its face, metal round the edge (gold for a premium one). */
function pinMesh(canvas, premium = false) {
  const outline = traceOutline(canvas);
  if (outline.length < 3) return stickerMesh(canvas, premium);
  const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(u, v)));
  const depth = 0.04;
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.008, bevelSegments: 2, curveSegments: 1 });
  // (the caps' UVs are the shape's own coordinates, 0–1 across the art: the picture lands on them)
  geo.translate(-0.5, -0.5, -depth / 2);
  // (the caps are one group, the back's triangles first: the back is plain metal, like the edge)
  const caps = geo.groups[0];
  const half = caps.count / 2;
  geo.groups.splice(0, 1, { start: caps.start, count: half, materialIndex: 1 }, { start: caps.start + half, count: half, materialIndex: 0 });
  const face = new THREE.MeshStandardMaterial({ map: toTexture(canvas), roughness: 0.3, metalness: 0.15 });
  const gold = premium ? new THREE.MeshStandardMaterial({ color: 0xd9b24a, roughness: 0.28, metalness: 0.8 }) : new THREE.MeshStandardMaterial({ color: 0xc9ced8, roughness: 0.26, metalness: 0.85 });
  const pin = new THREE.Group();
  pin.name = 'pin';
  pin.add(new THREE.Mesh(geo, [face, gold]));
  const clutch = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 16).rotateX(Math.PI / 2), gold);
  clutch.position.z = -depth / 2 - 0.035;
  pin.add(clutch);
  return pin;
}

/**
 * The outline of the art's silhouette (its biggest blob), as points from 0 to 1 across
 * and up the art: marching squares over a small copy of its transparency, the segments
 * joined into loops, the longest kept and thinned out.
 */
export function traceOutline(canvas, G = 96) {
  const small = makeCanvas(G, G);
  const sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(canvas, 0, 0, G, G);
  const a = sctx.getImageData(0, 0, G, G).data;
  const on = (x, y) => x >= 0 && y >= 0 && x < G && y < G && a[(y * G + x) * 4 + 3] > 100;
  // segments between cell-edge midpoints (in doubled units, so they're whole numbers)
  const segs = [];
  for (let y = -1; y < G; y++) for (let x = -1; x < G; x++) {
    const c = (on(x, y) ? 8 : 0) | (on(x + 1, y) ? 4 : 0) | (on(x + 1, y + 1) ? 2 : 0) | (on(x, y + 1) ? 1 : 0);
    const T = [2 * x + 1, 2 * y];
    const R = [2 * x + 2, 2 * y + 1];
    const B = [2 * x + 1, 2 * y + 2];
    const L = [2 * x, 2 * y + 1];
    const add = (p, q) => segs.push([p, q]);
    switch (c) {
      case 1: case 14: add(L, B); break;
      case 2: case 13: add(B, R); break;
      case 3: case 12: add(L, R); break;
      case 4: case 11: add(T, R); break;
      case 6: case 9: add(T, B); break;
      case 7: case 8: add(L, T); break;
      case 5: add(L, T); add(B, R); break;
      case 10: add(T, R); add(L, B); break;
      default:
    }
  }
  const key = (p) => `${p[0]},${p[1]}`;
  const at = new Map();
  segs.forEach((s, i) => s.forEach((p) => at.set(key(p), [...(at.get(key(p)) || []), i])));
  const used = new Uint8Array(segs.length);
  let best = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const loop = [segs[i][0]];
    let p = segs[i][1];
    for (let guard = 0; guard < segs.length && key(p) !== key(loop[0]); guard++) {
      loop.push(p);
      const next = (at.get(key(p)) || []).find((j) => !used[j]);
      if (next === undefined) break;
      used[next] = 1;
      p = key(segs[next][0]) === key(p) ? segs[next][1] : segs[next][0];
    }
    if (loop.length > best.length) best = loop;
  }
  // thin to about 80 points, as 0–1 coordinates (v up)
  const step = Math.max(1, Math.floor(best.length / 80));
  return best.filter((_, i) => i % step === 0).map(([x, y]) => [x / 2 / G, 1 - y / 2 / G]);
}

// ------------------------------------------------------------------ figurines

/**
 * A figurine is built from lots of little meshes (a mascot's eyes alone are four), and
 * each is a draw call wherever it's shown: the prize corner shows a dozen. So they're
 * merged: plain-coloured parts with the same finish into one vertex-coloured mesh,
 * textured ones per material. (Skinned or morphing models are left as they are.)
 */
function flatten(model) {
  model.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const lists = new Map(); // key -> { material, geometries }
  let tricky = false;
  model.traverse((o) => {
    if (!o.isMesh) return;
    if (o.isSkinnedMesh || o.morphTargetInfluences || Array.isArray(o.material)) tricky = true;
  });
  if (tricky) return model;
  model.traverse((o) => {
    if (!o.isMesh) return;
    const mat = o.material;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const plain = mat.isMeshStandardMaterial && !mat.map && !mat.transparent;
    const key = plain ? `plain|${mat.roughness}|${mat.metalness}|${mat.emissive.getHex()}` : mat.uuid;
    if (plain) {
      const n = g.attributes.position.count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set([mat.color.r, mat.color.g, mat.color.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    if (!lists.has(key)) {
      const material = plain ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: mat.roughness, metalness: mat.metalness, emissive: mat.emissive }) : mat;
      lists.set(key, { material, geometries: [] });
    }
    lists.get(key).geometries.push(g);
  });
  const out = new THREE.Group();
  out.name = model.name;
  for (const { material, geometries } of lists.values()) {
    const merged = mergeGeometries(geometries, false);
    if (!merged) return model; // (attributes that wouldn't line up: keep it as it was)
    out.add(new THREE.Mesh(merged, material));
  }
  return out;
}

/** A figurine turned `deg` about its upright axis (clockwise from above), inside a group of its own, so the group's rotation is still the caller's. */
function turned(model, deg) {
  if (!deg) return model;
  const g = new THREE.Group();
  g.name = model.name;
  model.rotation.y = -THREE.MathUtils.degToRad(deg);
  g.add(model);
  return g;
}

// (the loader is fetched the first time a figurine needs it: most visits have none of their own)
let gltf = null;

async function loadFigurine(url) {
  gltf ??= import('three/examples/jsm/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader());
  const { scene } = await (await gltf).loadAsync(url);
  return standUp(scene);
}

/** Scale a model to 1 unit tall, stand it on the origin, on a little round base. */
function standUp(model) {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const k = 0.9 / Math.max(size.y, size.x * 0.8, size.z * 0.8, 1e-6);
  model.scale.multiplyScalar(k);
  box.setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  model.position.sub(new THREE.Vector3(c.x, box.min.y - 0.1, c.z));
  const fig = new THREE.Group();
  fig.name = 'figurine';
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.1, 28), new THREE.MeshStandardMaterial({ color: 0x15132e, roughness: 0.4, metalness: 0.3 }));
  base.position.y = 0.05;
  fig.add(base, model);
  return fig;
}

/** The built-in figurines: the four mascots, and a golden moose (the rare one). */
function fillerFigurine(kind) {
  const m = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, ...opts });
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  const eyes = (y, z, gap = 0.12, r = 0.06) => {
    for (const s of [-1, 1]) {
      add(new THREE.SphereGeometry(r, 16, 12), m(0xffffff), s * gap, y, z);
      add(new THREE.SphereGeometry(r * 0.5, 12, 8), m(0x111111), s * gap, y, z + r * 0.6);
    }
  };
  if (kind === 'tape') {
    add(new THREE.BoxGeometry(0.62, 0.4, 0.14), m(0x1d1d24), 0, 0.3, 0);
    add(new THREE.BoxGeometry(0.5, 0.14, 0.02), m(0xf4ecd8), 0, 0.41, 0.075);
    eyes(0.24, 0.08);
  } else if (kind === 'burger') {
    add(new THREE.SphereGeometry(0.3, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), m(0xe39a3b), 0, 0.42, 0);
    add(new THREE.CylinderGeometry(0.31, 0.31, 0.06, 24), m(0x3ddc84), 0, 0.39, 0);
    add(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 24), m(0x6b3a1e), 0, 0.31, 0);
    add(new THREE.CylinderGeometry(0.29, 0.26, 0.12, 24), m(0xe39a3b), 0, 0.2, 0);
    eyes(0.5, 0.24);
  } else if (kind === 'controller') {
    add(new THREE.BoxGeometry(0.66, 0.26, 0.14), m(0xc9ccd6), 0, 0.3, 0);
    add(new THREE.BoxGeometry(0.14, 0.04, 0.02), m(0x222222), -0.2, 0.3, 0.075);
    add(new THREE.BoxGeometry(0.04, 0.14, 0.02), m(0x222222), -0.2, 0.3, 0.075);
    add(new THREE.SphereGeometry(0.035, 12, 8), m(0xe3262c), 0.22, 0.32, 0.07);
    add(new THREE.SphereGeometry(0.035, 12, 8), m(0x2a63d8), 0.16, 0.27, 0.07);
    eyes(0.34, 0.075, 0.09, 0.045);
  } else if (kind === 'tv') {
    add(new THREE.BoxGeometry(0.56, 0.44, 0.34), m(0x8a5a34), 0, 0.32, 0);
    add(new THREE.BoxGeometry(0.42, 0.32, 0.02), m(0x9fe3e8, { emissive: 0x1a4a50 }), -0.03, 0.33, 0.17);
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.01, 0.01, 0.22, 6), m(0x222222), s * 0.08, 0.62, 0).rotation.z = s * 0.4;
    eyes(0.36, 0.19, 0.09, 0.05);
  } else {
    // the golden moose: head, snout, ears and antlers
    const gold = m(0xffc933, { metalness: 0.7, roughness: 0.25, emissive: 0x3a2a00 });
    add(new THREE.SphereGeometry(0.22, 24, 16), gold, 0, 0.42, 0);
    add(new THREE.SphereGeometry(0.13, 20, 12), gold, 0, 0.32, 0.17).scale.set(1.2, 0.9, 1);
    for (const s of [-1, 1]) {
      add(new THREE.SphereGeometry(0.07, 12, 8), gold, s * 0.2, 0.55, -0.02).scale.set(1.3, 0.6, 0.5);
      const antler = add(new THREE.BoxGeometry(0.28, 0.05, 0.05), gold, s * 0.3, 0.7, 0);
      antler.rotation.z = s * 0.5;
      for (const t of [0.2, 0.32, 0.44]) add(new THREE.BoxGeometry(0.04, 0.14, 0.04), gold, s * t, 0.8 + (t - 0.2) * 0.4, 0);
    }
    eyes(0.48, 0.18, 0.09, 0.045);
  }
  return standUp(g);
}

/** The golden moose, drawn (the sticker and pin of it). */
function drawMoose(ctx, cx, cy, s) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.fillStyle = '#ffc933';
  ctx.strokeStyle = '#5a3a00';
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  // antlers
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(d * 40, -40);
    ctx.lineTo(d * 120, -110);
    for (const t of [70, 95, 120]) {
      ctx.moveTo(d * t, -40 - (t - 40) * 0.88);
      ctx.lineTo(d * (t + 10), -150 + (120 - t) * 0.2);
    }
    ctx.lineWidth = 16;
    ctx.stroke();
    ctx.strokeStyle = '#ffc933';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = '#5a3a00';
    ctx.lineWidth = 6;
  }
  // head and snout
  ctx.beginPath();
  ctx.ellipse(0, 10, 70, 80, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 70, 48, 36, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#e6a800';
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#111';
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(d * 26, 0, 9, 0, Math.PI * 2);
    ctx.arc(d * 16, 72, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ thumbnails

const thumbs = new Map(); // prize id -> Promise<data URL | null>

/** A render of any prize's model (admin mode's preview), as a data URL. */
export async function prizeRender(prize, renderer, size = 320) {
  const model = await prizeModel(prize);
  return model ? snapshot(renderer, model, size) : null;
}

/**
 * A small picture of a prize, for the collection: the die-cut art for a sticker or pin,
 * a render for a figurine (on `renderer`, into a texture of its own, then read back).
 */
export function prizePicture(prize, renderer) {
  if (!thumbs.has(key(prize))) {
    thumbs.set(
      key(prize),
      (async () => {
        if (prize.type !== 'figurine') return prizeThumb(prize);
        const model = await prizeModel(prize);
        return model ? snapshot(renderer, model) : null;
      })().catch(() => null),
    );
  }
  return thumbs.get(key(prize));
}

/**
 * A figurine you can turn, for admin mode's item editor: `draw(deg)` renders it turned that
 * much, framed the same whichever way it faces (so it doesn't jump about as it turns), the
 * way the collection shows it, as a data URL. Null if its model won't load.
 */
export async function prizeTurntable(prize, renderer, size = 240) {
  const model = await prizeModel({ ...prize, turn: 0 });
  if (!model) return null;
  const holder = new THREE.Group();
  holder.add(model);
  // (a cylinder round the upright axis holds it whichever way it's turned)
  const box = new THREE.Box3().setFromObject(model);
  const r = Math.max(...[box.min.x, box.max.x].flatMap((x) => [box.min.z, box.max.z].map((z) => Math.hypot(x, z))));
  const h = box.max.y - box.min.y;
  const frame = { centre: new THREE.Vector3(0, (box.min.y + box.max.y) / 2, 0), radius: Math.hypot(r, h / 2) * 0.92 };
  return {
    draw(deg) {
      model.rotation.y = -THREE.MathUtils.degToRad(turnOf(deg));
      return snapshot(renderer, holder, size, frame);
    },
  };
}

function snapshot(renderer, model, size = 160, frame = null) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404060, 2.2));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(1, 2, 3);
  scene.add(key, model);
  model.rotation.y = -0.45;
  // (framed on the model, whatever its shape)
  const box = frame ? null : new THREE.Box3().setFromObject(model);
  const centre = frame ? frame.centre : box.getCenter(new THREE.Vector3());
  const radius = frame ? frame.radius : box.getSize(new THREE.Vector3()).length() / 2;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 50);
  cam.position.copy(centre).add(new THREE.Vector3(0, radius * 0.35, (radius / Math.tan(THREE.MathUtils.degToRad(15))) * 1.05));
  cam.lookAt(centre);
  const rt = new THREE.WebGLRenderTarget(size, size, { colorSpace: THREE.SRGBColorSpace });
  const before = renderer.getRenderTarget();
  const clear = renderer.getClearAlpha();
  renderer.setRenderTarget(rt);
  renderer.setClearAlpha(0);
  renderer.clear();
  renderer.render(scene, cam);
  const px = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
  renderer.setRenderTarget(before);
  renderer.setClearAlpha(clear);
  rt.dispose();
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4); // (bottom row first)
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}
