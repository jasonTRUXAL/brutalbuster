// End-to-end smoke tests: load the real store in a headless browser and walk
// through the core flows. They drive the app through the dev-only `window.__bb`
// hooks (see CLAUDE.md), stepping the simulation with __bb.advance() so results
// don't depend on frame timing. They make no assumptions about which catalog is
// loaded, so they keep working whatever the channel uploads.
//
// The store is loaded ONCE per project (desktop / phone) and the tests run in order
// on that page, resetting between them. Loading is the expensive part — CI machines
// have no GPU, so every shader compiles in software — and one load per project
// keeps the suite fast and far from its timeouts there.
import { test as base, expect } from '@playwright/test';

// The prizes the tests play for: a set of each kind, four pieces and a premium.
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const TRIANGLE = {
  asset: { version: '2.0' },
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
  buffers: [{ byteLength: 36, uri: `data:application/octet-stream;base64,${Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer).toString('base64')}` }],
};
const TEST_CUSTOM = {
  sets: ['sticker', 'pin', 'figurine'].map((type) => ({
    id: `test-${type}s`,
    name: `Test ${type}s`,
    type,
    items: ['a', 'b', 'c', 'd', 'gold'].map((x) => ({ id: `test-${type}-${x}`, name: `Test ${x}`, file: `test-${type}-${x}.${type === 'figurine' ? 'gltf' : 'png'}`, premium: x === 'gold' })),
  })),
  machines: {},
  boards: [],
  backdrops: [],
  radio: [],
};

base.describe.configure({ mode: 'serial' });

const test = base.extend({
  // one page per worker (i.e. per project), shared by every test in this file
  shared: [
    async ({ browser }, use, workerInfo) => {
      const u = workerInfo.project.use;
      const context = await browser.newContext({
        baseURL: u.baseURL,
        viewport: u.viewport,
        deviceScaleFactor: u.deviceScaleFactor,
        isMobile: u.isMobile,
        hasTouch: u.hasTouch,
        userAgent: u.userAgent,
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() !== 'error') return;
        // we block YouTube on purpose (below); ignore the resulting load failures
        if (/youtube|ytimg/.test(m.location()?.url || '') || /youtube|ytimg/.test(m.text())) return;
        errors.push(`console: ${m.text()}`);
      });
      // keep tests offline and fast: no thumbnails, no embedded player
      await page.route(/(youtube(-nocookie)?\.com|ytimg\.com)/, (route) => route.abort());
      // a prize set of each kind (the store has none of its own), with a tiny picture and model
      await page.route(/\/custom\.json(\?|$)/, (route) => route.fulfill({ json: TEST_CUSTOM }));
      await page.route(/\/custom\/test-[\w-]+\.png$/, (route) => route.fulfill({ contentType: 'image/png', body: Buffer.from(PIXEL, 'base64') }));
      await page.route(/\/custom\/test-[\w-]+\.gltf$/, (route) => route.fulfill({ json: TRIANGLE }));
      await page.goto('/?manual'); // no render loop; frames happen only in advance()
      await page.waitForFunction(() => window.__bb?.plan, null, { timeout: 90_000 });
      await use({ page, errors });
      await context.close();
    },
    { scope: 'worker', timeout: 120_000 },
  ],

  // what each test uses: the shared page, checked for errors and reset afterwards
  store: async ({ shared }, use, testInfo) => {
    const { page, errors } = shared;
    errors.length = 0;
    await use(page);
    if (testInfo.status !== testInfo.expectedStatus) {
      await testInfo.attach('screenshot', { body: await page.screenshot(), contentType: 'image/png' });
    }
    expect(errors, 'the page logged errors').toEqual([]);
    await page.evaluate(() => {
      const bb = window.__bb;
      if (bb.mode === 'inspect') bb.putBack(false);
      if (bb.mode === 'play') bb.exitPlay(false);
      if (bb.mode === 'sit') bb.standUp(false);
      bb.emptyHands(); // nothing carried, nothing in the VCR
      bb.controls.crouchToggle = false;
      // (Q asks for the mouse back, and a headless browser saying no twice switches on
      // drag-to-look, which aims with the mouse rather than the crosshair)
      bb.controls.dragLook = false;
      if (bb.graphics !== 'hd') bb.setGraphics('hd', false);
      bb.advance(1); // let any put-back / stand-up animation finish
      if (bb.mode !== 'splash') bb.setMode('walk');
    });
  },
});

/** Step the simulation by `seconds` and render once. */
const advance = (page, seconds) => page.evaluate((s) => window.__bb.advance(s), seconds);

/** Index of a tape on a genre shelf at eye level (avoids featured/endcap duplicates). */
const genreSlot = (page, videoIndex = 0) =>
  page.evaluate((vi) => {
    const { plan, catalog } = window.__bb;
    const id = catalog.videos[vi % catalog.videos.length].id;
    const i = plan.slots.findIndex((s) => s.video.id === id && s.section.kind === 'genre');
    return i >= 0 ? i : plan.slots.findIndex((s) => s.video.id === id);
  }, videoIndex);

const isPhone = (testInfo) => testInfo.project.name === 'phone';

// (the first test, while the page is as it loaded: each test's reset puts it back in HD)
test('graphics start in SD on a phone, HD on a computer, until one is chosen', async ({ store: page }, testInfo) => {
  const start = await page.evaluate(() => ({ level: window.__bb.graphics, saved: localStorage.getItem('bb.graphics'), ratio: window.__bb.renderer.getPixelRatio() }));
  expect(start).toEqual(isPhone(testInfo) ? { level: 'sd', saved: null, ratio: 1 } : { level: 'hd', saved: null, ratio: expect.any(Number) });
  await expect(page.locator('#btn-graphics')).toHaveAttribute('data-level', start.level);
});

test('splash names the store and counts the stock', async ({ store: page }) => {
  await expect(page.locator('#btn-enter')).toBeEnabled();
  const { name, count, withThumbs } = await page.evaluate(() => ({
    name: window.__bb.catalog.store.name,
    count: window.__bb.catalog.videos.length + Object.values(window.__bb.catalog.areas).reduce((n, a) => n + a.videos.length, 0),
    withThumbs: window.__bb.catalog.videos.filter((v) => v.thumb).length,
  }));
  await expect(page.locator('#splash .brand-name')).toHaveText(name);
  // counter reads a percentage while the sales floor's thumbnails load, then every room's tapes in stock
  await expect(page.locator('#splash-count')).toHaveText(withThumbs ? /^(\d+%|[\d,]+ IN STOCK)$/ : `${count.toLocaleString('en-US')} IN STOCK`);
});

test('entering the store', async ({ store: page }, testInfo) => {
  await page.locator('#btn-enter').click();
  await expect(page.locator('#splash')).toBeHidden();
  if (isPhone(testInfo)) {
    await expect(page.locator('body')).toHaveClass(/touch/);
    expect(await page.evaluate(() => window.__bb.mode)).toBe('walk'); // touch: no pointer lock
    // the two halves of the screen are labelled straight away (you haven't moved yet)
    await advance(page, 0.1);
    await expect(page.locator('#touch-guide')).toHaveCSS('opacity', '1');
    await expect(page.locator('#touch-guide .tg-move b')).toHaveText('Walk');
  } else {
    // headless browsers may refuse pointer lock, leaving the mouse free ('paused')
    await page.waitForTimeout(150);
    expect(['walk', 'paused']).toContain(await page.evaluate(() => window.__bb.mode));
    await expect(page.locator('#pause')).toHaveCount(0); // no blocking pop-up any more
  }
});

test('the prize corner is in, and nothing blocks the way in', async ({ store: page }) => {
  const r = await page.evaluate(() => {
    const { store, plan } = window.__bb;
    const RADIUS = 0.28;
    const blocked = (x, z) => store.colliders.some((c) => x > c.minX - RADIUS && x < c.maxX + RADIUS && z > c.minZ - RADIUS && z < c.maxZ + RADIUS);
    // walk from the doormat to the spawn point and on to the first aisle
    const path = [];
    for (let z = plan.D / 2 - 0.5; z > plan.zFront + 0.5; z -= 0.1) path.push([plan.door.x, z]);
    return {
      gachas: store.prizes.gachas.length,
      droppings: Boolean(store.prizes.droppings?.stall),
      spawnClear: !blocked(plan.spawn.x, plan.spawn.z),
      pathBlockedAt: path.find(([x, z]) => blocked(x, z)) || null,
    };
  });
  expect(r.gachas).toBeGreaterThan(0);
  expect(r.droppings).toBe(true);
  expect(r.spawnClear).toBe(true);
  expect(r.pathBlockedAt, 'walkway from the door into the store').toBeNull();
});

test('the rooms off the sales floor: you can walk into each one, and they render', async ({ store: page }) => {
  const r = await page.evaluate(async () => {
    const { walkFrom } = await import('/src/layout.js');
    const { store, plan } = window.__bb;
    // every collider, including the ones the builders add (prize corner, standee...)
    const walk = walkFrom(store.colliders, plan.bounds, plan.spawn);
    const { lounge, streams, extras } = plan;
    return {
      lounge: walk.reaches({ x: lounge.x1 - 1.0, z: (lounge.z0 + lounge.z1) / 2 }),
      screenSide: walk.reaches({ x: lounge.x0 + 1.0, z: lounge.screen.z }),
      streams: walk.reaches({ x: (lounge.arch.x0 + lounge.arch.x1) / 2, z: streams.z1 - 0.6 }),
      extras: walk.reaches({ x: (extras.x0 + extras.x1) / 2, z: (extras.z0 + extras.z1) / 2 }),
      rooms: Object.keys(store.annex.groups),
      screen: store.annex.lounge.screen?.name,
    };
  });
  expect(r).toEqual({ lounge: true, screenSide: true, streams: true, extras: true, rooms: ['hall', 'lounge', 'streams', 'extras'], screen: 'lounge-screen' });

  // stand behind the couches facing the screen: it draws, and the VHS logo is bouncing
  const view = await page.evaluate(() => {
    const bb = window.__bb;
    const L = bb.plan.lounge;
    bb.setMode('walk');
    bb.controls.teleport(L.x1 - 0.6, L.screen.z, Math.PI / 2, -0.05);
    const screen = bb.store.annex.lounge.projection;
    const first = screen.bounces;
    bb.advance(9.5); // long enough to cross the screen
    const gl = bb.renderer.getContext();
    const px = new Uint8Array(4);
    const seen = new Set();
    for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) {
      gl.readPixels(Math.floor((gl.drawingBufferWidth * x) / 8), Math.floor((gl.drawingBufferHeight * y) / 8), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      seen.add(`${px[0] >> 4},${px[1] >> 4},${px[2] >> 4}`);
    }
    return { colours: seen.size, glError: gl.getError(), mode: screen.mode, bounced: screen.bounces > first };
  });
  expect(view.glError).toBe(0);
  expect(view.colours, 'distinct colours sampled across the lounge').toBeGreaterThan(6);
  expect(view, 'with no tape in, the logo bounces round the screen').toMatchObject({ mode: 'logo', bounced: true });
  await page.evaluate(() => {
    const { controls, plan } = window.__bb;
    controls.teleport(plan.spawn.x, plan.spawn.z, plan.spawn.yaw, -0.04); // back to the door for the next test
  });
});

