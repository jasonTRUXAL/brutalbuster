// Pretend visitors for the presence room (docs/presence.md). Opens N WebSockets to
// /api/presence and has each do what people do in the store, and counts what goes each
// way. The counts are what Cloudflare would bill: every message *in* to the room is 1/20
// of a request, messages out are free.
//
//   node scripts/presence-bots.mjs [url] [bots] [seconds] [moving]
//   e.g. node scripts/presence-bots.mjs wss://staging.brutalbuster.com/api/presence 25 300 0.4
//        node scripts/presence-bots.mjs ws://localhost:8789/api/presence 30 60 0.4
//
// `moving` is the share of the time a bot spends walking (0..1).
//
// The store's own layout: the script fetches that store's catalogues (catalog.json,
// streams.json, from the same address) and lays the store out as the game does
// (layout.js), so the bots walk its aisles (a grid of the sales floor's open floor, kept
// clear of the shelves) and pick up tapes from the shelf they're standing at. MIX=0 makes
// them only walk and stand (no jobs, no tapes). With MIX on (the default), the first few
// have jobs: sitting on the couches (one sat down when it was full), playing the prize
// machines (two at the first capsule machine) and queuing at the till. Each bot keeps a
// look of its own (its colours, on screen). If the catalogues can't be had, they walk
// within RANGE metres of the middle instead (through the shelves: they're not players).
//
// On staging, its sign-in is passed with the service token in .env.staging
// (scripts/staging-access.mjs).
import { TICK, STATE, MOVE, decode, encodePos, tapeKey } from '../src/presence-wire.js';
import { normalizeCatalog, addArea, AREAS } from '../src/catalog.js';
import { planStore, slotMatrix } from '../src/layout.js';
import { DIM } from '../src/config.js';
import { accessFor } from './staging-access.mjs';
import * as THREE from 'three';

const [url = 'ws://localhost:8789/api/presence', bots = '20', seconds = '60', movingArg = '0.4'] = process.argv.slice(2);
const N = Number(bots);
const T = Number(seconds);
const moving = Number(movingArg);
const MIX = process.env.MIX !== '0';
const R = Number(process.env.RANGE || 4); // (without a map: metres either side of the middle)
// the first bots' jobs: seats 0-5 (one of each, then a second wanting seat 4), the machines
// (two at the first capsule machine), and the till
const JOBS = [
  ...[1, 4, 0, 3, 5, 4].map((arg) => ({ state: STATE.SIT, arg })),
  ...[0, 0, 1, 2, 3, 4].map((arg) => ({ state: STATE.MACHINE, arg })),
  { state: STATE.QUEUE, arg: 0 },
];

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/**
 * The sales floor's walkable points, on a half-metre grid kept clear of the shelves (the
 * plan's colliders, a body's width out), each with its neighbours and the tape nearest
 * it (within a metre), or null if the store's catalogues can't be had.
 */
async function walkMap() {
  const site = new URL(url.replace(/^ws/, 'http'));
  site.pathname = '/';
  const get = async (file) => {
    const u = new URL(file, site).href;
    const res = await fetch(u, { headers: { ...accessFor(u), connection: 'close' } });
    if (!res.ok) throw new Error(`${file}: ${res.status}`);
    return res.json();
  };
  let plan;
  try {
    const catalog = normalizeCatalog(await get('catalog.json'));
    for (const area of AREAS) addArea(catalog, area, await get(area.file).catch(() => ({ videos: [] })));
    plan = planStore(catalog);
  } catch (err) {
    console.warn(`(no floor map: ${err.message}; walking within ${R} m of the middle)`);
    return null;
  }
  const r = DIM.RADIUS + 0.05;
  const free = (x, z) => !plan.colliders.some((c) => x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r);
  const step = 0.5;
  const pts = [];
  const at = new Map();
  for (let x = -plan.W / 2 + 0.5; x < plan.W / 2 - 0.4; x += step) {
    for (let z = -plan.D / 2 + 0.5; z < plan.D / 2 - 3.4; z += step) {
      // (not the doorway's strip at the front: nobody idles there)
      if (!free(x, z)) continue;
      at.set(`${x.toFixed(2)},${z.toFixed(2)}`, pts.length);
      pts.push({ x, z, tape: null });
    }
  }
  // the tape nearest each point, on the sales floor's open shelves
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const tapes = plan.slots.filter((s) => s.face && !s.box && s.face.room === 'main').map((s) => (v.setFromMatrixPosition(slotMatrix(s, m)), { x: v.x, z: v.z, key: tapeKey(s.video.id) }));
  for (const p of pts) {
    let best = 1.0;
    for (const t of tapes) {
      const d = Math.hypot(t.x - p.x, t.z - p.z);
      if (d < best) [best, p.tape] = [d, t.key];
    }
  }
  const nb = pts.map(({ x, z }) => {
    const out = [];
    for (const dx of [-step, 0, step]) {
      for (const dz of [-step, 0, step]) {
        const k = at.get(`${(x + dx).toFixed(2)},${(z + dz).toFixed(2)}`);
        if ((dx || dz) && k !== undefined && free(x + dx / 2, z + dz / 2)) out.push(k);
      }
    }
    return out;
  });
  console.log(`(floor map: ${pts.length} points, ${pts.filter((p) => p.tape !== null).length} by a shelf, from ${site.host})`);
  return { pts, nb };
}

const map = await walkMap();

