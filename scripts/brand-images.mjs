#!/usr/bin/env node
// Makes the site's pictures that aren't the game: the favicon's PNG and ICO copies (from
// public/favicon.svg, the membership card), the home-screen icons, and the link preview
// (public/og-image.png, 1200×630: what Discord and the like show for a shared link), a
// three-quarter shot of the shop front at dusk, into the shop and along to the poster cases
// (the lot emptied of cars), rendered by the real game in a browser from a free camera,
// then graded (glow, vignette) with the address on it.
// The outputs are committed; run this again when the favicon or the shop front changes.
//
//   node scripts/brand-images.mjs            # both
//   node scripts/brand-images.mjs icons      # just the icons
//   node scripts/brand-images.mjs card       # just the link preview
//
// The shot uses the live store's catalogs (public/_live.json, _streams-live.json; fetched
// from brutalbuster.com if they're not there) so the windows are full of covers, and
// Edge (Chrome off Windows; PW_CHANNEL overrides) through Playwright, like the smoke tests.
import { writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
/* global window, document, location, Image */ // (in the page: page.evaluate)

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = resolve(ROOT, 'public');
const what = process.argv[2] || 'all';
const channel = process.env.PW_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome');

// The shot, from a free camera (not the player's: any height, any aim, any lens). Metres,
// relative to the front door's threshold: x along the shop front (+ is right, seen from
// the lot), y up from the ground, z out onto the lot. `at` is what it looks at, `fov` the
// lens (vertical degrees; smaller is longer), `roll` a slight dutch tilt in radians.
// `car: false` leaves your car out of the picture, `cars: false` every car.
// BB_SHOT='{"from":[…]}' overrides any of it; BB_SHOTS='[{…},{…}]' renders each as
// og-scout-N.png in BB_OUT (or the system's temp folder) instead, to compare framings.
const SHOT = { time: 'dusk', from: [7, 1.2, 10], at: [-1.3, 2.9, 0], fov: 28, roll: 0, cars: false, ...JSON.parse(process.env.BB_SHOT || '{}') };

/** An .ico holding PNGs (every browser since Vista reads them), for /favicon.ico requests. */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2); // type: icon
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head[e] = size >= 256 ? 0 : size;
    head[e + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, e + 4); // planes
    head.writeUInt16LE(32, e + 6); // bits per pixel
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

async function icons(page, base) {
  await page.goto(`${base}favicon.svg`);
  // pad: the share of the square left round the card (0: the favicon itself, transparent;
  // the home-screen icons sit on the store's navy, since phones put them on a tile)
  const render = (size, pad) =>
    page.evaluate(
      async ({ size, pad }) => {
        const img = new Image();
        img.src = location.href;
        await img.decode();
        const c = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'); // (an SVG page)
        c.width = c.height = size;
        const g = c.getContext('2d');
        if (pad) {
          g.fillStyle = '#0a0f26';
          g.fillRect(0, 0, size, size);
        }
        const inner = size * (1 - 2 * pad);
        g.drawImage(img, size * pad, size * pad, inner, inner);
        return c.toDataURL('image/png').split(',')[1];
      },
      { size, pad },
    ).then((b64) => Buffer.from(b64, 'base64'));
  const out = (name, data) => {
    writeFileSync(resolve(PUBLIC, name), data);
    console.log(`brand-images: public/${name}`);
  };
  const small = await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await render(size, 0) })));
  out('favicon.ico', ico(small));
  out('favicon-32.png', small[1].data);
  out('apple-touch-icon.png', await render(180, 0.08));
  out('icon-192.png', await render(192, 0.08));
  out('icon-512.png', await render(512, 0.08));
}

async function liveCatalogs() {
  for (const [file, name] of [['_live.json', 'catalog.json'], ['_streams-live.json', 'streams.json']]) {
    const path = resolve(PUBLIC, file);
    if (existsSync(path)) continue;
    const res = await fetch(`https://brutalbuster.com/${name}`);
    if (!res.ok) throw new Error(`fetching ${name}: ${res.status}`);
    writeFileSync(path, await res.text());
    console.log(`brand-images: saved the live ${name} as public/${file}`);
  }
}

async function card(page, base) {
  await liveCatalogs();
  const scouting = process.env.BB_SHOTS ? JSON.parse(process.env.BB_SHOTS).map((o) => ({ ...SHOT, ...o })) : null;
  const shots = scouting || [SHOT];
  await page.goto(`${base}?manual&time=${shots[0].time}&season=none&people=0&catalog=_live.json&streams=_streams-live.json`);
  await page.waitForFunction(() => window.__bb?.plan, null, { timeout: 120_000 });
  for (const [i, shot] of shots.entries()) {
    const png = await take(page, shot, i === 0);
    const out = scouting ? resolve(process.env.BB_OUT || tmpdir(), `og-scout-${i + 1}.png`) : resolve(PUBLIC, 'og-image.png');
    writeFileSync(out, png);
    console.log(`brand-images: ${scouting ? out : 'public/og-image.png'}`);
  }
}

