/**
 * The taps at a social meetup with a board count, as whoever holds the room answers them: a
 * player's own, an organizer's, and "Undo". Each takes the room and answers the room after it, or
 * the code that says why nothing changed. The codes are the ones the screens already read:
 *
 * - `FSK05` too late to take back, or the room has moved on since the tap.
 * - `FSK06` there is nothing to say that about.
 * - `FSK07` an organizer's tap does not fit the room.
 * - `FSK08` "Find me a game" would end a game made less than a minute ago.
 * - `FSK09` the player has said "a game is already on here" as often as one player can at a meetup.
 * - `FSK10` the same of "nobody is here".
 *
 * Who may tap at all (signed in, checked in, under no ban, running the meetup) is not decided
 * here: whoever holds the room asks that first.
 */
import {
  endGame,
  findMeAGame,
  freeBoard,
  markInUse,
  saidInUseEnough,
  saidNobodyEnough,
  sayGameOnHere,
  sayNobody,
  seatWith,
  settleRoom,
  stopLooking,
  tooSoonToEnd,
  whereIs,
  type CasualRoom,
  type RoomGame,
  type RoomWait,
} from "./casual-room.ts";
import type { PlayerId } from "./types.ts";

/** A tap can be taken back for this long. */
export const TAKE_BACK_WINDOW_MS = 30_000;

/** A player's own tap. */
export type PlayerTap =
  /** "Find me a game". `ending` is the game they are in as their screen saw it, which ends; null when they were in none. */
  | { kind: "find"; ending: number | null }
  | { kind: "stop" }
  /** What they find at the board they were sent to: nobody, or a game already on it. */
  | { kind: "nobody" }
  | { kind: "in_use" };

/** An organizer's tap, about someone else or about a board. */
export type OrganizerTap =
  | { kind: "find_for"; player: PlayerId }
  | { kind: "drop"; player: PlayerId }
  | { kind: "end"; game: number }
  | { kind: "seat"; board: number; player: PlayerId; with: PlayerId }
  | { kind: "mark"; board: number }
  | { kind: "free"; board: number };

export type TapRefusal = "FSK05" | "FSK06" | "FSK07" | "FSK08" | "FSK09" | "FSK10";

/** The room after a tap, which is the room it was given when the tap changed nothing, or why it was refused. */
export type Tapped = { room: CasualRoom } | { refused: TapRefusal };

/** A tap that must change the room: when it did not, the refusal. */
const mustChange = (room: CasualRoom, next: CasualRoom, refused: TapRefusal): Tapped => (next === room ? { refused } : { room: next });

/** A player's own tap. */
export function playerTap(room: CasualRoom, player: PlayerId, tap: PlayerTap, now: string): Tapped {
  switch (tap.kind) {
    case "find": {
      // The tap names the game it ends. Sent twice, or late, it finds another game on by then, and leaves it alone.
      const where = whereIs(room, player, now);
      if (where.kind === "playing" && where.game !== tap.ending) return { room };
      return tooSoonToEnd(room, player, now) ? { refused: "FSK08" } : { room: findMeAGame(room, player, now) };
    }
    case "stop":
      return { room: stopLooking(room, player, now) };
    case "nobody":
      return saidNobodyEnough(room, player) ? { refused: "FSK10" } : mustChange(room, sayNobody(room, player, now), "FSK06");
    case "in_use":
      return saidInUseEnough(room, player) ? { refused: "FSK09" } : mustChange(room, sayGameOnHere(room, player, now), "FSK06");
  }
}

/** An organizer's tap. One that does not fit the room as it stands is refused, so their screen shows the room again. */
export function organizerTap(room: CasualRoom, tap: OrganizerTap, now: string): Tapped {
  switch (tap.kind) {
    case "find_for":
      return whereIs(room, tap.player, now).kind === "playing" ? { refused: "FSK07" } : { room: findMeAGame(room, tap.player, now) };
    case "drop":
      return { room: stopLooking(room, tap.player, now) };
    case "end":
      return mustChange(room, endGame(room, tap.game, now), "FSK07");
    case "seat":
      return mustChange(room, seatWith(room, tap.board, tap.player, tap.with, now), "FSK07");
    case "mark":
      return mustChange(room, markInUse(room, tap.board), "FSK07");
    case "free":
      return mustChange(room, freeBoard(room, tap.board, now), "FSK07");
  }
}

