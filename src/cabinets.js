// A row of arcade cabinets at the back of Streams, switched off: dark screens with a
// paper note taped over each (OUT OF ORDER, BROKEN, …) and their plugs lying on the
// floor behind them. Props only, for now. The footprints are planned in layout.js
// (plan.streams.cabinets); everything here is batched into the room's draw calls: one
// vertex-coloured material, one for the screens' glass and one for the printed art.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DIM } from './config.js';
import { FONT } from './fonts.js';
import { toTexture } from './textures.js';
import { makeCanvas, rng, hash } from './util.js';
import { Batcher } from './fixtures.js';

// The side panel's profile, as (z, y) with the front at +z: the coin door below, the
// control panel jutting out, the screen leaning back, and the marquee on top.
const BACK = -DIM.CAB_D / 2;
const P = {
  foot: [0.34, 0],
  knee: [0.34, 0.86], // where the control panel's underside starts
  lip: [0.5, 0.95], // its front edge
  deck: [0.5, 1.0],
  deckBack: [0.3, 1.06], // the control panel's back, where the screen starts
  screenTop: [0.2, 1.56],
  marquee: [0.3, 1.6], // under the marquee
  top: [0.3, DIM.CAB_H],
};
const PROFILE = [[BACK, 0], P.foot, P.knee, P.lip, P.deck, P.deckBack, P.screenTop, P.marquee, P.top, [BACK, DIM.CAB_H]];

// What's on each, in order along the row: its colours, the marquee and the note
const GAMES = [
  { side: 0x23257a, trim: 0xf2c230, title: 'ANTLER ATTACK', sub: '2 PLAYER', bg: ['#1b1650', '#5a1f6e'], ink: '#ffd23d', edge: '#ff4fa3',
    note: ['OUT OF', 'ORDER', 'sorry!! - mgmt'] },
  { side: 0x8c1d27, trim: 0xe9e4da, title: 'TURBO GOBLIN', sub: 'DELUXE', bg: ['#3d0c10', '#a3261a'], ink: '#7cff6b', edge: '#ffe14d',
    note: ['BROKEN', 'ate my quarters', 'DO NOT KICK'] },
  { side: 0x1d1d22, trim: 0x31d6e8, title: 'NEON PATROL', sub: 'NIGHT MISSION', bg: ['#081a2a', '#0f4a60'], ink: '#4ff2ff', edge: '#ff6a3d',
    note: ['OUT OF', 'SERVICE', 'tech coming TUES?'] },
];

