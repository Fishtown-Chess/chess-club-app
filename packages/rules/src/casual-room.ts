/**
 * A social meetup with a board count: after the first pairing the app keeps
 * finding games. "Find me a game" ends the game you are in and sends you to whoever has waited
 * longest, at their board. With nobody to play you wait at a board, and with no board free you are
 * next in line for one.
 *
 * This is the only copy of the rule: pure functions over a room, run by the meetup rooms' Worker
 * (`apps/room`), which holds the room while the meetup is on, and by the demo. Every function
 * answers a new room; an action that does not fit answers the room it was given.
 *
 * A room is always settled: nobody is in two places, no board holds two things, the longest wait
 * goes first, and two waiting people who may play each other are never left unpaired while a board
 * is theirs or free. Two people may play each other unless one of them last played the other.
 */
import { byId, pairCasualNight, type CasualPlayer } from "./casual.ts";
import type { PlayerId } from "./types.ts";

/** For this long after a pairing either player can say it never happened (rules 6 and 7). */
export const SAY_WINDOW_MS = 5 * 60_000;
/** A player who leaves within this long of their pairing undoes it (rule 8). */
export const OWN_LEAVE_WINDOW_MS = 5 * 60_000;
/** The same when an organizer marks them as left (rule 8). */
export const NO_SHOW_WINDOW_MS = 15 * 60_000;

/**
 * "Find me a game" does not end a game made less than this long ago (rule 11): nobody has played
 * it, and tapped again and again it would take each person in line in turn and leave them out of it.
 */
export const FIND_GAP_MS = 60_000;
/**
 * How many boards one player can say "a game is already on here" of at one meetup (rule 11). Each
 * time they are given the next free board, so with no limit one player could mark them all.
 */
export const SAY_IN_USE_LIMIT = 3;
/**
 * How many pairings one player can say "Nobody is here" of at one meetup (rule 11). Each time the
 * other is out of the line until they tap, so with no limit one player could empty it.
 */
export const SAY_NOBODY_LIMIT = 3;

/** Someone looking for a game. */
export interface RoomWait {
  player: PlayerId;
  /** The board they wait at; null when no board is free and they are next in line for one. */
  board: number | null;
  /** When the wait began (ISO timestamp). A pairing that never happened gives it back unchanged. */
  since: string;
  /** Orders waits that began at the same moment: the lower was made first. */
  seq: number;
}

export interface RoomGame {
  /** From the same counter as a wait's `seq`, so a later game has a higher id. */
  id: number;
  board: number;
  white: PlayerId;
  black: PlayerId;
  createdAt: string;
  /** Null while the game is on. */
  endedAt: string | null;
  /** The waits this pairing ended, for the one who stays if it turns out never to have happened. */
  from: RoomWait[];
}

export interface CasualRoom {
  /** How many numbered boards are set up. */
  boards: number;
  /** Every game of the meetup, oldest first. A pairing that never happened is not among them. */
  games: RoomGame[];
  waits: RoomWait[];
  /** Boards marked in use without the app. */
  inUse: number[];
  /** Who said "a game is already on here", once for each time they said it. An organizer's mark is not among them. */
  saidInUse: PlayerId[];
  /** Who said "Nobody is here", once for each time they said it. */
  saidNobody: PlayerId[];
  /** The last id or seq handed out. */
  made: number;
}

/** Where the app has someone: in a game, looking for one, or neither. */
export type Whereabouts =
  | {
      kind: "playing";
      board: number;
      opponent: PlayerId;
      color: "white" | "black";
      game: number;
      /** Still inside the 5 minutes in which either player can say the pairing never happened. */
      justPaired: boolean;
    }
  | { kind: "waiting"; board: number | null; since: string }
  | { kind: "idle" };

const plays = (player: PlayerId) => (game: RoomGame) => game.white === player || game.black === player;
const opponentIn = (game: RoomGame, player: PlayerId) => (game.white === player ? game.black : game.white);
const liveGameOf = (room: CasualRoom, player: PlayerId) => room.games.find((game) => game.endedAt === null && plays(player)(game));
const age = (game: RoomGame, now: string) => Date.parse(now) - Date.parse(game.createdAt);
const bySince = (a: RoomWait, b: RoomWait) => Date.parse(a.since) - Date.parse(b.since) || a.seq - b.seq;

