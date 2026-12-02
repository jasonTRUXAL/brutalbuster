// Who sits where in the lounge, on your screen (EXPLORATORY: see docs/presence.md). Pure, so
// it's unit-tested, and the presence room and every browser would work it out alike.
//
// A seat someone's taken is theirs: nobody else is shown in it. But there's always one seat
// left for you: on your screen, at most (seats - 1) others are sitting, so however full the
// lounge is, the last free seat is yours. The people who sat down when every seat was full
// on everyone else's screens (the overflow) wait unseen, and when someone gets up, one of
// them takes a free seat: their own shuffle of the seats picks which, so it's the same seat
// on every screen (and not always the one just left).
import { hash, rng } from './util.js';

/**
 * `sitters`: [{ id, seat }] in the order they sat down (`seat`: the one they took on their
 * own screen). `count`: how many seats. `mine`: the seat you're in, or -1.
 * Returns a Map: person id → the seat they're shown in (anyone not in it isn't shown seated).
 */
export function seatPlan(sitters, count, mine = -1) {
  const room = count - 1; // (the most others that can be shown sitting)
  const shown = new Map();
  const taken = new Set(mine >= 0 ? [mine] : []);
  const waiting = [];
  // first come, first served: each seat to the first person who took it
  for (const s of sitters) {
    if (shown.size < room && s.seat >= 0 && s.seat < count && !taken.has(s.seat)) {
      shown.set(s.id, s.seat);
      taken.add(s.seat);
    } else waiting.push(s);
  }
  // then the overflow, into whatever's free (but the last one), each by their own shuffle
  for (const s of waiting) {
    if (shown.size >= room) break;
    const order = shuffle(count, s.id);
    const seat = order.find((k) => !taken.has(k));
    if (seat === undefined) break;
    shown.set(s.id, seat);
    taken.add(seat);
  }
  return shown;
}

/** The seats 0..count-1 in an order of the person's own (seeded by their id). */
function shuffle(count, id) {
  const r = rng(hash(`seat:${id}`));
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
