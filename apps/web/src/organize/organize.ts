// What an organizer does under /organize: seasons and nights, who is in
// the room, pairing, and settling results. The forms' rules live here, with no React and no
// Supabase, so they can be tested on their own. Supabase implements OrganizerStore in
// supabase-organize.ts; the demo has its own in src/demo. Pairing and closing are the edge
// functions' (ClubFunctions): the browser never decides who plays whom.
import {
  ACCELERATED_ROUNDS,
  DEFAULT_SPLIT_RATING,
  DEFAULT_SWISS_ROUNDS,
  MAX_SWISS_ROUNDS,
  MAX_TIME_CONTROL_INCREMENT,
  MAX_TIME_CONTROL_MINUTES,
  SPLIT_RATING_MAX,
  SPLIT_RATING_MIN,
  swissPoints,
} from "@fscc/rules";
import { clubTimeZone } from "../club/club";
import { clubDate, isRequestedBye, swissNightMinutes, waitingByes, type Board, type BoardResult, type Night, type Round, type Tonight } from "../events/events";
import type { Season } from "../events/season";
import { DEFAULT_SPACES_GRACE_MINUTES, MAX_SPACES_GRACE_MINUTES } from "../events/spaces";
import { NAME_MAX, NAME_MIN, sameName, tidyName, visibleLength } from "../profile/profile";
import type { Settled } from "./settled";

/** How many came to a night, for its row on the organizer's list. */
export interface NightCounts {
  /** Said they're coming or are checked in, each of them once. */
  coming: number;
  /** Checked in now: someone who left is not. */
  here: number;
  /** In the closed night's final table. */
  played: number;
}

/** A night as an organizer sees it in the list: drafts too, with the season it belongs to. */
export interface OrganizerNight extends Night {
  seasonId: string | null;
  /** How many are coming, here or played: read with the list (`loadNights`), in the same request. */
  counts?: NightCounts | undefined;
}

/** What a night is saved with. Times are instants; the form enters them in the club's time. */
export interface NightFields {
  name: string;
  /**
   * Swiss, or a casual night: one round paired at the start, no results, no season.
   * A night in a Ladder season is a Ladder night: `checkNight()` says so from the season.
   */
  format: "swiss" | "casual" | "ladder";
  /** A Swiss night starts each round after the first by itself. */
  autoRounds: boolean;
  /** Accelerated pairings in rounds 1 and 2. Always false for a casual night. */
  accelerated: boolean;
  /**
   * Two rating sections: the club rating the night is split at. Null, or left out,
   * for one section, which a casual or a Ladder night always is.
   */
  splitRating?: number | null;
  /** Always null for a casual night. */
  seasonId: string | null;
  /**
   * The night's league: its season's when it has one, else the one picked on the
   * form. Null for none, which the database takes as the only league while there is only one.
   */
  leagueId: string | null;
  /** The venue's name. */
  location: string | null;
  /** The venue's street address, for a map. */
  address: string | null;
  startsAt: string;
  checkinOpensAt: string;
  checkinClosesAt: string;
  /** A Swiss night's rounds; a casual night has none to plan, and this is not saved for it. */
  rounds: number;
  minutes: number;
  increment: number;
  /** How many can come: null for no limit. */
  spaces: number | null;
  /**
   * How many minutes after its start the night holds a space for someone who is not checked in:
   * 0 to `MAX_SPACES_GRACE_MINUTES`. It only matters on a night with a limit.
   */
  spacesGraceMinutes: number;
  /**
   * A social meetup's "Boards in the room": with a number the app keeps finding games
   * all evening. Null for none, which any other kind of meetup always is.
   */
  boards: number | null;
}

export interface SeasonFields {
  name: string;
  /**
   * The league it belongs to. A season with nights keeps its league. Null where the
   * form had no leagues to offer: the database then puts it in the only league, while there is one.
   */
  leagueId: string | null;
  /** Calendar days, YYYY-MM-DD. */
  startsOn: string;
  endsOn: string;
  /** Swiss or the Ladder; its nights follow it. Left out, it is not changed, and a new season is Swiss. */
  format?: "swiss" | "ladder";
}

/** Someone with an account, for checking in a player who never said they were coming. */
export interface Member {
  userId: string;
  displayName: string;
  /** Their club rating, beside their name; null when they hid it. See `besideName`. */
  rating: number | null;
  /** A rating they hid, which the check-in list shows an organizer. */
  hiddenRating?: number | null;
}

/**
 * A write refused because what it was based on has changed: another phone settled the game, the
 * claim or the night first. Nothing was written; the screen loads it again and shows it as it is.
 */
export class StaleError extends Error {
  constructor(message = "That changed on another phone before this got there.") {
    super(message);
    this.name = "StaleError";
  }
}

/**
 * What an organizer whose role an admin has taken away is told when a tap of theirs is refused, in
 * place of "That changed on another phone": nothing was saved, and why.
 */
export const NOT_ORGANIZER = "You aren't an organizer any more, so nothing was saved. If that's a mistake, ask an admin.";

/**
 * What the same organizer is told on the home screen when the app, reading the role again, sends
 * them away from the organizer's pages (routes/guards.tsx): why they are there, in the same words.
 */
export const NOT_ORGANIZER_SENT_HOME = "You aren't an organizer any more, so the organizer's pages are closed to you. If that's a mistake, ask an admin.";

/**
 * Whether a refusal may be the organizer's role taken away while the screen was open: a guarded
 * write that changed nothing (StaleError), the database refusing by its policies (42501), or a
 * function that only staff may call (not-staff). Anything else is not asked about.
 */
export function mayBeRoleTaken(error: unknown): boolean {
  if (error instanceof StaleError) return true;
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return code === "42501" || code === "not-staff";
}

/**
 * After a refusal that may be one, asks whether the signed-in person is still an organizer. True
 * only when the answer is no: when the store can't ask, or the asking fails, the refusal is said as
 * it always was.
 */
export async function roleTakenAway(organize: Pick<OrganizerStore, "stillOrganizer">, error: unknown): Promise<boolean> {
  if (!organize.stillOrganizer || !mayBeRoleTaken(error)) return false;
  try {
    return !(await organize.stillOrganizer());
  } catch (asking) {
    console.error("Could not ask whether this is still an organizer", asking);
    return false;
  }
}

/**
 * What moving a waiting player up came to: whether it took the night over its
 * limit, and how many who waited longer it went ahead of. The audit log has both.
 */
export interface MovedUp {
  overTheLimit: boolean;
  waitingAhead: number;
}