export function buildCabinets(B, cabinets) {
  if (!cabinets.length) return;
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const paint = (hex) => Batcher.paint(solid, hex);
  const glass = new THREE.MeshStandardMaterial({ color: 0x07090c, roughness: 0.12, metalness: 0.2 });
  const art = new THREE.MeshStandardMaterial({ map: toTexture(artCanvas()), roughness: 0.6 });
  art.userData.decal = true; // a couple of cm in front of the marquee panel and the screen (see ps1.js)
  const c = {
    black: paint(0x111114),
    bezel: paint(0x18181c),
    metal: paint(0x5c5f66),
    slot: paint(0x6e1a14), // the coin slots' lamps, off
    button: [paint(0xb81e2a), paint(0xd8b21e), paint(0x2a62c8)],
    ball: paint(0xc41c28),
    cord: paint(0x16161a),
    plug: paint(0xd9d4c8),
  };

  const IW = DIM.CAB_W - 0.05; // between the side panels
  const m = new THREE.Matrix4();
  for (const cab of cabinets) {
    const g = GAMES[cab.game % GAMES.length];
    const r = rng(hash(`cabinet:${cab.game}`));
    m.makeRotationY(cab.rotY).setPosition(cab.x, 0, cab.z);
    const side = paint(g.side);
    const trim = paint(g.trim);

    // side panels, cut to the profile, with a strip of T-moulding round the front
    for (const s of [-1, 1]) {
      const geo = sidePanel(0.025);
      geo.translate(s > 0 ? DIM.CAB_W / 2 : -DIM.CAB_W / 2 + 0.025, 0, 0);
      B.geomAt(side, geo, m.clone());
      B.boxAt(trim, m, s * (DIM.CAB_W / 2 - 0.0125), (0.09 + P.knee[1]) / 2, P.foot[0] + 0.006, 0.03, P.knee[1] - 0.09, 0.012); // (down the front edge)
    }
    // the back, top and front below the control panel
    B.boxAt(c.black, m, 0, DIM.CAB_H / 2, BACK + 0.01, IW, DIM.CAB_H, 0.02);
    B.boxAt(c.black, m, 0, DIM.CAB_H - 0.01, (BACK + P.top[0]) / 2, IW, 0.02, P.top[0] - BACK);
    B.boxAt(side, m, 0, P.knee[1] / 2, P.foot[0] - 0.01, IW, P.knee[1], 0.02);
    B.boxAt(c.black, m, 0, 0.045, P.foot[0] + 0.012, IW, 0.09, 0.03); // kick plate
    // coin door: two slots (their lamps off) and the coin return
    // (a return under each slot: two slots over one return looks like a face)
    B.boxAt(c.metal, m, 0, 0.56, P.foot[0] + 0.015, 0.3, 0.34, 0.03);
    for (const x of [-0.07, 0.07]) {
      B.boxAt(c.slot, m, x, 0.67, P.foot[0] + 0.04, 0.032, 0.05, 0.02);
      B.boxAt(c.black, m, x, 0.67, P.foot[0] + 0.055, 0.005, 0.03, 0.02);
      B.boxAt(c.black, m, x, 0.5, P.foot[0] + 0.04, 0.06, 0.07, 0.02);
    }
    B.boxAt(c.black, m, 0, 0.6, P.foot[0] + 0.04, 0.022, 0.03, 0.02); // the lock

    // control panel: its underside, the front edge, the deck, a joystick and buttons
    slab(B, c.black, m, P.knee, P.lip, IW, 0.02);
    B.boxAt(trim, m, 0, (P.lip[1] + P.deck[1]) / 2, P.lip[0], DIM.CAB_W + 0.02, P.deck[1] - P.lip[1], 0.02);
    const deck = slab(B, side, m, P.deck, P.deckBack, IW, 0.03);
    const stick = new THREE.Matrix4().multiplyMatrices(m, deck);
    B.geomAt(c.black, cylinder(0.035, 0.008, -0.16, 0.004, 0), stick.clone());
    B.geomAt(c.black, cylinder(0.008, 0.07, -0.16, 0.035, 0), stick.clone());
    const ball = new THREE.SphereGeometry(0.022, 10, 8);
    ball.translate(-0.16 + (r() - 0.5) * 0.01, 0.075, 0);
    B.geomAt(c.ball, ball, stick.clone());
    for (let i = 0; i < 3; i++) B.geomAt(c.button[i], cylinder(0.017, 0.012, 0.02 + i * 0.065, 0.006, i % 2 ? -0.018 : 0.014), stick.clone());

    // the screen: a bezel round dark glass set back in it, and the note taped over it
    const screen = slab(B, null, m, P.deckBack, P.screenTop, IW, 0);
    const S = new THREE.Matrix4().multiplyMatrices(m, screen);
    const len = Math.hypot(P.screenTop[0] - P.deckBack[0], P.screenTop[1] - P.deckBack[1]);
    const bw = 0.05; // bezel width
    B.boxAt(c.bezel, S, 0, -0.015, len / 2 - bw / 2, IW, 0.03, bw);
    B.boxAt(c.bezel, S, 0, -0.015, -len / 2 + bw / 2, IW, 0.03, bw);
    for (const s of [-1, 1]) B.boxAt(c.bezel, S, s * (IW / 2 - bw / 2), -0.015, 0, bw, 0.03, len - 2 * bw);
    B.boxAt(glass, S, 0, -0.04, 0, IW - 2 * bw + 0.01, 0.03, len - 2 * bw + 0.01);
    const tilt = (r() - 0.5) * 0.16;
    const note = atlasPlane(NOTE_RECTS[cab.game % 3], 0.37, 0.278);
    note.rotateX(-Math.PI / 2); // lie it in the screen's plane, facing out
    note.rotateY(tilt);
    note.translate((r() - 0.5) * 0.04, 0.018, (r() - 0.5) * 0.03);
    B.geomAt(art, note, S.clone());

    // the speaker grille under the marquee, and the marquee
    slab(B, c.black, m, P.screenTop, P.marquee, IW, 0.02);
    const mh = P.top[1] - P.marquee[1] - 0.02;
    B.boxAt(c.black, m, 0, P.marquee[1] + mh / 2, P.top[0] - 0.01, IW, mh, 0.02);
    const marquee = atlasPlane(MARQUEE_RECTS[cab.game % 3], IW - 0.02, mh - 0.02);
    marquee.translate(0, P.marquee[1] + mh / 2, P.top[0] + 0.02);
    B.geomAt(art, marquee, m.clone());

    // the plug, pulled out and lying on the floor behind it
    const x0 = (r() - 0.5) * 0.3;
    let at = new THREE.Vector2(x0, BACK - 0.02);
    let dir = Math.PI + (r() - 0.5) * 0.9;
    for (let i = 0; i < 4; i++) {
      const l = 0.16 + r() * 0.12;
      const next = new THREE.Vector2(at.x + Math.sin(dir) * l, at.y + Math.cos(dir) * l);
      const seg = new THREE.BoxGeometry(0.012, 0.012, l + 0.01);
      seg.rotateY(dir);
      seg.translate((at.x + next.x) / 2, 0.007, (at.y + next.y) / 2);
      B.geomAt(c.cord, seg, m.clone());
      at = next;
      dir += (r() - 0.5) * 1.1;
    }
    const plug = new THREE.BoxGeometry(0.04, 0.03, 0.05);
    plug.rotateY(dir);
    plug.translate(at.x, 0.016, at.y);
    B.geomAt(c.plug, plug, m.clone());
  }
}