/** Who they played last at this meetup, or null. Nobody is sent straight back to that person. */
export function lastOpponent(room: CasualRoom, player: PlayerId): PlayerId | null {
  const last = room.games.filter(plays(player)).at(-1);
  return last === undefined ? null : opponentIn(last, player);
}

/** Rule 5: the boards with no unfinished game, nobody waiting and no mark on them, lowest first. */
export function freeBoards(room: CasualRoom): number[] {
  const live = room.games.filter((game) => game.endedAt === null);
  const held = new Set<number | null>([...live.map((game) => game.board), ...room.waits.map((wait) => wait.board), ...room.inUse]);
  return Array.from({ length: room.boards }, (_, i) => i + 1).filter((board) => !held.has(board));
}

/** A game at this board. Whatever waits the two had end with it. */
function seat(room: CasualRoom, white: PlayerId, black: PlayerId, board: number, now: string): CasualRoom {
  const from = room.waits.filter((wait) => wait.player === white || wait.player === black);
  const game: RoomGame = { id: room.made + 1, board, white, black, createdAt: now, endedAt: null, from };
  return { ...room, made: game.id, games: [...room.games, game], waits: room.waits.filter((wait) => !from.includes(wait)) };
}

/** The longest wait that has someone to play and a board to play at, with the next longest who may play them. */
function firstPairing(room: CasualRoom, waits: readonly RoomWait[], free: number | undefined) {
  for (const [i, first] of waits.entries()) {
    for (const second of waits.slice(i + 1)) {
      const board = first.board ?? second.board ?? free;
      const mayPlay = lastOpponent(room, first.player) !== second.player && lastOpponent(room, second.player) !== first.player;
      if (board !== undefined && mayPlay) return { white: first.player, black: second.player, board };
    }
  }
  return undefined;
}

/**
 * Makes every pairing the room allows, then gives the free boards to the line. A game is at the
 * board of the one who waited longer, else the other's, else the lowest free one, and the one who
 * waited longer has White. `prefer` is the one who just tapped and the board they last played on,
 * where they wait if it is free and nobody ahead of them is without a board (rule 3).
 */
function settle(room: CasualRoom, now: string, prefer?: { player: PlayerId; board: number }): CasualRoom {
  let settled = room;
  for (;;) {
    const waits = [...settled.waits].sort(bySince);
    const free = freeBoards(settled);
    const pairing = firstPairing(settled, waits, free[0]);
    if (pairing !== undefined) {
      settled = seat(settled, pairing.white, pairing.black, pairing.board, now);
      continue;
    }
    const next = waits.find((wait) => wait.board === null);
    if (next === undefined || free.length === 0) return settled;
    const board = prefer?.player === next.player && free.includes(prefer.board) ? prefer.board : free[0]!;
    settled = { ...settled, waits: settled.waits.map((wait) => (wait === next ? { ...wait, board } : wait)) };
  }
}

/**
 * A pairing that never happened: the game goes, and is nobody's last opponent. The one who stays
 * has the wait they had before it, at this board or at none. The other is out of the line until
 * they tap.
 */
function unpair(room: CasualRoom, game: RoomGame, stays: PlayerId, board: number | null): CasualRoom {
  const had = game.from.find((wait) => wait.player === stays) ?? { player: stays, since: game.createdAt, seq: room.made + 1 };
  return {
    ...room,
    made: Math.max(room.made, had.seq),
    games: room.games.filter((other) => other !== game),
    waits: [...room.waits, { ...had, board }],
  };
}

/**
 * Rule 9, the start: everyone is paired as `pairCasualNight()` pairs them. With more pairs than
 * boards the last to check in are next in line instead, whatever their rating, and an odd one out
 * waits at a board of their own. Fewer than two players start nothing.
 */
