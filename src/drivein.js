// The drive-in, across the street beside the gas station: a giant screen, a marquee by the
// sidewalk with tonight's feature (one of the channel's videos, a different one each day:
// featureFor() in calendar.js), a snack bar, rows of speaker posts, and a car of yours to
// watch from. It shows from dusk; till then the marquee and the screen say SHOWTIME AT
// DUSK. The film plays in the lounge's YouTube player, which theater.js moves out here
// (one player for the whole store): the screen (DriveInScreen) runs a film leader's
// countdown, then goes see-through where the player shows behind the canvas, like the
// lounge's screen does.
// Almost all of it is built into outside.js's batches (no extra draw calls); the screen,
// the marquee, the snack bar's sign and the car are the only new ones.
import * as THREE from 'three';
import { makeCanvas, rng, hash } from './util.js';
import { toTexture, neonTexture } from './textures.js';
import { tiledPlane, signPlane } from './fixtures.js';
import { FONT } from './fonts.js';
import { BRAND } from './config.js';
import { buildCar, carCollider } from './car.js';

// Where it is, as distances out from the store's front wall (d) and across (x)
export const DRIVE_IN = {
  x0: -54.6, x1: 11.4, d0: 42, d1: 85, // the fenced lot, just over the street (beside the gas station)
  gate: { x0: 6, x1: 11 }, // the way in, straight on from the driveway's cut in the sidewalk
  screen: { x: -20, d: 82, w: 20, h: 11.25, bottom: 3.6 }, // (16:9)
  rows: [53, 60, 67, 74], // the speaker posts' rows
  car: { x: -20, d: 64.8 }, // yours: in the middle of the third row, between two speaker posts, nose to the screen
  snacks: { d: 63.5 }, // the snack bar: against the fence by the gate, halfway back
  marquee: { x: -8.5 }, // between the fence and the sidewalk, facing the street
};

const LEADER = 7.2; // the countdown leader before the film (seconds): 8 down to 2, then black
const BLIP = 0.12;

/**
 * Build it into outside.js's batches and group. `ctx` carries outside.js's helpers:
 * { B, paint, glow, marks, group, Z, g, parked, block, post, shaded, flat, carColors, r }.
 * Returns { screen, car, marquee, carAt: { x, z, yaw } }.
 */
