// The player's place at a social meetup that keeps finding games, and what their card says.
// The database decides who plays whom and where; this reads what it
// decided, as the store loaded it, and words it. One button: "Find me a game", or "Stop looking"
// for someone in the line. One quiet link, only while the app has just pointed them at a board.
import { SAY_WINDOW_MS } from "@fscc/rules";
import { findsGames, isolateName, type RoomTap, type Tonight } from "../events/events";

/**
 * How the two of a game met, while it is news: the opponent was already waiting at the board, or
 * the player was and the opponent is on the way, or both were sent to it (the first pairing, or two
 * people who were next in line).
 */
export type Met = "they-wait" | "they-come" | "both-sent";

/** Where the app has a checked-in player once the meetup is paired. */
export type Seat =
  | {
      kind: "playing";
      board: number;
      gameId: string;
      colour: "white" | "black";
      /** The opponent's name. */
      opponent: string;
      /** For five minutes after the pairing, in which either player can say it never happened. Null after. */
      met: Met | null;
    }
  /** Looking for a game, at a board: the next person who wants one is sent there. */
  | { kind: "waiting"; board: number }
  /** Looking for a game with no board free. `ahead` is how many with no board are before them in the line. */
  | { kind: "next"; ahead: number }
  /** In no game, and not looking for one. */
  | { kind: "idle" };

export const FIND = "Find me a game";
export const STOP = "Stop looking";
/** Said under a game that is under way. */
export const AFTER_THIS_GAME = "After this game, play whoever's free, or let the app find you someone.";
/**
 * What a checked-in player is told before the meetup is paired, after "You're checked in." With more
 * people than boards the last to check in start in line, so nobody is promised a board.
 */
export const FINDS_SOON = "At the start you get a board, or a place in line for the next one free. After each game, play whoever's free, or let the app find you someone.";
/** What a player who left is told, in place of the rounds a meetup that pairs once speaks of. */
export const LEFT_ROOM = "You left the meetup.";
export const BACK_IN_ROOM = 'Back? Tap "I\'m back in" and the app finds you a game.';
/** What "I'm leaving" asks at a meetup that finds games: it has no rounds, and nothing there counts. */
export const LEAVE_ROOM = "Leave the meetup? Any game you're in ends, and the app stops finding you games.";
/** The boards list's heading: the games that are on now. */
export const ON_THE_BOARDS = "On the boards";
/** How long the line under the card offers "Undo". The database takes a tap back for 30 seconds, which allows for a slow phone. */
export const UNDO_SECONDS = 10;
/** A tap the database refused: the screen has loaded the meetup again by the time this is read. */
export const ROOM_MOVED_ON = "That didn't go through: the room changed first. This is how things stand now.";
/** "Find me a game" within a minute of a pairing: the database does not end a game that has not been played. */
export const TOO_SOON = "You were only just paired. Give it a minute, or say what you see at the board.";
/** "A game is already on here" a fourth time at one meetup: the room takes three from one player. */
export const SAID_ENOUGH = "You've marked three boards in use at this meetup. Ask an organizer to mark this one.";
/** "Nobody is here" a fourth time at one meetup: the room takes three from one player. */
export const SAID_NOBODY_ENOUGH = "You've said nobody came three times at this meetup. Ask an organizer to find you a game.";
/** What a refused tap says: the limit it met, or that the room changed first. */
export function refusalWords(code: string): string {
  return code === "FSK08" ? TOO_SOON : code === "FSK09" ? SAID_ENOUGH : code === "FSK10" ? SAID_NOBODY_ENOUGH : ROOM_MOVED_ON;
}
/** "Undo" after the 30 seconds, or after someone the tap moved has tapped or left. */
export const UNDO_TOO_LATE = "Too late to undo that: the room has moved on.";
export const TAP_FAILED = "That didn't go through. Check your connection and try again.";
export const UNDONE = "Undone.";

/**
 * The player's place at a meetup that finds games, as the database has it. Null where the card has
 * nothing to say: a meetup that does not find games, one not paired yet or no longer open, and
 * someone who is not checked in.
 */
export function seatOf(tonight: Tonight, userId: string, now: Date): Seat | null {
  const round = tonight.rounds[0];
  if (!findsGames(tonight.night) || tonight.night.status !== "open" || !round) return null;
  for (const board of round.boards) {
    if (board.black === null || (board.white.userId !== userId && board.black.userId !== userId)) continue;
    const white = board.white.userId === userId;
    const opponent = white ? board.black : board.white;
    const young = board.pairedAt !== undefined && now.getTime() - Date.parse(board.pairedAt) < SAY_WINDOW_MS;
    const met: Met = board.heldBy === opponent.userId ? "they-wait" : board.heldBy === userId ? "they-come" : "both-sent";
    return { kind: "playing", board: board.board, gameId: board.gameId, colour: white ? "white" : "black", opponent: opponent.displayName, met: young ? met : null };
  }
  if (!tonight.attendees.some((person) => person.userId === userId && person.checkedIn)) return null;
  const looking = tonight.looking ?? [];
  const mine = looking.find((wait) => wait.userId === userId);
  if (!mine) return { kind: "idle" };
  if (mine.board !== null) return { kind: "waiting", board: mine.board };
  // The list is in the line's order. Two put in line in the same instant have the same time.
  const ahead = looking.slice(0, looking.indexOf(mine)).filter((wait) => wait.board === null).length;
  return { kind: "next", ahead };
}

