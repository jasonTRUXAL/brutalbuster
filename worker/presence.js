// Who else is in the store (docs/presence.md). A Durable Object of this class is either a
// room of up to ROOM people who can see each other, or the lobby: the one that says which
// room a newcomer joins (the emptiest, or a new one once they're all full: presence-wire.js
// pickRoom) and knows how many are in the store altogether. A room tells the lobby its head
// count when it changes (and every 30 s while busy), and hears back the store's total (what
// the counter shows) and whether to move into a bigger room with space for them all (so a
// few stranded in a room of their own join the crowd: mergeInto). Moving is the room closing
// its sockets with MOVE, and the browsers rejoining at once, through the lobby.
//
// A room: everyone's browser keeps a WebSocket open to it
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
//   storage: a room writes nothing to disk. (The lobby keeps its list of rooms in storage, a
//   write a newcomer or a room's report: an idle lobby is put to sleep.)
import { DurableObject } from 'cloudflare:workers';
import { MAX_SNAP, TICK, ROOM, MOVE, decodePos, encodeSnap, encodeYou, pickRoom, mergeInto } from '../src/presence-wire.js';

const RATE = 4; // position messages a second a socket may send before they're ignored
const REPORT = 30; // seconds between a room's reports to the lobby while anyone's in it (as well as on every change)
const STALE = 5 * 60; // seconds without a report before the lobby forgets a room
const DRAIN = 60; // seconds a room that's moving out takes no one new

/** GET /api/presence/rooms: how many are in each room (the lobby's count). */
export function presenceRooms(env) {
  return env.PRESENCE.get(env.PRESENCE.idFromName('lobby')).fetch('https://presence/lobby/rooms');
}

/**
 * GET /api/presence: the lobby picks a room, and the WebSocket goes to it. (Two requests a
 * visit: the lobby's answer and the room's.)
 */
export async function joinPresence(request, env) {
  const lobby = env.PRESENCE.get(env.PRESENCE.idFromName('lobby'));
  const { room } = await (await lobby.fetch('https://presence/lobby/assign', { method: 'POST' })).json();
  const forward = new Request(request);
  forward.headers.set('X-BB-Room', room);
  return env.PRESENCE.get(env.PRESENCE.idFromName(room)).fetch(forward);
}