/** The side panel: the profile, extruded `t` thick towards -x (from x = 0). */
function sidePanel(t) {
  const shape = new THREE.Shape(PROFILE.map(([z, y]) => new THREE.Vector2(z, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
  geo.rotateY(-Math.PI / 2); // shape x → z, extruded along -x
  return mergeVertices(geo); // (indexed, like the boxes it's merged with)
}

/**
 * A panel whose outer face runs from profile point a to b, `t` thick and `w` wide (t 0:
 * nothing). Returns its frame: x across the cabinet, y out of the face, z along it, with
 * the origin in the middle of the face.
 */
function slab(B, mat, m, a, b, w, t) {
  const dz = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dz, dy);
  const d = new THREE.Vector3(0, dy / len, dz / len);
  const n = new THREE.Vector3(0, -d.z, d.y); // outward, for points given in the profile's order
  const f = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), n, d.clone().negate());
  f.setPosition(0, (a[1] + b[1]) / 2, (a[0] + b[0]) / 2);
  if (mat && t > 0) B.boxAt(mat, new THREE.Matrix4().multiplyMatrices(m, f), 0, -t / 2, 0, w, t, len);
  return f;
}

/** A short upright cylinder standing on y = y0 (in a slab's frame). */
function cylinder(radius, h, x, y0, z) {
  const g = new THREE.CylinderGeometry(radius, radius, h, 12);
  g.translate(x, y0 + h / 2, z);
  return g;
}

// ---- the printed art: the three marquees and the three notes share one canvas
const ART = 1024;
const MARQUEE_RECTS = [0, 1, 2].map((i) => [0, i * 180, 512, 180]);
const NOTE_RECTS = [[512, 0, 512, 384], [512, 384, 512, 384], [0, 560, 512, 384]];