/** The card's words: the board, when the player has one, the line under it and a quieter one after. */
export function cardWords(seat: Seat): { board: number | null; say: string; more: string | null } {
  if (seat.kind === "playing") {
    const opponent = isolateName(seat.opponent);
    const colour = seat.colour === "white" ? "White" : "Black";
    if (seat.met === "they-wait") return { board: seat.board, say: `${opponent} is waiting for you there. You have ${colour}.`, more: null };
    if (seat.met === "they-come") return { board: seat.board, say: `${opponent} is on the way to you. You have ${colour}.`, more: null };
    return { board: seat.board, say: `You have ${colour} against ${opponent}.`, more: AFTER_THIS_GAME };
  }
  if (seat.kind === "waiting") {
    return { board: seat.board, say: "Wait here. The next person who wants a game is sent to you. You can put your phone away.", more: null };
  }
  if (seat.kind === "next") {
    const place = seat.ahead === 0 ? "You're next" : `You're in line, with ${seat.ahead} ${seat.ahead === 1 ? "person" : "people"} ahead of you`;
    return { board: null, say: "Every board is in use.", more: `${place}: your board shows here when one frees up.` };
  }
  return { board: null, say: "You're not in a game.", more: "Play whoever's free, or let the app find you someone." };
}

/** The card's one button, and the tap it makes. "Find me a game" ends the game the player is in. */
export function buttonFor(seat: Seat): { label: string; tap: RoomTap } {
  if (seat.kind === "waiting" || seat.kind === "next") return { label: STOP, tap: { kind: "stop" } };
  return { label: FIND, tap: { kind: "find", endingGameId: seat.kind === "playing" ? seat.gameId : null } };
}

/** What "Not what you see at board 7?" opens: what the app thinks is at the board, and the statements that fit. */
export interface SayOffer {
  board: number;
  statement: string;
  choices: { seen: Extract<RoomTap, { kind: "say" }>["seen"]; label: string }[];
  /** What saying so does. */
  hint: string;
}

const IN_USE = { seen: "in_use", label: "A game is already on here" } as const;

/**
 * The statements that fit where the player is, or null where the app has not just pointed them at a
 * board: a game more than five minutes old, no board, or no game. The database has the last word on
 * each (rules 6 and 7 of the agreed design).
 */
export function sayOffer(seat: Seat): SayOffer | null {
  if (seat.kind === "waiting") {
    return {
      board: seat.board,
      statement: "You are waiting here for a game.",
      choices: [IN_USE],
      // With no other board free they are next in line, with no board (casual_tap()).
      hint: "The board is marked in use and you wait for another. You keep your place in line.",
    };
  }
  if (seat.kind !== "playing" || seat.met === null) return null;
  const opponent = isolateName(seat.opponent);
  const tapsAgain = `${opponent} has to tap again to be found a game.`;
  if (seat.met === "they-come") {
    return {
      board: seat.board,
      statement: `${opponent} was sent here to play you.`,
      choices: [{ seen: "nobody", label: "Nobody came" }],
      hint: `You stay at board ${seat.board} and keep your place in line. ${tapsAgain}`,
    };
  }
  return {
    board: seat.board,
    statement: seat.met === "they-wait" ? `${opponent} should be waiting here for you.` : `${opponent} was sent here to play you.`,
    choices: [{ seen: "nobody", label: "Nobody is here" }, IN_USE],
    // "Nobody" leaves them waiting at this board, "in use" with no board (casual_tap(), casual_unpair()).
    hint: `With nobody here, you wait at board ${seat.board}. With a game on it, the board is marked in use and you wait for another. You keep your place in line. ${tapsAgain}`,
  };
}

/**
 * What a tap was, for the line that offers to undo it. It says what the player did, not where they
 * are now: the room may have found them a game in the same moment, and the card above says that.
 */
export function tapNote(tap: RoomTap, before: Seat): string {
  if (tap.kind === "stop") return "You stopped looking.";
  if (tap.kind === "find") return before.kind === "playing" ? `Your game with ${isolateName(before.opponent)} is over.` : "You asked for a game.";
  if (tap.seen === "nobody") return before.kind === "playing" && before.met === "they-come" ? "You said nobody came." : "You said nobody is here.";
  return `You said a game is already on ${before.kind === "playing" || before.kind === "waiting" ? `at board ${before.board}` : "there"}.`;
}
