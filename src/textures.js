// Procedural canvas textures for the building: carpet, ceiling tiles, signage, neon.
// Nothing is downloaded — every surface is painted here.
import * as THREE from 'three';
import { FONT } from './fonts.js';
import { makeCanvas, rng, hash, shade, hexToRgb } from './util.js';
import { BRAND } from './config.js';

let maxAniso = 4;
export const setMaxAnisotropy = (n) => (maxAniso = n);

export function toTexture(canvas, { repeat = null, srgb = true, mipmaps = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.generateMipmaps = mipmaps;
  tex.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  return tex;
}

// ----------------------------------------------------------- canvases repainted often

let gpu = null; // the renderer, for CanvasTarget (set once it's made)
const targets = new Set(); // every CanvasTarget, to copy again if the graphics card resets
const stagings = new Map(); // `${w}x${h}` -> the plain texture canvases of that size go through
let copier = null;

export function setRenderer(renderer) {
  gpu = renderer;
  // (three.js remakes its textures after a reset, but a render target comes back empty)
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    for (const t of targets) t.update();
  });
}

/**
 * A canvas texture that's quick to update, for big canvases repainted while you walk
 * round (the box-cover atlas). Chrome uploads a canvas into an sRGB texture, which is
 * what toTexture() makes, the slow way, through main memory: ~47 ms for a 2048² page,
 * every time. Into a plain RGBA8 texture it's a copy on the graphics card, under a
 * millisecond. So the canvas goes into a plain staging texture (one per size, shared),
 * and that is copied into an sRGB render target, decoded on the way so the bytes stored
 * are the canvas's own. Its mipmaps are made from those, as toTexture()'s would be:
 * it looks the same. Materials use `texture`; call update() after repainting the canvas.
 * (A render target can't be shrunk by PS1 Mode, so use it for thumbnail materials.)
 */
export class CanvasTarget {
  constructor(canvas, { mipmaps = true, anisotropy = maxAniso } = {}) {
    this.canvas = canvas;
    this.target = new THREE.WebGLRenderTarget(canvas.width, canvas.height, {
      colorSpace: THREE.SRGBColorSpace,
      generateMipmaps: mipmaps,
      minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      anisotropy,
      depthBuffer: false,
    });
    this.texture = this.target.texture;
    targets.add(this);
    // (nothing's copied until update(): the copy waits for the canvas's painting to be done)
  }

  /** Copy the canvas to the graphics card, now. */
  update() {
    if (!gpu) return;
    const key = `${this.canvas.width}x${this.canvas.height}`;
    let staging = stagings.get(key);
    if (!staging) {
      staging = new THREE.CanvasTexture(this.canvas);
      staging.generateMipmaps = false;
      staging.minFilter = staging.magFilter = THREE.NearestFilter;
      stagings.set(key, staging);
    }
    staging.image = this.canvas;
    staging.needsUpdate = true;
    copier ??= makeCopier();
    copier.material.uniforms.src.value = staging;
    const prev = gpu.getRenderTarget();
    gpu.setRenderTarget(this.target);
    gpu.render(copier.scene, copier.camera); // (three makes the mipmaps after)
    gpu.setRenderTarget(prev);
  }

  dispose() {
    targets.delete(this);
    this.target.dispose();
  }
}