/** A game as the organizer's screen last saw it: a write goes through only if it is still so. */
export type SeenGame = Pick<Board, "status" | "result">;

/**
 * A correction to a closed night's game was saved, but working the night's table and the season
 * out again did not go through (the server that does it wasn't reached, or said no). The game and
 * the ratings are right; the table and the season still show the old result until it is done.
 */
export class TableBehindError extends Error {
  constructor(readonly why: unknown) {
    super("The result is saved, but the meetup's table was not worked out again.");
    this.name = "TableBehindError";
  }
}

/**
 * A game sent back to no result after the next round was paired on its result: the plain Undo of a
 * first result, from a screen that had not seen the pairing yet. The database refuses it (FSR01):
 * players see only the latest round, so nobody could report the game again, and the
 * round paired on it would stand on a result that is gone. Nothing was written.
 */
export class PairedOnError extends Error {
  constructor() {
    super("The next round has been paired on this result, so it can't go back to no result.");
    this.name = "PairedOnError";
  }
}

/**
 * Whether a closed night's table no longer adds up to its games: a result was corrected, and the
 * table was not worked out again. Each player's points in the table are compared with what their
 * games give, counted by the rules' own swissPoints(), as close-night counted them: a first bye of
 * the night is a point and a second nothing, a requested bye half of one. It needs
 * no memory of what went wrong, so any organizer's phone sees it, whenever they look. False for a
 * night that is not closed, or has no table to compare.
 */
export function tableIsBehind(night: Tonight): boolean {
  if (night.final === null || night.final.length === 0) return false;
  // In round order, so the bye that counts is the first one.
  const history = [...night.rounds]
    .sort((a, b) => a.number - b.number)
    .map((round) => ({
      games: round.boards.flatMap((board) => (board.black === null ? [] : [{ white: board.white.userId, black: board.black.userId, result: board.result }])),
      byes: round.boards.filter((board) => board.black === null && !isRequestedBye(board)).map((board) => board.white.userId),
      requestedByes: round.boards.filter(isRequestedBye).map((board) => board.white.userId),
    }));
  // Everyone on a board or a bye has an entry, with nothing for a player whose games gave nothing.
  const earned = new Map(Object.entries(swissPoints(history)));
  const written = new Map(night.final.map((row) => [row.userId, row.gamePoints]));
  for (const [userId, points] of earned) {
    // Someone whose every round was a forfeit loss or an absence has no line in the table.
    if ((written.get(userId) ?? 0) !== points) return true;
  }
  return [...written.keys()].some((userId) => !earned.has(userId));
}

// Requested byes -------------------------------------------------------------------

