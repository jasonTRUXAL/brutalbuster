#!/usr/bin/env node
// Makes the site's pictures that aren't the game: the favicon's PNG and ICO copies (from
// public/favicon.svg, the membership card), the home-screen icons, and the link preview
// (public/og-image.png, 1200×630: what Discord and the like show for a shared link), a
// shot of the shop front from the lot at dusk, rendered by the real game in a browser.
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
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
/* global window, document, location, Image */ // (in the page: page.evaluate)

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = resolve(ROOT, 'public');
const what = process.argv[2] || 'all';
const channel = process.env.PW_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome');

// The shot: where the camera stands (relative to the front door, on the lot), and the time.
// (BB_SHOT='{"back":8}' overrides any of it, to try another framing)
const SHOT = { time: 'dusk', back: 8, side: 0.8, yaw: 0, pitch: 0.06, ...JSON.parse(process.env.BB_SHOT || '{}') };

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
  await page.goto(`${base}?manual&time=${SHOT.time}&season=none&people=0&catalog=_live.json&streams=_streams-live.json`);
  await page.waitForFunction(() => window.__bb?.plan, null, { timeout: 120_000 });
  await page.evaluate((shot) => {
    const bb = window.__bb;
    bb.setMode('walk');
    const { door, D } = bb.plan;
    bb.controls.teleport(door.x + shot.side, D / 2 + shot.back, shot.yaw, shot.pitch);
    bb.advance(0.5);
  }, SHOT);
  // the covers and their thumbnails come in over a few seconds (a frame now and then
  // lets them be painted and sent to the graphics card)
  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => window.__bb.advance(0.05));
    await page.waitForTimeout(250);
  }
  const b64 = await page.evaluate(async () => {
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
    g.imageSmoothingQuality = 'high';
    g.drawImage(bb.renderer.domElement, 0, 0, W, H);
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
  });
  writeFileSync(resolve(PUBLIC, 'og-image.png'), Buffer.from(b64, 'base64'));
  console.log('brand-images: public/og-image.png');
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