test('Streams is stocked from streams.json, a section per year', async ({ store: page }) => {
  const r = await page.evaluate(() => {
    const bb = window.__bb;
    const area = bb.catalog.areas.streams;
    const slots = bb.plan.slots.filter((s) => s.face.room === 'streams');
    const shelved = new Set(slots.map((s) => s.video.id));
    // from the front door the wing is out of sight, so it isn't drawn
    bb.controls.teleport(bb.plan.spawn.x, bb.plan.spawn.z, bb.plan.spawn.yaw, -0.04);
    bb.advance(0.1);
    const fromDoor = bb.store.annex.groups.streams.visible;
    return {
      tapes: area?.videos.length || 0,
      stocked: bb.plan.streams.stocked,
      unshelved: (area?.videos || []).filter((v) => !shelved.has(v.id)).length,
      years: bb.plan.streams.sections.filter((s) => s.kind === 'genre').map((s) => s.label),
      aisles: (area?.aisles || []).map((a) => a.name),
      fromDoor,
      directory: Boolean(document.querySelector('.dir-aisles [data-aisle="area:streams"]')),
    };
  });
  expect(r.stocked).toBe(r.tapes > 0);
  expect(r.unshelved, 'streams with no slot').toBe(0);
  expect(r.years).toEqual(r.aisles);
  expect(r.fromDoor, 'Streams drawn while out of sight').toBe(false);
  expect(r.directory).toBe(r.tapes > 0);
  test.skip(!r.tapes, 'no streams in this catalog');

  // walk to a stream and pick it up: the panel names its shelf; Streams is drawn now
  const held = await page.evaluate(() => {
    const bb = window.__bb;
    const v = bb.catalog.areas.streams.videos[0];
    bb.goToVideo(v.id);
    bb.advance(1);
    return { mode: bb.mode, title: v.title, shelf: document.querySelector('.ip-aisle .name').textContent, drawn: bb.store.annex.groups.streams.visible };
  });
  expect(held.mode).toBe('inspect');
  expect(held.shelf).toMatch(/^STREAMS · /);
  expect(held.drawn).toBe(true);
  await expect(page.locator('.ip-title')).toHaveText(held.title);
  await page.evaluate(() => {
    const bb = window.__bb;
    bb.putBack(false);
    bb.advance(1);
    bb.controls.teleport(bb.plan.spawn.x, bb.plan.spawn.z, bb.plan.spawn.yaw, -0.04); // back to the door for the next test
  });
});

test('the 3D store actually renders', async ({ store: page }) => {
  await page.evaluate(() => window.__bb.setMode('walk'));
  const colours = await page.evaluate(() => {
    window.__bb.advance(0.1);
    const gl = window.__bb.renderer.getContext();
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
    const px = new Uint8Array(4);
    const seen = new Set();
    for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) {
      gl.readPixels(Math.floor((w * x) / 8), Math.floor((h * y) / 8), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      seen.add(`${px[0] >> 4},${px[1] >> 4},${px[2] >> 4}`);
    }
    return seen.size;
  });
  expect(colours, 'distinct colours sampled across the frame').toBeGreaterThan(8);
});

test('graphics HD, SD, PS1: SD draws at the screen’s own pixels; PS1 is blocky, holds a tape, and steps back round to HD', async ({ store: page }, testInfo) => {
  /** Share of neighbouring pixels that match along a strip of carpet: high once the picture is 240 lines. */
  const blockiness = () =>
    page.evaluate(() => {
      const bb = window.__bb;
      bb.advance(0.05);
      const gl = bb.renderer.getContext();
      const n = 200;
      const px = new Uint8Array(n * 4);
      gl.readPixels(Math.floor(gl.drawingBufferWidth / 2 - n / 2), Math.floor(gl.drawingBufferHeight * 0.06), n, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let same = 0;
      for (let i = 1; i < n; i++) if (px[i * 4] === px[i * 4 - 4] && px[i * 4 + 1] === px[i * 4 - 3] && px[i * 4 + 2] === px[i * 4 - 2]) same++;
      return { same: same / (n - 1), glError: gl.getError() };
    });
  // (on a phone the button's in the hint bar, which shows once you've been still a moment)
  const toggle = async () => {
    if (!isPhone(testInfo)) return page.keyboard.press('p');
    await advance(page, 2.2);
    return page.locator('#btn-graphics').tap();
  };
  const state = () => page.evaluate(() => ({ level: window.__bb.graphics, ps1: window.__bb.ps1.enabled, saved: localStorage.getItem('bb.graphics'), ratio: window.__bb.renderer.getPixelRatio(), screen: devicePixelRatio }));
  await page.evaluate(() => {
    const bb = window.__bb;
    bb.setMode('walk');
    bb.controls.teleport(bb.plan.spawn.x, bb.plan.spawn.z - 3, 0, -0.35); // down an aisle, looking at the carpet
  });
  const normal = await blockiness();

  // HD (each test starts there) -> SD: the screen's own pixels, no more
  const hd = await state();
  await toggle();
  await expect(page.locator('#btn-graphics')).toHaveAttribute('data-level', 'sd');
  const sd = await state();
  expect([sd.level, sd.ps1, sd.saved]).toEqual(['sd', false, 'sd']);
  expect(sd.ratio).toBe(Math.min(sd.screen, 1));
  expect(hd.ratio).toBeGreaterThanOrEqual(sd.ratio);

  // SD -> PS1
  await toggle();
  await expect(page.locator('#btn-graphics')).toHaveAttribute('data-level', 'ps1');
  await expect(page.locator('#btn-graphics .gfx-level')).toHaveText('PS1');
  expect(await state()).toMatchObject({ level: 'ps1', ps1: true, saved: 'ps1', ratio: hd.ratio });
  const ps1 = await blockiness();
  expect(ps1.glError, 'WebGL error in PS1 mode').toBe(0);
  expect(ps1.same, `matching neighbours: normal ${normal.same.toFixed(2)}, PS1 ${ps1.same.toFixed(2)}`).toBeGreaterThan(Math.max(0.5, normal.same + 0.3));

  // a cover's picture is marked in its alpha (255), the design around it isn't: only the
  // picture is drawn again sharp. One cover per template, with a stand-in thumbnail.
  const mask = await page.evaluate(async () => {
    const { coverData, drawCover } = await import('/src/covers.js');
    const pic = Object.assign(document.createElement('canvas'), { width: 32, height: 18 });
    pic.getContext('2d').fillRect(0, 0, 32, 18);
    const video = window.__bb.catalog.videos[0];
    const alphaAt = (ctx, x, y) => ctx.getImageData(x, y, 1, 1).data[3];
    const out = [];
    for (let seed = 0; seed < 4; seed++) {
      const c = Object.assign(document.createElement('canvas'), { width: 160, height: 280 });
      const ctx = c.getContext('2d', { willReadFrequently: true });
      const d = { ...coverData(video, null, window.__bb.catalog.store), seed, thumb: { img: pic, crop: { sx: 0, sy: 0, sw: 32, sh: 18 } } };
      drawCover(ctx, 160, 280, d);
      // the picture sits round (80, 140) on Classic, Bleed (up top), Block and Chrome; the footer is design
      out.push([alphaAt(ctx, 80, seed === 1 ? 90 : 140), alphaAt(ctx, 80, 272)]);
    }
    return out;
  });
  for (const [picture, footer] of mask) {
    expect(picture, 'the picture is marked sharp').toBe(255);
    expect(footer, 'the design is not').toBeLessThan(255);
  }

  // the held tape goes through its own PS1 passes
  const slot = await genreSlot(page, 2);
  await page.evaluate((i) => window.__bb.pickUp(i), slot);
  await advance(page, 0.8);
  expect(await page.evaluate(() => [window.__bb.inspector.state, window.__bb.renderer.getContext().getError()])).toEqual(['held', 0]);
  await page.evaluate(() => window.__bb.putBack(false));
  await advance(page, 0.6);
  await page.evaluate(() => window.__bb.setMode('walk'));

  // PS1 -> back round to HD
  await toggle();
  await expect(page.locator('#btn-graphics')).toHaveAttribute('data-level', 'hd');
  expect(await state()).toMatchObject({ level: 'hd', ps1: false, saved: 'hd', ratio: hd.ratio });
  const back = await blockiness();
  expect(back.same).toBeLessThan(ps1.same - 0.2);
});

/** Which way the held box's front faces, in the held view (z: +1 at you, -1 away). */
const heldFacing = (page) =>
  page.evaluate(() => {
    const { inspector, camera } = window.__bb;
    return new camera.position.constructor(0, 0, 1).applyQuaternion(inspector.mesh.quaternion).z;
  });

test('pick up a tape, turn it over, put it back with Q', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'keyboard flow; touch is covered separately');
  const slot = await genreSlot(page, 3);
  const title = await page.evaluate((i) => {
    window.__bb.pickUp(i);
    return window.__bb.plan.slots[i].video.title;
  }, slot);
  await advance(page, 0.8);
  await expect(page.locator('#inspect')).toBeVisible();
  await expect(page.locator('.ip-title')).toHaveText(title);
  expect(await page.evaluate(() => window.__bb.inspector.state)).toBe('held');
  expect(await page.evaluate((i) => window.__bb.tapes.hiddenSet.has(i), slot)).toBe(true);
  // just three buttons: no Flip box or Copy link any more
  await expect(page.locator('.ip-actions [data-act]')).toHaveCount(2);
  await expect(page.locator('[data-act="flip"], [data-act="share"]')).toHaveCount(0);
  expect(await heldFacing(page)).toBeGreaterThan(0.9);

  // Space turns it round (so does a quick click on it)
  await page.keyboard.press('Space');
  await advance(page, 1);
  expect(await heldFacing(page)).toBeLessThan(-0.9);

  // dragging turns it the way the hand goes, and a flick carries on a little after letting go
  const turned = await page.evaluate(() => {
    const { inspector, advance } = window.__bb;
    inspector.dragStart();
    for (let i = 0; i < 6; i++) {
      inspector.drag(12, 0);
      advance(1 / 60);
    }
    inspector.dragEnd();
    const atRelease = inspector.turn.clone();
    advance(2.5);
    return { glided: inspector.turn.angleTo(atRelease), settled: inspector.spin.x };
  });
  expect(turned.glided, 'it glides on after you let go').toBeGreaterThan(0.05);
  expect(turned.settled, 'and then stops').toBe(0);

  await page.keyboard.press('q');
  await advance(page, 0.6);
  await expect(page.locator('#inspect')).toBeHidden();
  // (Q is a key press, so the store asks for the mouse back; headless browsers may say no)
  expect(['walk', 'paused']).toContain(await page.evaluate(() => window.__bb.mode));
  expect(await page.evaluate(() => window.__bb.inspector.state)).toBe('idle');
  expect(await page.evaluate(() => window.__bb.tapes.hiddenSet.size)).toBe(0);
});