/** "Ana Quill", "Ana Quill and Bo Lane", "Ana Quill, Bo Lane and Cy Ito". */
const nameList = (names: readonly string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * Who sits the next round out with a bye asked for, in a sentence for the line above "Pair round N",
 * or null when nobody does. Not "by request": an organizer may have given it, and nothing here says
 * which. "For no points" tells it from the odd-room bye.
 */
export function sittingOutLine(details: Tonight): string | null {
  const next = (details.rounds.at(-1)?.number ?? 0) + 1;
  const nameOf = (userId: string) => details.attendees.find((person) => person.userId === userId)?.displayName ?? "One player";
  const names = waitingByes(details)
    .filter((request) => request.round === next)
    .map((request) => nameOf(request.userId));
  if (names.length === 0) return null;
  return `${nameList(names)} ${names.length === 1 ? "sits" : "sit"} round ${next} out, for no points.`;
}

/**
 * A one-tap action an organizer has just done on the night screen: a check-in, a check-in
 * taken back, a first result. Nothing is asked before such a tap, so for a few seconds a line where
 * the tap was says what it did, with "Undo", and a wrong tap is seen and put right at once.
 */
export interface JustDone {
  /** The row it is said on: "game-" and the game's id, "person-" and the player's. */
  key: string;
  /** "Board 3 set to 1-0.", "Owen Fitzgerald marked as left." */
  text: string;
  /**
   * What the tap left the row as, which its undo is guarded by: the result set, or which way the
   * check-in went and the list the player was in ("out:here", "in:coming").
   */
  detail: string;
  /** The player's name, to keep the line at their place in a list sorted by name. */
  name?: string;
  /**
   * What a correction changed the game's result from, which its Undo puts back. None for
   * a first result, whose Undo sends the game back to no result.
   */
  was?: BoardResult;
  /**
   * The result was set on a row a player had reported, waiting or disputed: its Undo puts the report
   * back as it was (restoreReport), rather than sending the game to no result, which would retire it.
   */
  fromReport?: true;
  /** When it was done, in milliseconds. */
  at: number;
}

/** How long the line with "Undo" stays: about ten seconds. */
export const UNDO_FOR_MS = 10_000;

/**
 * How long "Undo" waits before it can be tapped. It appears where the organizer's finger just
 * was, and a second tap from someone not sure the first one took must not take the action back.
 */
export const UNDO_ARMS_MS = 2_000;

/** The actions just done whose line is still up at `now`. */
export function stillUp(done: readonly JustDone[], now: number): JustDone[] {
  return done.filter((item) => now - item.at < UNDO_FOR_MS);
}

/** What a row needs to say an action was just done on it, and to take it back. */
export interface Undoing {
  /** The actions whose line is up. */
  done: readonly JustDone[];
  /** Whether "Undo" can be tapped yet. */
  armed: (item: JustDone) => boolean;
  /**
   * Takes the action back with `run`, an ordinary write behind the same guards as any other: when
   * another phone has changed the row since, nothing is written and the screen says so.
   */
  undo: (item: JustDone, run: () => Promise<unknown>, about?: string) => void;
}

/**
 * The night page's one way to make a write from a tap, handed to each of its sections: `name` is
 * what is busy while `run` goes, `about` what a refusal names ("Round 2, board 9", a player), `done`
 * the line with "Undo" to say once it has gone through, and `then` where the keyboard goes
 * after, if not to that line.
 */
export type Act = (
  name: string,
  run: () => Promise<unknown>,
  about?: string,
  done?: Omit<JustDone, "at">,
  then?: () => HTMLElement | null | undefined,
) => void;

/**
 * What to call the two players of one board on a button: their first names, which fit three
 * buttons to a row on a narrow phone, or their full names when the two share a first name.
 */
export function boardNames(white: string, black: string): { white: string; black: string } {
  const first = (name: string) => name.trim().split(/\s+/)[0] || name;
  const short = { white: first(white), black: first(black) };
  return short.white.toLowerCase() === short.black.toLowerCase() ? { white, black } : short;
}

/**
 * A result in the players' names, so an organizer never has to remember which name is White:
 * "Ana Silva won (1-0)", "a draw (½-½)", "Ana Silva wins by forfeit: Ben Okafor did not play".
 */
export function resultInNames(result: BoardResult, white: string, black: string): string {
  switch (result) {
    case "1-0":
      return `${white} won (1-0)`;
    case "0-1":
      return `${black} won (0-1)`;
    case "1/2-1/2":
      return "a draw (½-½)";
    case "+/-":
      return `${white} wins by forfeit: ${black} did not play`;
    case "-/+":
      return `${black} wins by forfeit: ${white} did not play`;
    case "-/-":
      return "neither played, so nobody scores";
  }
}

/** Where an organizer's writes go. The policies let organizers and admins do each of these. */
export interface OrganizerStore {
  /** Every night, drafts too, the latest first. */
  loadNights(): Promise<OrganizerNight[]>;
  /** One night, drafts too, or null when there is no such night. */
  loadNight(id: string): Promise<OrganizerNight | null>;
  /** Saves a new night as a draft, which players cannot see. Returns its id. */
  createNight(fields: NightFields): Promise<string>;
  /** Changes a draft or an open night; a closed or cancelled one throws StaleError. */
  updateNight(id: string, fields: NightFields): Promise<void>;
  /** Deletes a night that is still a draft: nobody has seen it. A night that isn't one throws StaleError. */
  deleteDraft(id: string): Promise<void>;
  /**
   * Opens a draft or a cancelled night, so players see it, or cancels an open night. A draft is
   * deleted, not cancelled. Throws StaleError when the night is no longer in a state that allows it.
   */
  setNightStatus(id: string, status: "open" | "cancelled"): Promise<void>;
  /** Saves a new season, Swiss unless its fields say the Ladder. Returns its id. */
  createSeason(fields: SeasonFields): Promise<string>;
  updateSeason(id: string, fields: SeasonFields): Promise<void>;
  /** Members whose name has `query` in it, the first twenty by name. Only those who have saved a profile. */
  findMembers(query: string): Promise<Member[]>;
  /**
   * Makes a game's result final: a table with no phone, a dispute settled, a correction. Only if
   * the game is still as `seen`; otherwise throws StaleError and writes nothing.
   */
  setResult(gameId: string, result: BoardResult, seen: SeenGame): Promise<void>;
  /**
   * Sends a game back to no result, so its players can report it again. Only if still as `seen`,
   * and only while no later round has been paired on it: otherwise throws PairedOnError.
   */
  reopenGame(gameId: string, seen: SeenGame): Promise<void>;
  /**
   * Puts back the player's report that this organizer's own result took the place of a moment ago
   * (the Undo after a result on a reported row): the result reported, final, and disputed
   * again if it was, as the database still has them. Only while the game
   * is still final at `result` and the night open; otherwise throws StaleError and writes nothing.
   */
  restoreReport(gameId: string, result: BoardResult): Promise<void>;
  /**
   * Pairs a casual night's one round for everyone checked in, as the schedule does
   * at the start time. Pairing it again changes nothing. Optional: a store without it has no casual nights.
   */
  pairCasualNight?(eventId: string): Promise<void>;
  /** Closes a casual night, with no table to write. Closed already is no failure. */
  closeCasualNight?(eventId: string): Promise<void>;
  /**
   * Optional: one of an organizer's taps at a social meetup that keeps finding games.
   * Answers the tap's id, which takeBackRoomTap() takes, or null when the room was already as
   * the tap would leave it. A tap that no longer fits the room throws StaleError.
   */
  roomTap?(eventId: string, tap: OrganizerTap): Promise<string | null>;
  /** Optional, with roomTap: "Undo", while nobody the tap moved has moved again. Otherwise StaleError. */
  takeBackRoomTap?(eventId: string, tapId: string): Promise<void>;
  /**
   * "Hold" (held) and taking it back: the next round waits for the organizer to pair
   * it, or counts down again. On a night in sections from round 2, `section`'s next round.
   * Optional, like the two above.
   */
  holdNextRound?(eventId: string, held: boolean, section?: number): Promise<void>;
  /** Upholds a no-show claim, so the game is a forfeit, or rejects it. Only while it is pending. */
  settleClaim(claimId: string, upheld: boolean): Promise<void>;
  /**
   * "It stands": keeps a disputed result as it is and retires the dispute. Setting
   * another result with setResult() settles a dispute too. Settled already is no failure.
   */
  settleDispute(gameId: string): Promise<void>;
  /** The latest organizer action on each of these games, from the audit log, by game id. */
  loadSettled(gameIds: readonly string[]): Promise<Map<string, Settled>>;
  /**
   * Who is on their first night tonight, for whoever is greeting: the ids of everyone whose
   * first night, by the came-back board's rules, is this one. Optional: without it, nobody is marked.
   */
  firstNights?(night: { id: string; startsAt: string }): Promise<Set<string>>;
  /**
   * Which of these people a ban keeps out now, for the quiet mark at the door: their ids,
   * and nothing else about the ban. Optional: without it, nobody is marked.
   */
  bannedAmong?(userIds: readonly string[]): Promise<Set<string>>;
  /**
   * How many members haven't said whether they're coming to the night: a
   * saved profile, not banned, and neither a sign-up (a space or the waitlist), nor a check-in, nor
   * a "can't make it". Optional: without it, the night page says nothing about them.
   */
  unanswered?(eventId: string): Promise<number>;
  /**
   * Gives a waiting player a space now, ahead of the line and over the limit if need be, before the
   * night starts. Audited. Throws StaleError, writing nothing, when they are no longer
   * waiting: a space opened for them, another phone moved them, or they took themselves off.
   * Optional: without it, the screen offers no "Move up".
   */
  moveUp?(eventId: string, userId: string): Promise<MovedUp>;
  /**
   * Whether the signed-in person is an organizer or an admin now, as the database says, whatever
   * the app's copy of their role says. Asked only after a refusal (`roleTakenAway`). Optional:
   * without it, a refusal is said as it always was.
   */
  stillOrganizer?(): Promise<boolean>;
  /**
   * Changes a player's name at the table: a made-up "Player d5fe865d" on someone who never
   * finished their profile, a typo, or one the room can't tell from another's. `name` is checked
   * first with checkPlayerName(). Throws NameTakenError, saving nothing, when another member goes by
   * it; StaleError when no row changed (the account was removed, or the policies refused). Audited
   * by the database. Optional: without it, names on the check-in list are not offered to change.
   */
  renamePlayer?(userId: string, name: string): Promise<void>;
  /**
   * Swaps two players' seats in the latest round before either game has started:
   * each takes the other's board and colour, and the two players of one board swapped is
   * that board's colours flipped. Each is named on the game the screen saw them on. Throws
   * StaleError, writing nothing, when either has moved since, a game has a result, a report or a
   * claim now, or the round is no longer the latest or the night no longer open. Audited by the
   * database. Optional: without it, the screen offers no swap.
   */
  swapPlayers?(first: Seat, second: Seat): Promise<void>;
}

/** A player on one of the latest round's boards, as the screen saw it: who, on which game. */
/**
 * An organizer's tap at a social meetup that keeps finding games, as the database
 * names it: find a game for a player, take them out of the line, end a game, seat a player with
 * whoever waits at a board, mark a free board in use without the app, and free it again.
 */
export type OrganizerTap =
  | { kind: "find_for" | "drop"; playerId: string }
  | { kind: "end"; gameId: string }
  /** `withId` is who the organizer saw waiting at the board: anyone else there by now and the tap is refused. */
  | { kind: "seat"; board: number; playerId: string; withId: string }
  | { kind: "mark" | "free"; board: number };

export interface Seat {
  gameId: string;
  userId: string;
}

/** A player the organizer can swap, with where they sit, for the swap's two lists. */
export interface SwapSeat extends Seat {
  displayName: string;
  board: number;
  colour: "White" | "Black";
  /** On a night in sections, the board's section: a swap stays inside one. Left out otherwise. */
  section?: number;
}

/** Whether two seats can swap: on a night in sections, only inside one section, which the database holds too. */
export const sameSection = (first: SwapSeat, second: SwapSeat) => first.section === second.section;

/**
 * Who can be swapped in a round: the players of every played board nobody has
 * played on yet, from the top board down, White first. Not the bye, nor a board with a result, a
 * report or a claim, which the database refuses too. Empty for a round that is not a Swiss round:
 * a round robin's boards are its schedule.
 */
export function swapSeats(round: Pick<Round, "pairing" | "boards">): SwapSeat[] {
  if (round.pairing !== undefined && round.pairing !== "swiss") return [];
  return round.boards
    .filter((board) => board.black !== null && board.status === "pending" && board.result === null && board.noShowClaim === null && board.reportedBy === null)
    .flatMap((board) => {
      const section = board.section === undefined ? {} : { section: board.section };
      return [
        { gameId: board.gameId, userId: board.white.userId, displayName: board.white.displayName, board: board.board, colour: "White" as const, ...section },
        { gameId: board.gameId, userId: board.black!.userId, displayName: board.black!.displayName, board: board.board, colour: "Black" as const, ...section },
      ];
    });
}

/** "Ana Silva, board 2, White": a seat as the swap's lists name it. */
export const seatLabel = (seat: SwapSeat) => `${seat.displayName}, board ${seat.board}, ${seat.colour}`;

/** Whether swapping these two is flipping one board's colours: they are its two players. */
export const flipsColours = (first: Seat, second: Seat) => first.gameId === second.gameId;

/**
 * What the organizer is asked before a swap: "Swap Ana Silva and Sam Lee? Ana Silva goes to
 * board 4 with Black, and Sam Lee to board 2 with White.", or for one board, "Flip the colours on
 * board 2? Ana Silva takes Black, and Sam Lee White."
 */
export function swapQuestion(first: SwapSeat, second: SwapSeat): string {
  if (flipsColours(first, second)) {
    const white = first.colour === "White" ? first : second;
    const black = white === first ? second : first;
    return `Flip the colours on board ${first.board}? ${white.displayName} takes Black, and ${black.displayName} White.`;
  }
  return (
    `Swap ${first.displayName} and ${second.displayName}? ${first.displayName} goes to board ${second.board} with ${second.colour}, ` +
    `and ${second.displayName} to board ${first.board} with ${first.colour}.`
  );
}

/**
 * The line beside who's coming on the organizer's night page before the night: "3 members
 * haven't said.", "1 member hasn't said.". Nothing when everyone has.
 */
export function unansweredLine(count: number): string | null {
  if (count <= 0) return null;
  return count === 1 ? "1 member hasn't said." : `${count} members haven't said.`;
}

/**
 * A name an organizer gives a player, by the rules a player's own save has (checkProfile in
 * profile.ts, word for word): white space tidied as the database tidies it, at least two characters
 * that show, at most forty. Whether another member has it is the database's to say.
 */
export function checkPlayerName(text: string): { ok: true; name: string } | { ok: false } {
  const name = tidyName(text);
  return visibleLength(name) < NAME_MIN || [...name].length > NAME_MAX ? { ok: false } : { ok: true, name };
}

// The club's time ---------------------------------------------------------------------------------

/** Minutes the club's clock is ahead of UTC at an instant: for Rookwood, -300 in winter and -240 in summer. */
function clubOffsetMinutes(at: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: clubTimeZone(),
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((wall - at) / 60_000);
}

/** The instant a day and time on the club's clock names: "2026-11-19" and "19:00" where the club is. */
export function clubTimeToIso(date: string, time: string): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // The offset depends on the instant, so look it up twice to land right across a clock change.
  let at = wall - clubOffsetMinutes(wall) * 60_000;
  at = wall - clubOffsetMinutes(at) * 60_000;
  return new Date(at).toISOString();
}