export function startRoom(players: readonly CasualPlayer[], boards: number, now: string): CasualRoom {
  const room: CasualRoom = { boards, games: [], waits: [], inUse: [], saidInUse: [], saidNobody: [], made: 0 };
  if (players.length < 2) return room;
  const arrived = [...players].sort((a, b) => Date.parse(a.checkedInAt) - Date.parse(b.checkedInAt) || byId(a.id, b.id));
  const paired = 2 * Math.min(Math.floor(arrived.length / 2), boards);
  const games: RoomGame[] = pairCasualNight(arrived.slice(0, paired)).boards.map((seated, i) => ({
    ...seated,
    id: i + 1,
    createdAt: now,
    endedAt: null,
    from: [],
  }));
  const waits: RoomWait[] = arrived.slice(paired).map((player, i) => ({ player: player.id, board: null, since: now, seq: games.length + i + 1 }));
  return settle({ ...room, games, waits, made: games.length + waits.length }, now);
}

/** Rule 11: whether "Find me a game" would end a game of theirs made less than a minute ago, which it does not. */
export function tooSoonToEnd(room: CasualRoom, player: PlayerId, now: string): boolean {
  const game = liveGameOf(room, player);
  return game !== undefined && age(game, now) < FIND_GAP_MS;
}

/** Rule 11: whether they have said "a game is already on here" as often as one player can at a meetup. */
export function saidInUseEnough(room: CasualRoom, player: PlayerId): boolean {
  return room.saidInUse.filter((said) => said === player).length >= SAY_IN_USE_LIMIT;
}

/** Rule 11: whether they have said "Nobody is here" as often as one player can at a meetup. */
export function saidNobodyEnough(room: CasualRoom, player: PlayerId): boolean {
  return room.saidNobody.filter((said) => said === player).length >= SAY_NOBODY_LIMIT;
}

/**
 * Rules 1 to 4, and a late arrival: the game they are in ends, having been played, and they are
 * looking for the next one. Someone already looking has nothing more to ask, and a game made less
 * than a minute ago is not ended (rule 11).
 */
export function findMeAGame(room: CasualRoom, player: PlayerId, now: string): CasualRoom {
  if (room.waits.some((wait) => wait.player === player) || tooSoonToEnd(room, player, now)) return room;
  const last = room.games.filter(plays(player)).at(-1);
  const wait: RoomWait = { player, board: null, since: now, seq: room.made + 1 };
  const games = room.games.map((game) => (game === last && game.endedAt === null ? { ...game, endedAt: now } : game));
  return settle({ ...room, games, waits: [...room.waits, wait], made: wait.seq }, now, last && { player, board: last.board });
}

/** "Stop looking", or an organizer saying someone isn't waiting any more. The board they held goes to the line. */
export function stopLooking(room: CasualRoom, player: PlayerId, now: string): CasualRoom {
  const waits = room.waits.filter((wait) => wait.player !== player);
  return waits.length === room.waits.length ? room : settle({ ...room, waits }, now);
}

/**
 * Rule 6, "Nobody is here" or "Nobody came": within 5 minutes of a pairing, it never happened. The
 * one who says so waits at that board. Three pairings a meetup for one player (rule 11): after that
 * nothing changes, and an organizer sorts it out.
 */
export function sayNobody(room: CasualRoom, player: PlayerId, now: string): CasualRoom {
  const game = liveGameOf(room, player);
  if (game === undefined || age(game, now) >= SAY_WINDOW_MS || saidNobodyEnough(room, player)) return room;
  return settle({ ...unpair(room, game, player, game.board), saidNobody: [...room.saidNobody, player] }, now);
}

/** Makes every pairing a room allows and gives its free boards to the line, for a room put together from parts. */
export function settleRoom(room: CasualRoom, now: string): CasualRoom {
  return settle(room, now);
}

/** The board count changed while the meetup is on: a board added goes to the line at once. */
export function changeBoards(room: CasualRoom, boards: number, now: string): CasualRoom {
  return boards === room.boards ? room : settle({ ...room, boards }, now);
}

/**
 * Rule 7, "A game is already on here": the board is marked in use without the app, and whoever said
 * so is found another board or opponent with the wait they had. Said by someone waiting at a board,
 * or within 5 minutes of a pairing by either player, which then never happened. Three boards a
 * meetup for one player (rule 11): after that nothing changes, and an organizer marks any more.
 */
