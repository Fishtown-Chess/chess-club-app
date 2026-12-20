// The organizer's night page in words and rules, with no React and no DOM: what it
// says of the night, of what holds it up and of a refusal, and the order its sections come in.
import type { NightSectionStatus } from "@fscc/rules";
import {
  byeRefusedNote,
  ByeRefusedError,
  findsGames,
  nightInSection,
  pairsBySection,
  resultNote,
  roundIsOver,
  sectionsOf,
  type Round,
  type Tonight,
} from "../../events/events";
import { describeBlocker, FunctionError, type ClosingBlocker, type NightStatus, type PairingBlocker } from "../../functions/functions";
import { describeLadderHold, describeSeatBlocker, UNSEAT_STARTED } from "../../ladder/ladder";
import type { LadderSeatingBlocker } from "@fscc/rules";
import { PairedOnError, sittingOutLine, StaleError, TableBehindError, type OrganizerNight } from "../../organize/organize";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
export const ACTION_FAILED = "That didn't go through. Check your connection and try again.";
export const CHANGED = "That changed on another phone before this got there, so nothing was written. Here it is as it stands now.";
export const PAIRING_UNKNOWN =
  "We couldn't ask the server whether the next round can be paired. Check-in and results still work. Pairing and closing need the server.";
export const NOT_ORGANIZER_PAIRING = "You aren't an organizer any more, so this meetup can't be paired or closed from here. If that's a mistake, ask an admin.";
// A correction to a closed night is two steps: the game, then the table. This is the second failing.
export const TABLE_BEHIND =
  "The result is saved, but the meetup's table and the season haven't been worked out again. They still show the old result.";
export const WORK_TABLE_OUT = "Work the table out again";
// The plain Undo of a first result, after another phone paired the next round on it.
export const PAIRED_ON =
  "The next round has been paired on this result since, so it stays. If it's wrong, correct it under Earlier rounds.";
export const STATUS_LINES: Record<OrganizerNight["status"], string> = {
  draft: "A draft. Players can't see it until you open it.",
  open: "Open. Players see it on the Meetup screen.",
  cancelled: "Cancelled. Players see that it's off.",
  // After how many rounds it closed comes first: closedAfter().
  closed: "The final table and the season points are written. A result found wrong can still be corrected below.",
};

/** A closed casual night's line, in place of the two above: nothing was written when it closed. */
export const CASUAL_CLOSED = "Closed. A social meetup has no results and no table: it keeps who played whom.";

/** How far a closed night got, which may be short of what was planned: "Closed after 3 of 5 rounds." */
export function closedAfter(played: number, planned: number | null): string {
  if (played === 0) return "Closed.";
  if (planned === null) return `Closed after ${played} ${played === 1 ? "round" : "rounds"}.`;
  if (played >= planned) return planned === 1 ? "Closed after its one round." : `Closed after all ${planned} rounds.`;
  return `Closed after ${played} of ${planned} rounds.`;
}

/**
 * The question before closing. Closing early is allowed, so it says which rounds will not be
 * played, and that the app has no way back from closed.
 */
export function closingQuestion(name: string, played: number, planned: number | null): string {
  const noWayBack = "A closed meetup can't be reopened in the app.";
  if (planned === null) return `Close ${name}? ${noWayBack}`;
  if (played >= planned) {
    return `Close ${name}? ${planned === 1 ? "Its one round has" : `All ${planned} rounds have`} been played. ${noWayBack}`;
  }
  const left = Array.from({ length: planned - played }, (_, index) => played + index + 1);
  const unplayed = left.length === 1 ? `Round ${left[0]} hasn't` : `Rounds ${left.slice(0, -1).join(", ")} and ${left.at(-1)} haven't`;
  return `Close ${name} after round ${played} of ${planned}? ${unplayed} been played, and won't be. ${noWayBack}`;
}

/**
 * The question before closing a night whose sections pair their own rounds: how far
 * each section got, when they got to different rounds; otherwise closingQuestion() for the night.
 */