/** An instant as a day and a time on the club's clock, for a form. */
export function isoToClubTime(iso: string): { date: string; time: string } {
  const at = Date.parse(iso);
  const wall = new Date(at + clubOffsetMinutes(at) * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}`,
    time: `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`,
  };
}

// A night's form ----------------------------------------------------------------------------------

/** What the night form holds while it is typed into: everything is text. */
export interface NightDraft {
  name: string;
  format: "swiss" | "casual";
  autoRounds: boolean;
  /** Accelerated pairings for a big room: a Swiss night's only, off unless ticked. */
  accelerated: boolean;
  /** One section, or two split at a club rating. Left out, one. */
  sections?: "one" | "two";
  /** The club rating two sections are split at, as typed. Left out, or ignored, for one section. */
  splitRating?: string;
  seasonId: string;
  /** The league, for a night in no season; a night in a season is in the season's. */
  leagueId: string;
  location: string;
  address: string;
  date: string;
  start: string;
  checkinOpens: string;
  checkinCloses: string;
  rounds: string;
  minutes: string;
  increment: string;
  /** Spaces: blank for no limit. */
  spaces: string;
  /** "Hold spaces after the start", in minutes, as typed. Asked, and checked, only with a limit. */
  spacesGrace: string;
  /** A social meetup's "Boards in the room": blank for none. Asked, and checked, only on a social meetup. */
  boards: string;
}

export type NightProblem =
  | "name-length"
  | "date"
  | "start"
  | "checkin-opens"
  | "checkin-closes"
  | "checkin-order"
  | "rounds"
  | "rounds-paired"
  | "minutes"
  | "increment"
  | "spaces"
  | "spaces-grace"
  | "boards"
  | "split-rating"
  | "date-past"
  | "no-such-time"
  | "season-dates";

export type NightChecked =
  | { ok: true; fields: NightFields }
  | { ok: false; problems: Partial<Record<keyof NightDraft, NightProblem>> };

/** "19:00" less an hour. A time an hour after midnight or later; the form needs no earlier nights. */
function hourBefore(time: string): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return `${String(Math.max(hour - 1, 0)).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Whether the season picked is a Ladder season, whose nights are Ladder nights. */
export function isLadderSeason(seasonId: string, seasons: readonly (Pick<Season, "id"> & Pick<Partial<Season>, "format">)[] | undefined): boolean {
  return seasonId !== "" && seasons?.find((season) => season.id === seasonId)?.format === "ladder";
}

/**
 * A new night as the form starts it: today, at 7 PM in the club's time, check-in from an hour
 * before until the start, five rounds of ten minutes, in the season and league given.
 */
export function newNightDraft(now: Date, seasonId: string | null, leagueId: string | null = null): NightDraft {
  const start = "19:00";
  return {
    name: "",
    format: "swiss",
    autoRounds: true,
    accelerated: false,
    seasonId: seasonId ?? "",
    leagueId: leagueId ?? "",
    location: "",
    address: "",
    date: isoToClubTime(now.toISOString()).date,
    start,
    checkinOpens: hourBefore(start),
    checkinCloses: start,
    rounds: "5",
    minutes: "10",
    increment: "0",
    spaces: "",
    spacesGrace: String(DEFAULT_SPACES_GRACE_MINUTES),
    boards: "",
  };
}

/** The calendar day after: "2026-11-15" to "2026-11-16". */
export function nextDay(date: string): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

/** The longest check-in a close earlier on the clock than the opening is taken to make: until the next morning. */
const CHECKIN_MOST_HOURS = 12;

/**
 * Whether check-in closes on the morning after the night's day: a close earlier on the clock
 * than the opening, and no more than twelve hours after it, as for a 10 PM night that takes late
 * arrivals until half past midnight. A close earlier than that is a mistake, and is said to be one.
 */
export function checkinClosesNextDay(opens: string, closes: string): boolean {
  if (!TIME.test(opens) || !TIME.test(closes) || closes > opens) return false;
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  return minutes(closes) + 24 * 60 - minutes(opens) <= CHECKIN_MOST_HOURS * 60;
}

/**
 * Whether a day and a time are on the club's clock at all. The hour the clocks go forward in March
 * is not: 2:30 AM that night was saved as 1:30 AM. A time the clocks go back over in November
 * happens twice, and is taken as the first.
 */
export function onClubClock(date: string, time: string): boolean {
  const back = isoToClubTime(clubTimeToIso(date, time));
  return back.date === date && back.time === time;
}

/** What the form says of a time that is not on the club's clock: "There's no 2:30 AM on March 14: the clocks go forward an hour at 2 AM." */
export function noSuchTimeLine(date: string, time: string): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  const clock = `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" }).format(new Date(`${date}T12:00:00Z`));
  return `There's no ${clock} on ${day}: the clocks go forward an hour at 2 AM. Pick another time.`;
}

/**
 * The season whose days hold a day on the club's clock, the latest to start first where two
 * overlap; null when none does. A new night starts in the one that holds today, and in none when
 * none does, rather than in a season that has ended.
 */
export function seasonOn<S extends Pick<Season, "startsOn" | "endsOn">>(seasons: readonly S[], date: string): S | null {
  const holding = seasons.filter((season) => season.startsOn <= date && date <= season.endsOn);
  return holding.sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0] ?? null;
}

