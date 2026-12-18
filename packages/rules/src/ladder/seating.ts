/**
 * Seating a Ladder night: who sits in which quad, and at which boards.
 *
 * The `seat-quads` edge function seats from this and the demo can too. The ladder comes from the
 * season's `ladder_positions`; a player with no place on it yet (everyone, on the season's first
 * night) joins it by club rating, as docs/the-ladder.md has a first night start from ratings
 * ("How a night works"). The quads themselves are `seatQuads()`, so a quad's games are `rounds()`.
 */
import type { NightLifecycle } from "../swiss/readiness.ts";
import type { EventFormat, PlayerId } from "../types.ts";
import { type Quad, seatQuads } from "./quads.ts";
import { insertByTier, type Tier, tierFor } from "./tier.ts";

export interface LadderSeatingInput {
  /** The season's ladder, top first, as `ladder_positions` holds it. Empty on the season's first night. */
  ladder: readonly PlayerId[];
  /** Who is here tonight. */
  checkedIn: readonly PlayerId[];
  /** Club ratings. A player missing from it has no rating, which starts in Quad 4. */
  ratings: ReadonlyMap<PlayerId, number>;
}

export interface LadderSeating {
  /** The ladder with tonight's newcomers on it, top first: what `ladder_positions` holds once seated. */
  ladder: PlayerId[];
  /** Tonight's players who were not on the ladder, highest rated first: the order they joined it in. */
  newcomers: PlayerId[];
  /** Tonight's quads, top of the ladder first, each in ladder order with its games. */
  quads: Quad[];
}

/**
 * Seat tonight. Players on the ladder keep their order. A newcomer joins it as `insertByTier()`
 * places them: after everyone whose club rating is in the same band or a higher one, before the
 * first in a lower band (1500 and up, 1000, 500, below 500 or none). Newcomers join highest rated
 * first, ties by id, so on a first night, when everyone is new, the ladder is simply the room by
 * club rating. Then the room is cut into quads with `seatQuads()`.
 */
export function seatLadderNight(input: LadderSeatingInput): LadderSeating {
  const on = new Set(input.ladder);
  const rating = (id: PlayerId): number | null => input.ratings.get(id) ?? null;
  const newcomers = [...new Set(input.checkedIn)]
    .filter((id) => !on.has(id))
    // Ids are distinct here, so two never compare equal.
    .sort((a, b) => (rating(b) ?? -1) - (rating(a) ?? -1) || (a < b ? -1 : 1));
  const tierOf: Record<PlayerId, Tier> = {};
  for (const id of input.ladder) tierOf[id] = tierFor(rating(id));
  let ladder = input.ladder.slice();
  for (const id of newcomers) {
    const tier = tierFor(rating(id));
    ladder = insertByTier(ladder, tierOf, id, tier);
    tierOf[id] = tier;
  }
  return { ladder, newcomers, quads: seatQuads(ladder, input.checkedIn) };
}

/** One game of a seated night, as `seat_quads()` writes it. */
export interface LadderBoard {
  /** 1 is the top quad. */
  quad: number;
  round: number;
  board: number;
  white: PlayerId;
  black: PlayerId;
}

/**
 * Every game of the night, by round and then board. Each quad keeps the same boards all night:
 * Quad 1 has boards 1 and 2, Quad 2 the next two, and a quad of three or five has one or two, so
 * nobody changes tables between rounds. The player a round leaves out in a quad of three or five
 * has no board that round: the schedule sits each of them out the same number of times.
 */
export function ladderBoards(quads: readonly Pick<Quad, "ids" | "games">[]): LadderBoard[] {
  const out: LadderBoard[] = [];
  let first = 1;
  quads.forEach((quad, qi) => {
    const used = new Map<number, number>();
    for (const game of quad.games) {
      const k = used.get(game.round) ?? 0;
      used.set(game.round, k + 1);
      out.push({ quad: qi + 1, round: game.round, board: first + k, white: game.white, black: game.black });
    }
    first += Math.floor(quad.ids.length / 2);
  });
  return out.sort((a, b) => a.round - b.round || a.board - b.board);
}

/** One thing in the way of seating a Ladder night. */
export type LadderSeatingBlocker =
  | { kind: "not-open"; status: NightLifecycle }
  | { kind: "not-ladder"; format: EventFormat }
  | { kind: "seated" }
  | { kind: "too-few-players"; checkedIn: number }
  /** Another night of the season is seated and not closed: the ladder moves one night at a time. */
  | { kind: "another-night-seated"; eventId: string; name: string };

export interface LadderSeatingReadinessInput {
  status: NightLifecycle;
  format: EventFormat;
  /** The night's quads are seated already. */
  seated: boolean;
  checkedIn: number;
  /** An open night of the same season with its quads seated, if there is one. */
  otherSeatedNight: { eventId: string; name: string } | null;
}

/**
 * Whether a Ladder night's quads can be seated: it is an open Ladder night not seated yet, at least
 * two players are checked in (`sizes()` makes no quad of one), and no other night of its season is
 * seated and still open, since each night's moves start from the ladder the night before left.
 */
export function ladderSeatingReadiness(input: LadderSeatingReadinessInput): {
  canSeat: boolean;
  blockers: LadderSeatingBlocker[];
} {
  const blockers: LadderSeatingBlocker[] = [];
  if (input.status !== "open") blockers.push({ kind: "not-open", status: input.status });
  if (input.format !== "ladder") blockers.push({ kind: "not-ladder", format: input.format });
  if (input.seated) blockers.push({ kind: "seated" });
  if (input.checkedIn < 2) blockers.push({ kind: "too-few-players", checkedIn: input.checkedIn });
  if (input.otherSeatedNight) blockers.push({ kind: "another-night-seated", ...input.otherSeatedNight });
  return { canSeat: blockers.length === 0, blockers };
}
