import './style.css';
import * as THREE from 'three';
import { loadFonts } from './fonts.js';
import { loadCatalog, fetchCatalog, addArea, shelfName, AREAS } from './catalog.js';
import { planStore, roomAt } from './layout.js';
import { CoverAtlas } from './atlas.js';
import { TapeShelves, BoxSetShelves } from './tapes.js';
import { buildStore } from './store.js';
import { RoomCulling } from './rooms.js';
import { Theater } from './theater.js';
import { Bookmarks } from './bookmarks.js';
import { PlayerControls } from './controls.js';
import { Inspector } from './inspect.js';
import { Arcade } from './arcade.js';
import { PS1Mode } from './ps1.js';
import { coverData, loadThumb, loadSharpThumb } from './covers.js';
import { setMaxAnisotropy, setRenderer } from './textures.js';
import { DIM } from './config.js';
import { mapLimit } from './util.js';
import { UI } from './ui.js';
import { Membership, REWARDS, cardNumber } from './membership.js';
import { phaseFor, seasonFor, PHASES, SEASON_IDS, featureFor, showtime } from './calendar.js';
import { StoreAudio } from './audio.js';
import { DebugOverlay } from './debug.js';
import { loadCustom, customUrl, loadImage, live } from './custom.js';
import { storeSettings } from './store-settings.js';
import { adminEnabled, setAdminEnabled, tryBoard, AdminPanel } from './admin.js';
import { PRICES, prizeContent, prizePools, setProgress, backdropFor, Collection } from './rewards.js';
import { boardFor, dateOf, dayNumber } from './droppings-physics.js';
import { Economy } from './economy-client.js';
import { prizePicture } from './prize-models.js';
import { applyCustomArt } from './prizes.js';
import { CarSeat, CarDecor, SPOTS, dressCar, showPrizes, radioButtonAt, LOOK_VIEWS } from './car.js';
import { CarDresser } from './car-dress.js';
import { CarRadio, RadioDisplay, radioTracks } from './radio.js';
import { loadAccount, signIn, signOut } from './account.js';
import { Presence } from './presence.js';
import { STATE, tapeKey } from './presence-wire.js';
import { People, fakeCrowd, cornerCrowd, cashier } from './people.js';
import { ArrivalBell, arrivalLevel } from './arrivals.js';
import { LotCars } from './lot-cars.js';
import { SecurityMonitor } from './security-cam.js';

const ui = new UI();
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('touch', isTouch);

// The load's timeline, for the debug overlay (ms since the page was opened). The browser
// keeps 250 download timings unless asked for more; the store makes about 1,100.
performance.setResourceTimingBufferSize?.(4000);
const boot = [];
const mark = (name) => boot.push({ name, t: performance.now() });

