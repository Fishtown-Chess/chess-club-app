// What a casual night says on the Tonight screen: the app says which board to
// start on, and then steps back. One round, paired at the start; no results, no table, no ratings.
// Whoever checks in after the start is paired with whoever else has no board.
import { isolateName, type Tonight } from "../events/events";

/** What a player is told before the night is paired, once they are checked in. */
export const CASUAL_SOON = "Casual meetup: you'll get a board at the start. After your first game, play whoever's free.";

/** Said under the board: there is nothing to report. */
export const CASUAL_AFTER = "After this game, play whoever's free. There's nothing to report.";

/**
 * Said to a player with no board: the one who waits when the room is odd, or someone who came after
 * the start and is the only one waiting. The next check-in pairs them.
 */
export const CASUAL_NO_BOARD = "No board yet: you play the next person to check in, and your board shows here. Nobody else coming? Play anyone who's free.";

/**
 * How long after a pairing a player an organizer marks as left counts as never having been there,
 * so that their opponent is paired again. The database has the same number,
 * `casual_no_show_window()`.
 */
export const CASUAL_NO_SHOW_MINUTES = 15;

/** The player's part in a casual night once it is paired. */
export type CasualPart =
  | { kind: "board"; board: number; colour: "white" | "black"; opponent: string }
  | { kind: "no-board"; free: string[] };

/**
 * Where the player starts on a paired casual night: their board, colour and opponent, or no board,
 * with who else checked in has none (someone to play). Null before it is paired, or for someone
 * not checked in and not on a board.
 */
export function casualPart(tonight: Tonight, userId: string): CasualPart | null {
  const round = tonight.rounds[0];
  if (!round) return null;
  for (const board of round.boards) {
    if (board.black === null) continue;
    if (board.white.userId === userId) return { kind: "board", board: board.board, colour: "white", opponent: board.black.displayName };
    if (board.black.userId === userId) return { kind: "board", board: board.board, colour: "black", opponent: board.white.displayName };
  }
  const here = tonight.attendees.filter((person) => person.checkedIn);
  if (!here.some((person) => person.userId === userId)) return null;
  const seated = new Set(round.boards.flatMap((board) => [board.white.userId, board.black?.userId]));
  const free = here.filter((person) => person.userId !== userId && !seated.has(person.userId)).map((person) => person.displayName);
  return { kind: "no-board", free };
}

/** "Board 4. You have White against Sam Okafor." */
export function casualBoardLine(part: Extract<CasualPart, { kind: "board" }>): string {
  return `Board ${part.board}. You have ${part.colour === "white" ? "White" : "Black"} against ${isolateName(part.opponent)}.`;
}