export function sectionsClosingQuestion(name: string, details: Tonight, planned: number | null): string {
  const latest = latestRounds(details);
  const reached = latest.map(({ round }) => round.number);
  if (planned === null || latest.length < 2 || latest.some(({ label }) => label === null) || new Set(reached).size === 1) {
    return closingQuestion(name, reached.length > 0 ? Math.min(...reached) : details.rounds.length, planned);
  }
  const each = latest.map(({ label, round }) =>
    round.number >= planned ? `${label} has played all ${planned} rounds` : `${label} has played ${round.number} of ${planned}, and won't play the rest`,
  );
  return `Close ${name}? ${each.join("; ")}. A closed meetup can't be reopened in the app.`;
}

/** What an action came to when it did not go through, said where it is always in view. */
export interface Told {
  /** What it was about, where the screen has many of them: "Round 2, board 9", a player's name. */
  about: string | null;
  lines: string[];
  /** When it was said, in milliseconds. */
  at: number;
  /**
   * No answer came back, so it says to check the connection. It goes once the connection is back:
   * with the first look at the night that succeeds, started at least SAID_FOR_MS after it was said.
   */
  goesWhenBack: boolean;
  /** It says the table was not worked out again, so it offers to do that. */
  tableBehind: boolean;
}

/** How long a message about the connection stays at least, so it is read before a look clears it. */
export const SAID_FOR_MS = 5_000;

/** No answer came back at all: the phone is offline, or the request never got there. */
export function noAnswer(error: unknown): boolean {
  if (error instanceof StaleError || error instanceof TableBehindError || error instanceof ByeRefusedError || error instanceof PairedOnError) return false;
  if (error instanceof FunctionError) return error.code === "unreachable";
  // A refusal from the database carries its code. A request that never got an answer has none.
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return typeof code !== "string" || code === "";
}

export const boardList = (boards: readonly number[]) =>
  boards.length === 1 ? `board ${boards[0]}` : `boards ${boards.slice(0, -1).join(", ")} and ${boards.at(-1)}`;

/**
 * Results reported and not answered yet don't hold up closing, and closing makes them final as
 * reported: the other player can't say it's wrong after that. The question before
 * closing says so, from the page's own data, so the organizer can wait or ask those players first.
 */
export function stillWaiting(rounds: readonly Round[]): string | null {
  const waiting = rounds.flatMap((round) => {
    const boards = round.boards.filter((board) => board.black !== null && board.status === "submitted" && !board.noShowClaim).map((board) => board.board);
    return boards.length === 0 ? [] : [{ round: round.number, boards }];
  });
  const count = waiting.reduce((sum, { boards }) => sum + boards.length, 0);
  if (count === 0) return null;
  const where = waiting.map(({ round, boards }) => `round ${round}, ${boardList(boards)}`).join("; ");
  const them = count === 1 ? "it" : "them";
  return `${count === 1 ? "1 result is" : `${count} results are`} still waiting on the other player (${where}). Closing makes ${them} final as reported, and nobody can dispute ${them} after that.`;
}

/**
 * The rounds before the latest, whose results an organizer corrects under "Earlier rounds". On a
 * night whose sections pair their own rounds, each section's rounds before its own
 * latest: a round of each section with the same number is one round here, with the boards of the
 * sections that are past it.
 */
export function earlierRounds(details: Tonight): Round[] {
  if (!pairsBySection(details)) return details.rounds.slice(0, -1);
  const latest = new Map((sectionsOf(details) ?? []).map((section) => [section.number, nightInSection(details, section.number).rounds.at(-1)?.number ?? 0]));
  return details.rounds
    .map((round) => ({ ...round, boards: round.boards.filter((board) => board.section !== undefined && round.number < (latest.get(board.section) ?? 0)) }))
    .filter((round) => round.boards.length > 0);
}

/**
 * How many results in the rounds before the latest a player says are wrong, waiting for an
 * organizer. `rounds` is the earlier rounds themselves (`earlierRounds()`).
 */
export function earlierDisputes(rounds: readonly Round[]): number {
  return rounds.reduce(
    (count, round) => count + round.boards.filter((board) => board.black !== null && resultNote(board) === "disputed" && !board.noShowClaim).length,
    0,
  );
}