export class PresenceRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // answered at Cloudflare's edge, without waking (or billing) the object
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.dirty = false;
    this.timer = null;
    this.nextId = 1;
    // a room's
    this.name = null;
    this.total = 0; // the store's head count, from the lobby
    this.reported = { n: -1, at: 0 };
    this.moving = false;
    // the lobby's: name → { n, at, drainUntil }
    this.rooms = new Map();
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/lobby/')) {
      await this.load();
      let res;
      if (path === '/lobby/assign') res = this.assign();
      else if (path === '/lobby/report') res = this.report(await request.json());
      else return Response.json(this.counts());
      // (kept in storage: an idle lobby is put to sleep, and wakes with nothing in memory)
      await this.ctx.storage.put('rooms', Object.fromEntries(this.rooms));
      return res;
    }
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const sockets = this.ctx.getWebSockets();
    if (sockets.length >= ROOM || this.moving) return new Response('Room full', { status: 503 });
    // (ids only need to be unique among the sockets open now; after hibernation, start past them)
    for (const s of sockets) this.nextId = Math.max(this.nextId, (s.deserializeAttachment()?.id || 0) + 1);
    const id = ((this.nextId++ - 1) % 65535) + 1;
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    this.name = request.headers.get('X-BB-Room') || this.name || 'room-1';
    pair[1].serializeAttachment({ id, p: null, t: 0, n: 0, room: this.name });
    pair[1].send(encodeYou(id));
    this.touch(); // (the newcomer gets everyone, everyone gets the new count)
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + REPORT * 1000);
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

  // ------------------------------------------------------------ the lobby

  /** The lobby's rooms, from storage, the first time it's asked after waking. */
  async load() {
    if (this.loaded) return;
    this.loaded = true;
    this.rooms = new Map(Object.entries((await this.ctx.storage.get('rooms')) || {}));
  }

  /** Live rooms' head counts (forgetting any not heard from in STALE), for pickRoom. */
  counts(open = false) {
    const now = Date.now();
    const out = {};
    for (const [name, r] of this.rooms) {
      if (now - r.at > STALE * 1000) this.rooms.delete(name);
      else if (!open || now >= (r.drainUntil || 0)) out[name] = r.n;
    }
    return out;
  }

  /** A newcomer: the room they join (counted at once, so a rush is spread out). */
  assign() {
    const room = pickRoom(this.counts(true));
    const r = this.rooms.get(room) || { n: 0, at: Date.now() };
    r.n++;
    this.rooms.set(room, r);
    return Response.json({ room });
  }

  /** A room's head count: back come the store's total, and where to move, if anywhere. */
  report({ room, n }) {
    const now = Date.now();
    const r = this.rooms.get(room) || {};
    if (n > 0) this.rooms.set(room, { ...r, n, at: now });
    else this.rooms.delete(room);
    const counts = this.counts();
    const into = n > 0 && now >= (r.drainUntil || 0) ? mergeInto(room, counts) : null;
    // (it takes no one new while it empties; its people are counted into the next room as
    // they rejoin, through assign: mergeInto saw it had space for them all)
    if (into) this.rooms.set(room, { n, at: now, drainUntil: now + DRAIN * 1000 });
    const total = Object.values(this.counts()).reduce((a, b) => a + b, 0);
    return Response.json({ total, move: Boolean(into) });
  }

  // ------------------------------------------------------------ a room

  /** Tells the lobby this room's head count (when it's changed, or every REPORT while busy). */
  async tellLobby(n) {
    const now = Date.now();
    if (!this.name || (n === this.reported.n && now - this.reported.at < REPORT * 1000)) return;
    this.reported = { n, at: now };
    try {
      const lobby = this.env.PRESENCE.get(this.env.PRESENCE.idFromName('lobby'));
      const res = await (await lobby.fetch('https://presence/lobby/report', { method: 'POST', body: JSON.stringify({ room: this.name, n }) })).json();
      this.total = res.total;
      if (res.move) this.moveOut();
    } catch {
      // (the lobby's answer can wait for the next report)
    }
  }

  /**
   * Every REPORT while anyone's in the room, moving or not (a lounge full of people watching
   * a film sends nothing): the lobby hears its count, and everyone the store's total.
   */
  async alarm() {
    const sockets = this.ctx.getWebSockets().filter((s) => s.readyState === WebSocket.OPEN);
    for (const s of sockets) this.name ??= s.deserializeAttachment()?.room;
    this.reported.at = 0; // (whatever was said last)
    const total = this.total;
    await this.tellLobby(sockets.length);
    if (this.total !== total) this.touch(); // (a fresh snapshot, with the new total)
    if (sockets.length && !this.moving) await this.ctx.storage.setAlarm(Date.now() + REPORT * 1000);
  }

  /** Into a bigger room: everyone's sockets close with MOVE, and their browsers rejoin. */
  moveOut() {
    this.moving = true;
    for (const s of this.ctx.getWebSockets()) {
      try {
        s.close(MOVE, 'Moving to a busier room');
      } catch {
        // (already closing)
      }
    }
    setTimeout(() => (this.moving = false), DRAIN * 1000);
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
      this.name ??= a?.room; // (after hibernation)
      if (a?.p) people.push({ id: a.id, ...a.p, age: (now - (a.since ?? now)) / 1000 });
    }
    this.tellLobby(sockets.length);
    // Everyone gets the same snapshot (they skip their own id): one encode per tick. Those
    // outside aren't drawn, so they go last; past MAX_SNAP a room's people are counted, not
    // sent (see docs/presence.md).
    people.sort((a, b) => (a.state === 5) - (b.state === 5));
    // (the count is the store's, all rooms: the lobby's, or this room's till it's heard)
    const snap = encodeSnap(Math.max(this.total, sockets.length), people.slice(0, MAX_SNAP));
    for (const s of sockets) {
      try {
        s.send(snap);
      } catch {
        // (closing)
      }
    }
  }
}
