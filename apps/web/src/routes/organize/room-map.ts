// The organizer's map of the boards at a social meetup that keeps finding games: a tile for each board, what needs the organizer, who can be seated with someone
// waiting, and the line a tap leaves. It reads what the database decided, as the store loaded it,
// and words it; every tap is the database's to make (casual_organizer_tap_as()). The big screen
// shows the same tiles, with names.
import { isolateName, type Board, type Tonight } from "../../events/events";
import type { OrganizerTap } from "../../organize/organize";
import { seatOf } from "../find-a-game";

/** How long a wait at a board is before the page asks the organizer to seat someone there (five minutes). */
export const LONG_WAIT_MINUTES = 5;

/** Someone on the map, by the name the meetup shows. */
export interface Person {
  userId: string;
  name: string;
}

/** One board of the room, and what is on it. */
export type Tile = { board: number } & (
  /** `minutes` since the game was made; null where the store did not read when. */
  | { kind: "playing"; gameId: string; white: Person; black: Person; minutes: number | null }
  | { kind: "waiting"; who: Person; minutes: number; long: boolean }
  /** Marked in use without the app: nobody is sent here. */
  | { kind: "in-use" }
  | { kind: "free" }
);

/** What needs the organizer: whoever has no board first, then the longest wait at a board of 5 minutes or more. */
export type NeedsYou = { kind: "no-board"; name: string; minutes: number; more: number } | { kind: "waited"; name: string; board: number; minutes: number };