/**
 * What a night is checked against beyond its own fields: today, which a new date can't be
 * before; the date it was saved with, which stays allowed once it has passed; and the seasons, so
 * the night is inside the one it is put in. Each is left out where it is not known.
 */
/**
 * A new night's venue and address, from the night made last: most weeks it is the same room.
 * Empty when there is no night yet.
 */
export function lastPlace(nights: readonly Pick<OrganizerNight, "location" | "address" | "startsAt">[]): Pick<NightDraft, "location" | "address"> {
  const last = [...nights].sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt))[0];
  return { location: last?.location ?? "", address: last?.address ?? "" };
}

export interface NightCalendar {
  /** Today on the club's clock, YYYY-MM-DD. */
  today?: string;
  /** The night's date as it was saved; null or left out for a new night. */
  savedDate?: string | null;
  /** Their format too, so a night in a Ladder season is a Ladder night, and their league. */
  seasons?: readonly (Pick<Season, "id" | "startsOn" | "endsOn"> & Partial<Pick<Season, "format" | "leagueId">>)[];
}

/** A saved night as its form starts it. */
export function draftOfNight(night: OrganizerNight): NightDraft {
  const starts = isoToClubTime(night.startsAt);
  return {
    name: night.name,
    format: night.format === "casual" ? "casual" : "swiss",
    autoRounds: night.autoRounds ?? true,
    accelerated: night.accelerated ?? false,
    // Said only for a night in sections: one section is the form's default.
    ...(night.splitRating === undefined ? {} : { sections: "two" as const, splitRating: String(night.splitRating) }),
    seasonId: night.seasonId ?? "",
    leagueId: night.leagueId ?? "",
    location: night.location ?? "",
    address: night.address ?? "",
    date: starts.date,
    start: starts.time,
    checkinOpens: isoToClubTime(night.checkinOpensAt).time,
    checkinCloses: isoToClubTime(night.checkinClosesAt).time,
    rounds: String(night.rounds ?? DEFAULT_SWISS_ROUNDS),
    minutes: String(night.timeControl.minutes),
    increment: String(night.timeControl.increment),
    spaces: night.spaces == null ? "" : String(night.spaces),
    spacesGrace: String(night.spacesGraceMinutes ?? DEFAULT_SPACES_GRACE_MINUTES),
    boards: night.boards == null ? "" : String(night.boards),
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const whole = (text: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= min && n <= max ? n : null;
};

/** The longest name a night or a season can have, as the database allows. */
export const EVENT_NAME_MAX = 80;

/** The most spaces a night can have, as the database allows. */
export const MAX_SPACES = 500;

/** The most boards a social meetup can have in its room, as the database allows. */
export const MAX_BOARDS = 99;

/**
 * The night form's rules, inside what the database accepts: a name of 1 to `EVENT_NAME_MAX` characters,
 * 1 to `MAX_SWISS_ROUNDS` rounds, 1 to `MAX_TIME_CONTROL_MINUTES` minutes and 0 to
 * `MAX_TIME_CONTROL_INCREMENT` seconds a move, and check-in closing after it opens. The check-in
 * times are on the night's own day, except a close earlier on the clock than the opening, which is
 * the next morning (checkinClosesNextDay). A night under way keeps at least the rounds paired.
 * Spaces are blank for no limit, or a whole number from 1 to `MAX_SPACES`; lowering them
 * below how many are coming is allowed, and bumps nobody. With a limit, the minutes the night holds
 * its spaces after the start are a whole number from 0 to `MAX_SPACES_GRACE_MINUTES`.
 *
 * With the calendar: a new date can't be one that has passed, every time has to be on the
 * club's clock that day, and a night in a season has to be on one of its days. The database holds
 * the first and the last as well.
 */
export function checkNight(draft: NightDraft, roundsPaired = 0, calendar: NightCalendar = {}): NightChecked {
  const problems: Partial<Record<keyof NightDraft, NightProblem>> = {};
  const name = draft.name.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > EVENT_NAME_MAX) problems.name = "name-length";
  if (!DATE.test(draft.date) || Number.isNaN(Date.parse(`${draft.date}T00:00:00Z`))) problems.date = "date";
  if (!TIME.test(draft.start)) problems.start = "start";
  if (!TIME.test(draft.checkinOpens)) problems.checkinOpens = "checkin-opens";
  if (!TIME.test(draft.checkinCloses)) problems.checkinCloses = "checkin-closes";
  const nextMorning = !problems.checkinOpens && !problems.checkinCloses && checkinClosesNextDay(draft.checkinOpens, draft.checkinCloses);
  if (!problems.checkinOpens && !problems.checkinCloses && draft.checkinCloses <= draft.checkinOpens && !nextMorning) {
    problems.checkinCloses = "checkin-order";
  }
  const closesOn = nextMorning ? nextDay(draft.date) : draft.date;
  if (!problems.date) {
    const changed = calendar.savedDate == null || draft.date !== calendar.savedDate;
    if (roundsPaired === 0 && changed && calendar.today !== undefined && draft.date < calendar.today) problems.date = "date-past";
    if (!problems.start && !onClubClock(draft.date, draft.start)) problems.start = "no-such-time";
    if (!problems.checkinOpens && !onClubClock(draft.date, draft.checkinOpens)) problems.checkinOpens = "no-such-time";
    if (!problems.checkinCloses && !onClubClock(closesOn, draft.checkinCloses)) problems.checkinCloses = "no-such-time";
    const season = draft.seasonId && draft.format !== "casual" ? calendar.seasons?.find((candidate) => candidate.id === draft.seasonId) : undefined;
    if (season && (draft.date < season.startsOn || draft.date > season.endsOn)) problems.seasonId = "season-dates";
  }
  // A casual night has no rounds to plan: whatever the field says is not saved.
  const casual = draft.format === "casual";
  // A night in a Ladder season is a Ladder night: its quads decide its rounds.
  const ladder = !casual && isLadderSeason(draft.seasonId, calendar.seasons);
  const rounds = casual ? 1 : whole(draft.rounds, 1, MAX_SWISS_ROUNDS);
  // A casual night sets no time control: players pick their own speed. The
  // columns still need a value, so it keeps whatever it had, or 10 and 0, which nothing shows.
  const minutes = casual ? (whole(draft.minutes, 1, MAX_TIME_CONTROL_MINUTES) ?? 10) : whole(draft.minutes, 1, MAX_TIME_CONTROL_MINUTES);
  const increment = casual ? (whole(draft.increment, 0, MAX_TIME_CONTROL_INCREMENT) ?? 0) : whole(draft.increment, 0, MAX_TIME_CONTROL_INCREMENT);
  if (rounds === null) problems.rounds = "rounds";
  else if (!casual && rounds < roundsPaired) problems.rounds = "rounds-paired";
  if (minutes === null) problems.minutes = "minutes";
  if (increment === null) problems.increment = "increment";
  // Two sections need a split: a whole club rating the database takes. They are a
  // Swiss night's: a casual night is not paired, and a Ladder night's sections are its quads.
  const twoSections = !casual && !ladder && draft.sections === "two";
  const split = twoSections ? whole(draft.splitRating ?? String(DEFAULT_SPLIT_RATING), SPLIT_RATING_MIN, SPLIT_RATING_MAX) : null;
  if (twoSections && split === null) problems.splitRating = "split-rating";
  const spacesText = draft.spaces.trim();
  const spaces = spacesText === "" ? null : whole(spacesText, 1, MAX_SPACES);
  if (spacesText !== "" && spaces === null) problems.spaces = "spaces";
  // The grace is asked only of a night with a limit. With none the field is not on
  // the form, so whatever it holds is no problem: the night keeps what it had, or the default.
  const grace = whole(draft.spacesGrace, 0, MAX_SPACES_GRACE_MINUTES);
  if (spacesText !== "" && grace === null) problems.spacesGrace = "spaces-grace";
  // Only a social meetup has a board count, as the database holds it: on any other
  // the field is not on the form, so whatever it holds is no problem and none is saved.
  const boardsText = casual ? draft.boards.trim() : "";
  const boards = boardsText === "" ? null : whole(boardsText, 1, MAX_BOARDS);
  if (boardsText !== "" && boards === null) problems.boards = "boards";
  if (Object.keys(problems).length > 0 || rounds === null || minutes === null || increment === null) {
    return { ok: false, problems };
  }
  const location = draft.location.trim();
  const address = draft.address.trim().replace(/\s+/g, " ");
  const seasonId = casual ? null : draft.seasonId || null;
  // A night in a season is in the season's league; the database holds that too.
  const seasonLeague = seasonId === null ? undefined : calendar.seasons?.find((candidate) => candidate.id === seasonId)?.leagueId;
  return {
    ok: true,
    fields: {
      name,
      format: ladder ? "ladder" : draft.format,
      // A Ladder night's rounds are all seated at once, so nothing starts by itself.
      autoRounds: !ladder && draft.autoRounds,
      // Accelerated pairings are a Swiss night's: a casual night has no rounds to pair.
      accelerated: !casual && !ladder && draft.accelerated,
      ...(split === null ? {} : { splitRating: split }),
      seasonId,
      leagueId: seasonLeague ?? (seasonId === null ? draft.leagueId || null : null),
      location: location || null,
      address: address || null,
      startsAt: clubTimeToIso(draft.date, draft.start),
      checkinOpensAt: clubTimeToIso(draft.date, draft.checkinOpens),
      checkinClosesAt: clubTimeToIso(closesOn, draft.checkinCloses),
      rounds,
      minutes,
      increment,
      spaces,
      spacesGraceMinutes: grace ?? DEFAULT_SPACES_GRACE_MINUTES,
      boards,
    },
  };
}

/**
 * What the form says under Spaces: an odd number leaves someone with a bye on a full night,
 * so it suggests the even one either side, and never insists. Null for blank, even or not a number.
 */
export function spacesNote(spaces: string): string | null {
  const text = spaces.trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  if (n < 1 || n > MAX_SPACES || n % 2 === 0) return null;
  const either = n === 1 ? "2" : `${n - 1} or ${n + 1}`;
  return `A full meetup of ${n} has one player sitting out each round with a bye. ${either} would not.`;
}

/**
 * What the form says under "Hold spaces after the start": what the minutes do, and
 * what none does.
 */
export const SPACES_GRACE_HINT = "Unclaimed spaces go to the room this many minutes after the start. 0 releases them at the start.";

// The grace's limits are a rule about any night with a limit, so they live with the spaces in spaces.ts.
export { DEFAULT_SPACES_GRACE_MINUTES, MAX_SPACES_GRACE_MINUTES };

// The time-control note is a rule about any night, so it lives with the others in events.ts.
export { timeControlNote } from "../events/events";

/**
 * About how long the games take, as swissNightMinutes() works it out in events.ts.
 * Say nothing while a game setting is empty or outside what the form accepts.
 *
 * Neither a round robin (it is paired within the night's rounds, which it does not
 * change) nor a limit on the night changes the number of rounds, so neither changes this.
 * An open night is in front of the players already, so its line stops at the estimate.
 */
export function nightDurationNote(
  draft: Pick<NightDraft, "rounds" | "minutes" | "increment">,
  { open = false }: { open?: boolean } = {},
): string | null {
  const rounds = whole(draft.rounds, 1, MAX_SWISS_ROUNDS);
  const minutes = whole(draft.minutes, 1, MAX_TIME_CONTROL_MINUTES);
  const increment = whole(draft.increment, 0, MAX_TIME_CONTROL_INCREMENT);
  if (rounds === null || minutes === null || increment === null) return null;

  const total = swissNightMinutes(rounds, { minutes, increment });
  const hours = Math.floor(total / 60);
  const remaining = total % 60;
  const duration = [
    hours > 0 ? `${hours} ${hours === 1 ? "hour" : "hours"}` : "",
    remaining > 0 ? `${remaining} minutes` : "",
  ].filter(Boolean).join(" ");
  return open ? `Swiss, about ${duration}.` : `Swiss, about ${duration}. Players see it once you open it.`;
}

// Accelerated pairings ------------------------------------------------------------

/**
 * What the night form says under "Accelerated pairings for a big room": what it does, in one line,
 * or that it is fixed once round 1 is paired, as the halves are read from round 1.
 */
export function acceleratedHint(roundsPaired: number): string {
  return roundsPaired > 0
    ? "Fixed once round 1 is paired: the top half is round 1's."
    : "Rounds 1 and 2 pair the top half by rating as a point ahead, so the strongest meet sooner. Nobody's score changes.";
}

/**
 * What the organizer's night page says, under the kind of night, about a Swiss night with
 * accelerated pairings: while they last, and once they are over. Null for any other night.
 */
export function acceleratedLine(night: Pick<Night, "format" | "accelerated">, roundsPaired: number): string | null {
  if (night.format !== "swiss" || night.accelerated !== true) return null;
  return roundsPaired < ACCELERATED_ROUNDS
    ? "Accelerated pairings: in rounds 1 and 2 the top half by rating is paired as a point ahead. Scores are as played."
    : "Accelerated pairings were for rounds 1 and 2. From round 3, pairing goes by the scores as played.";
}

// Rating sections -----------------------------------------------------------------

/**
 * What the night form says under "Sections": what two do, or that they are fixed once round 1 is
 * paired, since everyone was placed by it.
 */
export function sectionsHint(draft: Pick<NightDraft, "sections" | "splitRating">, roundsPaired: number): string {
  if (roundsPaired > 0) return "Fixed once round 1 is paired: everyone was placed in a section by it.";
  if (draft.sections !== "two") return "Everyone is paired together. Two sections keep newcomers off the strongest players in round 1.";
  const split = whole(draft.splitRating ?? String(DEFAULT_SPLIT_RATING), SPLIT_RATING_MIN, SPLIT_RATING_MAX);
  return split === null
    ? `A club rating from ${SPLIT_RATING_MIN} to ${SPLIT_RATING_MAX}. Each section is paired and tabled on its own.`
    : `Club rating ${split} and up play in Open, everyone else in Under ${split}, placed when they're first paired. Each section is paired and tabled on its own.`;
}

// A season's form ---------------------------------------------------------------------------------

export interface SeasonDraft {
  name: string;
  leagueId: string;
  startsOn: string;
  endsOn: string;
  /** Left out, Swiss. */
  format?: "swiss" | "ladder";
}

export type SeasonProblem = "name-length" | "name-taken" | "league" | "date" | "date-order" | "night-outside";

/** A night of the season that its new days would leave out, for the form to name. */
export type NightLeftOut = Pick<OrganizerNight, "name" | "startsAt">;

export type SeasonChecked =
  | { ok: true; fields: SeasonFields }
  | { ok: false; problems: Partial<Record<keyof SeasonDraft, SeasonProblem>>; leftOut?: NightLeftOut };

/**
 * What a season is checked against beyond its own fields: the other seasons, whose names it
 * can't take, and the nights, which a season's new days must still hold. The season being changed is
 * `id`; null or left out for a new one, which has no nights yet.
 */
export interface SeasonCalendar {
  id?: string | null;
  seasons?: readonly Pick<Season, "id" | "name" | "leagueId">[];
  nights?: readonly Pick<OrganizerNight, "name" | "startsAt" | "seasonId">[];
  /** The leagues the form offers. With any, a league has to be picked. */
  leagues?: readonly { id: string }[];
}

/**
 * The season form's rules: a league, a name of 1 to `EVENT_NAME_MAX` characters that no other season of
 * that league has, whatever the capitals and spaces (with no league picked, the form
 * offered none, and every season is in the only one), and a last day on or after the first; and a season being changed still holds every night in it. The database holds the name and
 * the nights as well.
 */
export function checkSeason(draft: SeasonDraft, calendar: SeasonCalendar = {}): SeasonChecked {
  const problems: Partial<Record<keyof SeasonDraft, SeasonProblem>> = {};
  const name = draft.name.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > EVENT_NAME_MAX) problems.name = "name-length";
  else if (calendar.seasons?.some((season) => season.id !== calendar.id && (draft.leagueId === "" || season.leagueId === draft.leagueId) && sameName(season.name, name))) {
    problems.name = "name-taken";
  }
  if ((calendar.leagues?.length ?? 0) > 0 && !calendar.leagues?.some((league) => league.id === draft.leagueId)) problems.leagueId = "league";
  if (!DATE.test(draft.startsOn)) problems.startsOn = "date";
  if (!DATE.test(draft.endsOn)) problems.endsOn = "date";
  if (!problems.startsOn && !problems.endsOn && draft.endsOn < draft.startsOn) problems.endsOn = "date-order";
  let leftOut: NightLeftOut | undefined;
  if (!problems.startsOn && !problems.endsOn && calendar.id) {
    const outside = (calendar.nights ?? [])
      .filter((night) => night.seasonId === calendar.id)
      .map((night) => ({ night, day: isoToClubTime(night.startsAt).date }))
      .filter(({ day }) => day < draft.startsOn || day > draft.endsOn)
      .sort((a, b) => Date.parse(a.night.startsAt) - Date.parse(b.night.startsAt))[0];
    if (outside) {
      leftOut = { name: outside.night.name, startsAt: outside.night.startsAt };
      problems[outside.day < draft.startsOn ? "startsOn" : "endsOn"] = "night-outside";
    }
  }
  if (Object.keys(problems).length > 0) return { ok: false, problems, ...(leftOut ? { leftOut } : {}) };
  return {
    ok: true,
    fields: { name, leagueId: draft.leagueId || null, startsOn: draft.startsOn, endsOn: draft.endsOn, ...(draft.format ? { format: draft.format } : {}) },
  };
}

