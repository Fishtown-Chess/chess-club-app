// What the Tonight screen says about the player's own game, and what they can say about it.
import {
  isolateName,
  timeControlText,
  yourResult,
  type BoardResult,
  type GameStep,
  type Tonight,
  type YourGame,
  type YourSay,
  yourPart,
} from "../events/events";
import type { OrganizerChange } from "../events/organizer-change";
import { changeInWords } from "../profile/profile";

/** What a player writes about their own game. */
export type Settle =
  | { kind: "report"; say: YourSay }
  | { kind: "dispute"; say: YourSay }
  | { kind: "claim" };

/** A line shown after a write found the game had moved on, while the game stays at that step. */
export interface Note {
  gameId: string;
  step: GameStep["kind"];
  text: string;
}

/** What comes after the latest round, once every board of it has a result. */
export function nextUp(round: number, lastRound: boolean): string {
  return lastRound
    ? "That was the last round. The table is final when an organizer closes the meetup."
    : `Round ${round + 1} shows up here when it's paired.`;
}

/** Said on the card when the two have played already tonight, so the pairing doesn't look like a mistake. */
export function rematchLine(opponent: string): string {
  return `You've played ${isolateName(opponent)} already today: there was nobody new left.`;
}

/**
 * Said on both cards when the app suggests time odds: a suggestion, with
 * nothing to tap, in minutes and never a rating. "Want it closer? You could play 10 minutes
 * against Sam's 5." for the lower rated; "Want it closer? You could give Ellie time odds: your 5
 * minutes against Ellie's 10." for the higher. The name again, not a pronoun.
 */
export function timeOddsLine(odds: NonNullable<YourGame["timeOdds"]>, opponent: string): string {
  const name = isolateName(opponent);
  const minutes = (n: number) => `${n} ${n === 1 ? "minute" : "minutes"}`;
  return odds.lower
    ? `Want it closer? You could play ${minutes(odds.yours)} against ${name}'s ${odds.theirs}.`
    : `Want it closer? You could give ${name} time odds: your ${minutes(odds.yours)} against ${name}'s ${odds.theirs}.`;
}

/**
 * The plain sentence under the two players on the card: the player's colour and, while the
 * game is on, the time control as chess writes it. "You have White. 10+0." or "You have Black.
 * 5+3." Once the round is over, "You had White."
 */
export function colourLine(
  colour: YourGame["colour"],
  timeControl: { minutes: number; increment: number } | undefined,
  over: boolean,
): string {
  const which = colour === "white" ? "White" : "Black";
  if (over) return `You had ${which}.`;
  if (!timeControl) return `You have ${which}.`;
  return `You have ${which}. ${timeControlText(timeControl)}.`;
}

export const SAYS: readonly { say: YourSay; label: string }[] = [
  { say: "won", label: "I won" },
  { say: "drew", label: "Draw" },
  { say: "lost", label: "I lost" },
];

/** The question before a report is sent: "Report that you beat Priya Raman?" */
export function reportQuestion(say: YourSay, opponent: string): string {
  if (say === "won") return `Report that you beat ${opponent}?`;
  if (say === "drew") return `Report a draw with ${opponent}?`;
  return `Report that ${opponent} won?`;
}

/**
 * What the reporter is told before they send it: a report counts the moment it is
 * made, and nobody has to confirm it. A mis-tap is put right by saying so.
 */
export const COUNTS_AT_ONCE = "It counts straight away. If it's wrong, either of you can say so until the meetup closes.";

/** The question once "That's wrong" is tapped. */
export const WHAT_WAS_IT = "What was the result, then? It counts as it is until an organizer looks.";

/**
 * Where the player's game is, in a sentence or two. Null while nobody has reported it. A result
 * stands the moment it is reported: the card says it, and what a dispute does.
 */
export function stepText(step: GameStep, game: YourGame): { text: string; more?: string } | null {
  const name = game.opponent.displayName;
  // The rating change once the database has counted the game: a forfeit moves nobody's.
  const moved = game.ratingChange === null ? null : `Your rating ${changeInWords(game.ratingChange)}.`;
  const result = yourResult(game) ?? "The result is in.";
  switch (step.kind) {
    case "to-report":
      return null;
    case "final":
      return { text: result, ...(moved ? { more: moved } : {}) };
    case "you-disputed":
      return { text: result, more: "You said that's wrong. It counts as it is until an organizer looks." };
    case "they-disputed":
      return { text: result, more: `${name} says that's wrong. It counts as it is until an organizer looks.` };
    case "disputed":
      return { text: result, more: "The result is disputed. An organizer will look." };
    case "you-claimed":
      return { text: `You said ${name} isn't here. Find an organizer so they can check.` };
    case "they-claimed":
      return { text: `${name} says you aren't here. Find an organizer to sort it out.` };
  }
}

/**
 * A result from one player's side, for the line that says an organizer changed it: "a win for
 * you", "a draw", "a win for Sam Okafor by forfeit", "a game neither of you came to".
 */
function resultFromYourSide(result: BoardResult, colour: YourGame["colour"], opponent: string): string {
  if (result === "1/2-1/2") return "a draw";
  if (result === "-/-") return "a game neither of you came to";
  const whiteWon = result === "1-0" || result === "+/-";
  const forfeit = result === "+/-" || result === "-/+";
  return `a win for ${whiteWon === (colour === "white") ? "you" : opponent}${forfeit ? " by forfeit" : ""}`;
}

/** One of the player's games, as far as the line about an organizer's change to it needs it. */
interface ChangedGame {
  round: number;
  colour: YourGame["colour"];
  opponent: string;
  result: BoardResult | null;
  change: OrganizerChange;
}

