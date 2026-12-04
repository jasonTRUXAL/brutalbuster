// Someone else coming into the store: a soft ding of the door's chime, as if they'd just
// come through the front door (everyone starts there: plan.spawn). Pure, so it's tested.
//
// Who counts: only someone who turns up in the presence room after you're in it. Whoever's
// in the first snapshot after you (re)connect was already there (you're the one arriving),
// and so is the crowd of a room the lobby merged you into. People are kept by their look
// (people.js), so someone whose connection drops and comes back within its GRACE is the
// same person, not a new arrival. And however many come at once, it dings at most once
// every GAP seconds.

export const GAP = 6; // seconds: the shortest wait between two dings

/**
 * The ids in a snapshot that are new arrivals: not seen before (`known`), and not the
 * first snapshot since connecting (`baseline`: everyone there then was there first).
 */
export function joinedIn(ids, known, baseline) {
  if (baseline) return [];
  return ids.filter((id) => !known.has(id));
}

/** At most one ding every `gap` seconds, however many come in. */
export class ArrivalBell {
  constructor(gap = GAP) {
    this.gap = gap;
    this.last = -Infinity;
  }

  /** `now` in seconds; true if this arrival dings. */
  ring(now) {
    if (now - this.last < this.gap) return false;
    this.last = now;
    return true;
  }
}

// how much of the front door's chime gets through to each room (walls and doorways between)
const ROOM_LEVEL = { main: 1, hall: 0.55, lounge: 0.3, streams: 0.35, extras: 0.4, outside: 0.5 };

/**
 * How loud (0 to 1) the door's ding is where you are: `distance` (metres) from the front
 * door, in `room` (layout's roomAt). Fainter the further off, and through walls.
 */
export function arrivalLevel(distance, room) {
  return (ROOM_LEVEL[room] ?? 0.4) / (1 + Math.max(0, distance) / 8);
}