/**
 * The database's own words for a night or a season it would not save (SQLSTATE FSN01),
 * said when another phone got there before the form's own check could; null for anything else.
 */
export function refusedInWords(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "FSN01") return null;
  return "message" in error && typeof error.message === "string" ? error.message : null;
}

/** The nights by the club's day: tonight's, those to come (soonest first), and the past (latest first). */
export function groupNights(nights: readonly OrganizerNight[], now: Date) {
  const today = clubDate(now);
  const dayOf = (night: OrganizerNight) => isoToClubTime(night.startsAt).date;
  const latestFirst = [...nights].sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  return [
    { title: "Today", nights: latestFirst.filter((night) => dayOf(night) === today).reverse() },
    { title: "Coming up", nights: latestFirst.filter((night) => dayOf(night) > today).reverse() },
    { title: "Past", nights: latestFirst.filter((night) => dayOf(night) < today) },
  ].filter((group) => group.nights.length > 0);
}

/** A night's status for the organizer's list. */
export const STATUS_WORDS: Record<Night["status"], string> = {
  draft: "Draft",
  open: "Open",
  closed: "Closed",
  cancelled: "Cancelled",
};

/**
 * How a night's status tag looks on the organizer's list: filled for
 * tonight's open night, the one red thing on the screen; outlined for a night still in the
 * organizer's hands, a draft or an open night on another day; a muted word for one that is over.
 */