/**
 * What a player is told about an organizer's change to their game, in plain words:
 * that an organizer did it, and to what. On the game's own card, "this result" ("An organizer
 * changed this result from a win for you to a draw."); about another round's game, or on a closed
 * night, the round and the opponent ("An organizer changed your round 1 game against Sam Okafor
 * from a draw to a win for Sam Okafor."). A game sent back is back to no result: on its own card,
 * the player can report it again.
 */
export function changedLine(game: ChangedGame, onItsCard: boolean): string {
  const { change, colour, opponent } = game;
  const which = onItsCard ? "this result" : `your round ${game.round} game against ${opponent}`;
  if (change.kind === "sent-back" || game.result === null) {
    return onItsCard
      ? "An organizer sent this game back to no result, so either of you can report it again."
      : `An organizer sent ${which} back to no result.`;
  }
  return `An organizer changed ${which} from ${resultFromYourSide(change.from, colour, opponent)} to ${resultFromYourSide(game.result, colour, opponent)}.`;
}

/**
 * The player's games tonight that an organizer changed, while the change stands, as lines for
 * their card or the closed night, earliest round first. `except` is the game on the card, which
 * says its own line.
 */
export function changedLines(tonight: Tonight, userId: string, except: string | null = null): string[] {
  return tonight.rounds.flatMap((round) =>
    round.boards.flatMap((board) => {
      const change = board.organizerChange;
      if (!change || board.black === null || board.gameId === except) return [];
      const white = board.white.userId === userId;
      if (!white && board.black.userId !== userId) return [];
      const opponent = (white ? board.black : board.white).displayName;
      return [changedLine({ round: round.number, colour: white ? "white" : "black", opponent, result: board.result, change }, false)];
    }),
  );
}

/** What to say when a write met a game that had moved on, by where it is now. */
export function movedOnNote(action: Settle, now: GameStep, game: YourGame): string | null {
  const name = game.opponent.displayName;
  if (action.kind === "report" && now.kind === "final") return `${name} reported first. If that's wrong, say so.`;
  if (action.kind === "dispute" && now.kind === "they-disputed") return `${name} said it's wrong first. An organizer will look.`;
  if (action.kind === "report" && (now.kind === "they-disputed" || now.kind === "you-disputed" || now.kind === "disputed")) {
    return `${name} reported first.`;
  }
  return null;
}

/**
 * What to say when a write met a night an organizer had closed. Closing makes a
 * reported result final as it was reported, and the database takes nothing more from the players
 * after it (403, code 42501, as for a game that moved on). An organizer can still correct a result.
 * There is no confirm step, so every write that can meet it is a report, a
 * dispute ("That's wrong") or a claim, and each gets a line.
 */
export function closedFirstNote(action: Settle): string {
  return action.kind === "dispute"
    ? "The meetup was closed before your answer got there, so the result stands as it was reported. If it's wrong, find an organizer. They can still correct it."
    : "The meetup was closed before that got there. If your result is wrong, find an organizer. They can still correct it.";
}

/**
 * What to say when a write met a game whose round was over because an organizer paired the next
 * one: pairing makes the round before final at once, and the database takes nothing
 * more from the players about it (403, as for a game that moved on). Nothing is wrong with the
 * connection, and a try again can never go through. An organizer can still correct the result.
 */
export function pairedFirstNote(action: Settle, round: number, next: number): string {
  return action.kind === "dispute"
    ? `Round ${next} was paired before your answer got there, so round ${round}'s result stands as it was reported. If it's wrong, find an organizer. They can still correct it.`
    : `Round ${next} was paired before that got there. If your round ${round} result is wrong, find an organizer. They can still correct it.`;
}

/**
 * A round an organizer took back (to pair it again with a late arrival) while a player had its
 * game on screen. What the player then wrote about the game went nowhere: the game is gone.
 */
export interface TakenBack {
  nightId: string;
  round: number;
  /** The round is already back, with new games, by the time the screen looked again. */
  pairedAgain: boolean;
  /** Whose game it was: on a night in sections, the round is their section's. Left out, the night's. */
  userId?: string;
}

/**
 * Whether a refused write met a round that had been taken back: the night is the same and still
 * open, and the game is in none of its rounds. Null when the game is still there, when the night
 * has changed, or when the night could not be read again.
 */
export function roundTakenBack(game: YourGame, nightId: string, now: Tonight | null | undefined): TakenBack | null {
  if (!now || now.night.id !== nightId || now.night.status !== "open") return null;
  if (now.rounds.some((round) => round.boards.some((board) => board.gameId === game.gameId))) return null;
  // On a night in sections, the player's own section's rounds.
  const mine = yourPart(now, game.you.userId);
  return { nightId, round: game.round, pairedAgain: mine.rounds.some((round) => round.number === game.round), userId: game.you.userId };
}

/** What the screen says about it: what happened, and what comes next. */
export function takenBackNote({ round, pairedAgain }: TakenBack): string {
  return pairedAgain
    ? `An organizer paired round ${round} again before that got there. Here it is as it stands now.`
    : `An organizer took round ${round} back before that got there. It shows up here when it's paired again.`;
}

/**
 * The line is shown while it is true of the screen: until the round is paired again, or, when it
 * already had been, for as long as that round is the latest.
 */
export function takenBackShows(taken: TakenBack, now: Tonight): boolean {
  if (now.night.id !== taken.nightId) return false;
  const latest = (taken.userId === undefined ? now : yourPart(now, taken.userId)).rounds.at(-1)?.number ?? 0;
  return taken.pairedAgain ? latest === taken.round : latest < taken.round;
}
