// Pretend visitors for the presence room (EXPLORATORY: docs/presence.md). Opens N WebSockets
// to /api/presence, walks each one round the sales floor like a person browsing (walk a
// few seconds, stand a while, sometimes stand a long time: watching the lounge's tape), and
// counts what goes each way. The counts are what Cloudflare would bill: every message *in*
// to the room is 1/20 of a request, messages out are free.
//
//   node scripts/presence-bots.mjs [url] [bots] [seconds] [moving]
//   e.g. node scripts/presence-bots.mjs ws://localhost:8788/api/presence 30 60 0.4
//
// `moving` is the share of the time a bot spends walking (0..1).
import { TICK, decode, encodePos } from '../src/presence-wire.js';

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

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

for (let i = 0; i < N; i++) {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const bot = { ws, x: (rand() * 2 - 1) * R * 0.8, z: (rand() * 2 - 1) * R * 0.8, yaw: rand() * 6.28, walking: false, until: 0, clock: 0, sent: false };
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
      b.walking = rand() < moving;
      b.until = t + (b.walking ? 2 + rand() * 4 : rand() < 0.15 ? 30 + rand() * 60 : 3 + rand() * 8);
      if (b.walking) b.yaw = rand() * 6.28;
    }
    let moved = !b.sent;
    if (b.walking) {
      b.x = Math.max(-R, Math.min(R, b.x + Math.sin(b.yaw) * 1.4 * dt));
      b.z = Math.max(-R, Math.min(R, b.z + Math.cos(b.yaw) * 1.4 * dt));
      moved = true;
    }
    b.clock += dt;
    if (moved && b.clock >= TICK) {
      b.ws.send(encodePos(b.x, 1.6, b.z, b.yaw));
      b.sent = true;
      b.clock = 0;
      up++;
      upBytes += 8;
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