export function statusLook(status: Night["status"], tonight: boolean): "filled" | "outlined" | "muted" {
  if (status === "open" && tonight) return "filled";
  return status === "draft" || status === "open" ? "outlined" : "muted";
}

const clubPart = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: clubTimeZone(), ...options }).format(new Date(iso));

/**
 * How many came, as the organizer's list says it on a night's row: "6 coming" for an open
 * night whose check-in hasn't opened, "9 here" once it has, "14 played" once it is closed. Nothing
 * for a draft or a cancelled night, or when the counts weren't read.
 */
export function headcount(night: Pick<OrganizerNight, "status" | "checkinOpensAt" | "counts">, now: Date): string | null {
  const { counts } = night;
  if (!counts) return null;
  if (night.status === "closed") return `${counts.played} played`;
  if (night.status !== "open") return null;
  return now.getTime() >= Date.parse(night.checkinOpensAt) ? `${counts.here} here` : `${counts.coming} coming`;
}

/**
 * The line under a night's name on the organizer's list: shown short, "Sun Nov 22 ·
 * 4:00 PM" or "Today · 4:00 PM · 6 coming", with the year when it is not this one; and said in full
 * for a screen reader, "Sunday, November 22, 4:00 PM". A closed night gives its count in place of
 * the time: "Sat Nov 8 · 14 played".
 */