async function main() {
  mark('page and code loaded');
  // The fonts and the catalogs download while the graphics start up (below).
  const fonts = loadFonts().then(() => mark('fonts'));

  // dev only: ?catalog=other.json (or ?streams=other.json for an area) previews an
  // alternate catalog from /public
  const params = new URLSearchParams(location.search);
  const fileFor = (param, fallback) => {
    const alt = import.meta.env.DEV && params.get(param);
    return `${import.meta.env.BASE_URL}${alt && /^[\w.-]+\.json$/.test(alt) ? alt : fallback}`;
  };
  // The other areas' catalogs (Streams) come in alongside. They're optional: without
  // one, that room's shelves stay "coming soon".
  const areaFiles = AREAS.map((a) => fetchCatalog(fileFor(a.id, a.file)).catch((err) => {
    console.warn(`[catalog] ${a.name}: ${err.message}`);
    return null;
  }));
  const customFile = loadCustom(); // your own art, prizes and boards (custom.js)
  const accountFile = loadAccount(); // who's visiting, and where their progress is kept (account.js)
  // (the splash's buttons wait for the answer, so they come up once, as they'll stay)
  accountFile.then((a) => ui.splashAccount(a, { signIn, signOut: () => signOut(a.storage) }));
  const mainFile = loadCatalog(fileFor('catalog', 'catalog.json')).then(
    (catalog) => ({ catalog }),
    (error) => ({ error }),
  );

  // ------------------------------------------------------------ renderer
  // (starting WebGL takes a few hundred ms on some machines, hence while the files come in)
  const canvas = document.getElementById('scene');
  let renderer;
  try {
    // (alpha: the lounge screen leaves the canvas see-through while a tape plays: theater.js)
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    ui.fatal('No 3D support', 'Your browser or device could not start WebGL, which the store needs.');
    return;
  }
  const HD_RATIO = Math.min(window.devicePixelRatio, isTouch ? 1.5 : 1.75); // (graphics: below)
  renderer.setPixelRatio(HD_RATIO);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.autoClear = false;
  renderer.setClearColor(0x05040c, 1);
  // Checking each shader for errors the first time it's used asks the graphics driver for
  // its logs, a wait apiece (a few hundred ms over the first frame): dev builds only.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  setRenderer(renderer); // (for CanvasTarget: textures.js)
  mark('graphics started (WebGL)');

  await fonts;
  const { catalog, error } = await mainFile;
  if (error) {
    ui.fatal('The store is closed', `Couldn't load the tape catalog: ${error.message}`);
    return;
  }
  if (!catalog.videos.length) {
    ui.fatal('The shelves are empty', 'catalog.json has no videos yet. Run `npm run sync` to stock the store.');
    return;
  }
  (await Promise.all(areaFiles)).forEach((raw, i) => raw && addArea(catalog, AREAS[i], raw));
  mark('catalogs');
  const areaVideos = Object.values(catalog.areas).flatMap((a) => a.videos);
  // The sales floor's thumbnails (and a linked tape's) start downloading now, while the
  // store's built. They're decoded off the main thread (covers.js), and painted onto the
  // covers once the store's up (thumbFor, below).
  // (all at once, as a page of <img>s would: one at a time per worker, the queue stalled
  // while building the store keeps the main thread busy)
  const linkedVideo = catalog.videoById.get(params.get('tape'));
  for (const v of [...(linkedVideo ? [linkedVideo] : []), ...catalog.videos]) if (v.thumb) loadThumb(v);
  ui.brand(catalog.store);
  ui.splashStatus('BUILDING THE STORE');

  // ------------------------------------------------------------ scene
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05040c);
  // Keep a usable horizontal field of view on portrait phones.
  const fovFor = (aspect) => THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(37.5)) / aspect)), 70, 95);
  const camera = new THREE.PerspectiveCamera(fovFor(window.innerWidth / window.innerHeight), window.innerWidth / window.innerHeight, 0.08, 140); // near 0.08: more depth precision for far shelves

  // (your own content first: admin mode's Store tab picks some endcaps' tapes)
  const custom = await customFile;
  const storeSet = storeSettings(custom.store);
  const plan = planStore(catalog, { picks: storeSet.picks });
  mark('store planned');
  const atlas = new CoverAtlas();
  const covered = new Set(); // (tapes whose cover is painted)
  const withThumb = new Set(); // (and of those, the ones painted with their thumbnail on)
  const paintCover = (v) => {
    const d = coverData(v, catalog.aisleById.get(v.aisle), catalog.store);
    atlas.draw(v.id, d);
    covered.add(v.id);
    if (d.thumb) withThumb.add(v.id);
  };
  // Every tape gets its place in the atlas now. The sales floor's covers are painted once
  // the shaders are compiling (below); the other rooms' are out of sight from the door, and
  // are painted as their thumbnails come in (thumbFor, paintAreas).
  for (const v of [...catalog.videos, ...areaVideos]) atlas.cell(v.id);

  const tapes = new TapeShelves(plan.slots, atlas);
  scene.add(tapes.group);
  // Streams' box sets (the Full Playthroughs, playthroughs.js); their tapes are slots too
  const boxSets = new BoxSetShelves(plan.boxes, catalog);
  scene.add(boxSets.group);
  const slotIndex = new Map(plan.slots.map((s, i) => [s, i]));
  // The visitor's clock and calendar: the sky outside, and the season's decorations.
  // `?time=day|dusk|dawn|night` and `?season=halloween|winter|valentine|none` override.
  const timeParam = PHASES.includes(params.get('time')) ? params.get('time') : null;
  const seasonParam = params.get('season');
  const season = seasonParam === 'none' ? null : SEASON_IDS.includes(seasonParam) ? seasonParam : seasonFor(new Date());
  let admin = adminEnabled(params); // (?admin, or Ctrl+Shift+A: admin.js)
  const boards = Array.isArray(custom.boards) ? custom.boards : [];
  // what each prize-corner machine gives today (rewards.js): the sets in it, yours from custom.json or the built-in ones
  const prizeStock = prizeContent(custom);
  for (const p of prizeStock.problems) console.warn(`[custom] ${p}`);
  const today = dayNumber();
  const pools = prizePools(prizeStock, dateOf(today));
  const feature = featureFor(catalog.videos); // tonight's film at the drive-in
  // Who's visiting, and where their progress is kept (account.js). Asked for at the start,
  // with the catalogs; wanted here because where there's a server (brutalbuster.com,
  // staging), the other people in the store are shown, and the store's built for them (the
  // counter's security monitor, customers' cars). Without one (GitHub Pages, npm run dev),
  // only with ?people, as a made-up crowd; ?people=0 turns them off anywhere.
  const account = await accountFile;
  // admin mode is for staff where there's a server (src/roles.js: from /api/me), and for
  // anyone without one (npm run dev, GitHub Pages: its tools only change this browser)
  const staffRole = account.available ? account.user?.role || null : 'owner';
  if (!staffRole) admin = false;
  const peopleParam = params.get('people');
  const showPeople = peopleParam === null ? account.available : peopleParam !== '0';
  const store = buildStore(scene, plan, catalog, { cctv: showPeople, season, phase: timeParam || phaseFor(new Date()), boards, tryBoard: admin ? tryBoard() : null, droppingsPool: pools.droppings, feature, settings: storeSet });
  mark('store built');
  // each capsule machine's label is its set's, and the Moose Droppings backdrop the day's (rewards.js backdropFor)
  const art = {
    gacha: [1, 2, 3, 4].map((i) => prizeStock.sets.find((s) => s.id === pools[`gacha-${i}`].set)?.label || ''),
    droppingsBoard: backdropFor(prizeStock, store.prizes.droppings?.board, today, pools),
  };
  applyCustomArt(store.prizes, art); // (painted in as each image arrives)
  store.applyFloors(storeSet.floor, (f) => loadImage(customUrl(f))); // (the Store tab's carpet, tiles and welcome mat)
  const controls = new PlayerControls(camera, canvas, { colliders: store.colliders, bounds: plan.bounds, spawn: plan.spawn });
  const culling = new RoomCulling(plan, store.annex.groups, [...tapes.covers, ...boxSets.meshes]);
  // other people in the store (presence.js, people.js; docs/presence.md): the room's real
  // people, drawn as people, with the counter's security monitor and their cars in the lot
  const presence = new Presence(plan);
  scene.add(presence.mesh);
  let people = null;
  let monitor = null;
  let lotCars = null;
  let pillowKey = '';
  let peopleLive = false; // (drawing the presence room's real people, not a made-up crowd)
  let carsClock = 0;
  const arrivalBell = new ArrivalBell(); // (at most one ding every few seconds, however many come in)
  if (showPeople) {
    people = new People({ plan, catalog, tapes, scene, hold: params.get('hold') !== '0', gaps: params.get('gaps') !== '0', rules: params.get('rules') !== '0' });
    monitor = new SecurityMonitor(plan, { hide: [store.outside], phase: () => store.phase });
    scene.add(monitor.group);
    lotCars = new LotCars(store.lot, store.colliders);
  }
  const inspector = new Inspector(catalog);
  // the lounge's VCR, projector screen and couches
  const theater = new Theater({ plan, parts: store.annex.lounge, canvas });
  const dc = store.driveIn.car.position;
  const ds = store.driveIn.screen;
  theater.addVenue('drivein', {
    screen: { ...ds.s, rotY: Math.PI },
    projection: ds,
    room: 'outside',
    idle: 'card',
    // the sound's in your car (the speaker on the post): full there, fading across the lot
    level: (p) => THREE.MathUtils.clamp(1 - (Math.hypot(p.x - dc.x, p.z - dc.z) - 3) / 22, 0, 1),
  });
  // The prize corner's machines: a play costs tokens (rewards.js PRICES), and every play
  // wins a prize from that machine's pool (your own from custom.json, or the built-in
  // ones), kept in your collection: decided by economy.js (the server, for a member). Each
  // win is announced as a `bb:prize` event too.
  const arcade = new Arcade(store.prizes, {
    onPrize: (prize) => {
      if (prize.prize) countPlay();
      window.dispatchEvent(new CustomEvent('bb:prize', { detail: prize }));
    },
    onChange: () => ui.refreshPlay(),
    price: (game) => PRICES[game.kind] ?? 0,
    // (a board being tried out in admin mode wins nothing anyway, so it can always be played)
    empty: (game) => !game.board?.trial && !pools[game.id]?.regular.length,
    play: (game, info = {}) => {
      // (a board being tried out in admin mode: free, and wins nothing)
      if (game.board?.trial) return Promise.resolve({ seed: (Math.random() * 2 ** 32) >>> 0, slot: -1 });
      if (!economy.canAfford(PRICES[game.kind] ?? 0)) return null;
      return economy.play({ type: 'play', machine: game.id, ...info });
    },
  });
  // Graphics: HD draws at up to 1.75× the screen's pixels (1.5× on a touchscreen), SD at
  // the screen's own (lighter, for slower laptops and phones), and PS1 is PS1 Mode: the
  // store drawn like a 1995 console game (thumbnails stay sharp). The button (or P) steps
  // through them; the choice is remembered. ?graphics=hd|sd|ps1 (or ?ps1, ?ps1=0) sets it
  // for one visit. (Set before the shaders are compiled, below, so PS1 Mode's versions of
  // them are compiled then, not in the first frame.)
  const GRAPHICS = ['hd', 'sd', 'ps1'];
  // Until a setting's chosen, a phone starts in SD: its screen is already ~3 pixels per
  // point, so HD's 1.5 draws 2.25x SD's pixels for a picture that's barely sharper at
  // arm's length, on a small graphics chip that also has to stay cool and spare the
  // battery (docs/performance.md). A phone is a screen whose main pointer is a finger (not
  // a touchscreen laptop, whose main pointer is its trackpad) and whose short side is under
  // 600 CSS px, where Android draws the line for tablets (phones are ~360-440, an iPad
  // mini 744). Tablets and computers start in HD.
  const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
  const DEFAULT_GRAPHICS = isPhone ? 'sd' : 'hd';
  const ps1 = new PS1Mode(renderer, scene);
  let graphics = 'hd';
  // Drawn without a graphics card (the browser's hardware acceleration off, or a driver
  // that's crashed: Windows' Basic Render Driver, SwiftShader), the processor does the
  // graphics card's job, and its cost is nearly all pixels: half the resolution is about
  // 3x the frame rate (docs/performance.md). Found out by checkSoftware(), below.
  let softwareGL = false;
  const SOFTWARE_RATIO = 0.5;
  function setGraphics(level, remember = true) {
    graphics = level;
    const ratio = level === 'sd' ? Math.min(window.devicePixelRatio, 1) : HD_RATIO;
    renderer.setPixelRatio(softwareGL ? Math.min(ratio, SOFTWARE_RATIO) : ratio);
    ps1.setEnabled(level === 'ps1');
    ui.setGraphics(level);
    if (!remember) return;
    try {
      localStorage.setItem('bb.graphics', level);
    } catch {
      // private browsing: just don't remember it
    }
  }
  const setPS1 = (on, remember = true) => setGraphics(on ? 'ps1' : 'hd', remember); // (the dev hooks)
  const nextGraphics = () => setGraphics(GRAPHICS[(GRAPHICS.indexOf(graphics) + 1) % GRAPHICS.length]);
  const graphicsAtStart = (() => {
    const asked = params.get('graphics');
    if (GRAPHICS.includes(asked)) return asked;
    if (params.has('ps1')) return params.get('ps1') !== '0' ? 'ps1' : DEFAULT_GRAPHICS;
    try {
      const saved = localStorage.getItem('bb.graphics');
      if (GRAPHICS.includes(saved)) return saved;
      return localStorage.getItem('bb.ps1') === '1' ? 'ps1' : DEFAULT_GRAPHICS; // (from before the HD and SD settings)
    } catch {
      return DEFAULT_GRAPHICS;
    }
  })();
  setGraphics(graphicsAtStart, false);

  // Compile the shaders without freezing the page (the graphics driver can take a second
  // or more over them); the splash carries on meanwhile. So do the sales floor's
  // thumbnails: its covers are painted once they're in (or the shaders are done, if that's
  // first), so most are painted once, thumbnail and all, not twice. (A shader depends on
  // which textures a material has, not what's on them.)
  const compiled = Promise.all([renderer.compileAsync(scene, camera), ps1.enabled && ps1.compileAsync(scene, camera)]);
  renderer.getContext().flush(); // (sends them to the driver now, not at the end of this task)
  await Promise.race([compiled, Promise.all(catalog.videos.map(loadThumb))]);
  catalog.videos.forEach(paintCover); // (sent to the graphics card in the first frame: flushTimer)
  mark(`box covers painted (${catalog.videos.length}; the other rooms' ${areaVideos.length} later)`);
  await compiled;
  mark('shaders compiled');

  // the presence room (presence.js), where there's one
  const presenceOn = params.has('presence') || (showPeople && account.available && !params.has('fake') && !params.has('corner'));
  if (people) {
    // the prize corner's machines: where a player's shown at each (crouched at a capsule
    // machine, standing at the drop board: where your own camera goes to play)
    const machines = arcade.games.map((g) => {
      const { position: p, target: t } = g.pose();
      const yaw = Math.atan2(t.x - p.x, t.z - p.z);
      return { x: p.x - Math.sin(yaw) * 0.15, z: p.z - Math.cos(yaw) * 0.15, yaw, crouch: p.y < 1.2 };
    });
    // The real people in the store, where there's a presence room (brutalbuster.com and
    // staging, or ?presence locally); else (?people without a server), or with ?fake, a
    // made-up crowd. (`?corner=300`: the prize corner's simulation, 300 playing the capsule
    // machines)
    const sim = Number(params.get('corner')) || 0;
    peopleLive = presenceOn && !sim;
    if (peopleLive) {
      people.follow(presence, [cashier(store.register)], machines);
      presence.lights = false;
    } else {
      const crowd = fakeCrowd(plan, { count: Number(params.get('crowd')) || 16, machines, players: !sim, register: store.register });
      people.set(sim ? [...crowd, ...cornerCrowd(sim, machines)] : crowd, [cashier(store.register)], machines);
    }
    lotCars.set(people.people.map((p) => p.id));
  }
  // The membership card: tokens for daily visits (with a streak) and lounge watching
  // (membership.js), the prizes, the car and the front door's keys: kept with a member's
  // Twitch account, or for a guest only until the browser closes (account.js).
  const { storage } = account;
  // (where there's an API to talk to: brutalbuster.com and staging, unless ?people=0; or
  // ?presence locally, which with ?people=0 draws everyone as floating lights)
  if (presenceOn) {
    const ws = new URL('api/presence', location.href);
    ws.protocol = ws.protocol === 'https:' ? 'wss:' : 'ws:';
    presence.connect(ws.href);
  }
  if ('onError' in storage) storage.onError = (note) => ui.notice(note);
  const member = new Membership({ storage }).load();
  const collection = new Collection(storage); // the prizes you've won (rewards.js)
  const known = prizeStock.prizes; // every prize there is, by id
  // (a prize that's been deleted outright is gone from a guest's collection too: a member's, the server took out)
  for (const it of collection.list()) if (!known.has(it.id)) while (collection.remove(it.id));
  // every token and prize goes through here (economy-client.js): decided in this browser for
  // a guest, by the server for a member
  const shownBoard = store.prizes.droppings?.board;
  const economy = new Economy({
    member,
    collection,
    remote: Boolean(account.user),
    context: () => ({ pools: (day) => (day === today ? pools : prizePools(prizeStock, dateOf(day))), sets: prizeStock.sets, prizes: known, board: (day) => (day === shownBoard?.day && !shownBoard.trial ? shownBoard : boardFor(day, boards)) }),
  });
  if (account.user) economy.onError = (note) => ui.notice(note);
  /** The card's number: a member's from their Twitch account (membership.js memberNumber), a guest's made up. */
  const memberNo = () => account.user?.memberNo || member.state.memberNo;
  /** A tape, as the card keeps it. */
  const tapeOf = (video) => ({ id: video.id, title: video.title, area: video.area || null });
  // your car, and what you've put on show in it (car.js)
  const carSeat = new CarSeat();
  const decor = new CarDecor(storage);
  theater.bookmarks = new Bookmarks(storage); // where you stopped each tape (kept like the car)
  dressCar(store.car, decor, known);
  dressCar(store.driveIn.car, decor, known); // (the one at the drive-in: the same things on show)
  // the store's sound, made in code (audio.js): it starts with the click on Enter
  const audio = new StoreAudio();
  ui.setSound(audio.enabled);
  const sound = (name) => audio.play(name);
  window.addEventListener('bb:sound', (e) => audio.play(e.detail?.name, e.detail));
  // the car radio (radio.js): your MP3s, from custom.json's `radio` list
  const radio = new CarRadio(radioTracks(custom.radio, customUrl), audio);
  radio.onChange = (s) => ui.setRadio(s);
  radio._changed();
  const lcd = new RadioDisplay(); // the radio's display, in both cars
  for (const car of [store.car, store.driveIn.car]) car.userData.radioLcd.material = lcd.material;
  window.addEventListener('bb:prize', () => sound('prize'));
  member.onEarn = economy.onEarn = (event) => {
    ui.toast(event);
    if (event.amount > 0) setTimeout(() => sound('token'), 350);
  };
  // trying to earn past a daily cap: said once a visit
  const CAPPED = { watch: 'Daily lounge complete', drivein: 'Daily drive-in complete', finish: 'Daily watched-it-all complete', return: 'Daily returns complete' };
  member.onCapped = (kind) => ui.notice('', CAPPED[kind] || 'Daily tokens complete');
  member.onChange = (s) => {
    ui.setTokens(s.tokens);
    ui.refreshPlay();
  };
  ui.setTokens(member.state.tokens);

  // ------------------------------------------------------------ state machine
  let mode = 'splash';
  let hovered = -1; // the tape the crosshair is on
  let target = null; // what it's on: { kind: 'tape' | 'game' | 'seat' | 'vcr', key, ... }
  let heldSlot = -1; // the tape in your hands (inspect)
  let carried = null; // the tape you've grabbed and are carrying round: { slot, video }
  let inVcr = null; // the tape in the lounge's VCR: { slot, video }
  /** True if `tape` ({ slot, video }) is the one you've rented (membership.js keeps it). */
  const isRented = (tape) => Boolean(tape && member.rental?.slot === tape.slot && member.rental.id === tape.video.id);
  let time = 0; // the simulation's clock (seconds)
  let lastActive = -Infinity; // when you last moved, looked round or turned the tape (see trackActivity)
  const setMode = (m) => {
    const was = mode;
    mode = m;
    ui.setMode(m);
    controls.enabled = m === 'walk';
    inspector.showCarry = m !== 'play' && m !== 'car'; // (it would sit in front of the machine, or the dash)
    if (m !== 'walk') setTarget(null);
    if (m !== 'car') canvas.style.cursor = ''; // (the radio's buttons)
    // a new mode's hints wait for you to be still in it (but come straight up on the way in)
    if (was !== 'splash') lastActive = time;
    syncAddress();
  };

  // (the hint is the action alone, in big letters: what a click or a tap does there)
  function describe(t) {
    if (t.kind === 'tape') {
      const s = plan.slots[t.slot];
      return { title: s.video.title, aisle: shelfName(catalog.aisleById.get(s.video.aisle)) || s.section.label, hint: 'Pick up' };
    }
    if (t.kind === 'game') {
      const g = t.game;
      return { aisle: 'Prize corner', title: g.kind === 'gacha' ? `${g.title} capsule machine` : `${g.title} drop board`, hint: 'Play' };
    }
    if (t.kind === 'seat') return { aisle: 'Lounge', title: 'Couch', hint: 'Sit' };
    if (t.kind === 'cctv') return { aisle: 'Security monitor', title: monitor.label(t.button), hint: 'Press' };
    if (t.kind === 'car') return { aisle: 'Parking lot', title: 'Your car', hint: 'Get in' };
    if (t.kind === 'drivein') {
      const on = showtime(store.phase);
      return { aisle: on ? 'Drive-in · now showing' : 'Drive-in · showtime at dusk', title: feature?.title || 'Your car', hint: on ? 'Watch' : 'Get in' };
    }
    if (t.kind === 'keys') return { aisle: 'Lounge', title: 'The store’s keys', hint: 'Take' };
    if (t.kind === 'door') return { aisle: 'Front door', title: 'Out to the parking lot', hint: doorState === 'keys' ? 'Unlock' : 'Open' };
    if (t.kind === 'return') return { aisle: 'Returns', title: carried.video.title, hint: 'Return' };
    if (t.kind === 'checkout') return { aisle: 'Checkout', title: carried.video.title, hint: 'Rent' };
    // (rentals: what you can't do, and where to go instead; a click does nothing)
    if (t.kind === 'rented') return { aisle: member.overdue() ? 'Checkout · overdue' : 'Checkout · rented', title: carried.video.title, hint: 'Visit VCR or return box' };
    if (t.kind === 'onerental') return { aisle: member.overdue() ? 'Checkout · overdue' : 'Checkout · one rental at a time', title: member.rental.title, hint: 'Return it first' };
    if (t.kind === 'vcrlocked') return { aisle: 'VCR', title: carried.video.title, hint: 'Visit register' };
    if (t.kind === 'vcrfull') return { aisle: 'VCR · tape inside', title: inVcr.video.title, hint: 'Shelve yours or return it' };
    if (t.kind === 'eject') return { aisle: 'VCR', title: inVcr.video.title, hint: 'Eject' };
    if (t.kind === 'shelve') return { aisle: shelfName(catalog.aisleById.get(carried.video.aisle)) || plan.slots[carried.slot].section.label, title: carried.video.title, hint: 'Put back' };
    if (t.kind === 'counter') return { aisle: 'Checkout', title: member.overdue() ? '“That tape’s overdue, you know.”' : '“Got your membership card?”', hint: 'Show card' };
    if (t.kind === 'boxset') {
      const b = plan.boxes[t.box];
      return { aisle: b.section.label, title: b.boxSet.title, hint: 'Open' };
    }
    return { aisle: 'VCR', title: carried.video.title, hint: 'Play' };
  }

  /** Point the crosshair at something (or nothing): highlight it and say what it is. */
  function setTarget(t) {
    boxSets.setHover(t?.kind === 'boxset' ? t.box : -1);
    const slot = t?.kind === 'tape' ? t.slot : -1;
    if (slot !== hovered) {
      hovered = slot;
      tapes.setHover(slot);
    }
    const same = (t?.key ?? null) === (target?.key ?? null);
    target = t;
    if (!same) ui.hover(t ? describe(t) : null);
  }

  // What the play panel shows besides the button: your tokens, how much of the machine's set
  // you've collected, and everyone's plays at it today (members' plays, counted by the
  // server: read afresh each time you walk up, then only your own added, so it never ticks
  // along on its own while you play).
  let visit = null; // { game, today: number | null }
  const countPlay = () => {
    if (visit && visit.today !== null) visit.today++;
  };
  function playStatus(game) {
    const set = prizeStock.sets.find((s) => s.id === pools[game.id]?.set);
    return { tokens: member.state.tokens, set: set ? setProgress(set, collection) : null, today: visit?.today ?? null };
  }

  /** Crouch / sit down at a prize-corner machine. */
  function enterPlay(game) {
    if (!game || arcade.busy) return;
    setMode('play');
    controls.unlock();
    arcade.enter(game, camera);
    const v = (visit = { game, today: null });
    if (account.available) {
      fetch(new URL('api/plays', location.href), { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((r) => {
          if (visit !== v || !r?.plays) return;
          v.today = r.plays[game.id] || 0; // (your own plays so far are in it already)
          ui.refreshPlay();
        })
        .catch(() => {});
    }
    ui.showPlay(game, { isTouch, status: () => playStatus(game) });
  }

  /** Stand back up. A click (a user gesture) lets us recapture the mouse straight away. */
  function exitPlay(viaGesture) {
    if (mode !== 'play' || !arcade.seated) return;
    visit = null;
    ui.leavePlay();
    const regrab = viaGesture && !isTouch && !controls.dragLook;
    if (regrab) controls.lock();
    arcade.exit(camera, () => setMode(isTouch || controls.dragLook || regrab ? 'walk' : 'paused'));
  }

  // ---- your car: get in (the driver's seat), look at the dash, the seats, the back shelf or
  // the windows, and choose what's on show in each spot
  const CAR_VIEWS = [
    { id: 'dash', label: 'Dash' },
    { id: 'seats', label: 'Seats' },
    { id: 'back', label: 'Back seat' },
    { id: 'shelf', label: 'Shelf' },
    { id: 'windows', label: 'Windows' },
  ];
  const atDriveIn = () => carSeat.car === store.driveIn.car;
  // the tray of prizes, dragged onto the spots in view
  const dresser = new CarDresser({
    root: ui.car,
    canvas,
    camera,
    spots: SPOTS,
    known,
    picture: (id) => known.has(id) && prizePicture(known.get(id), renderer),
    onPlace: (spot, prize) => ui.handlers.carSpot?.(spot, prize),
  });
  function showCarPanel() {
    if (atDriveIn()) {
      dresser.hide();
      return ui.showDriveIn({ feature, live: showtime(store.phase) });
    }
    ui.showCar({ views: CAR_VIEWS, view: carSeat.view });
    if (carSeat.view === 'free') dresser.hide(); // (looking round: no spots to dress)
    else dresser.show({ car: carSeat.car, view: carSeat.view, owned: collection.list(), decor: decor.spots });
  }
  // arriving at a decorating view, its rings light up for a moment: that's what it's for
  carSeat.onArrive = (view) => {
    if (mode === 'car' && !atDriveIn() && !LOOK_VIEWS.has(view)) dresser.flash();
  };
  /** Get in your car: the one out front (to decorate it), or the drive-in's (to watch). */
  function enterCar(car = store.car) {
    if (carSeat.busy || arcade.busy || theater.busy) return;
    setMode('car');
    controls.unlock();
    const screen = store.driveIn.screen.s;
    carSeat.enter(car, camera, car === store.car ? 'dash' : 'drive', car === store.car ? null : new THREE.Vector3(screen.x, screen.y, screen.z)); // (the middle of the screen)
    sound('door');
    ui.car.classList.remove('leaving');
    showCarPanel();
    radio.enter(car, car === store.car); // (on in your own car; at the drive-in, off: the film's on)
    // the film, if it's showtime (and it isn't on already)
    if (car === store.driveIn.car && feature && showtime(store.phase) && !(theater.venue.id === 'drivein' && theater.video)) {
      theater.insert(feature, 'drivein'); // (one player: the lounge's tape stops, but stays in its VCR)
      holdTheMouse();
    }
  }
  function carView(view) {
    if (mode !== 'car' || !carSeat.car || atDriveIn()) return;
    carSeat.setView(view, camera);
    showCarPanel();
  }
  function leaveCar(viaGesture) {
    if (mode !== 'car' || !carSeat.car || carSeat.tween?.leaving) return;
    ui.car.classList.add('leaving');
    dresser.hide();
    sound('door');
    const regrab = viaGesture && !isTouch && !controls.dragLook;
    if (regrab) controls.lock();
    carSeat.exit(camera, () => setMode(isTouch || controls.dragLook || regrab ? 'walk' : 'paused'));
  }
  ui.on('carView', carView);
  ui.on('leaveCar', () => leaveCar(true));
  ui.on('radioToggle', () => radio.toggle());
  ui.on('radioNext', () => radio.next());
  ui.on('radioVolume', () => radio.stepVolume());
  ui.on('carSpot', (spot, prize) => {
    decor.set(spot, prize);
    dressCar(store.car, decor, known);
    showCarPanel();
    if (prize) sound('pickup');
  });

  /** Sit on a lounge couch. That's all it does: whatever's on the screen carries on. */
  function sitDown(seat) {
    if (!seat || theater.busy || arcade.busy) return;
    setMode('sit');
    controls.unlock();
    theater.sit(seat, camera);
  }

  function standUp(viaGesture) {
    if (mode !== 'sit' || !theater.seated) return;
    const regrab = viaGesture && !isTouch && !controls.dragLook;
    if (regrab) controls.lock();
    theater.stand(camera, () => setMode(isTouch || controls.dragLook || regrab ? 'walk' : 'paused'));
  }

  function pickUp(slot) {
    inspector.finishClose();
    if (slot < 0 || inspector.active) return;
    const video = plan.slots[slot].video;
    heldSlot = slot;
    setMode('inspect');
    tapes.hide(slot);
    inspector.open(video, slot, tapes.worldMatrix(slot), camera);
    thumbFor(video); // (if its thumbnail hasn't come yet, ask for it now: it'll repaint)
    sharpen(video);
    sound('pickup');
    controls.unlock();
    showHeld(slot);
  }

  /** Fill in the held-tape panel for the tape from `slot`. */
  function showHeld(slot, swapped = false) {
    const s = plan.slots[slot];
    const video = s.video;
    syncAddress();
    // (a tape out of a box: the box's shelf, "Streams · Full Playthroughs")
    const aisle = s.box ? { name: s.section.label, color: s.section.color, areaName: catalog.areas[s.face.room]?.name } : catalog.aisleById.get(video.aisle);
    const handsFull = isRented(carried); // (your rental stays in your hands until it's returned)
    ui.showInspect(video, aisle, {
      canGrab: Boolean(video.youtubeId) && !handsFull,
      note: !video.youtubeId ? 'Display copy — this sample tape isn’t linked to a video yet.' : handsFull ? 'Your hands are full: return your rental first.' : '',
      set: s.box?.parts.length > 1 ? { title: s.box.boxSet.title, part: s.part, count: s.box.parts.length } : null,
      swapped,
    });
  }

  /** The box set's tapes that are in the box (not in your hands already, or the VCR). */
  const inBox = (box) => box.parts.map((p) => slotIndex.get(p)).filter((i) => i === heldSlot || !tapes.hiddenSet?.has(i));

  /** Take a tape out of a box set: the first one still in it. */
  function openBox(i) {
    const first = inBox(plan.boxes[i])[0];
    if (first !== undefined) pickUp(first);
  }

  /** Swap the tape in your hands for the box's next (+1) or previous (-1) one. */
  function swapTape(dir) {
    const s = plan.slots[heldSlot];
    if (mode !== 'inspect' || !s?.box || inspector.state === 'out') return;
    const avail = inBox(s.box);
    const next = dir > 0 ? avail.find((i) => plan.slots[i].part > s.part) : avail.reverse().find((i) => plan.slots[i].part < s.part);
    if (next === undefined || !inspector.swap(plan.slots[next].video, next)) return;
    tapes.show(heldSlot); // (back in the box)
    tapes.hide(next);
    heldSlot = next;
    sharpen(plan.slots[next].video);
    sound('swap');
    showHeld(next, true);
  }
  inspector.onClosed = (slot) => tapes.show(slot);

  /** The tape in your hands gets the sharper thumbnail (the shelves have the smaller one). */
  const sharpen = (video) => loadSharpThumb(video).then((t) => t && inspector.refreshArt(video));

  /** Back to walking after the held-tape panel. A click lets us recapture the mouse. */
  function resumeWalking(viaGesture) {
    if (isTouch || controls.dragLook) setMode('walk');
    else if (viaGesture) {
      setMode('walk');
      controls.lock();
    } else setMode('paused');
  }

  function putBack(viaGesture) {
    if (mode !== 'inspect') return;
    inspector.close();
    sound('putback');
    heldSlot = -1;
    resumeWalking(viaGesture);
  }

  /** Keep the tape in your hands and walk off with it (it plays in the lounge's VCR). */
  function grab(viaGesture) {
    if (mode !== 'inspect' || heldSlot < 0 || !plan.slots[heldSlot].video.youtubeId || isRented(carried)) return;
    if (!inspector.grab()) return;
    if (carried) tapes.show(carried.slot); // the one you had goes back on its shelf
    carried = { slot: heldSlot, video: plan.slots[heldSlot].video };
    heldSlot = -1;
    resumeWalking(viaGesture);
  }

  /**
   * Put the tape you're carrying in the VCR: it plays on the lounge screen. Only a tape
   * you've rented at the register, and only into an empty VCR.
   */
  function insertTape() {
    if (!carried || inVcr || !isRented(carried)) return;
    inVcr = carried;
    carried = null;
    syncAddress();
    inspector.release();
    theater.insert(inVcr.video);
    economy.do({ type: 'rent', video: tapeOf(inVcr.video) });
    sound('vcr');
    setTarget(null);
    holdTheMouse();
  }

  /** Empty-handed at the VCR: take the tape out (it stops), and you're carrying it. */
  function ejectTape() {
    if (carried || !inVcr || mode !== 'walk') return;
    if (theater.venue.id === 'lounge' && theater.video) theater.eject();
    carried = inVcr;
    inVcr = null;
    inspector.take(carried.video, carried.slot);
    sharpen(carried.video);
    syncAddress();
    sound('vcr');
    setTarget(null);
  }

  /** Put the tape you're carrying (one you haven't rented) back where it came from. */
  function shelveTape() {
    if (!carried || isRented(carried)) return;
    tapes.show(carried.slot);
    carried = null;
    inspector.release();
    syncAddress();
    sound('putback');
    setTarget(null);
  }

  // Loading the YouTube player can take the browser's focus, and with it the mouse (a
  // "Click to look around" nobody asked for). The player can't take focus (theater.js),
  // but just in case: if the mouse is let go of while walking, just after a tape goes in
  // or its picture starts, ask for it back once. If the browser says no, it's 'paused'.
  let relockUntil = 0;
  const holdTheMouse = () => {
    if (!isTouch && !controls.dragLook) relockUntil = performance.now() + 4000;
  };
  theater.onPicture = holdTheMouse;
  // at the end of the tape it stays in the VCR, for you to take out and return
  // (the drive-in's feature isn't a tape you rented: it pays its own bonus, not this)
  theater.onEnded = (video) => {
    if (video && theater.venue.id === 'lounge') economy.do({ type: 'finish', video: tapeOf(video) });
  };

  /**
   * Drop the tape you're carrying through the returns slot: back on its shelf. Your
   * rental, on time, pays a token; late, nothing, and a notice. One you never rented,
   * nothing.
   */
  function returnTape() {
    if (!carried) return;
    const video = carried.video;
    const rented = isRented(carried);
    tapes.show(carried.slot);
    carried = null;
    syncAddress();
    inspector.release();
    setTarget(null);
    const due = member.rental?.due;
    if (rented && economy.do({ type: 'returned', video: tapeOf(video) }).late) ui.notice(`Due back ${dueText(due)}. No tokens this time.`, 'LATE RETURN');
    if (rented) overdueReminders(0, true);
    window.dispatchEvent(new CustomEvent('bb:sound', { detail: { name: 'dropbox' } }));
  }

  /** "Mon 11/30, 11:59 PM" */
  const dueText = (ms) => {
    const d = new Date(ms);
    return `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'numeric', day: 'numeric' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  };

  // ------------------------------------------------------------ overdue reminders
  // The register's screen shows your rental (red, OVERDUE, once it's late); the clerk
  // says so when you come up to the counter; and if it goes overdue while you're in the
  // store (midnight), a notice. Checked every few seconds, repainted only on a change.
  let registerKey = null;
  let wasOverdue = null;
  let remindedAtCounter = false;
  let overdueCheck = 0;
  function overdueReminders(dt, force = false) {
    if (!force && (overdueCheck -= dt) > 0) return;
    overdueCheck = 5;
    const r = member.rental;
    const late = member.overdue();
    if (wasOverdue === false && late) ui.notice('It’s overdue now: drop it in the returns box by the door.', 'YOUR RENTAL');
    wasOverdue = late;
    // (repainted on a change: the rental, the minute, the card)
    const now = new Date();
    const st = member.state;
    const key = `${r ? `${r.id}|${late}` : ''}|${now.getHours()}:${now.getMinutes()}|${st.tokens}|${st.streak}|${account.user?.name || ''}`;
    if (key === registerKey) return;
    registerKey = key;
    store.register.show(...registerScreen(r, late, now));
  }
  /** What the register's screen says: your card, and your rental (or that you've none out). */
  function registerScreen(r, late, now) {
    const st = member.state;
    const clock = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' ', '');
    const date = (d) => `${d.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()} ${d.getMonth() + 1}/${d.getDate()}`;
    const span = (ms) => {
      const m = Math.max(0, Math.floor(ms / 60000));
      const h = Math.floor(m / 60);
      return h >= 24 ? `${Math.floor(h / 24)}D ${h % 24}H` : h ? `${h}H ${m % 60}M` : `${m}M`;
    };
    const head = [late ? '** OVERDUE **' : 'BRUTALBUSTER POS', clock(now)];
    const card = [['MBR', cardNumber(memberNo())], (account.user?.name || 'Valued Member').toUpperCase()];
    if (!r) {
      const days = st.streak === 1 ? 'DAY' : 'DAYS';
      return [[head, ...card, ['TOKENS', st.tokens.toLocaleString()], ['STREAK', `${st.streak} ${days}`], '-', 'NO RENTAL OUT', '> BRING A TAPE UP_']];
    }
    const due = new Date(r.due);
    if (late) return [[head, ...card, r.title.toUpperCase(), ['DUE', `${date(due)} ${clock(due)}`], ['LATE BY', span(now - due)], '-', '> RETURNS BOX BY DOOR_'], true];
    return [[head, ...card, r.title.toUpperCase(), ['OUT', `${date(new Date(r.at))} ${clock(new Date(r.at))}`], ['DUE', `${date(due)} ${clock(due)}`], ['TIME LEFT', span(due - now)], '> ENJOY THE SHOW_']];
  }
  /** The clerk, the first time you come up to the counter with a tape overdue. */
  function clerkReminder() {
    if (remindedAtCounter || !member.overdue() || !near(registerSpot, 1.5)) return;
    remindedAtCounter = true;
    ui.notice('“That tape’s overdue. The returns box is by the door.”', 'CLERK');
  }

  /** Coming back with a tape out: it's in your hands, to take back (or watch). */
  function restoreRental() {
    const r = member.rental;
    if (!r || carried || inVcr) return;
    // (where it came from, or another copy if the shelves have changed since)
    let slot = plan.slots[r.slot]?.video.id === r.id ? r.slot : plan.slots.findIndex((s) => s.video.id === r.id && !s.box);
    if (slot < 0) slot = plan.slots.findIndex((s) => s.video.id === r.id);
    if (slot < 0) return economy.do({ type: 'forgetRental' }); // (it's gone from the store)
    if (slot !== r.slot) {
      r.slot = slot;
      member.save();
    }
    tapes.hide(slot);
    carried = { slot, video: plan.slots[slot].video };
    inspector.take(carried.video, slot);
    sharpen(carried.video);
    syncAddress();
    ui.notice(member.overdue() ? 'It’s overdue: drop it in the returns box.' : `Due back ${dueText(r.due)}.`, 'YOUR RENTAL');
  }

  /** Rent the tape you're carrying at the register: a rental slip, and it's still yours. */
  function checkOut() {
    if (!carried || member.rental) return; // (one at a time)
    const video = carried.video;
    const now = new Date();
    const no = memberNo();
    const rental = economy.do({ type: 'checkout', video: tapeOf(video), slot: carried.slot }).rental;
    if (!rental) return;
    const due = new Date(rental.due);
    overdueReminders(0, true); // (the register's screen: your rental, and when it's due)
    window.dispatchEvent(new CustomEvent('bb:sound', { detail: { name: 'register' } }));
    setMode('receipt');
    controls.unlock();
    ui.showReceipt({ video, aisle: shelfName(catalog.aisleById.get(video.aisle)), store: catalog.store, memberNo: no, now, due });
  }

  function openDirectory() {
    if (mode === 'inspect') putBack(false);
    setMode('directory');
    controls.unlock();
    ui.openDirectory();
  }

  /** Close the directory, the card or the rental slip. A click or Q (a gesture) recaptures the mouse. */
  function closeDirectory(viaGesture = false) {
    resumeWalking(viaGesture);
  }

  // ------------------------------------------------------------ admin mode
  ui.setAdmin(admin);
  if (live.draft) ui.notice('The draft, as it would be: only staff see it', 'PREVIEW ');
  let adminPanel = null;
  let skyFixed = timeParam; // (?time, or the admin panel's Sky: the sky stops following the clock)

  /** Put the tape you carry and the one in the VCR back on their shelves (and forget the rental, unless `keepRental`). */
  function emptyHands(keepRental = false) {
    if (carried) tapes.show(carried.slot);
    if (inVcr) tapes.show(inVcr.slot);
    carried = inVcr = null;
    if (!keepRental) economy.do({ type: 'forgetRental' });
    syncAddress();
    inspector.dropCarry();
    theater.eject();
  }

  // The admin panel's Testing tab: this browser's own state, set by hand (admin.js).
  const testing = {
    status: () => {
      const s = member.state;
      const r = member.rental;
      const owned = collection.list();
      return {
        door: doorState,
        tokens: s.tokens,
        prizes: { total: owned.reduce((n, p) => n + p.count, 0), kinds: owned.length, all: known.size },
        rental: r && { title: r.title, due: r.due, late: member.overdue() },
        streak: s.streak,
        best: s.best,
        visits: s.visits,
        lastDay: s.lastDay,
        phase: skyFixed || 'clock',
        sky: phaseFor(new Date()),
        season,
        seasonFixed: params.has('season'),
      };
    },
    run(action, arg) {
      // (the card and prizes: economy.js's admin ops, on the server for a member, where
      // they work only for ADMINS)
      const asAdmin = (then) =>
        economy.admin(action, arg).then((r) => {
          if (r.error) return ui.notice(r.error);
          return then?.();
        });
      const reminders = () => {
        remindedAtCounter = false; // (so the clerk says so again)
        overdueReminders(0, true);
      };
      switch (action) {
        case 'door':
          return setDoor(arg || '');
        case 'tokens':
        case 'zero':
        case 'clearPrizes':
        case 'nextDay':
        case 'missDay':
        case 'streakDay':
        case 'resetToday':
          return asAdmin();
        case 'prizes':
          return asAdmin(() => ui.notice(`${arg} random prize${arg === '1' ? '' : 's'} added`));
        case 'allPrizes':
          return asAdmin(() => ui.notice('One of every prize added'));
        case 'rent': {
          if (member.rental) return;
          const slots = plan.slots.map((sl, i) => (sl.video.youtubeId && !sl.box ? i : -1)).filter((i) => i >= 0);
          if (!slots.length) return;
          emptyHands();
          const slot = slots[Math.floor(Math.random() * slots.length)];
          economy.do({ type: 'checkout', video: tapeOf(plan.slots[slot].video), slot });
          restoreRental(); // (it's in your hands, as on coming back with a tape out)
          return overdueReminders(0, true);
        }
        case 'due':
          if (!member.rental) return;
          return asAdmin(reminders);
        case 'unrent':
          emptyHands();
          return overdueReminders(0, true);
        case 'resetCard':
          emptyHands();
          return asAdmin(() => overdueReminders(0, true));
        case 'phase':
          skyFixed = arg === 'clock' ? null : arg;
          return store.setPhase(skyFixed || phaseFor(new Date()));
        case 'season': {
          const url = new URL(location.href);
          if (arg === 'auto') url.searchParams.delete('season');
          else url.searchParams.set('season', arg);
          return location.assign(url);
        }
      }
    },
  };

  function openAdmin() {
    if (!admin) return;
    if (mode === 'inspect') putBack(false);
    adminPanel ??= new AdminPanel({
      onClose: () => closeAdmin(true), onOff: adminOff, renderer, testing, live, role: staffRole,
      videos: [...catalog.videoById.values()].map((v) => ({ id: v.id, title: v.title, area: v.area || null, publishedAt: v.publishedAt })),
      endcaps: [...plan.endcapSections, ...plan.slots.filter((s) => s.section?.key === 'streams-pick').slice(0, 1).map((s) => s.section)].reduce((n, s) => ({ ...n, [s.label]: (n[s.label] || 0) + 1 }), {}),
    });
    setMode('admin');
    controls.unlock();
    adminPanel.open();
  }
  function closeAdmin(viaGesture = false) {
    if (mode !== 'admin') return;
    adminPanel.close();
    resumeWalking(viaGesture);
  }
  /** Ctrl+Shift+A: open the admin panel, turning admin mode on first if it's off. */
  function adminKeys() {
    if (mode === 'admin') return closeAdmin(true);
    if (!staffRole) return;
    if (!admin) {
      admin = true;
      setAdminEnabled(true);
      ui.setAdmin(true);
      ui.notice('Admin mode on (in this browser)');
    }
    openAdmin();
  }
  function adminOff() {
    admin = false;
    setAdminEnabled(false);
    ui.setAdmin(false);
    closeAdmin(true);
    ui.notice('Admin mode off');
  }
  ui.on('admin', openAdmin);

  /** The membership card (the token chip, or M). */
  function openCard() {
    if (mode === 'inspect') putBack(false);
    setMode('card');
    controls.unlock();
    ui.showCard(member.state, { rewards: REWARDS, holder: account.user, counts: member.todayCounts() });
    showCollection();
  }

  /** What you're doing, for the presence room (presence-wire.js's STATE, and its argument). */
  function doing(room) {
    if (mode === 'car' || room === 'outside') return { state: STATE.OUT, arg: 0 };
    if (mode === 'play' && arcade.active) return { state: STATE.MACHINE, arg: arcade.games.indexOf(arcade.active) };
    if (theater.seat) return { state: STATE.SIT, arg: plan.lounge.seats.indexOf(theater.seat) };
    const slot = mode === 'inspect' && heldSlot >= 0 ? heldSlot : carried ? carried.slot : -1;
    if (slot >= 0) return { state: STATE.HOLD, arg: tapeKey(plan.slots[slot].video.id) };
    const r = store.register;
    if (Math.abs(camera.position.x - (r.front - 0.6)) < 0.7 && Math.abs(camera.position.z - r.z) < 0.8) return { state: STATE.QUEUE, arg: 0 };
    return { state: STATE.BROWSE, arg: 0 };
  }

  /**
   * The card's prizes, a set at a time: the sets in the machines now and any you've a piece
   * of (its pieces, then its premiums), then anything else you've won. A whole set can be
   * turned in for a premium prize.
   */
  function showCollection() {
    const live = new Set(Object.values(pools).flatMap((p) => p.sets));
    const inSets = new Set();
    const named = (id) => known.get(id)?.name || id;
    const sets = prizeStock.sets
      .filter((s) => live.has(s.id) || s.pieces.some((id) => collection.count(id)))
      .map((s) => {
        [...s.pieces, ...s.premiums].forEach((id) => inSets.add(id));
        const shown = (id) => ({ id, name: named(id), count: collection.count(id) });
        return { id: s.id, name: s.name, pieces: s.pieces.map(shown), premiums: s.premiums.map(shown), complete: setProgress(s, collection).complete };
      });
    const others = collection.list().filter((it) => !inSets.has(it.id)).map((it) => ({ id: it.id, name: named(it.id), count: it.count }));
    ui.showCollection({ sets, others, picture: (id) => known.has(id) && prizePicture(known.get(id), renderer), onTurnIn: turnIn });
  }

  /** Swap a whole set for one of its premium prizes (economy.js: the server's call, for a member). */
  function turnIn(id) {
    economy.turnIn(id).then((r) => {
      if (r.error) ui.notice(r.error);
      else {
        ui.notice(r.prize.name, 'SET TURNED IN');
        window.dispatchEvent(new CustomEvent('bb:prize', { detail: { kind: 'turn-in', set: r.set, prize: r.prize, count: r.count } }));
      }
      if (mode === 'card') showCollection();
    });
  }

  /** Walk to a tape and pick it up (a copy that's on a shelf, not one you've taken). */
  function goToVideo(id) {
    const slots = plan.slots
      .map((s, i) => ({ s, i }))
      .filter(({ s, i }) => s.video.id === id && !tapes.hiddenSet?.has(i));
    if (!slots.length) {
      if (mode === 'directory') closeDirectory(true); // (you're carrying it, or it's in the VCR)
      return;
    }
    // (its own copy on a genre shelf at eye level if there is one; inside a box set last)
    const rank = ({ s }) => (s.box ? 100 : 0) + (s.section.kind === 'genre' ? 0 : s.section.kind === 'new' ? 1 : 2) * 10 + Math.abs(s.row - 3);
    slots.sort((a, b) => rank(a) - rank(b));
    const { s, i } = slots[0];
    const m = tapes.worldMatrix(i);
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    const n = s.face.n;
    const back = 1.05;
    controls.teleport(p.x + n.x * back, p.z + n.z * back, Math.atan2(n.x, n.z), Math.atan2(p.y - DIM.EYE, back));
    setMode('walk');
    pickUp(i);
  }

  // ------------------------------------------------------------ tape links
  // `?tape=<id>` (or a shared t/<id>/ page, which forwards here) puts you in front of
  // that tape with it in your hands. While a tape's in your hands (held, or carried
  // round) the address bar is a link to it, to copy and share: on the live site it's the
  // tape's t/<id>/ page, which chat apps preview with its title and thumbnail
  // (scripts/tape-pages.mjs writes them). The dev server has no t/ pages: ?tape=<id>.
  const linkedId = params.get('tape');
  let pendingTape = linkedId && plan.slots.some((s) => s.video.id === linkedId) ? linkedId : null;
  if (pendingTape) ui.splashTape(plan.slots.find((s) => s.video.id === pendingTape).video);
  const appBase = new URL('.', location.href); // (where the store lives, before the address changes)
  const PAGE_ID = /^[\w-]{1,64}$/; // (the ids tape-pages.mjs writes a page for)
  let addressId = linkedId;

  function syncAddress() {
    if (mode === 'splash') return; // (a shared link stays put until you're in)
    const id = mode === 'inspect' && heldSlot >= 0 ? plan.slots[heldSlot].video.id : carried ? carried.video.id : null;
    if (id === addressId) return;
    addressId = id;
    const url = new URL(appBase);
    url.search = location.search;
    url.hash = location.hash;
    url.searchParams.delete('tape');
    if (id && !import.meta.env.DEV && PAGE_ID.test(id)) url.pathname += `t/${id}/`;
    else if (id) url.searchParams.set('tape', id);
    history.replaceState(history.state, '', url);
  }

  // ------------------------------------------------------------ input wiring
  ui.on('enter', () => {
    audio.start(); // (the click lets the page make sound)
    sound('chime');
    economy.do({ type: 'visit' }); // (the day's visit and streak; nothing if you've been in today)
    restoreRental();
    overdueReminders(0, true);
    if (pendingTape) {
      // straight to the shared tape, in your hands (the mouse is captured when you put it back)
      const id = pendingTape;
      pendingTape = null;
      setMode('walk');
      goToVideo(id);
      return;
    }
    setMode('walk');
    controls.lock();
  });
  ui.on('prevTape', () => swapTape(-1));
  ui.on('nextTape', () => swapTape(1));
  ui.on('resume', () => {
    if (isTouch || controls.dragLook) setMode('walk');
    else controls.lock();
  });
  ui.on('find', openDirectory);
  // (closed with a click: that's a gesture, so the mouse can be captured again straight away)
  ui.on('closeDirectory', () => closeDirectory(true));
  ui.on('card', () => (mode === 'card' ? closeDirectory(true) : openCard()));
  ui.on('closeCard', () => closeDirectory(true));
  ui.on('closeReceipt', () => closeDirectory(true));
  ui.on('back', () => putBack(true));
  ui.on('flip', () => inspector.flip());
  ui.on('dragStart', () => inspector.dragStart());
  ui.on('drag', (dx, dy) => inspector.drag(dx, dy));
  ui.on('dragEnd', () => inspector.dragEnd());
  ui.on('grab', () => grab(true));
  ui.on('stand', () => exitPlay(true));
  ui.on('standUp', () => standUp(true));
  ui.on('graphics', nextGraphics);
  const toggleSound = () => {
    audio.setEnabled(!audio.enabled);
    ui.setSound(audio.enabled);
  };
  ui.on('sound', toggleSound);
  ui.buildDirectory(catalog, atlas, (id) => goToVideo(id), (v) => ensureCover(v));

  controls.onLockChange = (locked, failed) => {
    document.body.classList.toggle('drag-look', controls.dragLook);
    if (locked && (mode === 'paused' || mode === 'splash')) setMode('walk');
    else if (!locked && !failed && mode === 'walk' && performance.now() < relockUntil) {
      relockUntil = 0;
      controls.lock({ quiet: true });
    } else if (!locked && mode === 'walk' && !controls.dragLook) setMode('paused');
    else if (failed && controls.dragLook && mode === 'paused') setMode('walk');
  };
  controls.onTap = (x, y) => {
    if (mode !== 'walk') return;
    activate(aim(new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1)));
  };

  function activate(t) {
    if (t?.kind === 'vcr') insertTape();
    else if (t?.kind === 'eject') ejectTape();
    else if (t?.kind === 'shelve') shelveTape();
    else if (t?.kind === 'return') returnTape();
    else if (t?.kind === 'checkout') checkOut();
    else if (t?.kind === 'counter') openCard();
    else if (t?.kind === 'game') enterPlay(t.game);
    else if (t?.kind === 'seat') sitDown(t.seat);
    else if (t?.kind === 'cctv') {
      monitor.press(t.button);
      audio.play('putback');
    }
    else if (t?.kind === 'car') enterCar(store.car);
    else if (t?.kind === 'drivein') enterCar(store.driveIn.car);
    else if (t?.kind === 'tape') pickUp(t.slot);
    else if (t?.kind === 'boxset') openBox(t.box);
    else if (t?.kind === 'keys') takeKeys();
    else if (t?.kind === 'door') tryDoor();
  }

  /** Act on whatever the crosshair (or the drag-look cursor) is on. */
  const activateHovered = () => activate(target);

  const mouse = new THREE.Vector2();
  canvas.addEventListener('mousemove', (e) => {
    mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    if (mode === 'play' && arcade.seated) arcade.active.pointer?.(mouse, camera); // e.g. aiming the Moose Droppings drop
  });
  // (the VCR takes the tape when the button comes back up, so whatever starts then can't
  // interrupt the click)
  let pressingVcr = false;
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    // (at a machine, a click on the store does nothing: only its own button, Space or
    // Enter plays it, so a stray click doesn't spend tokens on another go)
    if (mode === 'walk' && controls.locked) {
      if (target?.kind === 'vcr') pressingVcr = true;
      else activateHovered();
    }
  });
  window.addEventListener('mouseup', () => {
    if (mode === 'play' && arcade.seated) arcade.active.primary(false);
    if (pressingVcr && mode === 'walk' && target?.kind === 'vcr') insertTape();
    pressingVcr = false;
  });
  window.addEventListener('blur', () => arcade.active?.primary(false));
  // in your car and on a couch the mouse is free (for the panel and the remote): drag (or a
  // finger) to look around (a decorating view in your car holds still: CarSeat)
  let carDrag = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!(mode === 'car' && carSeat.seated) && !(mode === 'sit' && theater.seated)) return;
    if (mode === 'car' && dresser.pressScene(e)) return; // (on a prize that's on show: it's picked up, not a look round)
    carDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture?.(e.pointerId);
  });
  /** The car radio's button under the pointer (in your car), or null. */
  const radioButtonUnder = (e) => {
    if (mode !== 'car' || !carSeat.seated) return null;
    const r = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    return radioButtonAt(carSeat.car, raycaster.ray);
  };
  canvas.addEventListener('pointermove', (e) => {
    if (mode === 'car' && e.pointerType === 'mouse' && !carDrag) canvas.style.cursor = radioButtonUnder(e) ? 'pointer' : '';
    if (!carDrag || e.pointerId !== carDrag.id) return;
    carDrag.moved += Math.abs(e.clientX - carDrag.x) + Math.abs(e.clientY - carDrag.y);
    if (mode === 'car') carSeat.turn(e.clientX - carDrag.x, e.clientY - carDrag.y);
    else if (mode === 'sit') theater.turn(e.clientX - carDrag.x, e.clientY - carDrag.y);
    carDrag.x = e.clientX;
    carDrag.y = e.clientY;
  });
  const endCarDrag = (e) => {
    if (carDrag?.id !== e.pointerId) return;
    carDrag = null;
  };
  canvas.addEventListener('pointerup', (e) => {
    // a click (not a drag) on the radio's buttons
    const b = carDrag?.id === e.pointerId && carDrag.moved < 6 ? radioButtonUnder(e) : null;
    endCarDrag(e);
    if (b?.act === 'toggle') radio.toggle();
    else if (b?.act === 'next') radio.next();
    else if (b?.act === 'volume') radio.stepVolume();
    if (b) sound('pickup');
  });
  canvas.addEventListener('pointercancel', endCarDrag);
  canvas.addEventListener('click', () => {
    if (mode === 'walk' && controls.dragLook && controls.dragDist < 6) activateHovered();
    else if (mode === 'paused') ui.handlers.resume?.();
  });

  window.addEventListener('keydown', (e) => {
    // Fields you type in keep their keys. A slider (Moose Droppings' aim) isn't one: Space still drops.
    const typing = e.target instanceof HTMLInputElement ? e.target.type !== 'range' : e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
    if (typing) {
      if (e.key === 'Escape') (mode === 'admin' ? closeAdmin() : closeDirectory()); // (the directory's search box, admin's fields)
      return;
    }
    if (e.code === 'KeyA' && e.ctrlKey && e.shiftKey && !e.repeat) {
      e.preventDefault();
      adminKeys();
      return;
    }
    // Q backs out of whatever you're in: puts the tape back, closes the card or the slip,
    // stands you up. Not Esc: on Esc the browser lets go of the mouse and won't let the
    // store take it straight back ("Click to look around"). Esc still works, mouse-free.
    const back = e.code === 'KeyQ' ? 'q' : e.key === 'Escape' ? 'esc' : null;
    if (back) {
      if (e.repeat) return;
      const gesture = back === 'q'; // (a key press lets us recapture the mouse; Esc doesn't)
      if (mode === 'inspect') putBack(gesture);
      else if (mode === 'directory' || mode === 'card' || mode === 'receipt') closeDirectory(gesture);
      else if (mode === 'admin') closeAdmin(gesture);
      else if (mode === 'play') exitPlay(gesture);
      else if (mode === 'sit') standUp(gesture);
      else if (mode === 'car') leaveCar(gesture);
      return;
    }
    if (e.code === 'Backquote' && !e.repeat) {
      debug.toggle();
      return;
    }
    if (e.code === 'KeyP' && mode !== 'splash' && !e.repeat) {
      nextGraphics();
      return;
    }
    if (e.code === 'KeyN' && mode !== 'splash' && !e.repeat) {
      toggleSound();
      return;
    }
    if (mode === 'play') {
      const game = arcade.seated ? arcade.active : null;
      if (!game) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault(); // don't also "click" whichever panel button has focus
        if (!e.repeat) game.primary(true);
      } else if (game.steer && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
        e.preventDefault();
        game.steer(e.code === 'ArrowRight' ? 1 : -1);
      }
      return;
    }
    if (remoteKey(e)) return;
    if (mode === 'sit') {
      if (/^Key[WASD]$/.test(e.code)) standUp(true); // walking off gets you up
      return;
    }
    if (mode === 'car') {
      const k = CAR_VIEWS[{ Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4 }[e.code]]?.id;
      if (k) carView(k);
      return;
    }
    if (mode === 'walk' && e.code === 'KeyE') activateHovered();
    else if ((mode === 'walk' || mode === 'paused' || mode === 'card') && e.code === 'KeyM' && !e.repeat) {
      if (mode === 'card') closeDirectory(true);
      else openCard();
    } else if ((mode === 'walk' || mode === 'paused') && (e.code === 'KeyF' || e.key === '/')) {
      e.preventDefault();
      openDirectory();
    } else if (mode === 'inspect') {
      if (e.code === 'Space' || e.code === 'KeyR') {
        e.preventDefault();
        inspector.flip();
      } else if (e.code === 'KeyG' || e.code === 'Enter') {
        e.preventDefault();
        grab(true);
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        swapTape(e.code === 'ArrowRight' ? 1 : -1);
      }
    }
  });

  /**
   * The VCR's remote, while it's on screen (on the couch, or standing at the VCR with a
   * tape playing): 0 (or Home, like YouTube) back to the start, R (or ← on the couch) back
   * 5 seconds, Space play / pause, T subtitles.
   */
  function remoteKey(e) {
    if (!remoteShown || e.repeat) return false;
    const act =
      e.code === 'Digit0' || e.code === 'Numpad0' || e.code === 'Home'
        ? 'start'
        : e.code === 'KeyR' || ((mode === 'sit' || mode === 'car') && e.code === 'ArrowLeft')
          ? 'rewind'
          : e.code === 'Space'
            ? 'pause'
            : e.code === 'KeyT'
              ? 'subtitles'
              : null;
    if (!act) return false;
    e.preventDefault();
    remote(act);
    return true;
  }

  function remote(act) {
    if (act === 'start') theater.startOver();
    else if (act === 'rewind') theater.rewind();
    else if (act === 'pause') theater.togglePause();
    else if (act === 'subtitles') theater.toggleCaptions();
  }
  ui.on('remote', remote);
  ui.on('crouch', () => {
    controls.crouchToggle = !controls.crouchToggle;
    ui.setCrouch(controls.crouchToggle);
  });

  // the remote shows on the couch, or standing at the VCR empty-handed, once a tape's playing
  let remoteShown = false;
  function updateRemote() {
    const lounge = theater.venue.id === 'lounge';
    remoteShown = theater.controllable && (lounge ? mode === 'sit' || (mode === 'walk' && !carried && theater.nearVcr(camera.position)) : mode === 'car' && atDriveIn() && carSeat.seated);
    ui.showRemote(remoteShown && { paused: theater.paused, subtitles: theater.captions, title: lounge ? inVcr?.video.title : feature?.title });
  }

  window.addEventListener('keyup', (e) => {
    if (mode === 'play' && (e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault();
      arcade.active?.primary(false);
    }
    if (mode === 'play' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) arcade.active?.steer?.(0);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.fov = fovFor(camera.aspect);
    camera.updateProjectionMatrix();
    inspector.resize(camera.aspect, camera.fov);
    renderer.setSize(window.innerWidth, window.innerHeight);
    theater.resize(window.innerWidth, window.innerHeight);
  });

  // ------------------------------------------------------------ the counter and the drop box
  // Close to it and looking its way (no need to aim at a particular spot).
  const PROMPTS = new Set(['vcr', 'eject', 'vcrlocked', 'vcrfull', 'return', 'checkout', 'rented', 'onerental', 'counter']); // (what a touchscreen gets told about)
  const registerSpot = { x: store.register.front - 0.1, z: store.register.z };
  const cashierBox = new THREE.Box3(new THREE.Vector3(store.register.x + 0.35, 0, store.register.z - 0.35), new THREE.Vector3(store.register.x + 0.9, 1.95, store.register.z + 0.35));
  const look = new THREE.Vector3();
  function near(spot, dist) {
    const dx = spot.x - camera.position.x;
    const dz = spot.z - camera.position.z;
    const d = Math.hypot(dx, dz);
    if (d > dist) return false;
    camera.getWorldDirection(look);
    return d < 0.35 || (dx * look.x + dz * look.z) / d > 0.55;
  }

  // ------------------------------------------------------------ the front door's keys
  // The front door starts out locked, so you see the store before the lot: the keys are on
  // the lounge's cabinet, beside the VCR. Take them, click the door, and it's open from then
  // on (kept in this browser as `bb.frontDoor`: '' locked, 'keys' in your pocket, 'open').
  const keys = store.annex.lounge.keys;
  const { door } = plan;
  const doorBox = new THREE.Box3(new THREE.Vector3(door.x - door.width / 2, 0, plan.D / 2 - 0.1), new THREE.Vector3(door.x + door.width / 2, door.height, plan.D / 2 + 0.1));
  const keysAt = new THREE.Sphere(keys.group.position.clone().setY(keys.group.position.y + 0.01), 0.12);
  // while it's locked, a bar across the doorway (the leaves stay shut)
  const doorBar = { minX: doorBox.min.x, maxX: doorBox.max.x, minZ: plan.D / 2 - 0.06, maxZ: plan.D / 2 + 0.06 };
  let doorState = '';
  try {
    doorState = storage?.getItem('bb.frontDoor') || '';
  } catch {
    // (storage blocked: locked each visit)
  }
  function setDoor(state) {
    doorState = state;
    try {
      if (state) storage?.setItem('bb.frontDoor', state);
      else storage?.removeItem('bb.frontDoor');
    } catch {
      // (storage blocked)
    }
    keys.taken = state !== '';
    store.doors.locked = state !== 'open';
    const i = controls.colliders.indexOf(doorBar);
    if (store.doors.locked && i < 0) controls.colliders.push(doorBar);
    else if (!store.doors.locked && i >= 0) controls.colliders.splice(i, 1);
  }
  setDoor(doorState);
  function takeKeys() {
    if (keys.taken) return;
    setDoor('keys');
    sound('keys');
    ui.notice('', 'KEYS ACQUIRED');
  }
  let lockedNote = null;
  function tryDoor() {
    if (!store.doors.locked) return;
    if (doorState === 'keys') {
      setDoor('open'); // (and they swing open: you're right there)
      sound('unlock');
      return;
    }
    store.doors.rattle();
    sound('locked');
    lockedNote?.remove();
    lockedNote = ui.notice('It’s locked.');
  }
  const hitAt = new THREE.Vector3();
  /** How far along `ray` it meets `shape` (a Box3 or a Sphere), if within `far`. */
  function rayHits(ray, shape, far) {
    const p = shape.isBox3 ? ray.intersectBox(shape, hitAt) : ray.intersectSphere(shape, hitAt);
    const d = p ? p.distanceTo(ray.origin) : Infinity;
    return d <= far ? d : null;
  }

  // ------------------------------------------------------------ picking
  const raycaster = new THREE.Raycaster();
  raycaster.far = DIM.REACH;
  const center = new THREE.Vector2(0, 0);
  const toCam = new THREE.Vector3();
  // A small fan of rays so aiming between two tapes (or between shelves) still finds one.
  const FAN = [[0, 0], [0, -0.03], [0, 0.03], [-0.018, 0], [0.018, 0], [0, -0.06], [0, 0.06], [0, -0.09], [0, 0.09]];
  const probe = new THREE.Vector2();
  let slotDistance = Infinity; // distance to the tape raySlot() last found
  function raySlot(ndc, also = -1) {
    for (const [dx, dy] of FAN) {
      probe.set(ndc.x + dx / camera.aspect, ndc.y + dy);
      raycaster.setFromCamera(probe, camera);
      const h = tapes.hit(raycaster.ray, raycaster.far, also);
      if (!h) continue;
      // ignore tapes on the far side of a shelf (their face points away from us)
      const s = plan.slots[h.index];
      toCam.copy(camera.position).sub(h.point);
      if (toCam.x * s.face.n.x + toCam.z * s.face.n.z > 0) {
        slotDistance = h.distance;
        return h.index;
      }
    }
    slotDistance = Infinity;
    return -1;
  }

  /**
   * What the player is pointing at: a tape on a shelf, a prize-corner machine or a couch
   * (the nearest wins). Carrying a tape up to the VCR beats all of them.
   */
  function aim(ndc) {
    camera.updateMatrixWorld(); // aim from where the camera is now, not where it was last drawn
    // the VCR: your rental goes in (if it's empty); empty-handed, the tape in it comes out
    if (theater.nearVcr(camera.position)) {
      if (carried) {
        const kind = inVcr ? 'vcrfull' : isRented(carried) ? 'vcr' : 'vcrlocked';
        return { kind, key: `${kind}:${carried.slot}` };
      }
      if (inVcr) return { kind: 'eject', key: `eject:${inVcr.slot}` };
    }
    // the drop box by the door, and the register (with a tape: rent it; without: your card)
    if (carried && near(store.dropBox, 1.3)) return { kind: 'return', key: `return:${carried.slot}` };
    // the security monitor's buttons (before the till, which is right beside it)
    if (monitor) {
      raycaster.setFromCamera(ndc, camera);
      const b = monitor.pick(raycaster.ray, DIM.REACH + 1.4);
      if (b) return { kind: 'cctv', key: `cctv:${b.index}`, button: b.index };
    }
    // (with ?people, the cashier's the one to talk to: aiming at them from across the counter is the till)
    if (people) raycaster.setFromCamera(ndc, camera);
    const atCashier = people && people.staff[0] && rayHits(raycaster.ray, cashierBox, DIM.REACH + 1.6) !== null;
    if (atCashier || near(registerSpot, 1.5)) {
      if (!carried) return { kind: 'counter', key: 'counter' };
      const kind = isRented(carried) ? 'rented' : member.rental ? 'onerental' : 'checkout';
      return { kind, key: `${kind}:${carried.slot}` };
    }
    // (a tape you're carrying, not rented, can go back in its gap on the shelf)
    const home = carried && !isRented(carried) ? carried.slot : -1;
    const slot = raySlot(ndc, home);
    let best = slot === home && slot >= 0 ? { kind: 'shelve', key: `shelve:${slot}`, distance: slotDistance } : slot >= 0 ? { kind: 'tape', key: `tape:${slot}`, slot, distance: slotDistance } : null;
    raycaster.setFromCamera(ndc, camera);
    const far = DIM.REACH + 0.4;
    const game = arcade.pick(raycaster.ray, far);
    if (game && (!best || game.distance < best.distance)) best = { kind: 'game', key: `game:${arcade.games.indexOf(game.game)}`, game: game.game, distance: game.distance };
    const bh = boxSets.hit(raycaster.ray, raycaster.far);
    if (bh && (!best || bh.distance < best.distance)) {
      const n = plan.boxes[bh.index].face.n;
      toCam.copy(camera.position).sub(bh.point);
      if (toCam.x * n.x + toCam.z * n.z > 0) best = { kind: 'boxset', key: `box:${bh.index}`, box: bh.index, distance: bh.distance };
    }
    const seat = theater.pickSeat(raycaster.ray, far);
    // (a seat someone's shown in isn't offered: with ?people, see seats.js)
    if (seat && !people?.seatsTaken?.has(seat.index) && (!best || seat.distance < best.distance)) best = { kind: 'seat', key: `seat:${seat.index}`, seat: seat.seat, distance: seat.distance };
    // the keys by the VCR, and the front door while it's locked (once it's open, it's automatic)
    const kd = keys.taken ? null : rayHits(raycaster.ray, keysAt, far);
    if (kd !== null && (!best || kd < best.distance)) best = { kind: 'keys', key: 'keys', distance: kd };
    const dd = store.doors.locked ? rayHits(raycaster.ray, doorBox, far) : null;
    if (dd !== null && (!best || dd < best.distance)) best = { kind: 'door', key: `door:${doorState}`, distance: dd }; // (the key changes once you've the keys: the hint says so)
    // (your car: only once you're outside, and it's a big thing to click on, so a bit further)
    if (camera.position.z > plan.D / 2) {
      const car = CarSeat.pick(store.car, raycaster.ray, far + 1.2);
      if (car !== null && (!best || car < best.distance)) best = { kind: 'car', key: 'car', distance: car };
      const di = CarSeat.pick(store.driveIn.car, raycaster.ray, far + 1.2);
      if (di !== null && (!best || di < best.distance)) best = { kind: 'drivein', key: `drivein:${showtime(store.phase)}`, distance: di }; // (the key changes at dusk: the hint says so)
    }
    return best;
  }

  // ------------------------------------------------------------ thumbnails
  // The sales floor's first (the splash counts them), then the other rooms' quietly.
  const withThumbs = catalog.videos.filter((v) => v.thumb);
  let loaded = 0;
  const stock = catalog.videos.length + areaVideos.length; // every room's, not just the sales floor's
  if (withThumbs.length) ui.splashProgress(0, withThumbs.length, stock);
  else ui.splashStatus('ALL TAPES SHELVED', `${stock.toLocaleString('en-US')} IN STOCK`);
  // The lounge's YouTube player, empty, now: before the mouse is captured (see prepare()),
  // but not while the store's being built (it's a whole page, loading YouTube's player).
  if (!isTouch) theater.prepare();
  ui.splashReady();
  mark('ready to enter');
  const painted = new Set(); // (tapes whose thumbnail is on their cover now)
  // Most of the sales floor's thumbnails are in by now (they started downloading with the
  // catalogs), so painting them on could be one long stall: a breather every 8 ms lets
  // frames (and the Enter button) through.
  let sliceStart = performance.now();
  const breathe = async () => {
    if (performance.now() - sliceStart < 8) return;
    await (globalThis.scheduler?.yield?.() ?? new Promise((r) => setTimeout(r, 0)));
    sliceStart = performance.now();
  };
  const thumbFor = async (v) => {
    if (painted.has(v.id)) return;
    if (!(await loadThumb(v))) {
      if (!covered.has(v.id)) paintCover(v); // (no thumbnail after all: its painted art, then)
      return;
    }
    await breathe();
    if (painted.has(v.id)) return;
    painted.add(v.id);
    if (!withThumb.has(v.id)) paintCover(v);
    store.refreshArt(v);
    boxSets.refresh(v);
    inspector.refreshArt(v); // (the tape in your hands, if it's this one)
  };
  // The other rooms' thumbnails (Streams: three in every four) follow, three at a time,
  // and eight at a time once you head that way (past the sales floor). All at once, they
  // made the first few seconds in the store stutter: each is decoded and looked over on
  // the main thread.
  const areaThumbs = areaVideos.filter((v) => v.thumb);
  let areaLoaded = 0;
  // A link straight to a tape (?tape=<id>): its thumbnail and its shelf section's come
  // first, so they're there when you arrive; for a tape in Streams, the rest of the room's
  // come at full speed as well.
  const linked = pendingTape ? plan.slots.find((s) => s.video.id === pendingTape).video : null;
  const linkedShelf = linked ? [linked, ...(linked.area ? areaVideos : catalog.videos).filter((v) => v !== linked && v.aisle === linked.aisle)].filter((v) => v.thumb) : [];
  let areaHurry = Boolean(linked?.area); // (and set in tick(), when you leave the sales floor)
  const AREA_CALM = 3;
  const AREA_HURRY = 8;
  function loadAreaThumbs() {
    let next = 0;
    const worker = async (k) => {
      while (next < areaThumbs.length) {
        if (k >= AREA_CALM && !areaHurry) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        await thumbFor(areaThumbs[next++]);
        areaLoaded++;
      }
    };
    return Promise.all(Array.from({ length: AREA_HURRY }, (_, k) => worker(k)));
  }
  mapLimit(linkedShelf, 12, thumbFor)
    .then(() =>
      mapLimit(withThumbs, 12, async (v) => {
        await thumbFor(v);
        loaded++;
        ui.splashProgress(loaded, withThumbs.length, stock);
      }),
    )
    .then(() => {
      mark(`sales floor thumbnails (${withThumbs.length})`);
      warmQueue = null; // (the posters' new art, painted as their thumbnails came: up ahead of time too)
      return loadAreaThumbs();
    })
    .then(() => {
      mark(`other rooms' thumbnails (${areaThumbs.length})`);
      warmQueue = null;
    });

  // The other rooms' covers (see above). A cover with a thumbnail to come is painted once,
  // when it lands (thumbFor): painting each twice, art first, kept the graphics card busy
  // enough to stall frames. The rest are painted here, about 5 ms' worth at a time between
  // frames, starting once the store's on screen; and once you head that way (areaHurry),
  // so is any still waiting for its thumbnail.
  let unpainted = [...areaVideos];
  let waiting = [];
  function paintAreas() {
    if (areaHurry && waiting.length) {
      unpainted = [...waiting, ...unpainted];
      waiting = [];
    }
    const end = performance.now() + 5;
    const boxesLeft = boxSets.paintSome(end); // (Streams' box sets first)
    while (unpainted.length && performance.now() < end) {
      const v = unpainted.shift();
      if (covered.has(v.id)) continue;
      if (v.thumb && !areaHurry) waiting.push(v);
      else paintCover(v);
    }
    waiting = waiting.filter((v) => !covered.has(v.id));
    if (unpainted.length || boxesLeft) setTimeout(paintAreas, 20);
    else if (waiting.length) setTimeout(paintAreas, 250);
    else mark(`other rooms' covers painted (${areaVideos.length})`);
  }
  const ensureCover = (v) => covered.has(v.id) || paintCover(v); // (the directory's list, opened early)

  // ------------------------------------------------------------ the debug overlay (` or ?debug)
  const debug = new DebugOverlay({
    renderer,
    scenes: [scene, inspector.scene],
    boot,
    info: () => ({
      Where: `${roomAt(plan, camera.position)} (${camera.position.x.toFixed(1)}, ${camera.position.z.toFixed(1)})   ${mode}   graphics ${graphics.toUpperCase()}`,
      Others: presence.url ? `${Math.max(0, presence.total - 1)} here   up ${presence.stats.up} msgs ${presence.stats.upBytes} B   down ${presence.stats.down} msgs ${(presence.stats.downBytes / 1024).toFixed(1)} KB   over ${((performance.now() - presence.stats.since) / 1000).toFixed(0)} s` : 'no presence room',
      Tapes: `${plan.slots.length} on the shelves   thumbnails ${loaded + areaLoaded} of ${withThumbs.length + areaThumbs.length}`,
    }),
  });
  if (params.has('debug')) debug.toggle(true);

  // ------------------------------------------------------------ still or on the move
  // The hint bar (and a touchscreen's labelled halves) come up once you've been still for
  // HINT_DELAY seconds: not walking, not looking round, not turning the tape over. Any
  // of those puts them away again.
  const HINT_DELAY = 2;
  const LOOK_SPEED = 0.2; // rad/s: turning slower than this isn't looking round (a twitch of the mouse)
  let lastYaw = controls.yaw;
  let lastPitch = controls.pitch;
  let touchLearned = false;
  function trackActivity(dt) {
    const turned = Math.abs(controls.yaw - lastYaw) + Math.abs(controls.pitch - lastPitch);
    lastYaw = controls.yaw;
    lastPitch = controls.pitch;
    const looking = dt > 0 && turned / dt > LOOK_SPEED;
    const walking = Math.hypot(controls.vel.x, controls.vel.z) > 0.15;
    if (walking || looking || controls.touching || inspector.dragging) lastActive = time;
    ui.setStill(mode !== 'splash' && time - lastActive >= HINT_DELAY);
    // a touchscreen's halves are labelled until you've walked and looked with them
    if (isTouch && !touchLearned && controls.usedStick && controls.usedLook) {
      touchLearned = true;
      ui.setTouchLearned();
    }
  }

  // ------------------------------------------------------------ the door chime
  // It rings when you come up to the front door, as it did when you walked in, and
  // again each time you've stepped away from it and come back. You start by the door
  // (Enter rang it), so it waits until you've left once.
  let byDoor = true;
  function doorChime() {
    if (store.doors.locked) return; // (it rings as the door opens)
    const { door, D } = plan;
    const out = Math.abs(D / 2 - camera.position.z); // how far from the front wall (in or out)
    const side = Math.abs(camera.position.x - door.x) - door.width / 2;
    if (!byDoor && out < 1.0 && side < 0.5) {
      byDoor = true;
      sound('chime');
    } else if (byDoor && (out > 1.6 || side > 1.1)) byDoor = false; // (a margin, so it can't ring twice at the line)
  }

  // ------------------------------------------------------------ loop
  const timer = new THREE.Timer();
  timer.connect(document); // ignores time spent in a background tab
  let flushTimer = 1; // (the first frame sends the covers painted while loading)
  let dayCheck = 0;
  const spawn = plan.spawn;
  // The edge of the world: out on the lot, the view darkens as you come up to the edge of
  // what's there, and the more you look out at it, MUST KEEP WATCHING comes up. Turn back
  // or step back and it goes. EDGE: it starts `start` metres from the edge, full at `full`.
  const EDGE = { start: 12, full: 2.5 };
  const edgeEl = document.getElementById('edge');
  const edgeLook = new THREE.Vector3();
  let dread = 0;
  let dreadShown = -1;
  function edgeDread(dt, room) {
    let k = 0;
    if ((mode === 'walk' || mode === 'paused') && room === 'outside') {
      const p = camera.position;
      const o = plan.outside;
      camera.getWorldDirection(edgeLook);
      edgeLook.y = 0;
      edgeLook.normalize();
      for (const [dist, nx, nz] of [[p.x - o.x0, -1, 0], [o.x1 - p.x, 1, 0], [o.z1 - p.z, 0, 1]]) {
        const near = THREE.MathUtils.clamp((EDGE.start - dist) / (EDGE.start - EDGE.full), 0, 1);
        k = Math.max(k, near * THREE.MathUtils.smoothstep(edgeLook.x * nx + edgeLook.z * nz, -0.2, 0.6));
      }
    }
    dread += (k - dread) * Math.min(1, dt * 2.5); // (it creeps in, and lifts)
    if (Math.abs(dread - dreadShown) < 0.004 && !(dread < 0.004 && dreadShown > 0)) return;
    dreadShown = dread < 0.004 ? 0 : dread;
    edgeEl.hidden = dreadShown === 0;
    edgeEl.style.setProperty('--dread', (dreadShown * 0.95).toFixed(3));
    edgeEl.style.setProperty('--words', THREE.MathUtils.smoothstep(dreadShown, 0.35, 0.8).toFixed(3));
  }

  let wallDt = 1 / 60; // (this frame's real time, for watching: the loop sets it)
  function tick(dt) {
    time += dt;
    if (mode === 'splash') {
      // slow establishing shot down the aisles
      camera.position.set(spawn.x + Math.sin(time * 0.15) * 0.6, DIM.EYE + 0.1, spawn.z - 0.3);
      camera.rotation.set(-0.05, Math.sin(time * 0.12) * 0.35, 0, 'YXZ');
    } else if (!arcade.busy && !theater.busy && !carSeat.busy) {
      controls.update(dt);
    }
    arcade.update(dt, camera); // the machines, and the camera while crouching / seated
    theater.update(dt, camera); // the couch's camera, the tape playing
    carSeat.update(dt, camera); // getting in and out of your car
    if (mode === 'car') dresser.frame(); // (the spots' rings follow the view)
    radio.update(camera.position, carSeat.car && carSeat.car === radio.car, roomAt(plan, camera.position) !== 'outside', dt); // (muffled once you're out, unheard indoors)
    showPrizes(store.car, camera.position.distanceToSquared(store.car.position) < 18 * 18);
    if (mode === 'walk') {
      // (on a touchscreen there's no crosshair: only the VCR's prompt shows)
      if (!isTouch) setTarget(aim(controls.dragLook ? mouse : center));
      else {
        const t = aim(center);
        setTarget(t && PROMPTS.has(t.kind) ? t : null);
      }
    }
    updateRemote();
    trackActivity(dt);
    if (mode === 'walk') doorChime();
    if (mode !== 'splash') overdueReminders(dt);
    if (mode === 'walk') clerkReminder();
    // the store's sound: which room, the lounge's tape, the shop window, footsteps
    const here = camera.position;
    const room = roomAt(plan, here);
    if (room !== 'main' && room !== 'outside') areaHurry = true; // (on your way to Streams: its thumbnails, faster)
    audio.update(dt, {
      room,
      mode,
      tape: theater.level || 0,
      front: room === 'outside' ? 1 : room === 'main' ? Math.max(0, 1 - (plan.D / 2 - here.z) / 4) : 0,
      speed: mode === 'walk' ? Math.min(1, Math.hypot(controls.vel.x, controls.vel.z) / DIM.WALK) : 0,
      surface: room === 'outside' ? 'asphalt' : room === 'main' && here.z > plan.D / 2 - 3.4 ? 'tile' : 'carpet',
    });
    edgeDread(dt, room);
    // watching earns tokens (only while the picture's up and not paused): the lounge's, or
    // the drive-in's own bonus, if you're near enough to hear it
    if (theater.stage === 'playing' && !theater.paused) {
      // (by the clock, not the simulation's step, which is held to 1/20 s: a slow machine
      // drawing 15 frames a second would otherwise be paid for 3/4 of what it watched)
      if (theater.venue.id === 'lounge') economy.watch(wallDt, 'lounge');
      else if (theater.level > 0) economy.watch(wallDt, 'drivein');
    }
    // back inside, the drive-in's film stops (it'd only be using the player for nothing)
    if (theater.venue.id === 'drivein' && theater.video && room !== 'outside') theater.eject();
    if (mode !== 'splash') presence.update(dt, camera, culling.visible, doing(room));
    if (people) {
      monitor.update(dt, camera, peopleLive ? Math.max(1, presence.total) : people.people.length + 1);
      if (peopleLive) {
        // (the tapes you've got: someone else putting the same one back doesn't fill your gap)
        people.reserved.clear();
        if (heldSlot >= 0) people.reserved.add(heldSlot);
        if (carried) people.reserved.add(carried.slot);
        // a car in the lot for everyone here (inside or out), once a second
        if ((carsClock += dt) > 1) {
          carsClock = 0;
          lotCars.set(people.people.filter((p) => p.pose !== 'gone').map((p) => p.id));
        }
      }
      lotCars.update(dt);
      // (the rooms the security monitor's showing too, when it's drawing its picture this frame)
      const mySeat = theater.seat ? plan.lounge.seats.indexOf(theater.seat) : -1;
      if (peopleLive && people.arrivals.length) {
        people.arrivals.length = 0;
        // someone else came in: a soft ding of the door's chime, fainter the further off you are
        if (mode !== 'splash' && arrivalBell.ring(performance.now() / 1000)) {
          const dist = Math.hypot(camera.position.x - plan.door.x, camera.position.z - plan.D / 2);
          audio.play('softChime', { level: arrivalLevel(dist, room) });
        }
      }
      people.update(dt, camera, monitor.due ? new Set([...culling.visible, ...monitor.rooms()]) : culling.visible, mySeat);
      // (a throw pillow's put away while someone's in its seat, you included)
      const sat = new Set(people.seatsTaken);
      if (mySeat >= 0) sat.add(mySeat);
      const key = [...sat].sort().join();
      if (key !== pillowKey) store.annex.lounge.pillows.clear(sat);
      pillowKey = key;
    }
    showPrizes(store.driveIn.car, camera.position.distanceToSquared(store.driveIn.car.position) < 18 * 18);
    if (store.car.userData.prizesShown || store.driveIn.car.userData.prizesShown) lcd.update(dt, radio.display, radio.on || radio.volShown > 0); // (VOL shows even while it's muted)
    // a visit that runs past midnight counts for the new day too
    if (mode !== 'splash' && (dayCheck += dt) > 30) {
      dayCheck = 0;
      economy.do({ type: 'visit' });
      if (!skyFixed) store.setPhase(phaseFor(new Date())); // (the sky follows the clock)
    }
    store.update(dt, time, camera);
    inspector.update(dt, mode === 'walk' ? Math.min(1, Math.hypot(controls.vel.x, controls.vel.z) / DIM.WALK) : 0);
    flushTimer += dt;
    if (flushTimer > 0.35) {
      flushTimer = 0;
      atlas.flush();
      boxSets.flush();
    }
  }

  function draw() {
    if (monitor?.due) monitor.render(renderer, scene, culling); // (sets the culling for its cameras: put back below)
    culling.update(camera);
    debug.beginDraw();
    renderer.clear();
    if (ps1.enabled) ps1.render(scene, camera);
    else renderer.render(scene, camera);
    inspector.render(renderer, ps1.enabled ? ps1 : null);
    debug.endDraw();
    theater.render(camera, culling.visible);
  }

  // ------------------------------------------------------------ textures, ahead of time
  // A texture goes to the graphics card the first time something using it is drawn, and a
  // canvas into an sRGB texture is a slow upload (see CanvasTarget, textures.js): turning
  // round on the sales floor, or the lounge coming into view, was a stall of ~140 ms. So
  // the store's been on screen a moment (its first textures and covers are in by then),
  // the ones not up yet are sent a few at a time, about a third of a megapixel a frame.
  // (Not in PS1 Mode: it sends its own, shrunk.)
  let warmQueue = null;
  let warmFrom = Infinity; // (set at the first frame)
  function warmTextures() {
    if (ps1.enabled || performance.now() < warmFrom) return;
    if (!warmQueue) {
      const seen = new Set();
      warmQueue = [];
      scene.traverse((o) => {
        for (const m of [].concat(o.material || [])) {
          for (const t of [m.map, m.emissiveMap, m.alphaMap]) {
            if (!t || seen.has(t) || t.isRenderTargetTexture || !t.image?.width) continue;
            seen.add(t);
            warmQueue.push(t);
          }
        }
      });
    }
    let budget = 3e5;
    while (warmQueue.length && budget > 0) {
      const t = warmQueue.shift();
      if (renderer.properties.get(t).__version === t.version) continue; // (up already)
      renderer.initTexture(t);
      budget -= t.image.width * t.image.height;
    }
  }

  // PS1 Mode's low-res pass draws into a render target, and three builds other versions
  // of the shaders for that. They're compiled in the background a while after the load
  // (the graphics driver does it off the page's thread), so the first switch to PS1
  // doesn't freeze the store waiting for them. Its shrunk textures are made then too.
  // (A load in PS1 Mode did both already.)
  setTimeout(() => {
    if (!ps1.enabled) ps1.warmUp([[scene, camera], [inspector.scene, inspector.camera]]);
  }, 10000);

  /**
   * Software rendering: asked about only if the first seconds in the store run slowly
   * (under 30 frames a second), since asking the graphics driver its name waits for
   * everything queued for it. If it's not a graphics card, drop to SOFTWARE_RATIO and say
   * why, once.
   */
  const slow = { time: 0, frames: 0, done: false };
  function checkSoftware(dt) {
    if (slow.done || mode !== 'walk') return;
    slow.time += dt;
    slow.frames++;
    if (slow.time < 3) return;
    slow.done = true;
    if (slow.time / slow.frames < 1 / 30) return;
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    if (!/Basic Render|SwiftShader|llvmpipe|softpipe|software/i.test(name)) return;
    softwareGL = true;
    setGraphics(graphics, false);
    ui.notice('Hardware acceleration is off in your browser, so the store is drawn at a lower resolution.', 'GRAPHICS');
  }

  // Dev-only `?manual`: no render loop; frames happen only via __bb.advance(). The smoke
  // tests use it so software-rendered CI machines aren't drawing frames nobody looks at.
  const manualClock = import.meta.env.DEV && new URLSearchParams(location.search).has('manual');
  if (!manualClock) {
    let firstFrame = true;
    renderer.setAnimationLoop((timestamp) => {
      const t0 = performance.now();
      timer.update(timestamp);
      const real = timer.getDelta();
      wallDt = Math.min(real, 0.25); // (a background tab's gap isn't counted)
      tick(Math.min(real, 0.05));
      checkSoftware(wallDt);
      draw();
      const t1 = performance.now();
      debug.frame(t1, t1 - t0);
      if (!firstFrame && warmQueue?.length !== 0) warmTextures();
      if (firstFrame) {
        firstFrame = false;
        warmFrom = t1 + 1500;
        mark(`first frame drawn (it took ${Math.round(t1 - t0)} ms: textures go to the graphics card)`);
        setTimeout(paintAreas, 0);
        renderer.compileAsync(inspector.scene, inspector.camera); // (the held tape's shaders, before the first pick-up)
      }
    });
  } else {
    draw();
    setTimeout(paintAreas, 0);
    renderer.compileAsync(inspector.scene, inspector.camera);
  }

  if (import.meta.env.DEV) {
    // test hooks: inspect state and step the simulation deterministically
    window.__bb = {
      plan, catalog, controls, camera, scene, presence, get people() { return people; }, get monitor() { return monitor; }, renderer, tapes, boxSets, atlas, openBox, swapTape, member, openCard, returnTape, checkOut, ejectTape, shelveTape, restoreRental, audio, inspector, store, arcade, ps1, culling, theater, setPS1, setGraphics, goToVideo, pickUp, putBack, grab, insertTape, sitDown, standUp, setMode, raySlot, aim, enterPlay, exitPlay,
      ui, carSeat, decor, collection, known, dresser, enterCar, carView, leaveCar, radio, keys, takeKeys, tryDoor, setDoor,
      get doorState() { return doorState; },
      get mode() { return mode; },
      get graphics() { return graphics; },
      get hovered() { return hovered; },
      get target() { return target; },
      get carried() { return carried; },
      get remoteShown() { return remoteShown; },
      get inVcr() { return inVcr; },
      /** Let go of any tape you're carrying and empty the VCR (resets between tests). */
      emptyHands,
      advance(seconds, step = 1 / 60) {
        wallDt = step;
        for (let t = 0; t < seconds; t += step) tick(step);
        draw();
      },
    };
  }
}

main();