test('the hint bar: at the bottom, once you have been still for two seconds', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'the phone has its own test below');
  // stand in front of a tape at eye level, aiming at it (as goToVideo does)
  const slot = await page.evaluate(async () => {
    const bb = window.__bb;
    const { DIM } = await import('/src/config.js');
    // (mid-way along a gondola: at the end of a run, walls and corners push you about)
    const i = bb.plan.slots.findIndex((s) => s.row === 3 && s.face.room === 'main' && s.face.kind === 'gondola' && s.col > 2);
    bb.setMode('walk');
    const p = new bb.camera.position.constructor().setFromMatrixPosition(bb.tapes.worldMatrix(i));
    const n = bb.plan.slots[i].face.n;
    bb.controls.teleport(p.x + n.x * 1.05, p.z + n.z * 1.05, Math.atan2(n.x, n.z), Math.atan2(p.y - DIM.EYE, 1.05));
    return i;
  });
  const state = () =>
    page.evaluate(() => ({ still: document.body.classList.contains('still'), show: document.querySelector('#hints').dataset.show, title: document.querySelector('.ht-title').textContent }));
  await advance(page, 0.5);
  const early = await state();
  expect(early.still, 'half a second after turning round: nothing yet').toBe(false);
  expect(early.show).toBe('target');
  await advance(page, 2);
  const late = await state();
  expect(late.still).toBe(true);
  expect(late.title).toBe(await page.evaluate((i) => window.__bb.plan.slots[i].video.title, slot));
  await expect(page.locator('#hints')).toHaveCSS('opacity', '1');
  const box = await page.locator('#hints .hint-target').boundingBox();
  expect(box.y, 'the hint bar is at the bottom of the screen').toBeGreaterThan(page.viewportSize().height * 0.75);
  // the store's buttons are in it too, under the hint; nothing's left up top but the name
  for (const id of ['#btn-find', '#btn-card', '#btn-sound', '#btn-graphics']) {
    expect((await page.locator(id).boundingBox()).y, `${id} at the bottom`).toBeGreaterThan(box.y);
  }
  await expect(page.locator('.hud-top button:visible')).toHaveCount(0); // (admin mode's is hidden)

  // walking off puts it away at once
  await page.evaluate(() => window.__bb.controls.keys.add('KeyS'));
  await advance(page, 0.3);
  await page.evaluate(() => window.__bb.controls.keys.delete('KeyS'));
  expect((await state()).still).toBe(false);
  // with nothing in front of you, it's the keys (and no Esc among them)
  await page.evaluate(() => {
    const bb = window.__bb;
    bb.controls.teleport(bb.plan.spawn.x, bb.plan.spawn.z, bb.plan.spawn.yaw, 1.1); // (looking at the ceiling)
  });
  await advance(page, 2.5);
  expect(await state()).toMatchObject({ still: true, show: 'walk' });
  await expect(page.locator('#hints .hint-keys.desktop-only')).toContainText('crouch');
  await expect(page.locator('#hints .hint-keys.desktop-only')).not.toContainText('Esc');
  // and while you're on the move, the buttons can't be clicked (they're hidden)
  await page.evaluate(() => window.__bb.controls.keys.add('KeyW'));
  await advance(page, 0.2);
  await page.evaluate(() => window.__bb.controls.keys.delete('KeyW'));
  await expect(page.locator('#btn-find')).toBeHidden();
});

test('the front door is locked till you take the keys from beside the VCR', async ({ store: page }) => {
  const r = await page.evaluate(() => {
    const bb = window.__bb;
    const heard = [];
    const play = bb.audio.play;
    bb.audio.play = (name) => heard.push(name);
    const toasts = () => [...document.querySelectorAll('.toast')].map((t) => t.textContent);
    const { door, D, lounge } = bb.plan;
    bb.setDoor('');
    bb.setMode('walk');
    // walking at it: it stays shut and you stay in
    bb.controls.teleport(door.x, D / 2 - 1.5, Math.PI, 0);
    bb.advance(0.1);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    for (let i = 0; i < 20; i++) bb.advance(0.1);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    bb.advance(0.1);
    const stayedIn = bb.camera.position.z < D / 2;
    const aimed = bb.aim({ x: 0, y: 0 })?.kind;
    bb.tryDoor();
    const denied = { sound: heard.includes('locked'), toast: toasts().some((t) => t.includes('locked')), state: bb.doorState };
    // over to the lounge's cabinet, looking down at the keys
    const k = lounge.keys;
    bb.controls.teleport(k.x + 1.0, k.z, Math.PI / 2, -Math.atan2(bb.camera.position.y - k.y, 1.0));
    bb.advance(0.1);
    const atKeys = bb.aim({ x: 0, y: 0 })?.kind;
    bb.takeKeys();
    bb.advance(0.1);
    const took = { sound: heard.includes('keys'), toast: toasts().some((t) => t.includes('KEYS ACQUIRED')), gone: bb.keys.taken, state: bb.doorState };
    // back to the door: unlock it, and it opens by itself from then on
    bb.controls.teleport(door.x, D / 2 - 1.5, Math.PI, 0);
    bb.advance(0.1);
    bb.tryDoor();
    const unlocked = { sound: heard.includes('unlock'), state: bb.doorState, locked: bb.store.doors.locked };
    bb.audio.play = play;
    return { stayedIn, aimed, denied, atKeys, took, unlocked };
  });
  expect(r.stayedIn, 'walked through the locked door').toBe(true);
  expect(r.aimed, 'the locked door is something to click').toBe('door');
  expect(r.denied).toEqual({ sound: true, toast: true, state: '' });
  expect(r.atKeys, 'aiming at the keys').toBe('keys');
  expect(r.took).toEqual({ sound: true, toast: true, gone: true, state: 'keys' });
  expect(r.unlocked).toEqual({ sound: true, state: 'open', locked: false });
});

test('out of the front door to your car: get in, put a prize on the dash, get out with Q', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same on phone');
  // walk straight out of the door (the doors swing open)
  const out = await page.evaluate(() => {
    const bb = window.__bb;
    const { door, D } = bb.plan;
    bb.setDoor('open');
    bb.setMode('walk');
    bb.controls.teleport(door.x, D / 2 - 1.5, Math.PI, 0);
    bb.advance(0.1);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    for (let i = 0; i < 25; i++) bb.advance(0.1);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    bb.advance(0.1);
    return { out: bb.camera.position.z - D / 2, visible: [...bb.culling.visible] };
  });
  expect(out.out, 'walked out onto the lot').toBeGreaterThan(2);
  expect(out.visible).toContain('outside');
  expect(out.visible, 'from outside, only the rooms just off the sales floor').not.toContain('streams');
  // a prize won: it's yours to put on show
  const aimed = await page.evaluate(() => {
    const bb = window.__bb;
    // (a prize drawn in code, so the test needs no uploaded model)
    const prize = { id: 'test-figurine', name: 'Burger figurine', type: 'figurine', filler: 'burger' };
    bb.known.set(prize.id, prize);
    bb.collection.add(prize);
    const car = bb.store.car;
    bb.controls.teleport(car.position.x - 2.4, car.position.z + 1.5, -Math.PI / 2 + 0.5, -0.15); // beside it, looking at it
    bb.advance(0.1);
    return { kind: bb.target?.kind, title: document.querySelector('.ht-title').textContent, at: bb.camera.position.toArray() };
  });
  expect(aimed).toMatchObject({ kind: 'car', title: 'Your car' });
  await page.keyboard.press('KeyE');
  await advance(page, 1.3);
  expect(await page.evaluate(() => window.__bb.mode)).toBe('car');
  // the tray: tap the burger, and a ring comes up on each of the dashboard's five spots; tap one
  const burger = page.locator('#car .car-tile[data-prize="test-figurine"]');
  await burger.click();
  await expect(page.locator('#car .car-mark:not([hidden])')).toHaveCount(5);
  await page.locator('#car .car-mark[data-spot="dash-2"]').click();
  await expect.poll(() => page.evaluate(() => window.__bb.store.car.userData.spots['dash-2'].children.length)).toBe(1);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('bb.car'))), 'kept for this guest (until the browser closes)').toEqual({ 'dash-2': 'test-figurine' });
  await expect(page.locator('#car .car-marks')).toBeHidden();
  // one burger: it can't go in two places at once
  await expect(burger).toBeDisabled();
  // drag it off the dash (anywhere but a ring): it's taken down, back in the tray
  const at = await page.evaluate(() => window.__bb.dresser._screen('dash-2'));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x, at.y - 200, { steps: 6 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.__bb.decor.spots), 'taken down').toEqual({});
  await expect(burger).toBeEnabled();
  await page.locator('#car [data-view="windows"]').click();
  await advance(page, 1.3);
  await expect(page.locator('#car .cp-empty')).toContainText('No stickers yet');
  await page.keyboard.press('q');
  await advance(page, 1.3);
  const stood = await page.evaluate(() => ({ mode: window.__bb.mode, at: window.__bb.camera.position.toArray() }));
  expect(['paused', 'walk']).toContain(stood.mode);
  stood.at.forEach((v, k) => expect(v).toBeCloseTo(aimed.at[k], 3));
  await expect(page.locator('#car')).toBeHidden();
});