export function buildDriveIn(ctx, { feature, storeName }) {
  const { B, paint, glow, marks, group, Z, g, parked, block, post, shaded, flat } = ctx;
  const D = DRIVE_IN;
  const box = (color, xa, xb, ya, yb, da, db, mat = paint) => B.add(mat, shaded(color, xb - xa, yb - ya, Math.abs(db - da), (xa + xb) / 2, (ya + yb) / 2, Z((da + db) / 2)));

  // the ground: packed gravel, inside a board fence (with a gap for the way in)
  B.add(marks, flat(0x4a443c, D.x1 - D.x0, D.d1 - D.d0, (D.x0 + D.x1) / 2, g + 0.008, Z((D.d0 + D.d1) / 2)));
  const FENCE = 0x5b4632;
  const fence = (xa, xb, da, db) => {
    box(FENCE, xa, xb, g, 1.9, da, db);
    block(Math.min(xa, xb), Math.max(xa, xb), Z(da), Z(db));
  };
  fence(D.x0 - 0.15, D.x0, D.d0, D.d1);
  fence(D.x1, D.x1 + 0.15, D.d0, D.d1);
  fence(D.x0, D.x1, D.d1, D.d1 + 0.15);
  fence(D.x0, D.gate.x0, D.d0 - 0.15, D.d0);
  fence(D.gate.x1, D.x1, D.d0 - 0.15, D.d0);
  for (const x of [D.gate.x0, D.gate.x1]) {
    box(0xdedad0, x - 0.2, x + 0.2, g, 3.2, D.d0 - 0.35, D.d0 + 0.2); // gateposts
    post(x, Z(D.d0 - 0.07), 0.25);
  }

  // the screen: a white wall on a steel frame, with legs and bracing behind
  const s = D.screen;
  const top = s.bottom + s.h;
  box(0x2c2e34, s.x - s.w / 2 - 0.5, s.x + s.w / 2 + 0.5, s.bottom - 0.5, top + 0.5, s.d + 0.05, s.d + 0.55);
  for (const dx of [-s.w / 2 + 1, -s.w / 4, 0, s.w / 4, s.w / 2 - 1]) {
    box(0x3a3c44, s.x + dx - 0.2, s.x + dx + 0.2, g, top, s.d + 0.55, s.d + 1.0);
    box(0x3a3c44, s.x + dx - 0.12, s.x + dx + 0.12, g, top * 0.6, s.d + 1.0, s.d + 3.2); // braces
  }
  block(s.x - s.w / 2 - 0.5, s.x + s.w / 2 + 0.5, Z(s.d), Z(s.d + 3.3));
  box(0x24262c, s.x - s.w / 2 - 1, s.x + s.w / 2 + 1, g, 0.9, s.d - 0.6, s.d + 0.05); // a low stage in front
  const screen = new DriveInScreen({ x: s.x, y: s.bottom + s.h / 2, z: Z(s.d), w: s.w, h: s.h }, feature);
  group.add(screen.mesh);

  // the snack bar, against the fence by the way in, halfway back: a hut with a lit
  // serving hatch and an awning, facing the lot
  const sb = { x0: D.x1 - 8, x1: D.x1 - 1, d0: D.snacks.d - 2.5, d1: D.snacks.d + 2.5 };
  const nearSnacks = (x, d) => x > sb.x0 - 3 && x < sb.x1 + 1 && d > sb.d0 - 1.5 && d < sb.d1 + 1.5;

  // rows of speaker posts, cars parked between them facing the screen
  const r = rng(hash('drive-in'));
  const mine = D.car;
  for (const d of D.rows) {
    for (let x = D.x0 + 4; x < D.x1 - 3; x += 3.6) {
      if (nearSnacks(x, d) || nearSnacks(x + 1.8, d - 2.2)) continue;
      box(0x6a6c72, x - 0.04, x + 0.04, g, 1.25, d - 0.04, d + 0.04);
      box(0x2a2a30, x - 0.16, x + 0.16, 1.05, 1.35, d - 0.07, d + 0.07); // the speaker
      post(x, Z(d), 0.08);
      const cx = x + 1.8;
      const taken = Math.abs(cx - mine.x) < 2 && Math.abs(d - 2.2 - mine.d) < 2;
      if (!taken && cx < D.x1 - 3 && Math.abs(cx - (D.gate.x0 + D.gate.x1) / 2) > 4 && r() < 0.3) {
        parked.push({ x: cx, z: Z(d - 2.2), yaw: -Math.PI / 2, color: ctx.carColors[Math.floor(r() * ctx.carColors.length)] });
      }
    }
  }

  // (the snack bar: its front, the hatch, faces -x, into the lot)
  box(0xc9b48a, sb.x0, sb.x1, g, 3.0, sb.d0, sb.d1);
  box(0x8a2a2a, sb.x0 - 0.2, sb.x1 + 0.2, 3.0, 3.3, sb.d0 - 0.2, sb.d1 + 0.2); // roof
  B.add(glow, quad(0xffe2a8, 3.6, 1.1, sb.x0 - 0.03, 1.55, Z((sb.d0 + sb.d1) / 2), -Math.PI / 2)); // the hatch, facing the lot
  box(0x6b4a2e, sb.x0 - 0.5, sb.x0, 0.95, 1.05, sb.d0 + 0.8, sb.d1 - 0.8); // its counter
  for (let k = 0; k < 6; k++) box(k % 2 ? 0xf4ecd8 : 0xd8282a, sb.x0 - 1.2, sb.x0, 2.55 - 0.04 * k, 2.6 - 0.04 * k, sb.d0 + 0.6 + (k * (sb.d1 - sb.d0 - 1.2)) / 6, sb.d0 + 0.6 + ((k + 1) * (sb.d1 - sb.d0 - 1.2)) / 6); // awning stripes
  block(sb.x0 - 0.5, sb.x1, Z(sb.d0), Z(sb.d1));
  const snacks = neonTexture('SNACKS', BRAND.yellow, { font: FONT.bungee, size: 120 });
  const sh = 0.7;
  group.add(signPlane(snacks, sh * snacks.userData.aspect, sh, sb.x0 - 0.06, 3.75, Z((sb.d0 + sb.d1) / 2), -Math.PI / 2, { additive: true }));
  box(0x3a3c44, sb.x0 - 0.01, sb.x0 + 0.05, 3.3, 4.2, sb.d0 + 1.5, sb.d0 + 1.6); // (the sign's supports)
  box(0x3a3c44, sb.x0 - 0.01, sb.x0 + 0.05, 3.3, 4.2, sb.d1 - 1.6, sb.d1 - 1.5);

  // the marquee, out front by the sidewalk, facing the street: tonight's feature in black letters
  const mq = { x: D.marquee.x, d: D.d0 - 1.6, w: 6.4, h: 3.6, y: 5.4 };
  for (const dx of [-mq.w / 2 + 0.4, mq.w / 2 - 0.4]) {
    // (thinner than the sign's box, so their faces aren't in the plane of its)
    box(0x3a3c44, mq.x + dx - 0.15, mq.x + dx + 0.15, g, mq.y, mq.d - 0.11, mq.d + 0.11);
    post(mq.x + dx, Z(mq.d), 0.2);
  }
  box(0x1d1f2a, mq.x - mq.w / 2 - 0.2, mq.x + mq.w / 2 + 0.2, mq.y - mq.h / 2 - 0.2, mq.y + mq.h / 2 + 0.2, mq.d - 0.15, mq.d + 0.15);
  const marquee = new Marquee(storeName);
  const sign = new THREE.Mesh(tiledPlane(mq.w, mq.h, 1), marquee.material);
  sign.position.set(mq.x, mq.y, Z(mq.d) - 0.18);
  sign.rotation.y = Math.PI;
  group.add(sign);

  // your car (the drive-in's own: the same decor as the one out front)
  const car = buildCar();
  car.name = 'drive-in-car';
  const carAt = { x: mine.x, z: Z(mine.d), yaw: -Math.PI / 2 };
  car.position.set(carAt.x, g, carAt.z);
  car.rotation.y = carAt.yaw;
  group.add(car);
  ctx.colliders.push(carCollider(carAt.x, carAt.z, carAt.yaw));

  return { screen, car, marquee, carAt };
}