/**
 * The latest round of each section, once each pairs its own, with what the room
 * calls it; or the night's latest round alone, with no label.
 */
export function latestRounds(details: Tonight): { section: number | null; label: string | null; round: Round }[] {
  if (!pairsBySection(details)) {
    const round = details.rounds.at(-1);
    return round ? [{ section: null, label: null, round }] : [];
  }
  return (sectionsOf(details) ?? []).flatMap((section) => {
    const round = nightInSection(details, section.number).rounds.at(-1);
    return round ? [{ section: section.number, label: section.label, round }] : [];
  });
}

/**
 * What stops a round being paired or a night closing, in plain words. Closing names the round of
 * every game. Pairing names it only for an earlier round's game, and says where to settle it.
 */
export function describeHold(blocker: PairingBlocker | ClosingBlocker, pairing = false, sections: readonly { number: number; label: string }[] = []): string {
  if (blocker.kind === "no-rounds") return "No round has been paired.";
  if (pairing || !("round" in blocker)) return describeBlocker(blocker);
  // On a night in sections each section numbers its own rounds and boards.
  const label = blocker.section === undefined ? null : (sections.find((section) => section.number === blocker.section)?.label ?? `Section ${blocker.section}`);
  const one = blocker.boards.length === 1;
  const what =
    blocker.kind === "unreported"
      ? `${one ? "has" : "have"} no result yet`
      : blocker.kind === "disputed"
        ? `${one ? "is" : "are"} disputed`
        : `${one ? "has a no-show claim" : "have no-show claims"} to settle`;
  return `${label ? `${label}, round` : "Round"} ${blocker.round}: ${boardList(blocker.boards)} ${what}.`;
}

/** A refusal in plain words: what a function said, with what is in the way. */
export function refusal(error: unknown): string[] {
  if (error instanceof StaleError) return [CHANGED];
  if (error instanceof TableBehindError) return [TABLE_BEHIND];
  if (error instanceof PairedOnError) return [PAIRED_ON];
  if (error instanceof ByeRefusedError) return [byeRefusedNote(error.reason, error.round)];
  if (!(error instanceof FunctionError)) return [ACTION_FAILED];
  if (error.code === "unreachable" || error.code === "server-error") return [ACTION_FAILED];
  const pairing = error.code === "cannot-pair";
  const blockers = error.details.blockers ?? [];
  // A Ladder night's: seating, taking it back, and closing by quads.
  if (error.code === "cannot-seat") return [error.message, ...blockers.map((blocker) => describeSeatBlocker(blocker as LadderSeatingBlocker))];
  if (error.code === "cannot-unseat") return [error.message, ...(error.details.games?.length ? [UNSEAT_STARTED] : [])];
  return [
    error.message,
    ...blockers.map((blocker) => describeLadderHold(blocker) ?? describeHold(blocker as PairingBlocker | ClosingBlocker, pairing)),
  ];
}

/**
 * How many are checked in, and who would sit out with the bye if the round were paired now. The
 * server works the bye out with the same code that pairs; this only names them.
 */
export function roomLine(status: NightStatus, details: Tonight): string {
  // Who sits the round out by request is said before the tap too.
  const sitting = sittingOutLine(details);
  const count = sitting ? `${status.checkedIn} checked in. ${sitting}` : `${status.checkedIn} checked in.`;
  if (status.nextBye === null) return count;
  const name = details.attendees.find((person) => person.userId === status.nextBye)?.displayName ?? "one player";
  return `${count} If paired now, ${name} sits out with the bye.`;
}

/**
 * One section of a night in sections, before its next round: how many of those
 * checked in are in it, and who would sit out with its bye if the round were paired now. The server
 * places everyone; this only names them.
 */
export function sectionRoomLine(section: NightSectionStatus, details: Tonight): string {
  const count = `${section.label}: ${section.players.length} checked in.`;
  if (section.nextBye === null) return count;
  const name = details.attendees.find((person) => person.userId === section.nextBye)?.displayName ?? "one player";
  return `${count} If paired now, ${name} sits out with its bye.`;
}