let up = 0;
let upBytes = 0;
let down = 0;
let downBytes = 0;
let lastTotal = 0;
let maxShown = 0;
const sockets = [];

let moves = 0;
/** A bot's WebSocket (again, when its room moves it into a busier one). */
function open(bot) {
  // (Node's WebSocket takes headers: the token, for staging only)
  const ws = new WebSocket(url, { headers: accessFor(url.replace(/^ws/, 'http')) });
  ws.binaryType = 'arraybuffer';
  ws.onmessage = (e) => {
    if (typeof e.data === 'string') return;
    down++;
    downBytes += e.data.byteLength;
    const msg = decode(e.data);
    if (msg?.type === 'snap') {
      lastTotal = msg.total;
      maxShown = Math.max(maxShown, msg.people.length);
      bot.sees = msg.people.length; // (in its room, itself included)
    }
  };
  ws.onclose = (e) => {
    if (e.code !== MOVE) return;
    moves++;
    bot.sent = false;
    setTimeout(() => open(bot), 300);
  };
  ws.onerror = () => {};
  bot.ws = ws;
}

for (let i = 0; i < N; i++) {
  const bot = { ws: null, x: (rand() * 2 - 1) * R * 0.8, z: (rand() * 2 - 1) * R * 0.8, yaw: rand() * 6.28, walking: false, until: 0, clock: 0, sent: false, look: 1 + Math.floor(rand() * 65534), job: MIX ? JOBS[i] : null, state: STATE.BROWSE, arg: 0 };
  if (bot.job) Object.assign(bot, bot.job);
  if (map) {
    bot.at = Math.floor(rand() * map.pts.length);
    ({ x: bot.x, z: bot.z } = map.pts[bot.at]);
  }
  open(bot);
  sockets.push(bot);
}
// ROOMS=1: every 10 s, how many each bot sees in its room (its own included)
if (process.env.ROOMS === '1') {
  setInterval(() => {
    const seen = {};
    for (const b of sockets) seen[b.sees ?? 0] = (seen[b.sees ?? 0] || 0) + 1;
    console.log(`${Math.round((Date.now() - started) / 1000)}s  store: ${lastTotal}  rooms seen (people in it: bots): ${JSON.stringify(seen)}  moves: ${moves}`);
  }, 10000);
}

const started = Date.now();
const dt = 0.05;
const timer = setInterval(() => {
  const t = (Date.now() - started) / 1000;
  for (const b of sockets) {
    if (b.ws.readyState !== WebSocket.OPEN) continue;
    if (t > b.until) {
      // walk for 2-6 s, or stand: mostly short looks at a shelf, now and then a long stay
      b.walking = !b.job && rand() < moving;
      b.until = t + (b.walking ? 2 + rand() * 4 : rand() < 0.15 ? 30 + rand() * 60 : 3 + rand() * 8);
      if (b.walking) b.yaw = rand() * 6.28;
      // (standing at a shelf, the tape nearest in their hands now and then)
      if (MIX && !b.job) {
        const tape = map && !b.walking && rand() < 0.5 ? map.pts[b.at].tape : null;
        Object.assign(b, tape !== null ? { state: STATE.HOLD, arg: tape } : { state: STATE.BROWSE, arg: 0 });
        b.sent = false;
      }
    }
    let moved = !b.sent;
    if (b.walking && map) {
      // along the aisles: on to a neighbouring point (not straight back), and the next
      if (b.next === undefined) {
        const nb = map.nb[b.at].filter((k) => k !== b.prev);
        b.next = nb.length ? nb[Math.floor(rand() * nb.length)] : b.prev ?? b.at;
      }
      const { x: tx, z: tz } = map.pts[b.next];
      const d = Math.hypot(tx - b.x, tz - b.z);
      const stride = Math.min(d, 1.2 * dt);
      if (d > 1e-6) {
        b.yaw = Math.atan2(tx - b.x, tz - b.z);
        b.x += ((tx - b.x) / d) * stride;
        b.z += ((tz - b.z) / d) * stride;
      }
      if (d <= stride + 1e-6) {
        b.prev = b.at;
        b.at = b.next;
        b.next = undefined;
      }
      moved = true;
    } else if (b.walking) {
      b.x = Math.max(-R, Math.min(R, b.x + Math.sin(b.yaw) * 1.4 * dt));
      b.z = Math.max(-R, Math.min(R, b.z + Math.cos(b.yaw) * 1.4 * dt));
      moved = true;
    }
    b.clock += dt;
    if (moved && b.clock >= TICK) {
      const msg = encodePos(b.x, b.z, b.yaw, b.state, b.arg, b.look);
      b.ws.send(msg);
      b.sent = true;
      b.clock = 0;
      up++;
      upBytes += msg.byteLength;
    }
  }
  if (t >= T) {
    clearInterval(timer);
    for (const b of sockets) b.ws.close();
    const perBotHour = (x) => ((x / N) * 3600) / T;
    console.log(JSON.stringify({
      bots: N,
      seconds: T,
      movingShare: moving,
      roomCount: lastTotal,
      largestSnapshot: maxShown,
      movedRooms: moves,
      up: { messages: up, bytes: upBytes, perBotHour: Math.round(perBotHour(up)) },
      down: { messages: down, bytes: downBytes, perBotHourKB: Math.round(perBotHour(downBytes) / 1024) },
      billedRequestsPerBotHour: Math.round(perBotHour(up) / 20 * 10) / 10,
    }, null, 2));
    setTimeout(() => process.exit(0), 300);
  }
}, dt * 1000);
