/**
 * The end-of-night card (phase 1): the last thing a player sees after their last game of the
 * night. Three lines and one button, never more:
 *
 *   1. Something about tonight that is theirs, measured against themselves: their first night at
 *      the club, a round number of games, or which night of the season this was.
 *   2. Who is coming next time: the people they played tonight who have already counted in for the
 *      next night, by the names they chose. Left out when there is nobody to name.
 *   3. The next night, and "Count me in" (or "Join the waitlist" when it is full), which is the same
 *      sign-up as Tonight's. When no next night is open yet, it says so, with no button.
 *
 * What it never does (the issue's list): streaks, invented urgency, guilt, exclamation marks,
 * emojis, names a player hasn't made visible, ratings of any kind, or someone else's losses. No
 * line here reads a rating or a result, so a hidden rating can never show.
 *
 * The screen and the tests share these functions. Dates arrive already worded in the club's time
 * ("Wednesday 25 Nov", "7 PM"): time zones are the app's business, not the rules'.
 */
import type { PlayerId } from "./types.ts";

/** Where the player stands for the next night, as the app reads it from the night's list. */
export type NextNightPlace =
  /** On the list, with a space or on a night with no limit. */
  | { kind: "in" }
  /** On the waitlist; 1 is next in line. */
  | { kind: "waiting"; place: number }
  /** Not on the list, and counting in takes a space (or there is no limit). */
  | { kind: "room" }
  /** Not on the list, and the night is full: counting in joins the waitlist. */
  | { kind: "full" };

export interface NextNight {
  /** The day, worded in the club's time: "Wednesday 25 Nov". */
  day: string;
  /** The start, worded in the club's time: "7 PM", "7:30 PM". */
  time: string;
  /** A casual night says so in words, as a "social meetup". */
  casual: boolean;
  you: NextNightPlace;
}

export interface EndOfNightInput {
  /** The player's own setting on their profile. Off: no card. */
  on: boolean;
  /** Nights at the club the player played before tonight. Nought for a first-timer. */
  nightsBefore: number;
  /**
   * Nights of tonight's season the player played before tonight, or null when tonight is in no
   * season.
   */
  seasonNightsBefore: number | null;
  /** Games the player played before tonight, byes left out. */
  gamesBefore: number;
  /** Games they played tonight, byes left out. */
  gamesTonight: number;
  /**
   * The names, as each chose it, of tonight's opponents who have counted in for the next night
   * (whoIsComing()). Empty when there is no next night.
   */
  coming: readonly string[];
  /** The next open night, or null when none is open yet. */
  next: NextNight | null;
}

export type EndOfNightButton = "Count me in" | "Join the waitlist";

export interface EndOfNightCard {
  /** One to three lines, in order. */
  lines: string[];
  /** The one button, or null when there is nothing to tap. */
  button: EndOfNightButton | null;
}

/** "1st", "2nd", "3rd", "11th", "22nd". */
export function ordinalOf(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

/** The round numbers of games worth a line: 10, 25, 50, then every hundred. */
export function gamesMilestone(before: number, tonight: number): number | null {
  const after = before + tonight;
  for (const mark of [10, 25, 50]) if (before < mark && mark <= after) return mark;
  const hundred = Math.floor(after / 100) * 100;
  return hundred >= 100 && before < hundred ? hundred : null;
}

/** Line 1: something about tonight that is the player's own. Every player has one. */
export function yourNightLine(input: Pick<EndOfNightInput, "nightsBefore" | "seasonNightsBefore" | "gamesBefore" | "gamesTonight">): string {
  if (input.nightsBefore === 0) return "Your first meetup at the club.";
  const games = gamesMilestone(input.gamesBefore, input.gamesTonight);
  if (games !== null) return `That makes ${games} games at the club.`;
  if (input.seasonNightsBefore === null) return `Your ${ordinalOf(input.nightsBefore + 1)} meetup at the club.`;
  if (input.seasonNightsBefore === 0) return "Your first meetup this season.";
  return `Your ${ordinalOf(input.seasonNightsBefore + 1)} meetup this season.`;
}

/** "Sam", "Sam and Priya", "Sam, Priya and Alex", "Sam, Priya, Alex and 2 more". */
export function namesInWords(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  if (names.length <= 3) return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

/** Line 2: who they played tonight that is coming next time. Null when nobody is, so the line is left out. */
export function comingLine(coming: readonly string[], next: Pick<NextNight, "day"> | null): string | null {
  if (next === null || coming.length === 0) return null;
  const verb = coming.length === 1 ? "is" : "are";
  return `${namesInWords(coming)}, who you played today, ${verb} coming on ${next.day}.`;
}

/** Line 3 and the button: the next night, and where the player stands for it. */
export function nextNightLine(next: NextNight | null): { line: string; button: EndOfNightButton | null } {
  if (next === null) {
    return { line: "The next meetup isn't open yet. It shows up here when an organizer opens it.", button: null };
  }
  const kind = next.casual ? " Social meetup: play whoever's free." : "";
  const when = `Next meetup: ${next.day}, ${next.time}.${kind}`;
  switch (next.you.kind) {
    case "in":
      return { line: `${when} You're on the list.`, button: null };
    case "waiting":
      return { line: `${when} You're ${ordinalOf(next.you.place)} on the waitlist.`, button: null };
    case "full":
      return { line: `${when} It's full, so counting in puts you on the waitlist.`, button: "Join the waitlist" };
    case "room":
      return { line: when, button: "Count me in" };
  }
}

/** The card, or null when the player turned it off. */
export function endOfNightCard(input: EndOfNightInput): EndOfNightCard | null {
  if (!input.on) return null;
  const coming = comingLine(input.coming, input.next);
  const { line, button } = nextNightLine(input.next);
  return { lines: [yourNightLine(input), ...(coming === null ? [] : [coming]), line], button };
}

/** One of tonight's opponents, by the name they chose. */
export interface Opponent {
  id: PlayerId;
  name: string;
}

/**
 * The opponents to name on line 2: those who counted in for the next night (on its list or its
 * waitlist), each once, in the order the player met them. Nobody else is named.
 */
export function whoIsComing(opponents: readonly Opponent[], countedIn: ReadonlySet<PlayerId>, you: PlayerId): string[] {
  const seen = new Set<PlayerId>();
  const names: string[] = [];
  for (const { id, name } of opponents) {
    if (id === you || seen.has(id) || !countedIn.has(id)) continue;
    seen.add(id);
    names.push(name);
  }
  return names;
}