/** A full-target quad that copies the staging texture texel for texel, sRGB-decoded. */
function makeCopier() {
  const material = new THREE.ShaderMaterial({
    uniforms: { src: { value: null } },
    vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: `
      uniform sampler2D src;
      void main() {
        vec4 c = texelFetch( src, ivec2( gl_FragCoord.xy ), 0 );
        // sRGB to linear: the render target encodes it back as it's written
        gl_FragColor = vec4( mix( c.rgb / 12.92, pow( ( c.rgb + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, c.rgb ) ), c.a );
      }`,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return { scene, camera: new THREE.Camera(), material };
}

// ----------------------------------------------------------- floors / ceiling / walls

/** Classic 90s "arcade confetti" carpet. One tile covers 2m x 2m. */
export function carpetTexture() {
  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const r = rng(42);
  // fibre noise over the base colour (#141838), made here rather than read back off the
  // canvas (a read back from the graphics card waits for it)
  const img = ctx.createImageData(S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 22;
    d[i] = 0x14 + n;
    d[i + 1] = 0x18 + n;
    d[i + 2] = 0x38 + n * 1.3;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const colors = ['#1fd1c1', '#ff3d8b', '#ffc61a', '#8a5cff', '#3d7bff'];
  const wrapDraw = (fn, x, y) => {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      ctx.save();
      ctx.translate(x + dx, y + dy);
      fn();
      ctx.restore();
    }
  };
  for (let i = 0; i < 260; i++) {
    const x = r() * S;
    const y = r() * S;
    const col = colors[Math.floor(r() * colors.length)];
    const rot = r() * Math.PI * 2;
    const kind = Math.floor(r() * 4);
    const size = 10 + r() * 22;
    wrapDraw(() => {
      ctx.rotate(rot);
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (kind === 0) {
        ctx.moveTo(-size, 0);
        ctx.bezierCurveTo(-size / 2, -size, size / 2, size, size, 0);
        ctx.stroke();
      } else if (kind === 1) {
        ctx.moveTo(0, -size / 1.6);
        ctx.lineTo(size / 1.6, size / 2);
        ctx.lineTo(-size / 1.6, size / 2);
        ctx.closePath();
        ctx.stroke();
      } else if (kind === 2) {
        ctx.arc(0, 0, size / 4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.moveTo(-size / 2, -size / 2);
        ctx.lineTo(size / 2, size / 2);
        ctx.moveTo(size / 2, -size / 2);
        ctx.lineTo(-size / 2, size / 2);
        ctx.stroke();
      }
    }, x, y);
  }
  return toTexture(c);
}

/** Vinyl composite tile — entrance / checkout area. One texture = 4 tiles of 30cm. */
export function vctTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const r = rng(7);
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * 128;
    const y = Math.floor(i / 2) * 128;
    const light = i === 0 || i === 3;
    ctx.fillStyle = light ? '#e6dfcb' : '#262b56';
    ctx.fillRect(x, y, 128, 128);
    for (let k = 0; k < 140; k++) {
      ctx.fillStyle = `rgba(${light ? '60,60,80' : '255,255,255'},${r() * 0.12})`;
      ctx.fillRect(x + r() * 128, y + r() * 128, 2 + r() * 4, 1 + r() * 2);
    }
    ctx.strokeStyle = 'rgba(0,0,0,.25)';
    ctx.strokeRect(x + 0.5, y + 0.5, 127, 127);
  }
  return toTexture(c);
}

/** Acoustic drop-ceiling tile, 60cm square. */
export function ceilingTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d9d6cc';
  ctx.fillRect(0, 0, S, S);
  const r = rng(3);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(80,70,60,${0.05 + r() * 0.12})`;
    ctx.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
  ctx.fillStyle = '#b9b5a8';
  ctx.fillRect(0, 0, S, 5);
  ctx.fillRect(0, 0, 5, S);
  return toTexture(c);
}

/** Perforated hardboard backing for shelves. One texture = 30cm. */
export function pegboardTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2a3366';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#121838';
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    ctx.beginPath();
    ctx.arc(16 + x * 32, 16 + y * 32, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(c);
}

/** Painted wall with a racing stripe. Spans the full wall height (vertical v 0..1). */
export function wallTexture() {
  const c = makeCanvas(64, 512);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#2b2350');
  g.addColorStop(0.3, '#3a2f6b');
  g.addColorStop(1, '#1b1840');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 512);
  // stripe at ~2.45–2.6m on a 3.4m wall
  const y0 = 512 * (1 - 2.62 / 3.4);
  ctx.fillStyle = BRAND.magenta;
  ctx.fillRect(0, y0, 64, 10);
  ctx.fillStyle = BRAND.yellow;
  ctx.fillRect(0, y0 + 14, 64, 6);
  ctx.fillStyle = BRAND.cyan;
  ctx.fillRect(0, y0 + 24, 64, 3);
  return toTexture(c);
}

/** A shipping box side: kraft card, packing tape and a stencilled label. One texture = 50cm. */
export function cardboardTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b8895a';
  ctx.fillRect(0, 0, S, S);
  const r = rng(9);
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(${r() < 0.5 ? '90,60,30' : '230,200,160'},${0.05 + r() * 0.08})`;
    ctx.fillRect(r() * S, r() * S, 1 + r() * 3, 1);
  }
  ctx.fillStyle = 'rgba(214,190,140,.85)'; // tape
  ctx.fillRect(S / 2 - 22, 0, 44, S);
  ctx.fillStyle = 'rgba(40,24,12,.8)';
  ctx.font = `34px ${FONT.bebas}`;
  ctx.textAlign = 'center';
  ctx.fillText('VHS', S * 0.2, S * 0.3);
  ctx.fillText('NEW', S * 0.8, S * 0.3);
  ctx.font = `22px ${FONT.bebas}`;
  ctx.fillText('THIS SIDE UP', S * 0.2, S * 0.82);
  ctx.fillText('FRAGILE', S * 0.8, S * 0.82);
  return toTexture(c);
}