export function nightLine(night: Pick<OrganizerNight, "status" | "startsAt" | "checkinOpensAt" | "counts">, now: Date): { shown: string; said: string } {
  const { startsAt } = night;
  const today = clubDate(now) === clubDate(new Date(startsAt));
  const sameYear = clubPart(startsAt, { year: "numeric" }) === clubPart(now.toISOString(), { year: "numeric" });
  const year = sameYear ? {} : ({ year: "numeric" } as const);
  const day = today
    ? { shown: "Today", said: "Today" }
    : {
        shown: clubPart(startsAt, { weekday: "short", month: "short", day: "numeric", ...year }).replace(/^(\w+),/, "$1"),
        said: clubPart(startsAt, { weekday: "long", month: "long", day: "numeric", ...year }),
      };
  const time = clubPart(startsAt, { hour: "numeric", minute: "2-digit" });
  const count = headcount(night, now);
  const rest = night.status === "closed" && count ? [count] : [time, ...(count ? [count] : [])];
  // On a narrow phone the line breaks between its parts, never inside one: "28 played" stays whole.
  const whole = (part: string) => part.replace(/\s/g, "\u00a0");
  return { shown: [day.shown, ...rest].map(whole).join(" · "), said: [day.said, ...rest].join(", ") };
}

/** The seasons' fold at the foot of the organizer's list: "Seasons · 1 running". */
export function seasonsLine(seasons: readonly { startsOn: string; endsOn: string }[], now: Date): string {
  if (seasons.length === 0) return "Seasons · none yet";
  const today = clubDate(now);
  const running = seasons.filter((season) => season.startsOn <= today && today <= season.endsOn).length;
  return `Seasons · ${running === 0 ? "none" : running} running`;
}