/** An upright quad of colour, turned by `rotY` (0 faces +z). */
function quad(color, w, h, x, y, z, rotY) {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateY(rotY);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
  return g;
}

// ------------------------------------------------------------------ the marquee

/** The marquee's face: the drive-in's name, TONIGHT, the feature, and when it starts. */
class Marquee {
  constructor(storeName) {
    this.storeName = storeName || 'Brutalbuster';
    this.canvas = makeCanvas(1024, 576);
    this.texture = toTexture(this.canvas);
    // (fog: false: lit, so in PS1 Mode it shows through the fog from the store, like the screen)
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false, fog: false });
    this.material.userData.decal = true; // (3 cm in front of its box: see ps1.js)
    this.key = '';
  }

  /** `feature` (a video or null) and whether it's showtime. */
  paint(feature, live) {
    const key = `${feature?.id}|${live}`;
    if (key === this.key) return;
    this.key = key;
    const ctx = this.canvas.getContext('2d');
    const W = 1024;
    const H = 576;
    ctx.fillStyle = '#f6f0dc'; // the backlit panel
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#c8222a';
    ctx.fillRect(0, 0, W, 118);
    ctx.fillStyle = '#fff6d8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `76px ${FONT.bungee}`;
    ctx.fillText(`${this.storeName} DRIVE-IN`.toUpperCase(), W / 2, 62, W - 60);
    // bulbs round the edge
    ctx.fillStyle = '#ffd86a';
    for (let x = 24; x < W; x += 48) for (const y of [12, H - 12]) dot(ctx, x, y, 7);
    ctx.fillStyle = '#16161c';
    ctx.font = `54px ${FONT.bebas}`;
    ctx.fillText('TONIGHT', W / 2, 168);
    const lines = wrap(ctx, (feature?.title || 'CLOSED FOR REPAIRS').toUpperCase(), `92px ${FONT.bebas}`, W - 90, 2);
    ctx.font = `92px ${FONT.bebas}`;
    lines.forEach((l, i) => ctx.fillText(l, W / 2, (lines.length === 1 ? 290 : 248) + i * 92, W - 90));
    ctx.fillStyle = live ? '#c8222a' : '#16161c';
    ctx.font = `60px ${FONT.bebas}`;
    ctx.fillText(live ? 'NOW SHOWING' : 'SHOWTIME AT DUSK', W / 2, 500);
    this.texture.needsUpdate = true;
  }
}

function dot(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Split `text` into at most `max` lines that fit `width` (the last one squeezed if it must). */
function wrap(ctx, text, font, width, max) {
  ctx.font = font;
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length > max) lines.splice(max - 1, lines.length, lines.slice(max - 1).join(' '));
  return lines;
}

// ------------------------------------------------------------------ the screen

const LW = 512;
const LH = 288;

/**
 * The big screen. The same interface theater.js uses for the lounge's ProjectorScreen:
 * `mode` ('card': tonight's title card, between shows | 'intro': the leader's countdown |
 * 'wait': black, while the player gets going | 'blip' | 'video': see-through for the
 * player), setMode(), startIntro(), introDone, update(dt).
 */