test("the drive-in: by day it's showtime at dusk; at night, get in your car and tonight's feature plays", async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same on phone');
  const reach = () =>
    page.evaluate(() => {
      const bb = window.__bb;
      bb.setMode('walk');
      const c = bb.store.driveIn.car.position;
      bb.controls.teleport(c.x - 2.4, c.z - 1.2, -Math.PI / 2 - 0.45, -0.2); // beside it, looking at it
      bb.advance(0.1);
      return { kind: bb.target?.kind, aisle: document.querySelector('.ht-aisle').textContent, title: document.querySelector('.ht-title').textContent };
    });
  // by day: you can sit in it, but nothing's on
  await page.evaluate(() => window.__bb.store.setPhase('day'));
  const feature = await page.evaluate(() => window.__bb.store.driveIn.feature);
  expect(feature?.youtubeId, 'a film for tonight').toBeTruthy();
  expect(await reach()).toEqual({ kind: 'drivein', aisle: 'DRIVE-IN · SHOWTIME AT DUSK', title: feature.title });
  await page.keyboard.press('KeyE');
  await advance(page, 1.3);
  await expect(page.locator('#car .pp-sub')).toContainText('Showtime at dusk');
  expect(await page.evaluate(() => window.__bb.theater.video)).toBeNull();
  await page.keyboard.press('q');
  await advance(page, 1.3);
  // at night: the film's leader counts down, then the screen opens for the player
  await page.evaluate(() => window.__bb.store.setPhase('night'));
  expect((await reach()).aisle).toBe('DRIVE-IN · NOW SHOWING');
  await page.keyboard.press('KeyE');
  await advance(page, 1.3);
  const on = await page.evaluate(() => ({ mode: window.__bb.mode, venue: window.__bb.theater.venue.id, video: window.__bb.theater.video?.id, screen: window.__bb.theater.projection.mode }));
  expect(on).toEqual({ mode: 'car', venue: 'drivein', video: feature.id, screen: 'intro' });
  // drag to look around in it, and back again
  const q0 = await page.evaluate(() => window.__bb.camera.quaternion.toArray());
  const angleFrom = () => page.evaluate((q) => window.__bb.camera.quaternion.angleTo(new window.__bb.camera.quaternion.constructor(...q)), q0);
  await page.mouse.move(300, 200);
  await page.mouse.down();
  await page.mouse.move(150, 230, { steps: 4 });
  await advance(page, 0.05);
  expect(await angleFrom(), 'turned to look out of the side').toBeGreaterThan(0.4);
  await page.mouse.move(300, 200, { steps: 4 });
  await page.mouse.up();
  await advance(page, 0.05);
  expect(await angleFrom(), 'and back').toBeLessThan(1e-3);
  await advance(page, 11); // (the leader, then the wait for a player that's blocked here)
  expect(await page.evaluate(() => window.__bb.theater.projection.mode)).toBe('video');
  await expect(page.locator('#theater iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed/);
  await page.keyboard.press('q');
  await advance(page, 1.3);
  expect(await page.evaluate(() => window.__bb.theater.video?.id), 'it plays on while you walk round the lot').toBe(feature.id);
  // back inside the store, it stops (and the lounge has the player back)
  await page.evaluate(() => {
    const bb = window.__bb;
    bb.setMode('walk');
    bb.controls.teleport(bb.plan.spawn.x, bb.plan.spawn.z, bb.plan.spawn.yaw, 0);
    bb.advance(0.1);
  });
  expect(await page.evaluate(() => window.__bb.theater.video)).toBeNull();
  expect(await page.evaluate(() => window.__bb.store.driveIn.screen.mode)).toBe('card');
});

test('the crosswalk: the traffic stops at its lines while you cross, then drives on', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same on phone');
  const cars = await page.evaluate(() => {
    const bb = window.__bb;
    bb.setMode('walk');
    const z0 = bb.plan.D / 2;
    bb.controls.teleport(3, z0 + 30.4, 0, 0); // (in the middle of the street, on the crosswalk)
    bb.advance(8);
    const crossing = bb.store.traffic.map((c) => ({ x: c.x, v: c.v, dir: c.lane.dir }));
    bb.controls.teleport(3, z0 + 44, 0, 0); // (over, on the far sidewalk)
    bb.advance(6);
    return { crossing, after: bb.store.traffic.map((c) => c.v) };
  });
  // nobody drives over the crosswalk (x 1.5 to 4.5) while you're on it, and some have stopped for you
  for (const c of cars.crossing) expect(Math.abs(c.x - 3) > 1.5 + 2.2 || c.v === 0, `a car at ${c.x.toFixed(1)}`).toBe(true);
  expect(cars.crossing.filter((c) => c.v === 0).length).toBeGreaterThan(0);
  expect(Math.min(...cars.after)).toBeGreaterThan(5);
});

test("the street can only be crossed at the crosswalk; the edge of the world darkens if you look out at it", async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same on phone');
  const got = await page.evaluate(() => {
    const bb = window.__bb;
    const c = bb.controls;
    bb.setMode('walk');
    const z0 = bb.plan.D / 2;
    const walk = (x, d, yaw, secs) => {
      c.teleport(x, z0 + d, yaw, 0);
      c.keys.add('KeyW');
      bb.advance(secs);
      c.keys.delete('KeyW');
      return bb.camera.position.z - z0;
    };
    const edge = document.getElementById('edge');
    const jaywalk = walk(-20, 23, Math.PI, 4);
    const crosswalk = walk(3, 23, Math.PI, 6);
    c.teleport(56, z0 + 37.4, -Math.PI / 2, 0); // (by the edge, looking out)
    bb.advance(2);
    const out = { shown: !edge.hidden, words: Number(edge.style.getPropertyValue('--words')) };
    c.teleport(56, z0 + 37.4, Math.PI / 2, 0); // (turned back)
    bb.advance(3);
    return { jaywalk, crosswalk, out, back: edge.hidden };
  });
  expect(got.jaywalk, 'stopped at the curb').toBeLessThan(24.4);
  expect(got.crosswalk, 'over the street on the crosswalk').toBeGreaterThan(36.4);
  expect(got.out.shown).toBe(true);
  expect(got.out.words).toBeGreaterThan(0.5);
  expect(got.back, 'gone once you turn back').toBe(true);
});

test('the door chime rings when you come up to the front door', async ({ store: page }) => {
  const rang = await page.evaluate(() => {
    const bb = window.__bb;
    const heard = [];
    const play = bb.audio.play;
    bb.audio.play = (name) => heard.push(name);
    const { door, D } = bb.plan;
    bb.setDoor('open');
    bb.setMode('walk');
    bb.controls.teleport(door.x, D / 2 - 4, 0, 0); // well into the store
    bb.advance(0.1);
    const away = heard.filter((n) => n === 'chime').length;
    bb.controls.teleport(door.x, D / 2 - 0.6, Math.PI, 0); // at the door
    bb.advance(0.1);
    bb.controls.teleport(door.x + 0.3, D / 2 - 0.7, Math.PI, 0); // (still there: once is enough)
    bb.advance(0.1);
    const atDoor = heard.filter((n) => n === 'chime').length;
    bb.controls.teleport(door.x, D / 2 - 4, 0, 0);
    bb.advance(0.1);
    bb.controls.teleport(door.x, D / 2 - 0.6, Math.PI, 0); // and back again
    bb.advance(0.1);
    const again = heard.filter((n) => n === 'chime').length;
    bb.audio.play = play;
    bb.controls.teleport(bb.plan.spawn.x, bb.plan.spawn.z, bb.plan.spawn.yaw, -0.04);
    return { away, atDoor, again };
  });
  expect(rang).toEqual({ away: 0, atDoor: 1, again: 2 });
});

test('the debug overlay: ` shows frame times, memory and the load timeline', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'a keyboard key (?debug in the address on a phone)');
  await expect(page.locator('#debug')).toBeHidden();
  await page.keyboard.press('Backquote');
  await expect(page.locator('#debug')).toBeVisible();
  for (const text of ['FPS', 'CPU', 'Draw calls', 'GPU memory', 'Downloaded', 'Loading', 'ready to enter', 'store built']) {
    await expect(page.locator('#debug')).toContainText(text);
  }
  await page.keyboard.press('Backquote');
  await expect(page.locator('#debug')).toBeHidden();
});

test('aiming at the very edge of a tape keeps it highlighted (no flicker)', async ({ store: page }) => {
  const r = await page.evaluate(async () => {
    const { tapes, plan } = window.__bb;
    const { DIM } = await import('/src/config.js');
    const V = window.__bb.camera.position.constructor;
    const i = plan.slots.findIndex((s) => s.section.kind === 'genre' && s.row === 2);
    // looking along the shelf at 45 degrees, at the tape's front face 4mm in from its side
    const m = tapes.worldMatrix(i);
    const edge = new V(DIM.CASE_W / 2 - 0.004, 0, DIM.CASE_D / 2).applyMatrix4(m);
    const eye = new V(DIM.CASE_W / 2 - 0.004 + 0.7, 0, DIM.CASE_D / 2 + 0.7).applyMatrix4(m);
    const ray = { origin: eye, direction: edge.clone().sub(eye).normalize() };
    tapes.setHover(-1);
    const before = tapes.hit(ray, 3)?.index;
    tapes.setHover(i); // it slides out under the crosshair, and from this angle, out from under it
    // (the old aim test only tried the slid-out position: try just that)
    const kept = [tapes.inverse[i], tapes.base[i]];
    [tapes.inverse[i], tapes.base[i]] = [tapes.hoverInverse, tapes.hoverMatrix];
    const slidOnly = tapes.hit(ray, 3)?.index;
    [tapes.inverse[i], tapes.base[i]] = kept;
    const after = tapes.hit(ray, 3)?.index;
    tapes.setHover(-1);
    return { i, before, slidOnly, after };
  });
  expect(r.before).toBe(r.i);
  expect(r.slidOnly, 'slid out, the tape is clear of the ray (this was the flicker)').not.toBe(r.i);
  expect(r.after, 'but it still counts as aimed at').toBe(r.i);
});