const gameText = (game: RoomGame | undefined) => (game === undefined ? "" : [game.board, game.white, game.black, game.createdAt, game.endedAt].join(" "));
const waitText = (wait: RoomWait | undefined) => (wait === undefined ? "" : [wait.board, wait.since, wait.seq].join(" "));
const times = (said: readonly PlayerId[], player: PlayerId) => said.filter((one) => one === player).length;
const all = <T>(...lists: (readonly T[])[]) => [...new Set(lists.flat())];

/** Nobody is in two places and no board holds two things. */
function sound(room: CasualRoom): boolean {
  const live = room.games.filter((game) => game.endedAt === null);
  const people = [...live.flatMap((game) => [game.white, game.black]), ...room.waits.map((wait) => wait.player)];
  const held = [...live.map((game) => game.board), ...room.waits.flatMap((wait) => wait.board ?? []), ...room.inUse];
  return new Set(people).size === people.length && new Set(held).size === held.length;
}

/**
 * "Undo": puts back everything a tap changed, whole or not at all, then settles the room. `before`
 * and `after` are the room as the tap found it and as it left it. It is put back only while each
 * game, wait and mark the tap changed is still as the tap left it, so a tap at another board in
 * between is no obstacle, and only if everyone it puts back at a board or in the line is still
 * `here`. Null when it cannot be: the room has moved on.
 */
export function takeBack(room: CasualRoom, before: CasualRoom, after: CasualRoom, here: (player: PlayerId) => boolean, now: string): CasualRoom | null {
  let games = room.games;
  for (const id of all(before.games.map((game) => game.id), after.games.map((game) => game.id))) {
    const was = before.games.find((game) => game.id === id);
    const left = after.games.find((game) => game.id === id);
    if (gameText(was) === gameText(left)) continue;
    if (gameText(room.games.find((game) => game.id === id)) !== gameText(left)) return null;
    if (was?.endedAt === null && !(here(was.white) && here(was.black))) return null;
    games = [...games.filter((game) => game.id !== id), ...(was === undefined ? [] : [was])];
  }
  let waits = room.waits;
  for (const player of all(before.waits.map((wait) => wait.player), after.waits.map((wait) => wait.player))) {
    const was = before.waits.find((wait) => wait.player === player);
    const left = after.waits.find((wait) => wait.player === player);
    if (waitText(was) === waitText(left)) continue;
    if (waitText(room.waits.find((wait) => wait.player === player)) !== waitText(left)) return null;
    if (was !== undefined && !here(player)) return null;
    waits = [...waits.filter((wait) => wait.player !== player), ...(was === undefined ? [] : [was])];
  }
  let inUse = room.inUse;
  for (const board of all(before.inUse, after.inUse)) {
    if (before.inUse.includes(board) === after.inUse.includes(board)) continue;
    if (room.inUse.includes(board) !== after.inUse.includes(board)) return null;
    inUse = before.inUse.includes(board) ? [...inUse, board] : inUse.filter((marked) => marked !== board);
  }
  // What they said counts against them no longer: one said by the tap is the last of theirs.
  const unsay = (said: PlayerId[], was: readonly PlayerId[], left: readonly PlayerId[]) =>
    all(left).reduce((kept, player) => {
      const last = kept.lastIndexOf(player);
      return times(left, player) > times(was, player) ? kept.filter((_, i) => i !== last) : kept;
    }, said);
  const put: CasualRoom = {
    ...room,
    games: [...games].sort((a, b) => a.id - b.id),
    waits,
    inUse,
    saidInUse: unsay(room.saidInUse, before.saidInUse, after.saidInUse),
    saidNobody: unsay(room.saidNobody, before.saidNobody, after.saidNobody),
  };
  return sound(put) ? settleRoom(put, now) : null;
}