/** A w × h plane facing +z, showing the canvas's rect [x, y, w, h]. */
function atlasPlane([rx, ry, rw, rh], w, h) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (rx + uv.getX(i) * rw) / ART, 1 - (ry + (1 - uv.getY(i)) * rh) / ART);
  }
  return g;
}

function artCanvas() {
  const cv = makeCanvas(ART, ART);
  const ctx = cv.getContext('2d');
  GAMES.forEach((g, i) => {
    marqueeArt(ctx, g, ...MARQUEE_RECTS[i]);
    noteArt(ctx, g.note, rng(hash(`note:${i}`)), ...NOTE_RECTS[i]);
  });
  return cv;
}

/** Back-lit plexi with the lamp off: the colours a bit flat. */
function marqueeArt(ctx, g, x, y, w, h) {
  ctx.save();
  ctx.translate(x, y);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, g.bg[0]);
  bg.addColorStop(1, g.bg[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  // a starburst behind the title
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = g.edge;
  for (let k = 0; k < 18; k++) {
    const a0 = (k / 18) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2);
    ctx.lineTo(w / 2 + Math.cos(a0) * w, h / 2 + Math.sin(a0) * w);
    ctx.lineTo(w / 2 + Math.cos(a0 + 0.09) * w, h / 2 + Math.sin(a0 + 0.09) * w);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `92px ${FONT.bungee}`;
  let s = Math.min(1, (w - 40) / ctx.measureText(g.title).width);
  ctx.font = `${Math.floor(92 * s)}px ${FONT.bungee}`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10 * s;
  ctx.strokeStyle = g.edge;
  ctx.strokeText(g.title, w / 2, h * 0.44);
  ctx.fillStyle = g.ink;
  ctx.fillText(g.title, w / 2, h * 0.44);
  ctx.font = `28px ${FONT.pixel}`;
  s = Math.min(1, (w - 60) / ctx.measureText(g.sub).width);
  ctx.font = `${Math.floor(22 * s)}px ${FONT.pixel}`;
  ctx.fillStyle = '#f4f0e6';
  ctx.fillText(g.sub, w / 2, h * 0.8);
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  // the lamp's off: everything a little dimmer
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** A sheet of paper, written on in marker, taped at the corners. */
function noteArt(ctx, lines, r, x, y, w, h) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#efe9d8';
  ctx.fillRect(0, 0, w, h);
  // ruled lines and a red margin, faint
  ctx.strokeStyle = 'rgba(70,110,190,0.25)';
  ctx.lineWidth = 2;
  for (let ly = 70; ly < h; ly += 34) {
    ctx.beginPath();
    ctx.moveTo(0, ly);
    ctx.lineTo(w, ly);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(200,60,60,0.3)';
  ctx.beginPath();
  ctx.moveTo(48, 0);
  ctx.lineTo(48, h);
  ctx.stroke();
  // the writing: two big lines, then a scrawl underneath
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const fitLine = (text, size, cy, color, maxW = w - 70) => {
    ctx.font = `${size}px ${FONT.marker}`;
    const s = Math.min(1, maxW / ctx.measureText(text).width);
    ctx.font = `${Math.floor(size * s)}px ${FONT.marker}`;
    ctx.fillStyle = color;
    ctx.save();
    ctx.translate(w / 2 + (r() - 0.5) * 16, cy);
    ctx.rotate((r() - 0.5) * 0.06);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  fitLine(lines[0], 96, h * 0.25, '#c2121c');
  fitLine(lines[1], 112, h * 0.53, '#c2121c');
  fitLine(lines[2], 58, h * 0.82, '#1a1a1a', w - 110);
  // tape at the corners
  ctx.fillStyle = 'rgba(232,222,170,0.75)';
  for (const [cx, cy] of [[30, 22], [w - 30, 22], [30, h - 22], [w - 30, h - 22]]) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((cx < w / 2) === (cy < h / 2) ? -0.7 : 0.7);
    ctx.fillRect(-36, -12, 72, 24);
    ctx.restore();
  }
  ctx.restore();
}