test('a tape in your hands is in the address bar (held or carried), to copy and share', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same on a phone');
  const tapeInUrl = () => new URL(page.url()).searchParams.get('tape');
  const slot = await genreSlot(page, 2);
  const id = await page.evaluate((i) => {
    window.__bb.pickUp(i);
    return window.__bb.plan.slots[i].video.id;
  }, slot);
  await advance(page, 0.8);
  expect(tapeInUrl()).toBe(id);
  expect(new URL(page.url()).searchParams.has('manual')).toBe(true); // other settings kept
  await page.locator('[data-act="back"]').click();
  await advance(page, 0.6);
  expect(tapeInUrl()).toBeNull();

  // grab one and walk off with it: it stays in the address until it's out of your hands
  const linked = await page.evaluate(() => {
    const bb = window.__bb;
    const i = bb.plan.slots.findIndex((s) => s.section.kind === 'genre' && s.video.youtubeId);
    bb.pickUp(i);
    bb.advance(0.8);
    bb.grab();
    bb.setMode('walk');
    return bb.plan.slots[i].video.id;
  });
  expect(tapeInUrl()).toBe(linked);
  await page.evaluate(() => window.__bb.emptyHands());
  expect(tapeInUrl()).toBeNull();
});

test('Streams: a Full Playthrough box, on its own shelf, holds the tape', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same panel on a phone');
  const r = await page.evaluate(() => {
    const bb = window.__bb;
    return {
      order: bb.plan.boxes.map((b) => b.boxSet.videos[0].id),
      wanted: bb.catalog.areas.streams.playthroughs.map((v) => v.id),
      shelves: [...new Set(bb.plan.boxes.map((b) => b.section.label))],
      first: bb.plan.streams.sections[0]?.label,
    };
  });
  test.skip(!r.wanted.length, 'this catalog has no Full Playthroughs');
  expect(r.order, 'a box each, in the playlist order').toEqual(r.wanted);
  expect(r.shelves).toEqual(['Full Playthroughs']);
  expect(r.first, 'the first shelf through the archway').toBe('Full Playthroughs');

  const title = await page.evaluate(() => window.__bb.plan.boxes[0].boxSet.videos[0].title);
  await page.evaluate(() => window.__bb.openBox(0));
  await advance(page, 0.8);
  await expect(page.locator('.ip-title')).toHaveText(title);
  await expect(page.locator('.ip-aisle .name')).toHaveText('STREAMS · FULL PLAYTHROUGHS');
  await expect(page.locator('.ip-set')).toBeHidden(); // (one tape in the box: nothing to swap)

  // the same video is on the shelf by itself too, and Find a tape goes to that one
  const single = await page.evaluate(() => {
    const bb = window.__bb;
    bb.putBack(false);
    bb.advance(1);
    const v = bb.plan.boxes[0].boxSet.videos[0];
    const loose = bb.plan.slots.some((s) => !s.box && s.video === v && s.section.kind === 'genre');
    bb.goToVideo(v.id);
    bb.advance(0.8);
    return { loose, held: bb.inspector.video.id, wanted: v.id, fromBox: Boolean(bb.plan.slots[bb.inspector.slot].box) };
  });
  expect(single.loose, 'the playthrough is shelved in its year too').toBe(true);
  expect(single).toMatchObject({ held: single.wanted, fromBox: false });
});

test('the membership card: tokens for the visit, opened with M, closed with Q', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'the token chip is the same on a phone');
  const tokens = await page.evaluate(() => window.__bb.member.state.tokens);
  expect(tokens).toBeGreaterThan(0); // (entering paid the welcome and the day's visit)
  await expect(page.locator('.token-count')).toHaveText(String(tokens));
  await page.keyboard.press('m');
  await expect(page.locator('#card')).toBeVisible();
  await expect(page.locator('.mc-token-count')).toHaveText(String(tokens));
  await expect(page.locator('.cp-stamps i.on')).toHaveCount(1);
  await page.keyboard.press('q');
  await expect(page.locator('#card')).toBeHidden();
});

test('rentals: the drop box, checking out at the counter, on time and late', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same prompts on a phone');
  const result = await page.evaluate(() => {
    const bb = window.__bb;
    const grabOne = (after) => {
      const i = bb.plan.slots.findIndex((s, j) => j > after && s.section.kind === 'genre' && s.video.youtubeId);
      bb.pickUp(i);
      bb.advance(0.7);
      bb.grab();
      bb.setMode('walk'); // (a grab without a click leaves the mouse free: 'paused')
      bb.advance(0.6);
      return i;
    };
    const tokens = bb.member.state.tokens;
    const first = grabOne(3);
    const d = bb.store.dropBox;
    bb.controls.teleport(d.x, d.z - 0.9, Math.PI, -0.3);
    bb.advance(0.1);
    const atBox = bb.target?.kind;
    bb.returnTape();
    bb.advance(0.5);
    const returned = { carried: Boolean(bb.carried), onShelf: !bb.tapes.hiddenSet.has(first), tokens: bb.member.state.tokens - tokens };
    grabOne(30);
    const r = bb.store.register;
    bb.controls.teleport(r.front - 0.9, r.z, -Math.PI / 2, -0.15);
    bb.advance(0.1);
    const atCounter = bb.target?.kind;
    bb.checkOut();
    return { atBox, returned, atCounter, mode: bb.mode, carrying: Boolean(bb.carried), rental: bb.member.rental?.slot === bb.carried?.slot };
  });
  expect(result.atBox).toBe('return');
  expect(result.returned, 'not rented: no tokens').toEqual({ carried: false, onShelf: true, tokens: 0 });
  expect(result.atCounter).toBe('checkout');
  expect(result.mode).toBe('receipt');
  expect(result.carrying).toBe(true); // (you rented it: it's still yours)
  expect(result.rental).toBe(true);
  await expect(page.locator('#receipt .slip-body')).toContainText('DUE BACK');
  await page.keyboard.press('Escape'); // (Esc still closes things, mouse-free)
  await expect(page.locator('#receipt')).toBeHidden();

  const later = await page.evaluate(() => {
    const bb = window.__bb;
    bb.setMode('walk');
    bb.advance(0.1);
    const atCounter = bb.target?.kind; // (rented already: off to the VCR or the drop box)
    const slot = bb.carried.slot;
    // the next visit: it's in your hands
    bb.emptyHands(); // (drops the rental too: rent it again, as if from last visit)
    bb.member.checkout(bb.plan.slots[slot].video, slot);
    bb.restoreRental();
    const restored = bb.carried?.slot === slot && bb.tapes.hiddenSet.has(slot);
    const d = bb.store.dropBox;
    bb.controls.teleport(d.x, d.z - 0.9, Math.PI, -0.3);
    bb.advance(0.1);
    let tokens = bb.member.state.tokens;
    bb.returnTape();
    const onTime = bb.member.state.tokens - tokens;
    // late: past 11:59:59 PM the day after
    bb.member.checkout(bb.plan.slots[slot].video, slot);
    bb.member.state.rental.due = Date.now() - 1000;
    bb.restoreRental();
    // overdue: the register's screen says so, and the clerk, when you come up to the counter
    const r = bb.store.register;
    bb.controls.teleport(r.front - 0.9, r.z, -Math.PI / 2, -0.15);
    bb.advance(6);
    const reminded = { aisle: document.querySelector('.ht-aisle').textContent, clerk: [...document.querySelectorAll('.toast')].some((t) => t.textContent.startsWith('CLERK')) };
    bb.controls.teleport(d.x, d.z - 0.9, Math.PI, -0.3);
    bb.advance(0.1);
    tokens = bb.member.state.tokens;
    bb.returnTape();
    // (read here: a notice lasts 4 s of real time, and on a slow runner with software GL one frame can take that long)
    const lateNote = [...document.querySelectorAll('.toast')].some((t) => t.textContent.startsWith('LATE RETURN'));
    return { atCounter, restored, onTime, reminded, late: bb.member.state.tokens - tokens, lateNote, rental: bb.member.rental, onShelf: !bb.tapes.hiddenSet.has(slot) };
  });
  expect(later).toEqual({ atCounter: 'rented', restored: true, onTime: 1, reminded: { aisle: 'CHECKOUT · OVERDUE', clerk: true }, late: 0, lateNote: true, rental: null, onShelf: true });
});

test('sound: starts with the click on Enter; N turns it off and on', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'the chip is the same on a phone');
  const started = await page.evaluate(() => window.__bb.audio.started);
  test.skip(!started, 'no Web Audio in this browser');
  const before = await page.evaluate(() => window.__bb.audio.enabled);
  await page.keyboard.press('n');
  await expect(page.locator('#btn-sound')).toHaveAttribute('aria-pressed', String(!before));
  await page.keyboard.press('n');
  await expect(page.locator('#btn-sound')).toHaveAttribute('aria-pressed', String(before));
  await page.evaluate(() => ['chime', 'pickup', 'vcr', 'dropbox', 'register', 'token', 'prize'].forEach((n) => window.__bb.audio.play(n)));
});

test('find a tape in the directory and walk to it', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'covered by the touch test');
  const title = await page.evaluate(() => window.__bb.catalog.videos[5 % window.__bb.catalog.videos.length].title);
  await page.keyboard.press('f');
  await expect(page.locator('#directory')).toBeVisible();
  await page.locator('#directory input').fill(title);
  await page.locator('.dir-item').first().click();
  await advance(page, 0.8);
  await expect(page.locator('#directory')).toBeHidden();
  await expect(page.locator('.ip-title')).toHaveText(title);
  // we were teleported to stand in front of it
  const dist = await page.evaluate(() => {
    const { camera, inspector } = window.__bb;
    const m = window.__bb.tapes.worldMatrix(inspector.slot).elements;
    return Math.hypot(camera.position.x - m[12], camera.position.z - m[14]);
  });
  expect(dist).toBeLessThan(1.5);
});

/**
 * The canvas's alpha at the middle of the lounge screen, after a frame (0 = see-through,
 * where the YouTube player behind shows).
 */
