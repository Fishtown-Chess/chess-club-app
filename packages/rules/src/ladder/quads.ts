/**
 * Quad sizing and round-robin pairings for the Ladder.
 *
 * Lifted from `sizes()` and `rounds()` in the first prototype of the Ladder.
 * Groups with an odd count get balanced colours, which the prototype did not
 * give them.
 */
import type { Game, PlayerId } from "../types.ts";

/**
 * Split N checked-in players into quads.
 *
 * Groups of 4, with 3 or 5 absorbing the remainder:
 * - remainder 1: the last quad has 5
 * - remainder 2: the last two quads have 3 each
 * - remainder 3: one extra quad of 3
 *
 * Fewer than 2 players gives no quads. 2 to 5 players is a single group.
 * The sizes are listed top of the ladder first.
 */
export function sizes(n: number): number[] {
  if (n < 2) return [];
  if (n <= 5) return [n];
  const q = Math.floor(n / 4);
  const r = n % 4;
  const out: number[] = [];
  if (r === 0) {
    for (let i = 0; i < q; i++) out.push(4);
  } else if (r === 1) {
    for (let i = 0; i < q - 1; i++) out.push(4);
    out.push(5);
  } else if (r === 2) {
    for (let i = 0; i < q - 1; i++) out.push(4);
    out.push(3, 3);
  } else {
    for (let i = 0; i < q; i++) out.push(4);
    out.push(3);
  }
  return out;
}

/**
 * Round-robin schedule with colours for one quad, in ladder order.
 *
 * Even counts use the circle method as the prototype did: the first seat plays
 * White in odd rounds and every other board flips, so with four players each
 * plays three games and colours cannot balance exactly.
 *
 * Odd counts use the polygon method: in round r the r-th seat sits out and the
 * seats either side of it pair off outward. White goes to the first-named seat
 * on odd boards and to the second-named on even boards, which gives every
 * player the same number of Whites and Blacks (two of each in a group of five,
 * as the-ladder.md promises). For three players this is the prototype's own
 * schedule.
 *
 * Groups of 3 (or 2) play each other twice, with colours reversed in the second
 * cycle. Games come back grouped by round, boards in seating order, `result` null.
 */
export function rounds(ids: readonly PlayerId[]): Game[] {
  const n = ids.length;
  const out: Game[] = n % 2 === 0 ? circle(ids) : polygon(ids);
  if (n <= 3) {
    const first = out.length;
    for (let i = 0; i < first; i++) {
      const g = out[i]!;
      out.push({ round: g.round + (n % 2 === 0 ? n - 1 : n), white: g.black, black: g.white, result: null });
    }
  }
  return out;
}

/** Circle method for an even number of players: seat 0 stays, the rest rotate. */
function circle(ids: readonly PlayerId[]): Game[] {
  const m = ids.length;
  const out: Game[] = [];
  let ring: PlayerId[] = ids.slice();
  for (let r = 0; r < m - 1; r++) {
    for (let k = 0; k < m / 2; k++) {
      const x = ring[k]!;
      const y = ring[m - 1 - k]!;
      const xWhite = k === 0 ? r % 2 === 0 : k % 2 === 1;
      out.push({ round: r + 1, white: xWhite ? x : y, black: xWhite ? y : x, result: null });
    }
    ring = [ring[0]!, ring[m - 1]!, ...ring.slice(1, m - 1)];
  }
  return out;
}

/** Polygon method for an odd number of players: in round r seat r rests and the others pair off around it. */
function polygon(ids: readonly PlayerId[]): Game[] {
  const n = ids.length;
  const out: Game[] = [];
  for (let r = 0; r < n; r++) {
    for (let i = 1; i <= (n - 1) / 2; i++) {
      const x = ids[(r + i) % n]!;
      const y = ids[(r - i + n) % n]!;
      const xWhite = i % 2 === 1;
      out.push({ round: r + 1, white: xWhite ? x : y, black: xWhite ? y : x, result: null });
    }
  }
  return out;
}

/** A quad on a given night: who is in it (ladder order) and the games. */
export interface Quad {
  ids: PlayerId[];
  games: Game[];
  /** The organizer's armageddon pick when players are still tied for first. */
  pick?: PlayerId | null;
}

/**
 * Seat tonight's quads. `ladder` is the full ladder, top first; `checkedIn`
 * is who is here. Players keep their ladder order, so the top quad is the
 * highest-placed players present.
 */
export function seatQuads(ladder: readonly PlayerId[], checkedIn: Iterable<PlayerId>): Quad[] {
  const here = new Set(checkedIn);
  const present = ladder.filter((id) => here.has(id));
  let k = 0;
  return sizes(present.length).map((size) => {
    const ids = present.slice(k, k + size);
    k += size;
    return { ids, games: rounds(ids), pick: null };
  });
}