/**
 * Where an open night is in its evening, which decides what comes first on its page: the
 * thing the organizer does next is at the top, not a long scroll down. A Ladder night has three of
 * its own: before the quads are seated, while they play, and once every game is in.
 */
export type Phase = SwissPhase | LadderPhase;
export type SwissPhase = "before-round-1" | "round-in-play" | "between-rounds" | "last-round-settled";
export type LadderPhase = "before-seating" | "quads-in-play" | "quads-done";

/** The page's sections in each phase, by their keys. */
export const SECTION_ORDER: Record<Phase, readonly string[]> = {
  "before-round-1": ["checkin", "rounds"],
  "round-in-play": ["results", "earlier", "rounds", "checkin", "standings", "close"],
  // Not one of the ticket's three: the round is settled and another is to come, so pairing it is first.
  "between-rounds": ["rounds", "results", "earlier", "checkin", "standings", "close"],
  "last-round-settled": ["close", "results", "earlier", "standings", "checkin", "rounds"],
  // A Ladder night: check-in and seating, then the quads, then closing.
  "before-seating": ["checkin", "seat"],
  "quads-in-play": ["quads", "seat", "checkin", "close"],
  "quads-done": ["close", "quads", "checkin", "seat"],
};

/**
 * The sections left open in each phase; the rest fold into one "More for tonight" row, so the
 * page is the next move and not a long scroll. Results and earlier disputes are never folded.
 */
export const OPEN_SECTIONS: Record<Phase, readonly string[]> = {
  "before-round-1": ["checkin", "rounds"],
  // The boards stay open while a round is played: "Undo the pairing, for a late arrival" is there.
  "round-in-play": ["results", "earlier", "rounds"],
  "between-rounds": ["rounds", "results", "earlier"],
  "last-round-settled": ["close", "results", "earlier"],
  // "Take the seating back, for a late arrival" stays open while the quads play, as the boards do on a Swiss night.
  "before-seating": ["checkin", "seat"],
  "quads-in-play": ["quads", "seat"],
  "quads-done": ["close", "quads"],
};

/** Which phase an open night is in, from the page's own data, so it stands without the pairing server. */
export function phaseOf(night: OrganizerNight, details: Tonight, canClose: boolean): Phase {
  if (night.format === "ladder") return ladderPhaseOf(details);
  // On a night in sections, each section's latest round: one still being played
  // is a round in play, and the last round is settled once every section has played it.
  const latest = latestRounds(details);
  if (latest.length === 0) return "before-round-1";
  // A meetup that keeps finding games has no round to wait between: its games come
  // and go all evening, and the page must not move, or stop taking taps, each time none is on.
  if (findsGames(details.night)) return "round-in-play";
  const over = latest.every(({ round }) => roundIsOver(round) && round.boards.every((board) => !board.noShowClaim));
  if (!over) return "round-in-play";
  const reached = Math.min(...latest.map(({ round }) => round.number));
  return canClose && night.rounds !== null && reached >= night.rounds ? "last-round-settled" : "between-rounds";
}

/**
 * Which phase a Ladder night is in: not seated, seated with a game still to settle,
 * or every game in. A tie for first waiting for its armageddon winner is settled at closing.
 */
export function ladderPhaseOf(details: Tonight): LadderPhase {
  if (details.rounds.length === 0) return "before-seating";
  const settled = details.rounds.every((round) => roundIsOver(round) && round.boards.every((board) => !board.noShowClaim));
  return settled ? "quads-done" : "quads-in-play";
}

/**
 * The question before closing a Ladder night: what it moves, and that there is no way back. The
 * armageddon winners picked on the page are named, so a wrong tap is seen before it is sent.
 */
export function ladderClosingQuestion(name: string, picks: readonly string[]): string {
  const picked = picks.length > 0 ? ` ${picks.join(" ")}` : "";
  return `Close ${name}? Each quad's winner moves up a quad and its last place down.${picked} A closed meetup can't be reopened in the app.`;
}

/** How long taps are not taken after the sections change places: what was under the finger has moved. */
export const SETTLE_MS = 1_500;