export function sayGameOnHere(room: CasualRoom, player: PlayerId, now: string): CasualRoom {
  if (saidInUseEnough(room, player)) return room;
  const saidInUse = [...room.saidInUse, player];
  const wait = room.waits.find((mine) => mine.player === player);
  if (wait !== undefined && wait.board !== null) {
    const waits = room.waits.map((other) => (other === wait ? { ...wait, board: null } : other));
    return settle({ ...room, waits, inUse: [...room.inUse, wait.board], saidInUse }, now);
  }
  const game = liveGameOf(room, player);
  if (game === undefined || age(game, now) >= SAY_WINDOW_MS) return room;
  const without = unpair(room, game, player, null);
  return settle({ ...without, inUse: [...without.inUse, game.board], saidInUse }, now);
}

/**
 * Rule 8: a player leaves, or an organizer marks them as left. Inside the window (5 minutes for
 * their own tap, 15 for an organizer's) the pairing never happened and the one who remains waits
 * where they sit. After it the game simply ends. Someone waiting is out of the line.
 */
export function leaveRoom(room: CasualRoom, player: PlayerId, now: string, byOrganizer: boolean): CasualRoom {
  const game = liveGameOf(room, player);
  if (game === undefined) return stopLooking(room, player, now);
  if (age(game, now) >= (byOrganizer ? NO_SHOW_WINDOW_MS : OWN_LEAVE_WINDOW_MS)) return endGame(room, game.id, now);
  return settle(unpair(room, game, opponentIn(game, player), game.board), now);
}

/** An organizer ends a finished game nobody ended. Neither player is in a game, and the board goes to the line. */
export function endGame(room: CasualRoom, game: number, now: string): CasualRoom {
  const live = room.games.find((other) => other.id === game && other.endedAt === null);
  if (live === undefined) return room;
  return settle({ ...room, games: room.games.map((other) => (other === live ? { ...live, endedAt: now } : other)) }, now);
}

/**
 * An organizer seats a named player with `waiting`, who waits at this board and has White. The tap
 * names who the organizer saw there: with anyone else there by now, nothing changes. Only this
 * pairs two people who have just played each other. The player must not be in a game; a board they
 * waited at themselves goes to the line.
 */
export function seatWith(room: CasualRoom, board: number, player: PlayerId, waiting: PlayerId, now: string): CasualRoom {
  const waiter = room.waits.find((wait) => wait.board === board);
  if (waiter === undefined || waiter.player !== waiting || waiter.player === player || liveGameOf(room, player) !== undefined) return room;
  return settle(seat(room, waiter.player, player, board, now), now);
}

/** An organizer marks a free board in use without the app. */
export function markInUse(room: CasualRoom, board: number): CasualRoom {
  return freeBoards(room).includes(board) ? { ...room, inUse: [...room.inUse, board] } : room;
}

/** An organizer says a marked board is free again. It goes to the line. */
export function freeBoard(room: CasualRoom, board: number, now: string): CasualRoom {
  return room.inUse.includes(board) ? settle({ ...room, inUse: room.inUse.filter((marked) => marked !== board) }, now) : room;
}

/** Rule 10: closing the meetup ends every game and every wait, and clears the marks. */
export function closeRoom(room: CasualRoom, now: string): CasualRoom {
  return { ...room, games: room.games.map((game) => (game.endedAt === null ? { ...game, endedAt: now } : game)), waits: [], inUse: [] };
}

/** What someone's own screen shows. */
export function whereIs(room: CasualRoom, player: PlayerId, now: string): Whereabouts {
  const game = liveGameOf(room, player);
  if (game !== undefined) {
    const color = game.white === player ? "white" : "black";
    return { kind: "playing", board: game.board, opponent: opponentIn(game, player), color, game: game.id, justPaired: age(game, now) < SAY_WINDOW_MS };
  }
  const wait = room.waits.find((mine) => mine.player === player);
  return wait === undefined ? { kind: "idle" } : { kind: "waiting", board: wait.board, since: wait.since };
}