const screenAlpha = (page) =>
  page.evaluate(() => {
    const bb = window.__bb;
    const s = bb.plan.lounge.screen;
    bb.advance(0.05);
    const p = new bb.camera.position.constructor(s.x - 0.03, s.y, s.z).project(bb.camera);
    const gl = bb.renderer.getContext();
    const px = new Uint8Array(4);
    gl.readPixels(Math.round(((p.x + 1) / 2) * gl.drawingBufferWidth), Math.round(((p.y + 1) / 2) * gl.drawingBufferHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px[3];
  });

test('Grab a tape, carry it to the lounge VCR, and it plays on the big screen', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same flow on phone');
  const slot = await genreSlot(page, 1);
  const linked = await page.evaluate((i) => {
    const v = window.__bb.plan.slots[i].video;
    v.youtubeId ??= 'dQw4w9WgXcQ'; // link the tape in memory only
    window.__bb.pickUp(i);
    return v.youtubeId;
  }, slot);
  await advance(page, 0.8);
  await expect(page.locator('#inspect .ip-yt')).toHaveAttribute('href', `https://www.youtube.com/watch?v=${linked}`);
  await page.locator('[data-act="grab"]').click();
  await advance(page, 0.6);
  const carrying = await page.evaluate((i) => {
    const bb = window.__bb;
    bb.setMode('walk'); // (pointer lock is refused headless)
    return { carried: bb.carried?.slot, offShelf: bb.tapes.hiddenSet.has(i), inspecting: bb.inspector.active, shown: bb.inspector.carry?.mesh.visible };
  }, slot);
  expect(carrying).toEqual({ carried: slot, offShelf: true, inspecting: false, shown: true });

  // not rented yet: the VCR sends you to the register
  const unrented = await page.evaluate(() => {
    const bb = window.__bb;
    const L = bb.plan.lounge;
    bb.controls.teleport(L.cabinet.x + L.cabinet.d / 2 + 0.55, L.vcr.z, Math.PI / 2, -0.3);
    bb.advance(0.1);
    const kind = bb.target?.kind;
    const act = document.querySelector('.ht-act').textContent;
    bb.insertTape();
    bb.member.checkout(bb.carried.video, bb.carried.slot); // (rented: the counter's tested on its own)
    return { kind, act, inVcr: bb.inVcr };
  });
  expect(unrented).toEqual({ kind: 'vcrlocked', act: 'Visit register', inVcr: null });

  // walk into the lounge: nothing's said until you're close to the VCR
  const stand = (where) =>
    page.evaluate((w) => {
      const bb = window.__bb;
      const L = bb.plan.lounge;
      // (behind the couches looking at the screen; at the VCR looking down at it)
      const at = { couches: [L.x1 - 0.8, L.screen.z, 0], vcr: [L.cabinet.x + L.cabinet.d / 2 + 0.55, L.vcr.z, -0.3] }[w];
      bb.controls.teleport(at[0], at[1], Math.PI / 2, at[2]);
      bb.advance(0.1);
      return document.querySelector('#hints').dataset.show === 'target' ? document.querySelector('.ht-aisle').textContent : null;
    }, where);
  expect(await stand('couches')).toBeNull();
  expect(await stand('vcr')).toBe('VCR');

  // The player was set up while the store loaded, and putting a tape in adds nothing to
  // the page (adding a frame mid-click can make the browser let go of the mouse).
  const player = page.locator('#theater iframe');
  await expect(player).toHaveCount(1);
  expect(await player.evaluate((f) => f.inert), "the player can't take the focus (and the mouse with it)").toBe(true);

  // put it in: the VCR's intro (black, static while it tracks, the tape's details), then
  // the picture, with the player behind the canvas
  await page.keyboard.press('KeyE');
  await advance(page, 0.05);
  await expect(player).toHaveCount(1);
  const screen = () =>
    page.evaluate(() => {
      const bb = window.__bb;
      return { mode: bb.store.annex.lounge.projection.mode, vcr: bb.store.annex.lounge.vcr.text, player: document.querySelector('#theater').style.visibility };
    });
  const playing = await page.evaluate(() => {
    const bb = window.__bb;
    return { inVcr: bb.inVcr?.video.youtubeId, carried: bb.carried, screen: bb.store.annex.lounge.projection.mode };
  });
  expect(playing).toEqual({ inVcr: linked, carried: null, screen: 'intro' });
  await advance(page, 5);
  expect(await screen(), 'five seconds in: still the intro, the player hidden').toEqual({ mode: 'intro', vcr: 'LOAD', player: 'hidden' });
  // (YouTube is blocked here, so the player never answers: the tape is loaded into it,
  // playing, and shown after a wait)
  await advance(page, 2.5);
  expect((await screen()).mode).toBe('wait');
  await expect(player).toHaveAttribute('src', new RegExp(`youtube-nocookie\\.com/embed/${linked}\\?autoplay=1`));
  await advance(page, 3.5);
  expect(await screen()).toEqual({ mode: 'video', vcr: expect.stringMatching(/^0:00:0\d$/), player: '' }); // (the counter's running)
  expect(await page.evaluate(() => window.__bb.target?.kind), 'empty-handed at the VCR, the tape can come out').toBe('eject');
  await page.evaluate(() => {
    const L = window.__bb.plan.lounge;
    window.__bb.controls.teleport(L.x1 - 0.8, L.screen.z, Math.PI / 2, -0.05);
  });
  expect(await screenAlpha(page), 'the screen is see-through over the player').toBe(0);
  await page.evaluate(() => window.__bb.setPS1(true, false));
  expect(await screenAlpha(page), 'in PS1 Mode too').toBe(0);
  await page.evaluate(() => window.__bb.setPS1(false, false));

  // empty-handed at the VCR: eject it, and you're carrying it; with another tape in your
  // hands, a full VCR takes nothing (that one goes back on its shelf, or in the drop box)
  const ejected = await page.evaluate((i) => {
    const bb = window.__bb;
    const L = bb.plan.lounge;
    const vcr = () => {
      bb.controls.teleport(L.cabinet.x + L.cabinet.d / 2 + 0.55, L.vcr.z, Math.PI / 2, -0.3);
      bb.advance(0.1);
    };
    vcr();
    bb.ejectTape();
    bb.advance(0.6);
    const out = { carried: bb.carried?.slot, inVcr: bb.inVcr, screen: bb.store.annex.lounge.projection.mode };
    bb.insertTape(); // (back in)
    const other = bb.plan.slots.findIndex((s, j) => j !== i && s.section.kind === 'genre' && s.video.youtubeId);
    bb.pickUp(other);
    bb.advance(0.8);
    bb.grab();
    bb.setMode('walk');
    vcr();
    const full = bb.target?.kind;
    bb.insertTape();
    const holding = bb.carried?.slot === other;
    bb.shelveTape();
    return { ...out, full, stillIn: bb.inVcr?.slot, holding, shelved: !bb.carried && !bb.tapes.hiddenSet.has(other) };
  }, slot);
  expect(ejected).toEqual({ carried: slot, inVcr: null, screen: 'logo', full: 'vcrfull', stillIn: slot, holding: true, shelved: true });

  // an unlinked tape can't be grabbed
  await page.evaluate(() => window.__bb.setMode('walk'));
  const unlinked = await page.evaluate(() => {
    const { plan } = window.__bb;
    const i = plan.slots.findIndex((s) => !s.video.youtubeId);
    if (i >= 0) window.__bb.pickUp(i);
    return i;
  });
  if (unlinked >= 0) {
    await advance(page, 0.8);
    await expect(page.locator('[data-act="grab"]')).toBeDisabled();
  }
});

test('sit on a lounge couch, and stand back up', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same on phone');
  const aimed = await page.evaluate(() => {
    const bb = window.__bb;
    const sofa = bb.plan.lounge.sofas[0];
    bb.setMode('walk');
    bb.controls.teleport(sofa.x, sofa.z + sofa.len / 2 + 0.9, 0, -0.5); // at the end of the couch, looking at it
    bb.advance(0.1);
    return { kind: bb.target?.kind, title: document.querySelector('.ht-title').textContent, at: bb.camera.position.toArray() };
  });
  expect(aimed).toMatchObject({ kind: 'seat', title: 'Couch' });
  await page.keyboard.press('KeyE');
  await advance(page, 1);
  const seated = await page.evaluate(() => ({ mode: window.__bb.mode, eye: window.__bb.camera.position.y }));
  expect(seated.mode).toBe('sit');
  expect(seated.eye).toBeCloseTo(1.14, 2);
  await expect(page.locator('#seat [data-act="stand"]')).toBeVisible();
  await page.keyboard.press('q');
  await advance(page, 1);
  const stood = await page.evaluate(() => ({ mode: window.__bb.mode, at: window.__bb.camera.position.toArray() }));
  expect(['paused', 'walk'], 'up off the couch (paused, or walking with drag-to-look)').toContain(stood.mode);
  stood.at.forEach((v, k) => expect(v).toBeCloseTo(aimed.at[k], 3));
  await expect(page.locator('#seat')).toBeHidden();
});

test("the VCR's remote: on the couch or at the VCR, R / Space / T", async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same on phone');
  // a tape playing, with the player standing in for YouTube (blocked here): it records
  // what it's told
  await page.evaluate(() => {
    const bb = window.__bb;
    const v = bb.plan.slots.find((s) => s.video.youtubeId).video;
    bb.theater.insert(v);
    bb.advance(11);
  });
  await page.waitForTimeout(800); // (the blocked page loads, and the player starts over saying hello)
  await page.evaluate(() => {
    const bb = window.__bb;
    Object.assign(bb.theater, { heard: true, fallback: false, sent: [] });
    bb.theater._post = (m) => m.func !== 'setVolume' && bb.theater.sent.push(m.func || m.event); // (the volume follows you)
    bb.setMode('walk');
    const L = bb.plan.lounge;
    bb.controls.teleport(L.x1 - 0.8, L.screen.z, Math.PI / 2, 0);
    bb.advance(0.1);
  });
  expect(await page.evaluate(() => window.__bb.remoteShown), 'away from the VCR, standing: no remote').toBe(false);
  await page.evaluate(() => {
    const bb = window.__bb;
    bb.sitDown(bb.plan.lounge.seats[1]);
    bb.advance(1);
  });
  await expect(page.locator('#remote')).toBeVisible();
  await page.keyboard.press('KeyR');
  await page.keyboard.press('ArrowLeft'); // (on the couch, like YouTube)
  await page.keyboard.press('Space');
  await page.keyboard.press('KeyT');
  await page.evaluate(() => window.__bb.advance(0.05));
  await expect(page.locator('[data-remote="pause"]')).toHaveAttribute('aria-label', 'Play');
  await expect(page.locator('[data-remote="subtitles"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-remote="pause"]').click();
  await page.locator('[data-remote="subtitles"]').click();
  const sent = await page.evaluate(() => window.__bb.theater.sent);
  expect(sent).toEqual(['seekTo', 'seekTo', 'pauseVideo', 'loadModule', 'playVideo', 'unloadModule']);
  expect(await page.evaluate(() => window.__bb.mode), 'the arrow key rewound, it didn’t stand you up').toBe('sit');

  // standing at the VCR, empty-handed: the remote too
  await page.evaluate(() => {
    const bb = window.__bb;
    bb.standUp(false);
    bb.advance(1);
    bb.setMode('walk');
    const L = bb.plan.lounge;
    bb.controls.teleport(L.cabinet.x + L.cabinet.d / 2 + 0.7, L.vcr.z, Math.PI / 2, -0.3);
    bb.advance(0.1);
  });
  await expect(page.locator('#remote')).toBeVisible();
  await page.evaluate(() => delete window.__bb.theater._post); // (the real one back)
});