const minutesSince = (iso: string, now: Date) => Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 60_000));
const minutesWord = (minutes: number) => `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
const nameOf = (tonight: Tonight, userId: string) => tonight.attendees.find((person) => person.userId === userId)?.displayName ?? "Someone";
const personOf = (player: { userId: string; displayName: string }): Person => ({ userId: player.userId, name: player.displayName });
/** The games on now: while the meetup is open the store reads only those. */
/** A board the app sends people to: one within the board count. */
const counted = (tonight: Tonight, board: number) => board <= (tonight.night.boards ?? 0);
const gamesOn = (tonight: Tonight) => (tonight.rounds[0]?.boards ?? []).filter((board): board is Board & { black: NonNullable<Board["black"]> } => board.black !== null);

/**
 * A tile for each board from 1 to the board count, and past it only for a board a game, a wait or
 * a mark is still on: a board count lowered during the evening takes nobody off their board, and
 * the boards the app no longer sends anyone to are not shown.
 */
export function tilesOf(tonight: Tonight, now: Date): Tile[] {
  const games = gamesOn(tonight);
  const waits = (tonight.looking ?? []).filter((wait) => wait.board !== null);
  const inUse = tonight.inUse ?? [];
  const taken = new Set([...games.map((game) => game.board), ...waits.map((wait) => wait.board ?? 0), ...inUse]);
  const last = Math.max(tonight.night.boards ?? 0, ...taken);
  const boards = Array.from({ length: last }, (_, index) => index + 1).filter((board) => counted(tonight, board) || taken.has(board));
  return boards.map((board): Tile => {
    const game = games.find((candidate) => candidate.board === board);
    if (game) {
      const minutes = game.pairedAt === undefined ? null : minutesSince(game.pairedAt, now);
      return { board, kind: "playing", gameId: game.gameId, white: personOf(game.white), black: personOf(game.black), minutes };
    }
    const wait = waits.find((candidate) => candidate.board === board);
    if (wait) {
      const minutes = minutesSince(wait.since, now);
      return { board, kind: "waiting", who: { userId: wait.userId, name: nameOf(tonight, wait.userId) }, minutes, long: minutes >= LONG_WAIT_MINUTES };
    }
    return inUse.includes(board) ? { board, kind: "in-use" } : { board, kind: "free" };
  });
}

/** A tile's words: the line under its number, what a screen reader says of it, and the line at the top of its tray. */
export function tileWords(tile: Tile): { sub: string; label: string; line: string } {
  const board = `Board ${tile.board}`;
  switch (tile.kind) {
    case "playing": {
      const both = `${isolateName(tile.white.name)} and ${isolateName(tile.black.name)}`;
      const line = tile.minutes === null ? `${both}, playing.` : tile.minutes === 0 ? `${both}, just sat down.` : `${both}, playing for ${minutesWord(tile.minutes)}.`;
      return { sub: "", label: `${board}, ${both} playing`, line };
    }
    case "waiting": {
      const who = isolateName(tile.who.name);
      if (tile.minutes === 0) return { sub: "0 min", label: `${board}, ${who} waiting`, line: `${who} is waiting for a game.` };
      return { sub: `${tile.minutes} min`, label: `${board}, ${who} waiting for ${minutesWord(tile.minutes)}`, line: `${who} has waited ${minutesWord(tile.minutes)} for a game.` };
    }
    case "in-use":
      return { sub: "in use", label: `${board}, in use without the app`, line: "In use without the app. Nobody is sent here." };
    case "free":
      return { sub: "free", label: `${board}, free`, line: "Free, as far as the app knows." };
  }
}

/**
 * A tile's two lines on the big screen, under its number, read from across the room:
 * who plays, who waits and since when once it is 5 minutes, or what the board is.
 */
export function screenLines(tile: Tile): [string, string] {
  switch (tile.kind) {
    case "playing":
      return [tile.white.name, tile.black.name];
    case "waiting":
      return [tile.who.name, tile.long ? `waiting ${tile.minutes} min` : "wants a game"];
    case "in-use":
      return ["In use", ""];
    case "free":
      return ["Free", "Sit down"];
  }
}

/** What needs the organizer now, or null while the page can stay calm. */
export function needsYou(tonight: Tonight, now: Date): NeedsYou | null {
  const looking = tonight.looking ?? [];
  const boardless = looking.filter((wait) => wait.board === null);
  const first = boardless[0];
  if (first) return { kind: "no-board", name: nameOf(tonight, first.userId), minutes: minutesSince(first.since, now), more: boardless.length - 1 };
  // The line is in its own order, the longest wait first.
  const long = looking.find((wait) => wait.board !== null && minutesSince(wait.since, now) >= LONG_WAIT_MINUTES);
  return long?.board == null ? null : { kind: "waited", name: nameOf(tonight, long.userId), board: long.board, minutes: minutesSince(long.since, now) };
}

/** The panel's words for what needs the organizer. */
export function needWords(need: NeedsYou): { label: string; line: string; hint: string | null } {
  const name = isolateName(need.name);
  if (need.kind === "no-board") {
    return { label: `No board · ${need.minutes} min`, line: need.more > 0 ? `${name} and ${need.more} more` : name, hint: "End a finished game and the board is theirs." };
  }
  return { label: `Waited ${need.minutes} min`, line: `${name}, board ${need.board}`, hint: null };
}

/** Who is checked in, in no game and not looking for one, by name. */
export function notInAGame(tonight: Tonight): Person[] {
  const busy = new Set([...gamesOn(tonight).flatMap((game) => [game.white.userId, game.black.userId]), ...(tonight.looking ?? []).map((wait) => wait.userId)]);
  return tonight.attendees
    .filter((person) => person.checkedIn && !busy.has(person.userId))
    .map(personOf)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Who can be seated with the one waiting at a board: whoever else waits at a board, then whoever is next in line, then whoever is in no game. */
export function canSitWith(tonight: Tonight, board: number): (Person & { note: string | null })[] {
  const others = (tonight.looking ?? []).filter((wait) => wait.board !== board);
  const atBoards = others.filter((wait) => wait.board !== null).map((wait) => ({ userId: wait.userId, name: nameOf(tonight, wait.userId), note: `waiting at ${wait.board}` }));
  const inLine = others.filter((wait) => wait.board === null).map((wait) => ({ userId: wait.userId, name: nameOf(tonight, wait.userId), note: "next in line" }));
  return [...atBoards, ...inLine, ...notInAGame(tonight).map((person) => ({ ...person, note: null }))];
}

/** Where the app has a player, after their name: "plays Maya Lin at board 7". Null where it has them nowhere. */
export function placeOf(tonight: Tonight, userId: string, now: Date): string | null {
  const seat = seatOf(tonight, userId, now);
  if (seat?.kind === "playing") return `plays ${isolateName(seat.opponent)} at board ${seat.board}`;
  if (seat?.kind === "waiting") return `waits at board ${seat.board}`;
  if (seat?.kind === "next") return "is next in line for a board";
  return null;
}

/** A tap the organizer just made, kept for the line under the map while it is up. */
export interface DoneTap {
  /** What the line says until the page has looked again, and after it for a tap that moves nobody else. */
  said: string;
  /** "Find a game for": whose place the line says once the page has looked again. */
  placing?: Person;
  /** A tap that frees a board: what the line says first, then where that board went. */
  freeing?: { board: number; first: string };
  /** The meetup as the page had it when the tap was made, or when it answered: once it has another, it has looked again. */
  seen: Tonight;
}

/** What the line under the map keeps of a tap, from the meetup as the page had it. */
export function doneOf(tap: OrganizerTap, tonight: Tonight): DoneTap {
  const seen = tonight;
  const looking = tonight.looking ?? [];
  switch (tap.kind) {
    case "find_for": {
      const name = nameOf(tonight, tap.playerId);
      return { said: `Finding ${isolateName(name)} a game.`, placing: { userId: tap.playerId, name }, seen };
    }
    case "drop": {
      const name = isolateName(nameOf(tonight, tap.playerId));
      const board = looking.find((wait) => wait.userId === tap.playerId)?.board ?? null;
      return { said: `${name} is not waiting any more.`, ...(board === null ? {} : { freeing: { board, first: `${name} is not waiting. ` } }), seen };
    }
    case "end": {
      const board = gamesOn(tonight).find((game) => game.gameId === tap.gameId)?.board;
      return board === undefined ? { said: "That game is over.", seen } : { said: `Board ${board}'s game is over.`, freeing: { board, first: "" }, seen };
    }
    case "seat": {
      // With the one the tap names: the database seats them or refuses the tap.
      const said = `${isolateName(nameOf(tonight, tap.playerId))} plays ${isolateName(nameOf(tonight, tap.withId))} at board ${tap.board}.`;
      // Someone seated from a board of their own leaves that board to the line.
      const from = looking.find((wait) => wait.userId === tap.playerId)?.board ?? null;
      return { said, ...(from === null ? {} : { freeing: { board: from, first: `${said} ` } }), seen };
    }
    case "mark":
      return { said: `Board ${tap.board} is marked in use.`, seen };
    case "free":
      return { said: `Board ${tap.board} is free again.`, freeing: { board: tap.board, first: "" }, seen };
  }
}

/** Where a board that came free went: to whoever was next in line, or to nobody. */
function boardNow(tonight: Tonight, board: number, now: Date): string {
  const tile = tilesOf(tonight, now).find((candidate) => candidate.board === board);
  if (tile?.kind === "waiting") return `Board ${board} goes to ${isolateName(tile.who.name)}, who was next in line.`;
  if (tile?.kind === "playing") return `Board ${board}: ${isolateName(tile.white.name)} plays ${isolateName(tile.black.name)}. They were next in line.`;
  return `Board ${board} is free.`;
}

/** The line under the map: what the tap did, and once the page has looked again, where it left the room. */
export function tapLine(done: DoneTap, tonight: Tonight, now: Date): string {
  if (tonight === done.seen) return done.said;
  if (done.placing) {
    const place = placeOf(tonight, done.placing.userId, now);
    return place === null ? done.said : `${isolateName(done.placing.name)} ${place}.`;
  }
  // A board above the board count goes to nobody, so there is nothing more to say of it.
  return done.freeing && counted(tonight, done.freeing.board) ? `${done.freeing.first}${boardNow(tonight, done.freeing.board, now)}` : done.said;
}
