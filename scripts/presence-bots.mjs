// Pretend visitors for the presence room (EXPLORATORY: docs/presence.md). Opens N WebSockets
// to /api/presence, walks each one round the sales floor like a person browsing (walk a
// few seconds, stand a while, sometimes stand a long time: watching the lounge's tape), and
// counts what goes each way. The counts are what Cloudflare would bill: every message *in*
// to the room is 1/20 of a request, messages out are free.
//
//   node scripts/presence-bots.mjs [url] [bots] [seconds] [moving]
//   e.g. node scripts/presence-bots.mjs ws://localhost:8788/api/presence 30 60 0.4
//
// `moving` is the share of the time a bot spends walking (0..1). With MIX=1 they do what
// people do, too: the first few sit on the couches, play the prize machines (4 capsule
// machines, Moose Droppings) and queue at the till, and some of the rest pick a tape up
// now and then (SLOTS: how many slots the store has; HOLD: a list of slots to take, to put
// the gaps where you're looking). Each bot keeps a look of its own (their colours, on screen).
// WALK: a JSON file of the sales floor's walkable points ({ pts: [[x, z, slot]], nb }: the
// tape by each point, and each point's neighbours), so they keep to the aisles and take a
// tape from the shelf they're standing at.
// On staging (wss://staging.brutalbuster.com/api/presence), its sign-in is passed with the
// service token in .env.staging (scripts/staging-access.mjs).
import fs from 'node:fs';
import { TICK, STATE, decode, encodePos } from '../src/presence-wire.js';
import { accessFor } from './staging-access.mjs';

const [url = 'ws://localhost:8788/api/presence', bots = '20', seconds = '60', movingArg = '0.4'] = process.argv.slice(2);
const N = Number(bots);
const T = Number(seconds);
const moving = Number(movingArg);

let up = 0;
let upBytes = 0;
let down = 0;
let downBytes = 0;
let lastTotal = 0;
let maxShown = 0;
const sockets = [];
const R = Number(process.env.RANGE || 8); // metres either side of the middle the bots keep to
const MIX = process.env.MIX === '1';
const SLOTS = Number(process.env.SLOTS || 200);
const HOLD = (process.env.HOLD || '').split(',').filter(Boolean).map(Number);
const WALK = process.env.WALK ? JSON.parse(fs.readFileSync(process.env.WALK, 'utf8')) : null;
// the first bots' jobs, with MIX: seats 0-5 (one of each, then a second wanting seat 4), the
// machines (two at the first capsule machine), and the till
const JOBS = [
  ...[1, 4, 0, 3, 5, 4].map((arg) => ({ state: STATE.SIT, arg })),
  ...[0, 0, 1, 2, 3, 4].map((arg) => ({ state: STATE.MACHINE, arg })),
  { state: STATE.QUEUE, arg: 0 },
];

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

for (let i = 0; i < N; i++) {
  // (Node's WebSocket takes headers: the token, for staging only)
  const ws = new WebSocket(url, { headers: accessFor(url.replace(/^ws/, 'http')) });
  ws.binaryType = 'arraybuffer';
  const bot = { ws, x: (rand() * 2 - 1) * R * 0.8, z: (rand() * 2 - 1) * R * 0.8, yaw: rand() * 6.28, walking: false, until: 0, clock: 0, sent: false, look: 1 + Math.floor(rand() * 65534), job: MIX ? JOBS[i] : null, state: STATE.BROWSE, arg: 0 };
  if (bot.job) Object.assign(bot, bot.job);
  if (WALK) {
    bot.at = Math.floor(rand() * WALK.pts.length);
    [bot.x, bot.z] = WALK.pts[bot.at];
  }
  ws.onmessage = (e) => {
    if (typeof e.data === 'string') return;
    down++;
    downBytes += e.data.byteLength;
    const m = decode(e.data);
    if (m?.type === 'snap') {
      lastTotal = m.total;
      maxShown = Math.max(maxShown, m.people.length);
    }
  };
  ws.onerror = () => {};
  sockets.push(bot);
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
      // (standing at a shelf, a tape in their hands now and then)
      if (MIX && !b.job) {
        const holding = !b.walking && rand() < 0.5;
        const by = WALK ? WALK.pts[b.at][2] : -1;
        const slot = HOLD.length ? HOLD[sockets.indexOf(b) % HOLD.length] : by >= 0 ? by : WALK ? -1 : Math.floor(rand() * SLOTS);
        Object.assign(b, holding && slot >= 0 ? { state: STATE.HOLD, arg: slot } : { state: STATE.BROWSE, arg: 0 });
        b.sent = false;
      }
    }
    let moved = !b.sent;
    if (b.walking && WALK) {
      // along the aisles: on to a neighbouring point (not straight back), and the next
      if (b.next === undefined) {
        const nb = WALK.nb[b.at].filter((k) => k !== b.prev);
        b.next = nb.length ? nb[Math.floor(rand() * nb.length)] : b.prev ?? b.at;
      }
      const [tx, tz] = WALK.pts[b.next];
      const d = Math.hypot(tx - b.x, tz - b.z);
      const step = Math.min(d, 1.2 * dt);
      if (d > 1e-6) {
        b.yaw = Math.atan2(tx - b.x, tz - b.z);
        b.x += ((tx - b.x) / d) * step;
        b.z += ((tz - b.z) / d) * step;
      }
      if (d <= step + 1e-6) {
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
      b.ws.send(encodePos(b.x, b.z, b.yaw, b.state, b.arg, b.look));
      b.sent = true;
      b.clock = 0;
      up++;
      upBytes += 11;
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
      up: { messages: up, bytes: upBytes, perBotHour: Math.round(perBotHour(up)) },
      down: { messages: down, bytes: downBytes, perBotHourKB: Math.round(perBotHour(downBytes) / 1024) },
      billedRequestsPerBotHour: Math.round(perBotHour(up) / 20 * 10) / 10,
    }, null, 2));
    setTimeout(() => process.exit(0), 300);
  }
}, dt * 1000);