test('eject part way through: the tape picks up there next time, and ⏮ starts it over', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same on phone');
  await page.waitForTimeout(800); // (the blocked player page settles after the last test's reset)
  // a rented tape in the VCR; YouTube's blocked here, so the test answers for the player
  // (the same messages its embed sends) and records what the store tells it
  const id = await page.evaluate(() => {
    const bb = window.__bb;
    const frame = document.querySelector('#theater iframe').contentWindow;
    window.__say = (data) => window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data), source: frame }));
    bb.theater.sent = [];
    bb.theater._post = (m) => m.func !== 'setVolume' && m.event !== 'listening' && bb.theater.sent.push([m.func, ...(m.args || [])]);
    const slot = bb.plan.slots.findIndex((s) => s.section.kind === 'genre' && s.video.youtubeId);
    bb.pickUp(slot);
    bb.advance(0.8);
    bb.grab();
    bb.setMode('walk');
    bb.member.checkout(bb.carried.video, bb.carried.slot);
    const L = bb.plan.lounge;
    bb.controls.teleport(L.cabinet.x + L.cabinet.d / 2 + 0.55, L.vcr.z, Math.PI / 2, -0.3);
    bb.advance(0.1);
    bb.insertTape();
    return bb.inVcr.video.youtubeId;
  });
  /** Through the VCR's intro until the player says it's playing. */
  const play = () =>
    page.evaluate(() => {
      const bb = window.__bb;
      window.__say({ event: 'initialDelivery', info: {} }); // (hello: it's listening)
      bb.advance(7.2);
      window.__say({ event: 'onStateChange', info: 1 });
      bb.advance(0.1);
      return bb.theater.stage;
    });
  expect(await play()).toBe('playing');
  // twelve and a half minutes in, take it out: remembered (for a guest, until the browser closes)
  const ejected = await page.evaluate(() => {
    const bb = window.__bb;
    window.__say({ event: 'infoDelivery', info: { currentTime: 754.6, duration: 3600 } });
    bb.advance(0.1);
    bb.ejectTape();
    return { carried: Boolean(bb.carried), screen: bb.store.annex.lounge.projection.mode, kept: JSON.parse(sessionStorage.getItem('bb.tapes')) };
  });
  expect(ejected).toEqual({ carried: true, screen: 'logo', kept: { [id]: 754 } });

  // back in: the intro says where it picks up, the player's told to start there, and the
  // VCR's counter carries on from it
  const resumed = await page.evaluate(() => {
    const bb = window.__bb;
    bb.theater.sent = [];
    bb.insertTape();
    return { lines: bb.store.annex.lounge.projection.intro.info.lines, sent: bb.theater.sent };
  });
  expect(resumed.lines).toContain('RESUMING AT 0:12:34');
  expect(resumed.sent).toEqual([['cueVideoById', { videoId: id, startSeconds: 754 }]]);
  expect(await play()).toBe('playing');
  expect(await page.evaluate(() => window.__bb.store.annex.lounge.vcr.text)).toBe('0:12:34');

  // the remote's ⏮ (or 0): back to the start
  await expect(page.locator('[data-remote="start"]')).toBeVisible();
  await page.locator('[data-remote="start"]').click();
  await page.keyboard.press('Digit0');
  expect(await page.evaluate(() => window.__bb.theater.sent.filter((s) => s[0] === 'seekTo'))).toEqual([
    ['seekTo', 0, true],
    ['seekTo', 0, true],
  ]);

  // played to the end: it stays in the VCR, and next time it starts from the beginning
  const ended = await page.evaluate(() => {
    const bb = window.__bb;
    window.__say({ event: 'infoDelivery', info: { currentTime: 3599, duration: 3600 } });
    window.__say({ event: 'onStateChange', info: 0 });
    bb.advance(0.1);
    const out = { inVcr: Boolean(bb.inVcr), kept: sessionStorage.getItem('bb.tapes'), from: bb.theater.bookmarks.resumeAt(bb.inVcr.video.youtubeId) };
    delete bb.theater._post; // (the real one back)
    delete window.__say;
    return out;
  });
  expect(ended).toEqual({ inVcr: true, kept: null, from: 0 });
});

test('the mouse is captured with plain pointer lock, not raw input', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'no pointer lock on a touchscreen');
  // (raw input lets the hidden cursor drift to the screen edge on Windows, where the
  // taskbar can take a click: see CLAUDE.md)
  const asked = await page.evaluate(() => {
    const { controls } = window.__bb;
    const dom = controls.dom;
    const was = { dragLook: controls.dragLook, request: dom.requestPointerLock };
    const calls = [];
    dom.requestPointerLock = (...args) => {
      calls.push(args);
      return Promise.resolve();
    };
    controls.dragLook = false;
    controls.lock();
    dom.requestPointerLock = was.request;
    controls.dragLook = was.dragLook;
    return calls;
  });
  expect(asked).toEqual([[]]);
});

test('crouching: hold C (a toggle on a touchscreen)', async ({ store: page }, testInfo) => {
  await page.evaluate(() => {
    const bb = window.__bb;
    bb.setMode('walk');
    const s = bb.plan.spawn;
    bb.controls.teleport(s.x, s.z, s.yaw, 0);
    bb.advance(0.5);
  });
  const eye = () => page.evaluate(() => window.__bb.camera.position.y);
  expect(await eye()).toBeCloseTo(1.62, 2);
  // (on a phone, Crouch is in the hint bar: still for a moment, it shows; and tapping it
  // doesn't count as moving, so it stays up to tap again)
  if (isPhone(testInfo)) {
    await advance(page, 2.2);
    await page.locator('#btn-crouch').tap();
  } else await page.keyboard.down('KeyC');
  await advance(page, 1);
  expect(await eye()).toBeCloseTo(1.02, 2);
  if (isPhone(testInfo)) await page.locator('#btn-crouch').tap();
  else await page.keyboard.up('KeyC');
  await advance(page, 1);
  expect(await eye()).toBeCloseTo(1.62, 2);
});

test('phone: the halves are labelled until you have walked and looked', async ({ store: page }, testInfo) => {
  test.skip(!isPhone(testInfo), 'phone only');
  const vp = page.viewportSize();
  /** Drag a finger across the canvas from (x, y) by (dx, dy). */
  const swipe = (x, y, dx, dy) =>
    page.evaluate(
      ([x, y, dx, dy]) => {
        const canvas = document.getElementById('scene');
        const touch = (cx, cy) => new Touch({ identifier: 7, target: canvas, clientX: cx, clientY: cy });
        const fire = (type, t) => canvas.dispatchEvent(new TouchEvent(type, { changedTouches: [t], touches: type === 'touchend' ? [] : [t], bubbles: true, cancelable: true }));
        fire('touchstart', touch(x, y));
        for (let k = 1; k <= 6; k++) fire('touchmove', touch(x + (dx * k) / 6, y + (dy * k) / 6));
        fire('touchend', touch(x + dx, y + dy));
      },
      [x, y, dx, dy],
    );
  await page.evaluate(() => window.__bb.setMode('walk'));
  await advance(page, 2.5);
  const learned = () => page.evaluate(() => document.body.classList.contains('touch-learned'));
  expect(await learned()).toBe(false);
  await expect(page.locator('#touch-guide')).toHaveCSS('opacity', '1');
  await swipe(vp.width * 0.2, vp.height * 0.7, 0, -50); // walk
  await advance(page, 0.1);
  expect(await learned(), 'walked, not looked yet').toBe(false);
  await swipe(vp.width * 0.7, vp.height * 0.5, 80, 0); // look
  await advance(page, 2.5);
  expect(await learned()).toBe(true);
  await expect(page.locator('#touch-guide')).toHaveCSS('opacity', '0');
  // from then on, being still brings up the hint bar's one line instead
  expect(await page.evaluate(() => document.querySelector('#hints').dataset.show)).toBe('walk');
  await expect(page.locator('#hints .hint-keys.touch-only')).toContainText('Tap a tape');
});

test('phone: pick up a tape, panel at the bottom, put it back', async ({ store: page }, testInfo) => {
  test.skip(!isPhone(testInfo), 'phone only');
  const slot = await genreSlot(page, 2);
  await page.evaluate((i) => window.__bb.goToVideo(window.__bb.plan.slots[i].video.id), slot);
  await advance(page, 0.8);
  const panel = await page.locator('.inspect-panel').boundingBox();
  const viewport = page.viewportSize();
  expect(panel.y).toBeGreaterThan(viewport.height * 0.4);
  await expect(page.locator('[data-act="back"] kbd')).toBeHidden();
  await page.locator('[data-act="back"]').click();
  await advance(page, 0.6);
  expect(await page.evaluate(() => window.__bb.mode)).toBe('walk');
});

// ------------------------------------------------------------------ prize corner

/** Stand `back` metres in front of a machine, looking at it. */
const faceMachine = (page, kind, back = 1.3) =>
  page.evaluate(
    ([k, d]) => {
      const bb = window.__bb;
      const game = bb.arcade.games.find((g) => g.kind === k);
      if (bb.member.state.tokens < 40) bb.member.earn(40, 'test', 'tokens to play with', Date.now()); // (a play costs tokens)
      const V = bb.camera.position.constructor;
      const m = game.refs.machine || game.refs.stall;
      const at = m.localToWorld(new V(0, 0, d));
      const c = m.localToWorld(new V(0, 0, 0));
      bb.setMode('walk');
      bb.controls.teleport(at.x, at.z, Math.atan2(-(c.x - at.x), -(c.z - at.z)), -0.3);
      bb.advance(0.05);
      return game.title;
    },
    [kind, back],
  );