export class DriveInScreen {
  constructor(s, feature) {
    this.s = s;
    this.feature = feature;
    this.idle = 'card';
    this.card = makeCanvas(LW * 2, LH * 2);
    this.cardTex = toTexture(this.card);
    this.leader = makeCanvas(LW, LH);
    this.leaderTex = toTexture(this.leader);
    // (fog: false: in PS1 Mode the lit screen glows through the fog, like a landmark in
    // the dark, while its frame fades with the rest; the film itself is never fogged)
    const lit = { toneMapped: false, fog: false };
    this.materials = {
      card: new THREE.MeshBasicMaterial({ map: this.cardTex, ...lit }),
      intro: new THREE.MeshBasicMaterial({ map: this.leaderTex, ...lit }),
      wait: new THREE.MeshBasicMaterial({ color: 0x000000, ...lit }),
      blip: new THREE.MeshBasicMaterial({ color: 0xffffff, ...lit }),
      video: new THREE.ShaderMaterial({
        vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
        blending: THREE.NoBlending,
      }),
    };
    // 5 cm in front of its frame: from 30 m or more, PS1 Mode's snapping would push the
    // dark frame through the picture in patches (see ps1.js)
    for (const m of Object.values(this.materials)) m.userData.decal = true;
    this.mesh = new THREE.Mesh(tiledPlane(s.w, s.h, 2), this.materials.card);
    this.mesh.name = 'drive-in-screen';
    this.mesh.position.set(s.x, s.y, s.z);
    this.mesh.rotation.y = Math.PI; // faces the cars (-z)
    this.t = 0;
    this.frame = -1;
    this.live = false;
    this.paintCard();
    this.setMode('card');
  }

  /** Is it showtime? (The card says so.) */
  setLive(live) {
    if (live === this.live) return;
    this.live = live;
    this.paintCard();
  }

  paintCard() {
    const ctx = this.card.getContext('2d');
    const W = this.card.width;
    const H = this.card.height;
    const g = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.7);
    g.addColorStop(0, '#2a2440');
    g.addColorStop(1, '#0c0a16');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = BRAND.yellow;
    ctx.font = `46px ${FONT.bebas}`;
    ctx.fillText(this.live ? 'TONIGHT ON THE BIG SCREEN' : 'COMING UP TONIGHT', W / 2, 120);
    ctx.fillStyle = '#f4ecd8';
    const lines = wrap(ctx, (this.feature?.title || 'NOTHING TONIGHT').toUpperCase(), `96px ${FONT.bebas}`, W - 120, 2);
    ctx.font = `96px ${FONT.bebas}`;
    lines.forEach((l, i) => ctx.fillText(l, W / 2, (lines.length === 1 ? 285 : 240) + i * 96, W - 120));
    ctx.fillStyle = this.live ? BRAND.cyan : BRAND.magenta;
    ctx.font = `44px ${FONT.bebas}`;
    ctx.fillText(this.live ? 'GET IN YOUR CAR TO WATCH' : 'SHOWTIME AT DUSK', W / 2, 470);
    this.cardTex.needsUpdate = true;
  }

  setMode(mode) {
    this.mode = mode;
    this.t = 0;
    this.mesh.material = this.materials[mode] || this.materials.card;
  }

  startIntro() {
    this.frame = -1;
    this.setMode('intro');
  }

  get introDone() {
    return this.mode === 'intro' && this.t >= LEADER;
  }

  update(dt) {
    this.t += dt;
    if (this.mode === 'blip' && this.t >= BLIP) this.setMode('video');
    if (this.mode !== 'intro') return;
    const frame = Math.floor(this.t * 24);
    if (frame === this.frame) return;
    this.frame = frame;
    paintLeader(this.leader.getContext('2d'), this.t, frame);
    this.leaderTex.needsUpdate = true;
  }
}

/**
 * A film leader: the countdown from 8 to 2 (a second each) with the sweeping hand round
 * the circle, grain and scratches, then a few frames of black before the film.
 */
function paintLeader(ctx, t, frame) {
  const W = LW;
  const H = LH;
  const n = 8 - Math.floor(t);
  const r = rng(frame * 7919 + 1);
  if (n < 2) {
    ctx.fillStyle = '#050505';
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const flicker = 0.92 + r() * 0.08;
  ctx.fillStyle = `rgb(${Math.round(150 * flicker)},${Math.round(146 * flicker)},${Math.round(138 * flicker)})`;
  ctx.fillRect(0, 0, W, H);
  const cx = W / 2;
  const cy = H / 2;
  // the sweep: darker behind the hand as it goes round
  const k = t % 1;
  ctx.fillStyle = 'rgba(40,38,34,0.55)';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, W, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#1a1916';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(W, cy);
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, H);
  ctx.stroke();
  ctx.lineWidth = 5;
  for (const rad of [H * 0.38, H * 0.44]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#0e0d0b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(H * 0.56)}px ${FONT.bebas}`;
  ctx.fillText(String(n), cx, cy + H * 0.03);
  // grain, dust and a scratch or two
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0.3)';
    ctx.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 2; i++) {
    const x = r() * W;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (r() - 0.5) * 12, H);
    ctx.stroke();
  }
  // the dark corners of an old projector
  const v = ctx.createRadialGradient(cx, cy, H * 0.4, cx, cy, W * 0.62);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
}