export function asphaltTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#16161b';
  ctx.fillRect(0, 0, S, S);
  const r = rng(11);
  for (let i = 0; i < 2500; i++) {
    const v = 20 + r() * 40;
    ctx.fillStyle = `rgb(${v},${v},${v + 4})`;
    ctx.fillRect(r() * S, r() * S, 1, 1);
  }
  return toTexture(c);
}

// Each time of day's sky (skyDomeTexture()): its gradient from the top to the horizon, the
// distant towns' colour, and how many of their windows are lit
const SKIES = {
  night: { stops: ['#03030c', '#0e0d30', '#251a48', '#5a2c52'], city: '#08071a', lit: 0.4 },
  dawn: { stops: ['#1d2b63', '#5b4f8f', '#e58a7d', '#ffd29a'], city: '#1a1830', lit: 0.18 },
  day: { stops: ['#2f7fd6', '#63a9ea', '#a9d4f5', '#e2f2fb'], city: '#6f7fa0', lit: 0 },
  dusk: { stops: ['#141238', '#4c2462', '#c2456a', '#ffa25c'], city: '#120d26', lit: 0.3 },
};

/** The sky's colour well above the horizon, for the scene's background. */
export const skyColor = (phase = 'night') => (SKIES[phase] || SKIES.night).stops[0];


/**
 * The whole sky, for the dome over the outside (outside.js): an equirectangular picture,
 * all the way round (u, 360°) and from straight up (the top) to a little below the
 * horizon (the bottom, SKY_DIP degrees under it). Its gradient, stars, the moon, a sunset
 * glow, clouds, and a distant skyline of hills and lit towers round the horizon. Things
 * are drawn wider the higher they are, so they're round once wrapped on the dome.
 */
