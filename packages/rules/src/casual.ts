/**
 * A casual night: one round, paired once for everyone checked in, and then
 * the players find their own games. Unrated, no results, no season. Whoever checks in after that
 * is paired with whoever else has no board.
 *
 * The pairing, as `pair_casual_night()` in the database makes it, so the demo and the organizer's
 * "If paired now" agree with it: players of similar club rating together. With an odd number the
 * last to check in waits for a free board. Everyone else is sorted by club rating, highest first,
 * then by id, and paired as neighbours (1-2, 3-4, ...); the lower rated of each pair, the second of
 * the two, has White.
 */
import type { PlayerId } from "./types.ts";

export interface CasualPlayer {
  id: PlayerId;
  /** Club rating. */
  rating: number;
  /** When they checked in (ISO timestamp). The last to check in waits, when the room is odd. */
  checkedInAt: string;
}

export interface CasualBoard {
  /** From 1, the top-rated pair first. */
  board: number;
  white: PlayerId;
  black: PlayerId;
}

export interface CasualPairing {
  boards: CasualBoard[];
  /** The one who waits for a free board, when the room is odd; null otherwise. */
  waiting: PlayerId | null;
}

/** Ids in the database's order for uuids: lowercase hex, compared as text. */
export const byId = (a: string, b: string) => Number(a > b) - Number(a < b);

/** Pairs a casual night's one round. Fewer than two players gives no boards. */
export function pairCasualNight(players: readonly CasualPlayer[]): CasualPairing {
  if (players.length < 2) return { boards: [], waiting: null };
  let waiting: PlayerId | null = null;
  if (players.length % 2 === 1) {
    // The last to check in, then the higher id, as the database orders them.
    const last = [...players].sort((a, b) => Date.parse(b.checkedInAt) - Date.parse(a.checkedInAt) || byId(b.id, a.id))[0]!;
    waiting = last.id;
  }
  const playing = players.filter((player) => player.id !== waiting).sort((a, b) => b.rating - a.rating || byId(a.id, b.id));
  const boards: CasualBoard[] = [];
  for (let i = 0; i + 1 < playing.length; i += 2) {
    boards.push({ board: boards.length + 1, white: playing[i + 1]!.id, black: playing[i]!.id });
  }
  return { boards, waiting };
}

/**
 * After the start: the players checked in and on no board, in the order they
 * checked in, are paired two at a time, the longer wait White, as `seat_late_arrivals()` in the
 * database does. Each pair takes the lowest board number not in use: the next one, or one taken
 * back from a no-show. One alone waits for the next arrival. Answers the new boards only.
 */
export function seatLateArrivals(boards: readonly Pick<CasualBoard, "board">[], unseated: readonly PlayerId[]): CasualBoard[] {
  const inUse = new Set(boards.map((board) => board.board));
  const seated: CasualBoard[] = [];
  let next = 1;
  for (let i = 0; i + 1 < unseated.length; i += 2) {
    while (inUse.has(next)) next += 1;
    inUse.add(next);
    seated.push({ board: next, white: unseated[i]!, black: unseated[i + 1]! });
  }
  return seated;
}