async function take(page, shot, first) {
  await page.evaluate((shot) => {
    const bb = window.__bb;
    bb.setMode('walk');
    const { door, D } = bb.plan;
    const cam = bb.camera;
    const pos = { x: door.x + shot.from[0], y: shot.from[1], z: D / 2 + shot.from[2] };
    // (stand the player there too, so the rooms and sounds it works out are for the shot)
    bb.controls.teleport(pos.x, pos.z, 0, 0);
    // the free camera: the controls' own placing of the camera, replaced for the shot
    bb.controls._apply = () => {
      cam.position.set(pos.x, pos.y, pos.z);
      cam.up.set(Math.sin(shot.roll), Math.cos(shot.roll), 0);
      cam.lookAt(door.x + shot.at[0], shot.at[1], D / 2 + shot.at[2]);
    };
    // (car: false parks your car out of shot; cars: false, every car: the lot's and the street's)
    bb.store.car.visible = shot.car !== false && shot.cars !== false;
    for (const name of ['cars', 'car-lights']) bb.scene.getObjectByName(name).visible = shot.cars !== false;
    cam.fov = shot.fov;
    cam.updateProjectionMatrix();
    bb.store.setPhase?.(shot.time);
    bb.advance(0.5);
  }, shot);
  // the covers and their thumbnails come in over a few seconds (a frame now and then
  // lets them be painted and sent to the graphics card)
  for (let i = 0; i < (first ? 40 : 6); i++) {
    await page.evaluate(() => window.__bb.advance(0.05));
    await page.waitForTimeout(250);
  }
  const b64 = await page.evaluate(async (shot) => {
    const bb = window.__bb;
    await document.fonts.ready;
    const W = 1200;
    const H = 630;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    // (drawn straight after a frame, before the browser clears the WebGL canvas)
    bb.advance(0);
    const frame = document.createElement('canvas');
    frame.width = W;
    frame.height = H;
    const f = frame.getContext('2d');
    f.imageSmoothingQuality = 'high';
    f.drawImage(bb.renderer.domElement, 0, 0, W, H);
    // the grade: a touch more contrast and colour, the neon's glow (a blurred copy, added),
    // and a vignette, like a film still
    g.filter = 'contrast(1.08) saturate(1.15)';
    g.drawImage(frame, 0, 0);
    g.filter = 'blur(14px) brightness(1.1)';
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = shot.glow ?? 0.35;
    g.drawImage(frame, 0, 0);
    g.filter = 'none';
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    const v = g.createRadialGradient(W / 2, H * 0.45, H * 0.35, W / 2, H * 0.45, W * 0.7);
    v.addColorStop(0, 'rgba(5, 4, 16, 0)');
    v.addColorStop(1, 'rgba(5, 4, 16, 0.6)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    // a quiet line along the bottom: the address, on a fade so it reads over the asphalt
    const fade = g.createLinearGradient(0, H - 120, 0, H);
    fade.addColorStop(0, 'rgba(10, 15, 38, 0)');
    fade.addColorStop(1, 'rgba(10, 15, 38, 0.85)');
    g.fillStyle = fade;
    g.fillRect(0, H - 120, W, 120);
    g.font = '400 34px "Bebas Neue"';
    g.letterSpacing = '4px';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#ffc61a';
    g.fillText('BRUTALBUSTER.COM', 44, H - 34);
    g.font = '400 30px VT323';
    g.letterSpacing = '1px';
    g.textAlign = 'right';
    g.fillStyle = '#f4ecd8';
    g.fillText('VHS RENTALS · PRIZE CORNER · BE KIND, PLEASE REWIND', W - 44, H - 36);
    return c.toDataURL('image/png').split(',')[1];
  }, shot);
  return Buffer.from(b64, 'base64');
}

const server = await createServer({ root: ROOT, logLevel: 'warn', server: { port: 5198, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel, args: ['--ignore-gpu-blocklist'] });
try {
  // twice the pixels, scaled down when it's saved: smooth edges without the game's AA
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 });
  page.on('console', (m) => m.type() === 'error' && !/youtube|ytimg/.test(m.text()) && console.warn(`(page) ${m.text()}`));
  await page.route(/youtube(-nocookie)?\.com/, (route) => route.abort());
  if (what === 'all' || what === 'icons') await icons(page, base);
  if (what === 'all' || what === 'card') await card(page, base);
} finally {
  await browser.close();
  await server.close();
}