export const SKY_DIP = 8;
export function skyDomeTexture(phase = 'night') {
  const tex = toTexture(skyDomeCanvas(phase));
  tex.wrapS = THREE.RepeatWrapping; // (so the seam blends)
  return tex;
}
const DOME = {
  night: { stars: 1100, moon: true, glow: null, clouds: 7, cloud: 'rgba(120,110,170,.10)' },
  dawn: { stars: 140, moon: false, glow: { u: 0.25, color: '#ffc08a', size: 0.3 }, clouds: 12, cloud: 'rgba(255,200,190,.30)' },
  day: { stars: 0, moon: false, glow: { u: 0.55, color: '#ffffff', size: 0.18 }, clouds: 26, cloud: 'rgba(255,255,255,.62)' },
  dusk: { stars: 320, moon: false, glow: { u: 0.75, color: '#ff9a5c', size: 0.34 }, clouds: 14, cloud: 'rgba(255,170,150,.30)' },
};
export function skyDomeCanvas(phase = 'night') {
  const sky = SKIES[phase] || SKIES.night;
  const dome = DOME[phase] || DOME.night;
  const W = 2048;
  const H = 512;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const span = 90 + SKY_DIP;
  const yAt = (elev) => ((90 - elev) / span) * H; // elevation (degrees) to canvas y
  const horizon = yAt(0);
  const stretch = (elev) => Math.min(6, 1 / Math.cos((Math.min(elev, 80) * Math.PI) / 180)); // (how much wider, up there)
  // the gradient, top to horizon, then the haze under it
  const g = ctx.createLinearGradient(0, 0, 0, horizon);
  [[0, 0], [yAt(35) / horizon, 1], [yAt(9) / horizon, 2], [1, 3]].forEach(([t, i]) => g.addColorStop(t, sky.stops[i]));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, horizon + 1);
  ctx.fillStyle = sky.city;
  ctx.fillRect(0, horizon, W, H - horizon);
  // the sun's glow low on one side (dawn and dusk; a soft brightening by day)
  if (dome.glow) {
    const gx = dome.glow.u * W;
    for (const dx of [-W, 0, W]) {
      const rg = ctx.createRadialGradient(gx + dx, horizon, 0, gx + dx, horizon, dome.glow.size * W);
      rg.addColorStop(0, dome.glow.color);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = phase === 'day' ? 0.35 : 0.75;
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, horizon);
    }
    ctx.globalAlpha = 1;
  }
  // stars: even over the sky (fewer near the horizon, where the haze is)
  const r = rng(hash('stars'));
  for (let i = 0; i < dome.stars; i++) {
    const elev = (Math.asin(Math.sin(0.09) + r() * (1 - Math.sin(0.09))) * 180) / Math.PI;
    const a = r() * (elev < 20 ? elev / 20 : 1);
    const s = r() < 0.08 ? 2.2 : 1.3;
    ctx.fillStyle = `rgba(255,${235 + Math.floor(r() * 20)},${210 + Math.floor(r() * 45)},${(0.25 + a * 0.75).toFixed(2)})`;
    ctx.fillRect(r() * W, yAt(elev), s * stretch(elev), s);
  }
  // the moon, at night: a lit disc with a halo and a few maria
  if (dome.moon) {
    const mx = 0.62 * W;
    const elev = 38;
    const my = yAt(elev);
    const k = stretch(elev);
    const rad = 13;
    ctx.save();
    ctx.translate(mx, my);
    ctx.scale(k, 1);
    const halo = ctx.createRadialGradient(0, 0, rad, 0, 0, rad * 6);
    halo.addColorStop(0, 'rgba(220,225,255,.35)');
    halo.addColorStop(1, 'rgba(220,225,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(-rad * 6, -rad * 6, rad * 12, rad * 12);
    ctx.fillStyle = '#eef0ff';
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(150,160,190,.45)';
    for (const [x, y, s] of [[-4, -3, 4], [4, 2, 3], [-1, 6, 2.5], [5, -6, 2]]) {
      ctx.beginPath();
      ctx.arc(x, y, s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  // clouds: soft puffs, flatter and smaller toward the horizon
  const cr = rng(hash('clouds ' + phase));
  ctx.fillStyle = dome.cloud;
  for (let i = 0; i < dome.clouds; i++) {
    const cx = cr() * W;
    const elev = 7 + cr() * 38;
    const cy = yAt(elev);
    const k = stretch(elev);
    const size = 0.5 + elev / 45;
    for (let p = 0; p < 7; p++) {
      for (const dx of [-W, 0, W]) {
        ctx.beginPath();
        ctx.ellipse(cx + dx + (cr() - 0.5) * 70 * size * k, cy + (cr() - 0.5) * 8 * size, (26 + cr() * 34) * size * k, (5 + cr() * 6) * size, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // far hills, then the towns and towers in front of them, all round the horizon
  const rh = rng(hash('hills'));
  const hill = mixHex(sky.city, sky.stops[3], 0.25);
  ctx.fillStyle = hill;
  ctx.beginPath();
  ctx.moveTo(0, H);
  const p1 = rh() * 6;
  const p2 = rh() * 6;
  for (let x = 0; x <= W; x += 8) {
    const t = (x / W) * Math.PI * 2;
    const h = 1.2 + 0.9 * Math.sin(t * 3 + p1) + 0.6 * Math.sin(t * 7 + p2) + 0.3 * Math.sin(t * 17); // (it wraps: whole waves round)
    ctx.lineTo(x, yAt(Math.max(0.2, h)));
  }
  ctx.lineTo(W, H);
  ctx.fill();
  const rb = rng(hash('skyline'));
  let x = 4;
  while (x < W - 40) {
    const t = (x / W) * Math.PI * 2;
    const dense = 0.5 + 0.5 * Math.sin(t * 2 + 1.3); // (towns and gaps)
    if (rb() > 0.25 + dense * 0.75) {
      x += 6 + rb() * 30;
      continue;
    }
    const w = 8 + rb() * 22;
    const tall = rb() < 0.12 * dense;
    const hDeg = (tall ? 4 + rb() * 4 : 0.8 + rb() * 2.6) * (0.6 + dense * 0.6);
    const top = yAt(hDeg);
    ctx.fillStyle = sky.city;
    ctx.fillRect(x, top, w, H - top);
    if (tall && rb() < 0.6) ctx.fillRect(x + w / 2 - 0.5, top - 6, 1, 6); // (an antenna)
    // lit windows, after dark
    if (sky.lit) {
      for (let wy = top + 2; wy < horizon - 1; wy += 3) {
        for (let wx = x + 2; wx < x + w - 2; wx += 3) {
          if (rb() < sky.lit * 0.35) {
            ctx.fillStyle = rb() < 0.75 ? 'rgba(255,214,120,.85)' : 'rgba(150,220,255,.75)';
            ctx.fillRect(wx, wy, 1, 1);
          }
        }
      }
    }
    if (tall && sky.lit) {
      ctx.fillStyle = '#ff3030'; // (its aircraft light)
      ctx.fillRect(x + w / 2 - 1, top - (rb() < 0.6 ? 7 : 1), 2, 2);
    }
    x += w + (rb() < 0.3 ? 0 : 1 + rb() * 4);
  }
  return c;
}

/**
 * A neon "OPEN 24 HOURS" window sign: bent glass tubes on a transparent background (for
 * additive blending). Each tube is drawn as a soft halo, the coloured glass and a
 * near-white hot core; an unlit tube is just faint coloured glass. `lit` says which
 * tubes are on ({ top, bottom, border }), for the flicker. `mirror` draws it back to
 * front: it faces the street, so inside you see it reversed.
 */
export function neonSignTexture(lines, { lit = {}, mirror = false, w = 1056, h = 440 } = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  if (mirror) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // `stroke()` strokes the tube's shape with whatever style is set
  const tube = (stroke, color, width, on) => {
    const pass = (style, lineWidth, blur, alpha) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = style;
      ctx.lineWidth = lineWidth;
      ctx.shadowColor = color;
      ctx.shadowBlur = blur;
      stroke();
      ctx.restore();
    };
    if (!on) return pass(color, width * 0.8, 0, 0.16); // (cold glass)
    pass(color, width * 2.2, width * 6, 0.35); // the halo on the air round it
    pass(color, width, width * 2, 1); // the glass
    pass(mixHex(color, '#ffffff', 0.7), width * 0.38, width * 0.8, 0.95); // the hot core
  };
  const words = (str, font, size, y) => () => {
    ctx.font = `${size}px ${font}`;
    ctx.strokeText(str, w / 2, y, w * 0.78);
  };
  const pad = 46;
  const border = () => {
    ctx.beginPath();
    ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, 70);
    ctx.stroke();
  };
  tube(border, '#2e7bff', 9, lit.border ?? true);
  tube(words(lines[0], FONT.righteous, h * 0.4, h * 0.42), '#ff2443', 7.5, lit.top ?? true);
  if (lines[1]) tube(words(lines[1], FONT.bungee, h * 0.155, h * 0.75), '#ffc61a', 5.5, lit.bottom ?? true);
  return toTexture(c);
}

/** Blend two #rrggbb colours: t = 0 is a, 1 is b. */
function mixHex(a, b, t) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const m = (p, q) => Math.round(p + (q - p) * t);
  return `rgb(${m(x.r, y.r)},${m(x.g, y.g)},${m(x.b, y.b)})`;
}
// ----------------------------------------------------------- signage

function contrastText(hex) {
  const { r, g, b } = hexToRgb(hex);
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#121a3d' : '#ffffff';
}

/** Header sign that sits on top of a shelving run. widthM/heightM are in metres. */
export function headerSignTexture(label, color, widthM, heightM) {
  const pxPerM = 360;
  const w = Math.min(2048, Math.round(widthM * pxPerM));
  const h = Math.round(heightM * pxPerM);
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, shade(color, 0.12));
  g.addColorStop(1, shade(color, -0.25));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.lineWidth = h * 0.05;
  ctx.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16);
  ctx.fillStyle = contrastText(color);
  ctx.font = `${h * 0.64}px ${FONT.bebas}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const text = label.toUpperCase();
  const copies = widthM > 3.2 ? 2 : 1;
  for (let i = 0; i < copies; i++) {
    ctx.fillText(text, (w * (i + 0.5)) / copies, h * 0.55, w / copies - h * 0.5);
  }
  return toTexture(c);
}

/** Double-sided hanging aisle marker. */
export function aisleSignTexture(number, labels) {
  const w = 768;
  const h = 300;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = BRAND.navy;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = BRAND.yellow;
  ctx.fillRect(0, 0, 150, h);
  ctx.fillStyle = BRAND.navy;
  ctx.font = `48px ${FONT.bebas}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AISLE', 75, 70);
  ctx.font = `150px ${FONT.anton}`;
  ctx.fillText(String(number), 75, 180);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  const shown = labels.slice(0, 3);
  const size = shown.length <= 1 ? 96 : shown.length === 2 ? 80 : 64;
  ctx.font = `${size}px ${FONT.bebas}`;
  shown.forEach((l, i) => {
    const y = h / 2 + (i - (shown.length - 1) / 2) * size * 0.95;
    ctx.fillText(l.toUpperCase(), 180, y + 4, w - 210);
  });
  ctx.strokeStyle = BRAND.magenta;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, w - 10, h - 10);
  return toTexture(c);
}

/** Glowing neon text on a transparent background. */
export function neonTexture(text, color, { font = FONT.monoton, size = 160, padding = 60, subtitle = null, subColor = null, subFont = FONT.righteous } = {}) {
  const probe = makeCanvas(8, 8).getContext('2d');
  probe.font = `${size}px ${font}`;
  const tw = probe.measureText(text).width;
  let sw = 0;
  const subSize = size * 0.42;
  if (subtitle) {
    probe.font = `${subSize}px ${subFont}`;
    sw = probe.measureText(subtitle).width;
  }
  const w = Math.ceil(Math.max(tw, sw) + padding * 2);
  const h = Math.ceil(size * 1.25 + (subtitle ? subSize * 1.4 : 0) + padding * 2);
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const drawGlow = (str, f, y, col) => {
    ctx.font = f;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [blur, alpha] of [[size * 0.5, 0.55], [size * 0.22, 0.8], [size * 0.08, 1]]) {
      ctx.shadowColor = col;
      ctx.shadowBlur = blur;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = col;
      ctx.fillText(str, w / 2, y);
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillText(str, w / 2, y);
  };
  const titleY = padding + size * 0.62;
  drawGlow(text, `${size}px ${font}`, titleY, color);
  if (subtitle) drawGlow(subtitle, `${subSize}px ${subFont}`, titleY + size * 0.62 + subSize * 0.8, subColor || color);
  const tex = toTexture(c);
  tex.userData.aspect = w / h;
  return tex;
}

/** Text panel with optional background — for counter fronts, return box, etc. */
export function panelTexture(lines, { w = 512, h = 256, bg = BRAND.navy, fg = '#fff', font = FONT.bebas, border = BRAND.yellow } = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = h * 0.05;
    ctx.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1);
  }
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const size = (h * (lines.length > 1 ? 0.5 : 0.62)) / lines.length;
  lines.forEach((l, i) => {
    ctx.font = `${size}px ${font}`;
    ctx.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.3, w * 0.88);
  });
  return toTexture(c);
}
