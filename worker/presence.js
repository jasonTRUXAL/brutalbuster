// Who else is in the store (EXPLORATORY: see docs/presence.md). One Durable Object is one
// room of people who can see each other: everyone's browser keeps a WebSocket open to it
// (GET /api/presence), sends where it is and what it's doing at most every TICK, only when
// that changes (13 bytes), and gets back a snapshot of everyone, sent at most every TICK
// while anything changes. The room adds how long each has been doing it (`age`): the
// prize corner's and the couches' rules need who started first.
//
// Written for Cloudflare's billing (docs/presence.md has the sums):
// - The WebSocket Hibernation API (`ctx.acceptWebSocket`): while nobody moves, the object
//   sleeps and isn't billed for its time, the sockets stay open, and the count is still
//   right when it wakes (`ctx.getWebSockets()`).
// - Messages *to* the browsers are free; each one *from* a browser is billed as 1/20 of a
//   request. So the browser sends only when it has moved, and the room sends one snapshot
//   to everyone per tick rather than relaying each move as it comes in.
// - Keepalive pings are answered by Cloudflare without waking the object
//   (`setWebSocketAutoResponse`), and aren't billed.
// - Positions live in each socket's attachment (a few bytes, survives hibernation), not in
//   storage: nothing here is written to disk.
import { DurableObject } from 'cloudflare:workers';
import { MAX_SNAP, TICK, decodePos, encodeSnap, encodeYou } from '../src/presence-wire.js';

const MAX_PEOPLE = 200; // sockets one room takes; past this the browser is told the room's full
const RATE = 4; // position messages a second a socket may send before they're ignored

export class PresenceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // answered at Cloudflare's edge, without waking (or billing) the object
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.dirty = false;
    this.timer = null;
    this.nextId = 1;
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const sockets = this.ctx.getWebSockets();
    if (sockets.length >= MAX_PEOPLE) return new Response('Room full', { status: 503 });
    // (ids only need to be unique among the sockets open now; after hibernation, start past them)
    for (const s of sockets) this.nextId = Math.max(this.nextId, (s.deserializeAttachment()?.id || 0) + 1);
    const id = ((this.nextId++ - 1) % 65535) + 1;
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ id, p: null, t: 0, n: 0 });
    pair[1].send(encodeYou(id));
    this.touch(); // (the newcomer gets everyone, everyone gets the new count)
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage(ws, data) {
    const p = decodePos(data);
    if (!p) return;
    const a = ws.deserializeAttachment();
    // a simple rate limit: RATE a second, averaged over the last second
    const now = Date.now();
    if (now - a.t > 1000) {
      a.t = now;
      a.n = 0;
    }
    if (++a.n > RATE) {
      // Ignoring a flood isn't enough: every message that reaches the room is billed, so a
      // socket sending far too fast is closed (reconnecting costs it a request each time)
      if (a.n > RATE * 3) ws.close(1008, 'Too fast');
      else ws.serializeAttachment(a);
      return;
    }
    // (when they started doing what they're doing: kept while it's the same thing)
    if (!a.p || a.p.state !== p.state || a.p.arg !== p.arg) a.since = now;
    a.p = p;
    ws.serializeAttachment(a);
    this.touch();
  }

  webSocketClose(ws) {
    try {
      ws.close();
    } catch {
      // (already closed)
    }
    this.touch();
  }

  webSocketError() {
    this.touch();
  }

  /** Something changed: send a snapshot on the next tick (one per tick, however many moved). */
  touch() {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), TICK * 1000);
  }

  flush() {
    this.timer = null;
    if (!this.dirty) return;
    this.dirty = false;
    const sockets = this.ctx.getWebSockets().filter((s) => s.readyState === WebSocket.OPEN);
    const people = [];
    const now = Date.now();
    for (const s of sockets) {
      const a = s.deserializeAttachment();
      if (a?.p) people.push({ id: a.id, ...a.p, age: (now - (a.since ?? now)) / 1000 });
    }
    // Everyone gets the same snapshot (they skip their own id): one encode per tick. Those
    // outside aren't drawn, so they go last; past MAX_SNAP a room's people are counted, not
    // sent (see docs/presence.md).
    people.sort((a, b) => (a.state === 5) - (b.state === 5));
    const snap = encodeSnap(sockets.length, people.slice(0, MAX_SNAP));
    for (const s of sockets) {
      try {
        s.send(snap);
      } catch {
        // (closing)
      }
    }
  }
}
