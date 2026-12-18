// How was tonight: after a night closes, the players who were in it are asked
// once how it went, and organizers read the answers without a name. The types and the rules for
// showing them live here, with no React and no Supabase, so they can be tested on their own.
// Supabase implements FeedbackStore in supabase-feedback.ts; the demo has its own in src/demo.
// The club's note back on every home screen, "You said, we did", was removed.
import { CLOSED_NIGHT_STAYS_HOURS } from "../events/events";

/** The three answers, as the database names them. */
export type Choice = "great" | "fine" | "not_great";

/** In the order the card shows them. */
export const CHOICES: readonly Choice[] = ["great", "fine", "not_great"];

export const CHOICE_WORDS: Record<Choice, string> = { great: "Great", fine: "Fine", not_great: "Not great" };

/** The longest line a player can add to their answer. The database refuses a longer one. */
export const LINE_MAX = 200;

/** A closed night the signed-in player was in and has not been asked about yet. */
export interface NightToAsk {
  eventId: string;
  name: string;
  /** ISO timestamp. */
  startsAt: string;
}

/** What the home screen shows of this: the night to ask about, if there is one. */
export interface HomeCards {
  ask: NightToAsk | null;
}

/** One answer as an organizer reads it: no name, and no time. */
export interface Answer {
  choice: Choice;
  /** The line the player added, if they did. */
  comment: string | null;
}

/** A closed night and what was said about it. */
export interface NightAnswers {
  night: { id: string; name: string; startsAt: string };
  /** How many played the night: everyone who was asked. */
  played: number;
  answers: Answer[];
}

/**
 * The player's turn for this night was already used: they answered or skipped on another phone, or
 * tapped twice. Not a failure to show: the card just goes.
 */
export class TurnTakenError extends Error {
  constructor(message = "This meetup was answered or skipped already.") {
    super(message);
    this.name = "TurnTakenError";
  }
}

/** Where what players say is kept. The database decides who may write and read each part. */
export interface FeedbackStore {
  /** The night to ask the signed-in player about, if there is one. */
  loadHome(userId: string): Promise<HomeCards>;
  /**
   * Says how the night went, once. Stored without the player. Returns a key that `addLine` takes;
   * it is good for one line and nothing else. Throws TurnTakenError when the turn was used already.
   */
  answer(eventId: string, choice: Choice): Promise<string>;
  /** Adds the one optional line to the answer just given. */
  addLine(answerKey: string, line: string): Promise<void>;
  /** Uses the turn without answering, so the card does not come back. Throws TurnTakenError like `answer`. */
  skip(eventId: string): Promise<void>;
  /** For organizers: the latest closed nights, newest first, each with its answers. */
  loadAnswers(): Promise<NightAnswers[]>;
  /**
   * Optional: calls back when something changed and the home screen should look again. The demo
   * uses it for its controls. Without it the cards are read when the screen opens and when the
   * player comes back to it.
   */
  onChange?(listener: () => void): () => void;
}

/** How many closed nights the organizer's screen reads. */
export const NIGHTS_READ = 12;

/**
 * The card's question. "How was the meetup?" for as long as the home screen still shows that night as
 * tonight's; after that the night is named, because the player may be reading it days later. It is
 * named too when the home screen shows another night (`onScreen`, that night's id): under that
 * night's card, "tonight" read as a question about it.
 */
export function askQuestion(night: Pick<NightToAsk, "name" | "startsAt"> & { eventId?: string }, now: Date, onScreen: string | null = null): string {
  const hours = (now.getTime() - Date.parse(night.startsAt)) / 3_600_000;
  const another = onScreen !== null && night.eventId !== undefined && onScreen !== night.eventId;
  return hours < CLOSED_NIGHT_STAYS_HOURS && !another ? "How was the meetup?" : `How was ${night.name}?`;
}

/** A line as the database keeps it: one line, with no space at either end. */
export function cleanLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** How many gave each answer. */
export function countChoices(answers: readonly Answer[]): Record<Choice, number> {
  const counts: Record<Choice, number> = { great: 0, fine: 0, not_great: 0 };
  for (const answer of answers) counts[answer.choice] += 1;
  return counts;
}

/**
 * The lines players added, each with the answer it came with. In the card's order of answers and
 * then by the words, never the order they arrived in: that could say who wrote which.
 */
export function commentsOf(answers: readonly Answer[]): { choice: Choice; comment: string }[] {
  return answers
    .flatMap(({ choice, comment }) => (comment === null ? [] : [{ choice, comment }]))
    .sort((a, b) => CHOICES.indexOf(a.choice) - CHOICES.indexOf(b.choice) || a.comment.localeCompare(b.comment));
}

/** "7 of 12 players answered." and its variations. */
export function answeredLine(answered: number, played: number): string {
  if (answered === 0) return played === 0 ? "Nobody has answered." : `Nobody has answered yet. ${played} played.`;
  // A corrected night can leave more answers than players: say the count alone.
  if (played < answered) return `${answered} answered.`;
  return `${answered} of ${played} ${played === 1 ? "player" : "players"} answered.`;
}

/**
 * The nights the organizer's screen lists: every night somebody answered about, and the latest
 * night whether or not anyone has, so a night just closed shows that it is waiting.
 */
export function nightsToList(nights: readonly NightAnswers[]): NightAnswers[] {
  return nights.filter((night, index) => index === 0 || night.answers.length > 0);
}