test('gacha: crouch down, turn the crank, get a capsule, stand up', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'touch version below');
  const title = await faceMachine(page, 'gacha');
  await expect(page.locator('#hints .ht-act')).toHaveText('Play');
  await page.evaluate(() => {
    window.__prizes = [];
    window.addEventListener('bb:prize', (e) => window.__prizes.push(e.detail));
  });
  await page.keyboard.press('e'); // act on what the crosshair is on
  await advance(page, 0.9);
  const crouched = await page.evaluate(() => ({ mode: window.__bb.mode, seated: window.__bb.arcade.seated, eye: window.__bb.camera.position.y }));
  expect(crouched.mode).toBe('play');
  expect(crouched.seated).toBe(true);
  expect(crouched.eye).toBeLessThan(1.2); // crouched, not standing (1.62)
  await expect(page.locator('#play .pp-title')).toHaveText(title);

  const before = await page.evaluate(() => window.__bb.arcade.active.capsulesLeft);
  const tokens = await page.evaluate(() => window.__bb.member.state.tokens);
  await page.locator('#play .pp-main').click();
  expect(await page.evaluate(() => window.__bb.member.state.tokens), 'a turn costs 10 tokens').toBe(tokens - 10);
  await advance(page, 2.3);
  expect(await page.evaluate(() => window.__bb.arcade.active.state), 'the coins in, the crank turning').toBe('turning');
  await advance(page, 4.4);
  const after = await page.evaluate(() => ({ state: window.__bb.arcade.active.state, left: window.__bb.arcade.active.capsulesLeft, prizes: window.__prizes }));
  expect(after.state).toBe('done');
  expect(after.left).toBe(before - 1);
  expect(after.prizes).toHaveLength(1);
  expect(after.prizes[0].kind).toBe('capsule');
  expect(after.prizes[0].prize?.type, 'machine 1 gives stickers').toBe('sticker');
  await expect(page.locator('#play .pp-result')).toContainText('You got'); // (a prize: rewards.js; for screen readers)
  // the counts, each labelled: tokens and the set collected (today's total needs the server)
  await expect(page.locator('#play .pp-tokens')).toHaveText(String(tokens - 10));
  await expect(page.locator('#play .pp-today')).toBeHidden();
  await expect(page.locator('#play .pp-set dt')).toHaveText('Collected');

  await page.keyboard.press('q');
  await advance(page, 1);
  const stood = await page.evaluate(() => ({ mode: window.__bb.mode, busy: window.__bb.arcade.busy, eye: window.__bb.camera.position.y }));
  expect(['walk', 'paused']).toContain(stood.mode);
  expect(stood.busy).toBe(false);
  expect(stood.eye).toBeGreaterThan(1.5);
});

test('Moose Droppings: step up, aim, drop, the ball drifts down and wins a prize', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'touch play is covered by the gacha phone test (same panel)');
  await faceMachine(page, 'droppings', 1.7);
  await expect(page.locator('#hints .ht-act')).toHaveText('Play');
  await page.keyboard.press('e');
  await advance(page, 0.9);
  const info = await page.evaluate(() => {
    const g = window.__bb.arcade.active;
    return { kind: g?.kind, number: g.board.number, pattern: g.board.pattern, aim: g.aim };
  });
  expect(info.kind).toBe('droppings');
  await expect(page.locator('#play .pp-sub')).toContainText(`#${info.number}`);
  await expect(page.locator('#play .pp-sub')).toContainText(info.pattern);

  // steer the drop cup with the arrow keys
  await page.keyboard.down('ArrowRight');
  await advance(page, 0.5);
  await page.keyboard.up('ArrowRight');
  const aimed = await page.evaluate(() => window.__bb.arcade.active.aim);
  expect(aimed).toBeGreaterThan(info.aim + 0.08);
  // then drop right above the board's top nail: how far a held key steers depends on the
  // machine's key repeat, and a fixed spot can fall down a gap between nails on some days'
  // boards (2026-12-05's Chevrons let x = 0.02 through without a tink)
  await page.evaluate(() => {
    const g = window.__bb.arcade.active;
    const top = g.board.pins.filter(([x]) => Math.abs(x) < 0.2).reduce((a, p) => (p[1] > a[1] ? p : a));
    g.setAim(top[0]);
  });

  // drop: one slow ball, and it lands in a slot and announces the prize
  // (tests share one page, so use a listener of our own: earlier tests left theirs attached)
  await page.evaluate(() => {
    window.__droppingsPrizes = [];
    window.addEventListener('bb:prize', (e) => e.detail.kind === 'moose-droppings' && window.__droppingsPrizes.push(e.detail));
    window.__tinks = 0;
    window.addEventListener('bb:sound', (e) => e.detail?.name === 'nail' && window.__tinks++);
  });
  await page.locator('#play .pp-aim input').focus(); // Space still drops after you've used the slider
  await page.keyboard.press('Space');
  const landed = await page.evaluate(() => {
    const g = window.__bb.arcade.active;
    let t = 0;
    while (g.state === 'falling' && t < 12) {
      window.__bb.advance(0.25);
      t += 0.25;
    }
    return { state: g.state, t, result: g.result, prizes: window.__droppingsPrizes, slots: g.board.slots.length };
  });
  expect(landed.state).toBe('landed');
  expect(landed.t).toBeGreaterThan(1.5); // it's meant to be slow
  expect(landed.result.slot).toBeGreaterThanOrEqual(0);
  expect(landed.result.slot).toBeLessThan(landed.slots);
  expect(landed.prizes).toHaveLength(1);
  expect(landed.prizes[0]).toMatchObject({ kind: 'moose-droppings', board: info.number });
  expect(await page.evaluate(() => window.__tinks), 'a tink for the nails it hit on the way').toBeGreaterThan(0);
  await expect(page.locator('#play .pp-msg')).toContainText('!');

  // a click on the store doesn't play again (only the button, Space or Enter does)
  const drops = await page.evaluate(() => window.__bb.arcade.active.stats.drops);
  await page.mouse.click(200, 300);
  expect(await page.evaluate(() => window.__bb.arcade.active.stats.drops)).toBe(drops);

  // a fresh ball is back in the cup a moment later (the landing's shown for 3.4 s)
  await advance(page, 3.8);
  expect(await page.evaluate(() => window.__bb.arcade.active.state)).toBe('aim');

  await page.locator('#play [data-act="stand"]').click();
  await advance(page, 1);
  expect(await page.evaluate(() => window.__bb.arcade.busy)).toBe(false);
});

test('phone: tap a machine to play, tap to turn, stand up', async ({ store: page }, testInfo) => {
  test.skip(!isPhone(testInfo), 'phone only');
  await faceMachine(page, 'gacha', 1.2);
  const vp = page.viewportSize();
  await page.touchscreen.tap(vp.width / 2, vp.height / 2);
  await advance(page, 0.9);
  expect(await page.evaluate(() => window.__bb.mode)).toBe('play');
  const panel = await page.locator('#play .play-panel').boundingBox();
  expect(panel.y).toBeGreaterThan(vp.height * 0.4); // docked at the bottom on a phone
  await page.locator('#play .pp-main').tap();
  await advance(page, 6.6); // (the coins, the crank, the capsules tumbling, the drop, the reveal)
  expect(await page.evaluate(() => window.__bb.arcade.active.state)).toBe('done');
  await page.screenshot({ path: testInfo.outputPath('phone-gacha.png') });
  await page.locator('#play [data-act="stand"]').tap();
  await advance(page, 1);
  expect(await page.evaluate(() => window.__bb.mode)).toBe('walk');
});

// ------------------------------------------------------------------ admin mode

test('admin mode: Ctrl+Shift+A opens the board editor; the board checks; templates download', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'a keyboard shortcut (?admin on a phone)');
  await page.keyboard.press('Control+Shift+KeyA');
  await expect(page.locator('#admin')).toBeVisible();
  expect(await page.evaluate(() => window.__bb.mode)).toBe('admin');
  await page.locator('#admin [data-act="check"]').click();
  await expect(page.locator('.ab-result')).toContainText('Passes'); // (today's own board always does)
  await expect(page.locator('#admin [data-act="copy"]')).toBeEnabled();
  await page.locator('[data-tab="templates"]').click();
  await expect(page.locator('.at-item')).toHaveCount(5);
  await expect(page.locator('.at-item').first()).toHaveAttribute('download', 'gacha-1.png');
  // off again, so the other tests see the store as everyone does
  await page.locator('#admin [data-act="off"]').click();
  await expect(page.locator('#admin')).toBeHidden();
  await expect(page.locator('#btn-admin')).toBeHidden();
});

test('winter: the door wreaths hang on the door leaves and swing open with them', async ({ store: page }, testInfo) => {
  test.skip(isPhone(testInfo), 'same on phone');
  const r = await page.evaluate(async () => {
    const bb = window.__bb;
    const { buildSeason } = await import('/src/seasons.js');
    const { doors } = bb.store;
    const before = doors.leaves.map((l) => l.group.children.length);
    const root = new bb.scene.constructor(); // (a throwaway parent for the rest of the season)
    buildSeason({ root, plan: bb.plan, season: 'winter', colliders: [], dropBox: { x: 0 }, doors });
    const added = doors.leaves.map((l, i) => l.group.children.slice(before[i]));
    const centre = (m) => {
      m.geometry.computeBoundingBox();
      return m.geometry.boundingBox.getCenter(new bb.camera.position.constructor()).applyMatrix4(m.matrixWorld);
    };
    const { door, D } = bb.plan;
    bb.setDoor('');
    bb.controls.teleport(door.x, D / 2 - 5, Math.PI);
    bb.advance(2, 1 / 30); // (shut, from however the last test left it: 2 s of steps, one frame drawn, as CI renders in software)
    const shut = added.map((a) => centre(a[0]));
    bb.setDoor('open');
    bb.controls.teleport(door.x, D / 2 - 0.6, Math.PI);
    bb.advance(40 / 30, 1 / 30);
    const open = added.map((a) => centre(a[0]));
    // tidy up: the wreaths came on top of any the page already has
    added.flat().forEach((m) => {
      m.removeFromParent();
      m.geometry.dispose();
    });
    bb.setDoor('');
    bb.controls.teleport(door.x, D / 2 - 5, Math.PI);
    bb.advance(1 / 30);
    return { added: added.map((a) => a.length), moved: shut.map((s, i) => s.distanceTo(open[i])), inside: shut.map((s) => s.z < D / 2) };
  });
  expect(r.added, 'one batched wreath per leaf').toEqual([1, 1]);
  expect(r.inside, 'hung on the inside of the glass').toEqual([true, true]);
  for (const d of r.moved) expect(d, 'the wreath moves with its leaf').toBeGreaterThan(0.2);
});
