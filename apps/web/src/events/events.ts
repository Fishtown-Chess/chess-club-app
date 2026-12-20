// Club nights as the app sees them: the next night, who is coming, who is in
// the room, and once the night is under way, its rounds and boards, each player's own result and
// the table. The types and the rules for showing them live here, with no React and no Supabase, so
// they can be tested on their own. Supabase implements EventStore in supabase-events.ts; the demo
// has its own in src/demo.
import {
  byeRoundsOpen,
  clockTime as clockTimeIn,
  DEFAULT_INITIAL_RATING,
  RATED_MINUTES_MAX,
  RATED_MINUTES_MIN,
  swissStandings,
  timeControlFit,
  timeOddsFor,
  nightSections,
  sectionFor,
  type ByeRefusal,
  type NightSection,
  type RoundPairing,
  type SwissRoundOutcome,
} from "@fscc/rules";
import { clubTimeZone } from "../club/club";
import type { EndOfNightFacts, EndOfNightNight } from "../end-of-night/end-of-night";
import type { LadderTable } from "../ladder/ladder";
import type { OrganizerChange } from "./organizer-change";
import type { Season, SeasonTable } from "./season";
import type { Spaces } from "./spaces";

// The line that describes a night is shared with the edge functions' emails and calendar feed, so
// it lives in packages/rules, as does the telling of a time on a club's clock.
export { describeNight, swissNightMinutes, timeControlText } from "@fscc/rules";

/** "7:00 PM", on the club's clock whatever the phone's is. */
export function clockTime(iso: string): string {
  return clockTimeIn(iso, clubTimeZone());
}

export interface Night {
  id: string;
  name: string;
  /** A player never sees a draft. */
  status: "draft" | "open" | "closed" | "cancelled";
  format: "swiss" | "ladder" | "casual";
  /** ISO timestamps. */
  startsAt: string;
  checkinOpensAt: string;
  checkinClosesAt: string;
  /** The venue's name ("The Back Room"). */
  location: string | null;
  /** The venue's street address, for a map. Null, or left out where it was not read, for none. */
  address?: string | null;
  /** How many rounds a Swiss night has. Null for a format that does not say. */
  rounds: number | null;
  /** Minutes each, and seconds added per move. */
  timeControl: { minutes: number; increment: number };
  /**
   * The night's confirm window, in seconds: how long a reported result nobody disputes waits
   * before it stands by itself. Three minutes on a Swiss night. Left out
   * where it was not read.
   */
  confirmWindowSeconds?: number;
  /** How many can come: its Spaces. Null, or left out where it was not read, for no limit. */
  spaces?: number | null;
  /**
   * On a night with a limit, how many minutes after its start it holds a space for someone who is
   * not checked in: 5 unless the organizer said otherwise, 0 for none. Left out
   * where it was not read.
   */
  spacesGraceMinutes?: number;
  /**
   * A Swiss night pairs each round after the first by itself, as soon as the last result of the
   * round before counts. Left out where it was not read.
   */
  autoRounds?: boolean;
  /** A Swiss night with accelerated pairings in rounds 1 and 2. Left out, off. */
  accelerated?: boolean;
  /**
   * A Swiss night in two rating sections: the club rating it is split at. Players
   * at or above it play in "Open", the rest in "Under" it. Left out for a night of one section.
   */
  splitRating?: number;
  /** An organizer said "Hold": the next round is not paired by itself, and waits for them. */
  nextRoundHeld?: boolean;
  /**
   * A night in sections once round 1 is paired: the sections whose next round an organizer is
   * holding. Left out when none is, and where it was not read.
   */
  heldSections?: number[];
  /**
   * How often the night has changed in a way its calendar entry shows (`events.calendar_sequence`):
   * the entry's SEQUENCE, so "Add to calendar" after a move outranks the feed's
   * older copy. Left out where it was not read, which writes 0.
   */
  sequence?: number;
  /** The league the night is in: its season's, or for a night in no season the one it was made in. Null for none; left out where it was not read. */
  leagueId?: string | null;
  /**
   * A social meetup's "Boards in the room": how many numbered boards are set up.
   * With a number the app keeps finding games after the first pairing. Null, or left out where it
   * was not read, for a meetup that pairs once and steps back.
   */
  boards?: number | null;
}

export interface Attendee {
  userId: string;
  displayName: string;
  /**
   * Their club rating, to show beside their name: null when the database has none for them
   * yet, or when they hid it. See `besideName`.
   */
  rating: number | null;
  /**
   * A rating the player hid, for the organizer's check-in list alone. Only
   * the player and staff can read it at all; it is left out for anyone else, and for a rating that
   * is not hidden.
   */
  hiddenRating?: number | null;
  /** Said they are coming, and have a space. Someone on the waitlist is not here: see `Tonight.spaces`. */
  signedUp: boolean;
  /** They waited for their space: the waitlist moved, an organizer moved them up, or they checked in. */
  movedIn?: boolean;
  /** In the room. */
  checkedIn: boolean;
  /**
   * Whether they gave a rating of their own when they joined. False: their club rating started
   * at the club's default, so an organizer may want to ask before round 1. Left out where unknown.
   */
  ratingGiven?: boolean;
  /**
   * For someone who played tonight and is no longer checked in: the last round they were in. They
   * have left, are not paired again, and their games stand. Null otherwise.
   */
  leftAfterRound?: number | null;
}

/** A player on a board, with their club rating: null when there is none yet or they hid it. */
export interface BoardPlayer {
  userId: string;
  displayName: string;
  rating: number | null;
  /**
   * Their club rating has settled (`ratingSettled()`), for the time-odds suggestion. Left
   * out while it is still settling, and where it was not read.
   */
  settled?: true;
}

/**
 * How many rated games a club rating has behind it before the boards call it settled, for the
 * time-odds suggestion. The rules call a rating provisional while its
 * deviation is above 110 (`isProvisional()`), but a member may read only their own deviation,
 * and both players' cards and the organizer's list must agree. So the boards go
 * by the number of rated games, which every member may read: fifteen is three five-round nights,
 * by when a newcomer playing settled regulars has a deviation under 110 (eleven games from a blank
 * start, nine from a rating of their own; up to 25 in a room where everyone is new).
 */
export const SETTLED_AFTER_GAMES = 15;

/** Whether a rating with this many rated games behind it counts as settled on the boards. */
export function ratingSettled(gamesPlayed: number): boolean {
  return gamesPlayed >= SETTLED_AFTER_GAMES;
}

/** The two clocks the app suggests on a board: the lower-rated player keeps the full time. */
export interface TimeOddsOnBoard {
  lower: "white" | "black";
  /** Minutes each side would start with; the increment is the night's, unchanged. */
  white: number;
  black: number;
}

/**
 * Whether a board gets the time-odds suggestion, by the rules' timeOddsFor()
 * on the ratings as the board shows them: none for a bye, none on a casual night, none while either
 * rating is hidden (it is null here) or still settling. Null for no suggestion. It
 * is a suggestion only: the game is paired and rated as any other.
 */
export function timeOddsOn(night: Pick<Night, "format" | "timeControl">, board: Pick<Board, "white" | "black">): TimeOddsOnBoard | null {
  if (night.format === "casual" || board.black === null) return null;
  const side = (player: BoardPlayer) => ({ rating: player.rating, provisional: player.settled !== true });
  const odds = timeOddsFor(side(board.white), side(board.black), night.timeControl);
  return odds.suggest ? { lower: odds.lower, white: odds.white.minutes, black: odds.black.minutes } : null;
}

/**
 * A club rating as the stores hand it to the screens. Every store that reads
 * ratings passes them through here, so no screen has to remember the switch: a hidden rating is
 * never `rating`, which is what goes beside a name on the boards, the lists and the tables, for
 * everyone, the player and organizers included. The database already keeps it from other players;
 * for the player and staff, who can read it, it is `hiddenRating`, which only the organizer's
 * check-in screen shows.
 */
export function besideName(rating: number | null, hidden: boolean): { rating: number | null; hiddenRating?: number | null } {
  return hidden ? { rating: null, hiddenRating: rating } : { rating };
}

/** A result as the database writes it: `+/-` is a win for White by forfeit, `-/+` for Black. */
export type BoardResult = "1-0" | "0-1" | "1/2-1/2" | "+/-" | "-/+" | "-/-";

/** A result a player can report: a game that was played. A forfeit comes from a no-show claim. */
export type PlayedResult = "1-0" | "0-1" | "1/2-1/2";

/** A no-show claim nobody has settled yet: who made it, and who they say is not here. */
export interface NoShowClaim {
  /** What an organizer settles it by. */
  id: string;
  claimedBy: string;
  absentUserId: string;
}

export interface Board {
  board: number;
  /** The game's id, which a report names. */
  gameId: string;
  /** On a Ladder night, the quad the game is in, 1 the top. Left out on any other night. */
  quad?: number;
  white: BoardPlayer;
  /** Null for the bye. */
  black: BoardPlayer | null;
  result: BoardResult | null;
  /** Nobody reported it, reported, disputed, settled. */
  status: "pending" | "submitted" | "flagged" | "final";
  /** On a night in sections, the board's section: 1 the top. Left out otherwise. */
  section?: number;
  /**
   * When the board's round was paired, by the database's clock (on a night in sections, its
   * section's round): a player can say their opponent isn't here from NO_SHOW_CLAIM_WAIT_MINUTES
   * after. At a social meetup that keeps finding games it is when this game was
   * made. Left out where it was not read.
   */
  pairedAt?: string;
  /**
   * At a social meetup that keeps finding games: who was already waiting at this
   * board when the game was made, so their opponent was sent to them. Null when both were sent to
   * it: the first pairing, or two people who were next in line. Left out on any other night.
   */
  heldBy?: string | null;
  /**
   * When the report that stands was made (ISO timestamp): a reported result stands by itself the
   * night's window after it, and the player's card counts down to that.
   * Left out where it was not read, or nobody has reported.
   */
  reportedAt?: string;
  /**
   * Who made the report that stands, where the viewer may see it: a player sees it for their own
   * games, an organizer for every game. Null when nobody has reported, or the viewer can't see it.
   * Filled in for the latest round, the only one anyone still reports in: pairing a round settles
   * the one before.
   */
  reportedBy: string | null;
  /** A no-show claim waiting for an organizer, seen and filled in the same way as `reportedBy`. */
  noShowClaim: NoShowClaim | null;
  /**
   * On a disputed game, what the disputing player says it was ("Black won (0-1)."), seen the same
   * way: the game's two players and staff. Read for every round while the night is open.
   */
  disputedAs: string | null;
  /**
   * Who says the result is wrong, while no organizer has settled it: either player,
   * the one who reported it included, about any round, while the night is open. The result still
   * counts. Seen by the game's two players and staff; null when nobody says so, or the viewer can't
   * see it. Left out where it was not read.
   */
  disputedBy?: string | null;
  /**
   * How each player's club rating moved on this game, once it is counted: final, played to a
   * result and rated. Null otherwise. Filled in for the latest round, like `reportedBy`. One side
   * is null where the viewer cannot read it: a player who hid their rating has their change read
   * only by themselves and staff. Only the player's own side is ever shown (`yourRound`).
   */
  ratingChange: { white: number | null; black: number | null } | null;
  /**
   * What an organizer did to a result this game's players had, while it still stands:
   * changed it, or sent it back to no result (organizer-change.ts). Read for the viewer's own games,
   * in every round, from the audit rows the database lets them read; null when there is nothing to
   * say. Left out for everyone else's games, and where it was not read.
   */
  organizerChange?: OrganizerChange | null;
}

/** One paired round of the night. */
export interface Round {
  number: number;
  /**
   * How the round was paired, as the database keeps it: as a Swiss, from a round robin's schedule,
   * or a casual night's one round. Only a Swiss round's boards can be swapped by an
   * organizer. Left out where it was not read.
   */
  pairing?: RoundPairing;
  /** From the top board down. */
  boards: Board[];
}

/**
 * How long after a round is paired a player can say their opponent isn't here:
 * the break the players take once they have seen their pairing. The database has the same number
 * (no_show_claim_wait()) and is the one that decides.
 */
export const NO_SHOW_CLAIM_WAIT_MINUTES = 5;

/** When a player of the board can first say their opponent isn't here, or null where nobody knows when it was paired. */
export function noShowClaimOpensAt(board: Pick<Board, "pairedAt">): Date | null {
  const paired = board.pairedAt ? Date.parse(board.pairedAt) : Number.NaN;
  return Number.isNaN(paired) ? null : new Date(paired + NO_SHOW_CLAIM_WAIT_MINUTES * 60_000);
}

/**
 * How long a player has to get to their board, said on their card from the moment a round is paired
 * until a no-show can be claimed: "4 minutes to get to your board.", counted
 * in whole minutes, rounded up, so it reads 5 at the start and 1 through the last minute. The break
 * between rounds is these minutes, and this is where a player sees them. Null once
 * they are over, and where nobody knows when the round was paired. Never more than the wait itself:
 * a phone whose clock runs behind would otherwise say 7.
 */
export function timeToBoardLine(opensAt: Date | null, now: Date): string | null {
  if (opensAt === null) return null;
  const left = opensAt.getTime() - now.getTime();
  if (left <= 0) return null;
  const minutes = Math.min(Math.ceil(left / 60_000), NO_SHOW_CLAIM_WAIT_MINUTES);
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"} to get to your board.`;
}

/** Said in place of "My opponent isn't here" until the claim opens: "You can say Priya isn't here from 7:42 pm." */
export function noShowClaimWaitLine(opponent: string, opensAt: Date): string {
  return `You can say ${opponent} isn't here from ${clockTime(opensAt.toISOString())}.`;
}

/**
 * One quad of a seated Ladder night: an `event_sections` row and its members. Its
 * games are the boards of the night's rounds that carry its number as `quad`.
 */
export interface NightQuad {
  /** 1 is the top quad. */
  number: number;
  /** What the room calls it: "Quad 1". */
  label: string;
  /** Its players' ids in seat order, which is ladder order coming into the night. */
  players: string[];
  /** Who won the armageddon game for first place, once close-night has kept it. */
  pick: string | null;
}

/** One player's line in a closed night's final table, as close-night wrote it. */
export interface FinalResult {
  userId: string;
  /** 1 for first, in the player's section on a night in sections. Players level on every tiebreak share a place. */
  place: number;
  /**
   * The player's section on a night in sections, or the quad they played in on a
   * Ladder night, 1 the top: `place` is then their place in it. Left out otherwise.
   */
  section?: number;
  /** 1 for a win, a forfeit win or a first bye, a half for a draw; a second bye scores nothing. */
  gamePoints: number;
  seasonPoints: number;
}

/**
 * A requested bye: a player asking to sit a round out, for no points. The
 * database keeps one once its round is paired too, where the bye itself is a board with no Black.
 */
export interface ByeRequest {
  userId: string;
  round: number;
}

/**
 * One section of a night in sections: its number and label, and since each section
 * moves on its own, whether an organizer is holding its next round.
 */
export interface TonightSection extends NightSection {
  /** An organizer is holding the section's next round. Left out where it was not read. */
  nextRoundHeld?: boolean;
}

/** A night as the app shows it: tonight's on the home screen, or a past one on its own page. */
export interface Tonight {
  night: Night;
  /** Everyone who has signed up or checked in, by name. */
  attendees: Attendee[];
  /** Every round paired so far, in order. Empty before round 1. */
  rounds: Round[];
  /** The final table once the night is closed, as the database has it. Null while it is open. */
  final: FinalResult[] | null;
  /** Every requested bye of the night, by round. Left out where it was not read. */
  byeRequests?: ByeRequest[];
  /**
   * A Ladder night's quads once it is seated, top first. Empty before seating; left
   * out on any other night, and where it was not read.
   */
  quads?: NightQuad[];
  /**
   * A night in sections: its sections, top first, once round 1 has written them,
   * each with its own next round once each pairs its own. Left out for a
   * night of one section, and before round 1.
   */
  sections?: TonightSection[];
  /** The night's limit, how many hold a space and who is waiting. Null, or left out, for no limit. */
  spaces?: Spaces | null;
  /**
   * The signed-in player said they can't make it to this night, and has not
   * said they're coming since: the database keeps it, so they are not asked again. Only the player
   * and staff can read it. Left out, or false, where it was not read or they said nothing.
   */
  notComing?: boolean;
  /**
   * How many are coming, here and waiting, as the database counts them. An
   * account that has never checked in reads nobody else's sign-up, so `attendees` holds only
   * itself: the screen shows it these numbers in place of the names. Read for an open night; left
   * out where it was not read.
   */
  counts?: NightCounts;
  /**
   * At a social meetup that keeps finding games, while it is open: who is looking
   * for a game now. Left out on any other night.
   */
  looking?: Looking[];
  /**
   * With `looking`: the boards marked in use without the app, lowest first, for the organizer's map
   *. Only those who see members read them: for anyone else it is empty.
   */
  inUse?: number[];
}

/** A social meetup that keeps finding games: one with a number under "Boards in the room". */
export const findsGames = (night: Pick<Night, "format" | "boards">): boolean => night.format === "casual" && typeof night.boards === "number";

/**
 * Someone looking for a game at a social meetup that keeps finding them. A store
 * gives them in the line's order, the longest wait first: the start puts several people in line in
 * the same instant, and the database, not the clock, says who is ahead of whom.
 */
export interface Looking {
  userId: string;
  /** The board they wait at; null when no board is free and they are next in line for one. */
  board: number | null;
  /** When they began to wait (ISO timestamp). */
  since: string;
}

/** A player's own tap at a social meetup that keeps finding games. */
export type RoomTap =
  /** "Find me a game". `endingGameId` is the game they are in, which ends; null when they are in none. */
  | { kind: "find"; endingGameId: string | null }
  /** "Stop looking". */
  | { kind: "stop" }
  /** What they find at the board the app pointed them at: nobody, or a game already on it. */
  | { kind: "say"; seen: "nobody" | "in_use" };

/**
 * A tap the room refused because it is not where the screen saw it: the
 * meetup closed or stopped finding games (FSK03), the player is no longer checked in (FSK04), it is
 * too late or the room has moved on (FSK05), there is nothing to say that about (FSK06). Or one of
 * the two limits on one player: "Find me a game" would end a game made less than a minute ago
 * (FSK08), or they have said a game is already on at three boards (FSK09) or nobody is here
 * of three pairings (FSK10). Not a lost
 * connection: the screen loads the meetup again and shows where things stand.
 */
export class RoomTapRefusedError extends Error {
  constructor(
    /** The database's own code. */
    readonly code: string,
    message = "The room changed before this got there.",
  ) {
    super(message);
    this.name = "RoomTapRefusedError";
  }
}

/** A night's numbers, with no names: how many have a space, how many are checked in, how many wait. */
export interface NightCounts {
  coming: number;
  here: number;
  waiting: number;
}

/**
 * A write about a game the database refused because the game is no longer where the screen saw it:
 * the opponent reported first, the result became final, the night closed. Not a failure to show:
 * the screen loads the game again and shows where it is now.
 */
export class GameChangedError extends Error {
  constructor(message = "The game changed before this got there.") {
    super(message);
    this.name = "GameChangedError";
  }
}

/**
 * A no-show claim made before it opens, five minutes after the round was paired: the
 * phone's clock and the database's disagreed. `opensAt` is when it does, as the database says.
 */
export class ClaimTooSoonError extends Error {
  readonly opensAt: Date | null;
  constructor(opensAt: string | null | undefined, message = "A no-show claim opens five minutes after the round is paired.") {
    super(message);
    this.name = "ClaimTooSoonError";
    const at = opensAt ? Date.parse(opensAt) : Number.NaN;
    this.opensAt = Number.isNaN(at) ? null : new Date(at);
  }
}

/**
 * A requested bye the database would not take, or would not let go of, and why:
 * the round was paired first, it is the last round, the player has had theirs, or is not checked in.
 * Not a lost connection: the screen says which, and shows the night as it is now.
 */
export class ByeRefusedError extends Error {
  constructor(
    readonly reason: ByeRefusal,
    /** The round the bye was for. */
    readonly round: number,
    message = "The bye was refused.",
  ) {
    super(message);
    this.name = "ByeRefusedError";
  }
}

/**
 * A check-in the database kept when it was asked to take it back. Its policies let a player take
 * back their own while the night is open, and an organizer anyone's; a delete they don't allow is
 * no error to the database, it just removes nothing, so the store asks for what it removed and
 * says so. On the organizer's page it is mostly a role an admin took away: it carries the
 * code the database gives a write its policies refuse, 42501, so the screen asks about the role.
 */
export class CheckInKeptError extends Error {
  readonly code = "42501";
  constructor(message = "The check-in is still there: the database did not take it back.") {
    super(message);
    this.name = "CheckInKeptError";
  }
}

/** Where nights are kept. Every write is for the signed-in player themselves. */
/** What a screen is told about a night it watches. */
export interface NightWatch {
  /** Something on the night changed: look again. */
  changed(): void;
  /** Whether the channel is joined now. False until it is, and again whenever it drops. */
  joined(on: boolean): void;
}

/**
 * A night as the public homepage lists it: what a poster would say, how many
 * are coming and the spaces left. Never who: the database's upcoming_nights() answers no more.
 */
export interface UpcomingNight {
  id: string;
  name: string;
  /** ISO timestamp. */
  startsAt: string;
  location: string | null;
  format: Night["format"];
  /** How many rounds a Swiss night has. Null for a casual night, which has none. */
  rounds: number | null;
  timeControl: Night["timeControl"];
  /** Said they're coming and have a space, or checked in, each once: the organizer's own count. Not the waitlist. */
  coming: number;
  /** How many can come. Null for no limit. */
  spaces: number | null;
  /** Spaces not yet taken; 0 when the night is full. Null for no limit. */
  spacesLeft: number | null;
}

export interface EventStore {
  /**
   * The next open nights, soonest first, at most three, for the homepage a visitor sees before
   * signing in. The one read that needs no session. Left out by a store
   * that has no homepage to feed; the page then says no night is up.
   */
  loadUpcoming?(): Promise<UpcomingNight[]>;
  /** The night to show on the home screen, or null when none is planned. */
  loadTonight(now: Date): Promise<Tonight | null>;
  /** Every closed night, newest first. */
  loadPastNights(): Promise<Night[]>;
  /** One night, with its rounds and, once it is closed, its final table. Null when there is none to show. */
  loadNight(eventId: string): Promise<Tonight | null>;
  /** Every season, the latest first. */
  loadSeasons(): Promise<Season[]>;
  /** A season's table and each player's nights in it, as close-night wrote them. Null when there is no such season. */
  loadSeason(seasonId: string): Promise<SeasonTable | null>;
  /**
   * Optional: a Ladder season's ladder, everyone's place with who moved at its
   * latest closed night. Null when there is no such season. A store without it shows no ladder.
   */
  loadLadder?(seasonId: string): Promise<LadderTable | null>;
  signUp(eventId: string, userId: string): Promise<void>;
  /**
   * Optional: "Sign me up for the season". The database signs the player up
   * for each open night of the season still to come, and each one opened later; a full night puts
   * them on its waitlist. Signed up already is no failure. Throws SuspendedError for a player under
   * a ban and SeasonOverError once the season is over. A store without it offers no season sign-up.
   */
  signUpForSeason?(seasonId: string, userId: string): Promise<void>;
  /**
   * Optional, with signUpForSeason: "Take me off the season". Takes the player off every night of it
   * still to come, a space or the waitlist; the nights played stay. Off already is no failure.
   */
  leaveSeason?(seasonId: string, userId: string): Promise<void>;
  /**
   * The player's own "Can't make it": takes their sign-up away, a space or a
   * waitlist place, and keeps that they said no, so the night does not ask them again.
   */
  withdraw(eventId: string, userId: string): Promise<void>;
  checkIn(eventId: string, userId: string): Promise<void>;
  /** Takes a check-in back; one already gone is no failure. Throws CheckInKeptError when the database keeps it. */
  undoCheckIn(eventId: string, userId: string): Promise<void>;
  /**
   * Reports how the player's own game ended. The first report stands: when the opponent's got
   * there first this throws GameChangedError, as every write below does when the game has moved on.
   */
  reportResult(gameId: string, userId: string, result: PlayedResult): Promise<void>;
  /**
   * Says the opponent's report is wrong, and what the result was. An organizer settles it. `names`
   * are the game's two players, for the words the organizer reads.
   */
  disputeResult(gameId: string, userId: string, says: PlayedResult, names?: GameNames): Promise<void>;
  /** Says the opponent is not here. An organizer checks, and if so the game is a forfeit. */
  claimNoShow(gameId: string, userId: string, absentUserId: string): Promise<void>;
  /**
   * Optional: asks for a requested bye, for the signed-in player, or for anyone
   * checked in when they are staff. Asking again for the same round changes nothing. Throws
   * ByeRefusedError when the database says no. A store without it offers no requested byes.
   */
  requestBye?(eventId: string, userId: string, round: number): Promise<void>;
  /** Optional: takes a requested bye back, until its round is paired. Throws ByeRefusedError after. */
  withdrawBye?(eventId: string, userId: string, round: number): Promise<void>;
  /**
   * Optional: the signed-in player's tap at a social meetup that keeps finding games.
   * Answers the tap's id, which takeBackTap() takes, or null when the tap changed nothing:
   * sent twice, or about a game that had ended by then. Throws RoomTapRefusedError when the
   * database says no. A store without it shows the meetup as one that pairs once.
   */
  roomTap?(eventId: string, tap: RoomTap): Promise<string | null>;
  /**
   * Optional, with roomTap: "Undo". The database takes a tap back for 30 seconds, while nobody it
   * moved has tapped or left since; after that it throws RoomTapRefusedError. A tap taken back
   * already is no failure.
   */
  takeBackTap?(tapId: string): Promise<void>;
  /**
   * Optional: calls back when something changed and the screen should load again. The demo uses it
   * for its controls. Without it the screen loads again on a timer and when the player comes back.
   */
  onChange?(listener: () => void): () => void;
  /**
   * Optional: watches the night's private channel, where the database says when something on the
   * night changed. Returns the way to stop. Without it, polling alone.
   */
  watchNight?(eventId: string, watch: NightWatch): () => void;
  /**
   * Optional: what the end-of-night card needs beyond tonight: the signed-in player's
   * setting, their nights and games before this one, and the next open night with its list.
   * Without it there is no card.
   */
  loadEndOfNight?(night: EndOfNightNight, userId: string): Promise<EndOfNightFacts>;
}

/**
 * How long a closed night stays on the home screen with its final table, from its start: the
 * evening, and the walk home. It was twelve hours once: a meetup that started
 * at noon held the screen until midnight. Six lets a 7 PM night stay until 1 AM, and a noon meetup
 * give way at 6 PM. The time a night was closed is not kept, so the count is from its start.
 */
export const CLOSED_NIGHT_STAYS_HOURS = 6;

/** How soon a night with check-in open must start to take home from a night just closed. */
const GIVES_WAY_WITHIN_MS = 60 * 60_000;

/**
 * Which night the home screen shows: the open night that starts soonest. A cancelled night is shown
 * too, until its start time has passed, so a player who planned to come finds out. An open night
 * stays up after its start time, because the night is being played, until an organizer closes it.
 * Then the closed night stays up for CLOSED_NIGHT_STAYS_HOURS from its start, with its final table,
 * ahead of the next night, unless another night is being played or is about to be: a second night
 * opened the same evening, check-in open and starting within the hour, is where its players have
 * something to do. The closed one is under "Past nights".
 */
export function pickTonight(nights: readonly Night[], now: Date): Night | null {
  const at = now.getTime();
  const started = (night: Night) => Date.parse(night.startsAt) <= at;
  const checkingIn = (night: Night) => Date.parse(night.checkinOpensAt) <= at && at <= Date.parse(night.checkinClosesAt);
  // 0: being played. 1: just closed, the most recent first. 2: still to come, the soonest first.
  const rank = (night: Night): number | null => {
    if (night.status === "open") return started(night) ? 0 : 2;
    if (night.status === "cancelled") return started(night) ? null : 2;
    if (night.status === "closed") {
      return started(night) && at - Date.parse(night.startsAt) < CLOSED_NIGHT_STAYS_HOURS * 3_600_000 ? 1 : null;
    }
    return null;
  };
  const showable = nights.flatMap((night) => {
    const r = rank(night);
    return r === null ? [] : [{ night, rank: r }];
  });
  showable.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    const order = Date.parse(a.night.startsAt) - Date.parse(b.night.startsAt);
    // Two nights starting the same minute come out the same way every time, by id.
    if (order === 0) return a.night.id.localeCompare(b.night.id);
    return a.rank === 1 ? -order : order;
  });
  // A just-closed night gives way to one still to come that can be checked in to now and starts
  // within the hour: its players are arriving. Further off, the final table stays.
  if (showable[0]?.rank === 1) {
    const arriving = (night: Night) => checkingIn(night) && Date.parse(night.startsAt) - at <= GIVES_WAY_WITHIN_MS;
    const next = showable.find((shown) => shown.rank === 2 && shown.night.status === "open" && arriving(shown.night));
    if (next) return next.night;
  }
  return showable[0]?.night ?? null;
}

export type NightPhase = "cancelled" | "before-checkin" | "checkin-open" | "checkin-closed";

/** Where a night is in its evening, as far as checking in goes. */
export function phaseOf(night: Night, now: Date): NightPhase {
  if (night.status === "cancelled") return "cancelled";
  if (now.getTime() < Date.parse(night.checkinOpensAt)) return "before-checkin";
  return now.getTime() <= Date.parse(night.checkinClosesAt) ? "checkin-open" : "checkin-closed";
}

const part = (date: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: clubTimeZone(), ...options }).format(date);

/** The calendar day in the club's time, as YYYY-MM-DD, so it compares with a season's days. */
export function clubDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: clubTimeZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const number = (type: "year" | "month" | "day") => parts.find((p) => p.type === type)?.value ?? "";
  return `${number("year")}-${number("month")}-${number("day")}`;
}

/** The calendar day in the club's time, as days since 1970, so two instants can be compared by day. */
function clubDay(date: Date): number {
  return Date.parse(`${clubDate(date)}T00:00:00Z`) / 86_400_000;
}

/**
 * "Today", "Tomorrow" or "Thursday, November 19": the day a night is on (a meetup may be in the
 * afternoon, so never "Tonight"), with the year when it is
 * not this one, so a night saved a year out is not read as next week's.
 */
export function whenDay(startsAt: string, now: Date): string {
  const days = clubDay(new Date(startsAt)) - clubDay(now);
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : dayLabel(startsAt, now);
}

/** "Thursday, November 5", in the club's time, with the year when it is not this year. */
export function dayLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  const sameYear = part(date, { year: "numeric" }) === part(now, { year: "numeric" });
  return part(date, { weekday: "long", month: "long", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

/**
 * "Nov 5": the day dayLabel names, short enough for a table's column, with the year
 * when it is not this year.
 */
export function shortDayLabel(iso: string, now: Date): string {
  const date = new Date(iso);
  const sameYear = part(date, { year: "numeric" }) === part(now, { year: "numeric" });
  return part(date, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

/**
 * The note for a time control outside 10 to 30 minutes, where the club rating is meant to be
 * earned. The increment counts as minutes, as the rules do: 5+5 is like 10+0. The night is still
 * rated. Null inside the range.
 */
export function timeControlNote(minutes: number, increment: number): string | null {
  if (timeControlFit({ minutes, increment }) === "recommended") return null;
  return `Ratings are meant for games of ${RATED_MINUTES_MIN} to ${RATED_MINUTES_MAX} minutes each. A rating earned at another speed is less accurate. The meetup is still rated.`;
}

/**
 * Every board of the round has a result: the room is waiting for the next one. A result counts the
 * moment it is reported, disputed or not; `submitted` is a report from before that,
 * still waiting, which counts as reported results always did.
 */
export function roundIsOver(round: Round): boolean {
  return round.boards.every((board) => board.status === "submitted" || board.status === "final");
}

/** "5", "2 and 5", "2, 5 and 9". */
function numberList(numbers: readonly number[]): string {
  const names = numbers.map(String);
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * What a round is waiting on, for a player who has nothing left to play in it:
 * "Round 2 is waiting on 3 boards: 2, 5 and 9.", or "Round 2 is waiting on board 5." The
 * boards are the ones nobody has a result for; a bye is no board. Where the viewer can see that one
 * of them is held by a no-show claim (their own board, or any board for an organizer), a second
 * sentence says so, as that one waits for an organizer and not for the players. On a night in
 * sections each section moves on its own and numbers its boards from 1, so the line
 * is about `section` alone, and there is none for someone in no section. Null when no board is out.
 */
export function roundWaitsOnLine(round: Round, section?: number): string | null {
  const inSections = round.boards.some((board) => board.section !== undefined);
  if (inSections && section === undefined) return null;
  const out = round.boards
    .filter((board) => (!inSections || board.section === section) && board.black !== null && board.status === "pending")
    .sort((a, b) => a.board - b.board);
  if (out.length === 0) return null;
  const waiting =
    out.length === 1
      ? `Round ${round.number} is waiting on board ${out[0]!.board}.`
      : `Round ${round.number} is waiting on ${out.length} boards: ${numberList(out.map((board) => board.board))}.`;
  const claimed = out.filter((board) => board.noShowClaim !== null).map((board) => board.board);
  if (claimed.length === 0) return waiting;
  return `${waiting} ${claimed.length === 1 ? `Board ${claimed[0]} has a no-show claim` : `Boards ${numberList(claimed)} have no-show claims`} for an organizer to settle.`;
}

/**
 * Whether the player still has their game of the round to play or report: a board of their own with
 * no result, and no no-show claim on it. While that is so their card is all the screen leads with,
 * and the other boards fold behind one row. Once it is not, they are waiting on the rest of
 * the room, and the boards open.
 */
export function stillToPlay(yours: YourRound | null): boolean {
  return yours?.kind === "playing" && yours.result === null && yours.noShowClaim === null;
}

/**
 * Whether the player is waiting on the rest of the round: a board of their
 * own whose game has a result, or a no-show claim on it, in a round that is not over. The round's
 * boards then sit straight under their card, open, with what the round is waiting on.
 */
export function waitingOnTheRound(yours: YourRound | null, over: boolean): boolean {
  return !over && yours?.kind === "playing" && !stillToPlay(yours);
}

/**
 * The line every screen shows when a round is over and the next one is not paired:
 * "Round 3 waits for an organizer to pair it." The round that pairs by itself is paired by
 * the very write that made the last result count, so by the time a screen reads the night it is
 * there; a round over and not paired is one held, on a night started by hand, or one the server
 * could not pair, and an organizer pairs it. Null while the round is being played, before round 1,
 * and after the last planned round, which waits for the night to be closed.
 */
export function nextRoundLine(rounds: readonly Round[], plannedRounds: number | null): string | null {
  const latest = rounds.at(-1);
  if (!latest || !roundIsOver(latest) || latest.boards.some((board) => board.noShowClaim)) return null;
  if (plannedRounds !== null && latest.number >= plannedRounds) return null;
  return `Round ${latest.number + 1} waits for an organizer to pair it.`;
}

/** What an organizer types before the place is known. Never shown as if it were a place. */
const NOT_A_PLACE = /^(tbd|tba|tbc|to be (announced|decided|confirmed))\.?$/i;

/** The venue as the organizer named it, or null when there is no name, or only a placeholder such as "TBD". */
export function venueName(location: string | null): string | null {
  const name = location?.trim();
  return name && !NOT_A_PLACE.test(name) ? name : null;
}

/**
 * Where a night's place opens in Google Maps: Google's documented search link,
 * which needs no key, for the venue and its address together, as they find the right place more often
 * than either alone. Null with no address: the venue then shows as plain words.
 */
export function mapsUrl(venue: string | null, address: string | null | undefined): string | null {
  const street = address?.trim();
  if (!street) return null;
  const query = [venue?.trim(), street].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** What the venue link says to a screen reader: "The Back Room, open in Google Maps". */
export function venueLinkLabel(venue: string | null, address: string): string {
  return `${venue?.trim() || address.trim()}, open in Google Maps`;
}

/** What the latest round is for the signed-in player. */
export type YourRound =
  | {
      kind: "playing";
      round: number;
      board: number;
      gameId: string;
      colour: "white" | "black";
      /** The player themselves on the board, with their club rating as the board shows it. */
      you: BoardPlayer;
      opponent: BoardPlayer;
      result: BoardResult | null;
      status: Board["status"];
      /** When the report that stands was made, where it was read. */
      reportedAt?: string;
      reportedBy: string | null;
      noShowClaim: NoShowClaim | null;
      /** When the game's round was paired, where it was read: the no-show claim opens five minutes on. */
      pairedAt?: string;
      /** Who says the result is wrong, waiting for an organizer, where it was read. */
      disputedBy?: string | null;
      /** How the player's own club rating moved on the game, once it is counted. */
      ratingChange: number | null;
      /** What an organizer did to a result the player had, while it stands. */
      organizerChange?: OrganizerChange;
      /** The two have played each other earlier tonight: the room ran out of new opponents. */
      rematch?: true;
      /** The opponent didn't come, and the player already had a free round tonight, so this one scores nothing. */
      secondFree?: true;
      /**
       * Time odds the app suggests for this game: the player's minutes, the opponent's, and
       * whether the player is the lower rated, who keeps the full time.
       */
      timeOdds?: { yours: number; theirs: number; lower: boolean };
    }
  /**
   * Sitting this round out because the room is odd. The first of the night is a point; `second` is
   * there when the player had one earlier tonight, and this one scores nothing.
   */
  | { kind: "bye"; round: number; board: number; second?: true }
  /** Sitting this round out, for no points, because they asked to. */
  | { kind: "requested-bye"; round: number; board: number }
  /** Checked in, but not in this round: arrived after it was paired. */
  | { kind: "sitting-out"; round: number }
  /** Not checked in: they see the pairings and have no board. */
  | { kind: "not-checked-in"; round: number };

/** The player's game on one board, from their side of it. */
export function playingOn(tonight: Tonight, round: Round, board: Board & { black: BoardPlayer }, userId: string): YourGame {
  const white = board.white.userId === userId;
  const odds = timeOddsOn(tonight.night, board);
  return {
    kind: "playing",
    round: round.number,
    board: board.board,
    gameId: board.gameId,
    colour: white ? "white" : "black",
    you: white ? board.white : board.black,
    opponent: white ? board.black : board.white,
    result: board.result,
    status: board.status,
    ...(board.reportedAt === undefined ? {} : { reportedAt: board.reportedAt }),
    reportedBy: board.reportedBy,
    noShowClaim: board.noShowClaim,
    ...(board.pairedAt === undefined ? {} : { pairedAt: board.pairedAt }),
    ...(board.disputedBy === undefined ? {} : { disputedBy: board.disputedBy }),
    ratingChange: board.ratingChange ? board.ratingChange[white ? "white" : "black"] : null,
    ...(board.organizerChange ? { organizerChange: board.organizerChange } : {}),
    ...(metBefore(tonight.rounds, round.number, board.white.userId, board.black.userId) ? { rematch: true as const } : {}),
    ...(freeRoundFor(board) === userId && hadByeBefore(tonight, userId, round.number) ? { secondFree: true as const } : {}),
    ...(odds
      ? { timeOdds: { yours: white ? odds.white : odds.black, theirs: white ? odds.black : odds.white, lower: odds.lower === (white ? "white" : "black") } }
      : {}),
  };
}

/**
 * The signed-in player's part in the latest round, or null before round 1 is paired. On a night in
 * sections it is their section's latest round, which may be behind or ahead of the other's.
 */
export function yourRound(tonight: Tonight, userId: string): YourRound | null {
  const part = yourPart(tonight, userId);
  const round = part.rounds.at(-1);
  if (!round) return null;
  for (const board of round.boards) {
    if (board.black === null && board.white.userId === userId) {
      if (isRequestedBye(board)) return { kind: "requested-bye", round: round.number, board: board.board };
      const second = hadByeBefore(part, userId, round.number);
      return { kind: "bye", round: round.number, board: board.board, ...(second ? { second } : {}) };
    }
    if (board.black !== null && (board.white.userId === userId || board.black.userId === userId)) {
      return playingOn(part, round, { ...board, black: board.black }, userId);
    }
  }
  const checkedIn = tonight.attendees.some((person) => person.userId === userId && person.checkedIn);
  return checkedIn ? { kind: "sitting-out", round: round.number } : { kind: "not-checked-in", round: round.number };
}

/**
 * The player's games in the rounds before the latest, latest first: a result there can still be
 * said to be wrong while the night is open. Byes are left out: they have no result
 * to dispute.
 */
export function yourEarlierGames(tonight: Tonight, userId: string): YourGame[] {
  const part = yourPart(tonight, userId);
  return part.rounds
    .slice(0, -1)
    .reverse()
    .flatMap((round) =>
      round.boards.flatMap((board) =>
        board.black !== null && (board.white.userId === userId || board.black.userId === userId)
          ? [playingOn(part, round, { ...board, black: board.black }, userId)]
          : [],
      ),
    );
}

/**
 * Whether two players played each other in a round before `number` tonight. Only a game
 * played to a result counts, as for the pairing's own rematch mark: a forfeit is no game.
 */
export function metBefore(rounds: readonly Round[], number: number, a: string, b: string): boolean {
  return rounds.some(
    (round) =>
      round.number < number &&
      round.boards.some(
        (board) =>
          board.black !== null &&
          (board.result === "1-0" || board.result === "0-1" || board.result === "1/2-1/2") &&
          ((board.white.userId === a && board.black.userId === b) || (board.white.userId === b && board.black.userId === a)),
      ),
  );
}

/**
 * Whether a board with no Black is a bye the player asked for: no points, where
 * the odd-room bye is a full one, the first time a night. The database writes it as
 * a final 1/2-1/2, its mark and not its score.
 */
export function isRequestedBye(board: Pick<Board, "black" | "result">): boolean {
  return board.black === null && board.result === "1/2-1/2";
}

/**
 * Whether the player had a free round before `round` tonight (the odd-room bye, or an opponent
 * who didn't come), so that a free round in `round` is their second of the night and scores nothing (as the rules package's
 * scoringByes() counts). A bye they asked for is not one: it never makes the odd-room bye a second.
 */
export function hadByeBefore(tonight: { readonly rounds: readonly Round[] }, userId: string, round: number): boolean {
  return tonight.rounds.some((earlier) => earlier.number < round && earlier.boards.some((board) => freeRoundFor(board) === userId));
}

/** Who a board gave a free round to: the odd-room bye's player, or the one whose opponent didn't come. */
function freeRoundFor(board: Board): string | null {
  if (board.black === null) return isRequestedBye(board) ? null : board.white.userId;
  return board.result === "+/-" ? board.white.userId : board.result === "-/+" ? board.black.userId : null;
}

/** The rounds a player has a requested bye for tonight: sat out already, or waiting. */
function requestedRoundsOf(tonight: Tonight, userId: string): number[] {
  const paired = roundsPairedFor(tonight, userId);
  const sat = tonight.rounds.filter((round) => round.boards.some((b) => isRequestedBye(b) && b.white.userId === userId)).map((r) => r.number);
  const waiting = (tonight.byeRequests ?? []).filter((r) => r.userId === userId && r.round > paired).map((r) => r.round);
  return [...new Set([...sat, ...waiting])];
}

/**
 * The requested byes still waiting for their rounds: those for a round not yet paired, by round. On
 * a night in sections, a round of the player's own section.
 */
export function waitingByes(tonight: Tonight): ByeRequest[] {
  return (tonight.byeRequests ?? [])
    .filter((request) => request.round > roundsPairedFor(tonight, request.userId))
    .sort((a, b) => a.round - b.round);
}

/**
 * What a player can do about requested byes now: the ones
 * they have waiting, in round order, and the rounds they could still ask to sit out: every round
 * not yet paired that they have not asked for, while the night and their check-in allow it, by the
 * same rule the database keeps. A player and an organizer are held to the same rule.
 */
export function byeChoices(tonight: Tonight, userId: string): { waiting: ByeRequest[]; open: number[] } {
  const waiting = waitingByes(tonight).filter((request) => request.userId === userId);
  const { night } = tonight;
  const open =
    night.rounds === null
      ? []
      : byeRoundsOpen({
          status: night.status,
          format: night.format,
          totalRounds: night.rounds,
          roundsPaired: roundsPairedFor(tonight, userId),
          checkedIn: tonight.attendees.some((person) => person.userId === userId && person.checkedIn),
          had: requestedRoundsOf(tonight, userId),
        });
  return { waiting, open };
}

/** What a refused bye comes to, in a sentence for the player or the organizer. */
export function byeRefusedNote(reason: ByeRefusal, round: number): string {
  switch (reason) {
    case "round-paired":
      return `Round ${round} was paired before that got there, so it stands as paired.`;
    case "not-a-bye-round":
      return `Round ${round} isn't one of today's rounds.`;
    case "not-checked-in":
      return "A bye is for someone checked in. Check in first.";
    case "not-open":
      return "The meetup isn't open, so nobody can ask for a bye.";
  }
}

/** Letters written right to left: Hebrew, Arabic, Syriac, Thaana, N'Ko and their neighbours. */
const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/**
 * A name to set beside a number, kept apart from it. A name written right to left would otherwise
 * carry the "(1250)" after it over to its own side, "(1250) يوسف الخطيب" on a left-to-right line,
 * on the screen and on paper. Such a name is isolated (U+2068 ... U+2069), so it reads right to
 * left inside and the rating stays to its right. Any other name is left as it is.
 */
export function isolateName(name: string): string {
  return RIGHT_TO_LEFT.test(name) ? `\u2068${name}\u2069` : name;
}

/** "Priya Raman (812)", or just the name when there is no rating to show, or it is hidden. */
export function withRating(player: BoardPlayer): string {
  return player.rating === null ? player.displayName : `${isolateName(player.displayName)} (${player.rating})`;
}

/**
 * A casual night as its players see it: nobody's rating beside their
 * name, on the lists, the boards and the big screen, so a rating does not put a beginner off. Any
 * other night comes back as it is. The organizer's page reads the night unchanged.
 */
export function forPlayers(tonight: Tonight): Tonight {
  if (tonight.night.format !== "casual") return tonight;
  const plain = <P extends BoardPlayer>(player: P): P => ({ ...player, rating: null });
  return {
    ...tonight,
    attendees: tonight.attendees.map(plain),
    rounds: tonight.rounds.map((round) => ({
      ...round,
      boards: round.boards.map((board) => ({ ...board, white: plain(board.white), black: board.black && plain(board.black) })),
    })),
  };
}

/**
 * The same for the organizer's check-in list: a hidden rating is shown there too, where an
 * organizer needs it to run the night. The screen marks it as hidden beside the name.
 */
export function withRatingForStaff(player: BoardPlayer & { hiddenRating?: number | null }): string {
  const rating = player.hiddenRating ?? player.rating;
  return rating === null ? player.displayName : `${isolateName(player.displayName)} (${rating})`;
}

/**
 * A board's result as the boards list shows it: the score, the same whether the result is final
 * or only reported. resultNote() says which, and the list dims a score that can still change.
 */
export function resultLabel(board: Board): string {
  if (board.black === null) return isRequestedBye(board) ? "Sat out" : "Bye";
  if (board.status === "flagged") return "Disputed";
  switch (board.result) {
    case "1-0":
      return "1-0";
    case "0-1":
      return "0-1";
    case "1/2-1/2":
      return "½-½";
    // A no-show is an absence, not a forfeit: said as who didn't come, not as a score.
    case "+/-":
      return "Black didn't come";
    case "-/+":
      return "White didn't come";
    case "-/-":
      return "Neither came";
    default:
      return "Playing";
  }
}

/**
 * The tag under a result that can still change: "disputed" while a player says
 * it is wrong and no organizer has settled it, the result still counting; "waiting" for a report
 * from before reports were final at once still inside its window. Null for a settled result, a bye and a board
 * with nothing reported. A report held by a dispute from before reports were final at once (`flagged`) is
 * labelled "Disputed" already, and tagged too.
 */
export function resultNote(board: Board): "waiting" | "disputed" | null {
  if (board.black === null || board.result === null) return null;
  if (board.status === "flagged" || (board.disputedBy ?? null) !== null) return "disputed";
  return board.status === "submitted" ? "waiting" : null;
}

/** "1-0", "0-1", "½-½": a played result as the boards list writes it. */
export function scoreOf(result: PlayedResult): string {
  return result === "1/2-1/2" ? "½-½" : result;
}

/** How the player's own game went, in a sentence, from their side of the board. */
export function yourResult(game: Extract<YourRound, { kind: "playing" }>): string | null {
  const { result, colour, opponent } = game;
  if (result === null) return null;
  if (result === "1/2-1/2") return `You drew with ${opponent.displayName}.`;
  if (result === "-/-") return "Neither of you was here, so nobody scores.";
  const whiteWon = result === "1-0" || result === "+/-";
  const won = whiteWon === (colour === "white");
  const forfeit = result === "+/-" || result === "-/+";
  // A no-show is an absence, not a forfeit: the round is the player's bye, the first of a night a point.
  if (forfeit && won) {
    return game.secondFree
      ? `${opponent.displayName} didn't come. It's your second free round today, so it scores nothing.`
      : `${opponent.displayName} didn't come, so this round is your bye, and a point.`;
  }
  if (forfeit) return "You weren't here for this game, so it counts as a round you missed.";
  return won ? `You beat ${opponent.displayName}.` : `${opponent.displayName} won this one.`;
}

/** The player's own game in the latest round. */
export type YourGame = Extract<YourRound, { kind: "playing" }>;

/** "I won", "Draw" or "I lost": a played result from the player's side of the board. */
export type YourSay = "won" | "drew" | "lost";

/** The result to write for what the player says, given their colour. */
export function resultFor(say: YourSay, colour: YourGame["colour"]): PlayedResult {
  if (say === "drew") return "1/2-1/2";
  return (say === "won") === (colour === "white") ? "1-0" : "0-1";
}

/** What a played result means for the player with this colour. Null for a forfeit or no result. */
export function sayOf(result: BoardResult | null, colour: YourGame["colour"]): YourSay | null {
  if (result === "1/2-1/2") return "drew";
  if (result !== "1-0" && result !== "0-1") return null;
  return (result === "1-0") === (colour === "white") ? "won" : "lost";
}

/**
 * Where the player's own game is, and so what they can do about it. A reported result stands
 * the moment it is reported: there is nothing to wait for, and either player can
 * say it is wrong while the night is open.
 */
export type GameStep =
  /** Nobody has reported it: report it, or say the opponent isn't here. */
  | { kind: "to-report" }
  /**
   * It has a result that counts. `say` is the result from the player's side, for a game played to
   * one; null for a forfeit, which only an organizer sets or changes.
   */
  | { kind: "final"; say: YourSay | null }
  /** The player said the result is wrong, their own report included. An organizer settles it. */
  | { kind: "you-disputed" }
  /** The opponent says the result is wrong. It still counts until an organizer settles it. */
  | { kind: "they-disputed" }
  /** Disputed, and the screen can't say by whom. */
  | { kind: "disputed" }
  /** The player said the opponent isn't here. An organizer checks. */
  | { kind: "you-claimed" }
  /** The opponent says the player isn't here. An organizer checks. */
  | { kind: "they-claimed" };

export function gameStep(game: YourGame, userId: string): GameStep {
  // A claim holds a game with no result until an organizer settles it.
  if (game.status !== "final" && game.noShowClaim) return { kind: game.noShowClaim.claimedBy === userId ? "you-claimed" : "they-claimed" };
  if (game.status === "pending" || game.result === null) return { kind: "to-report" };
  const by = game.disputedBy ?? null;
  if (by !== null || game.status === "flagged") {
    if (by === userId) return { kind: "you-disputed" };
    if (by === game.opponent.userId) return { kind: "they-disputed" };
    // A dispute from before reports were final at once, read where who made it was not.
    if (game.status === "flagged" && game.reportedBy !== null) {
      return { kind: game.reportedBy === userId ? "they-disputed" : "you-disputed" };
    }
    return { kind: "disputed" };
  }
  // A report from before reports were final at once still inside its window counts as it stands, as any result does.
  return { kind: "final", say: sayOf(game.result, game.colour) };
}

/** The two players of a game by name, White first, for what a dispute writes down. */
export interface GameNames {
  white: string;
  black: string;
}

/**
 * What a dispute tells the organizer who settles it: the result the disputing player says it was,
 * naming who won ("Mei Tanaka won (0-1)."), as the organizer's buttons do, rather than a colour,
 * with the score, so it reads the same whoever looks. Without the names, the
 * colour. A draw is written as every screen writes it, "½-½", not the database's "1/2-1/2";
 * a dispute written before that keeps its words.
 */
export function disputeReason(says: PlayedResult, names?: GameNames): string {
  switch (says) {
    case "1-0":
      return `${names?.white ?? "White"} won (1-0).`;
    case "0-1":
      return `${names?.black ?? "Black"} won (0-1).`;
    case "1/2-1/2":
      return `It was a draw (${scoreOf(says)}).`;
  }
}

/** What one round was for one player: won, drew, lost, a bye, a forfeit either way, still playing, or not there. */
export type RoundOutcome = SwissRoundOutcome;

/**
 * How a night's table breaks ties, in the rules' order (packages/rules, swissStandings(); US Chess
 * rule 34E): Modified Median, Solkoff, Cumulative, Cumulative of Opposition, then the
 * result between the tied players. That last is wins minus losses in the games among the players
 * still level, and null when it did not separate them: the player was level with nobody after the
 * other four, none of those level had played each other, or their games left them level.
 */
export interface Tiebreaks {
  modifiedMedian: number;
  solkoff: number;
  cumulative: number;
  opponentsCumulative: number;
  resultAmongTied: number | null;
}

/** The tiebreaks of a row with no games to work them out from. */
const NO_TIEBREAKS: Tiebreaks = { modifiedMedian: 0, solkoff: 0, cumulative: 0, opponentsCumulative: 0, resultAmongTied: null };

/** One line of a night's table. */
export interface StandingRow {
  userId: string;
  displayName: string;
  /** Their club rating, as the boards show it. */
  rating: number | null;
  /** 1 for first. Players level on every tiebreak share a place. */
  place: number;
  /** 1 for a win, a forfeit win or a first bye, a half for a draw; a second bye scores nothing. */
  points: number;
  /** Earned on the night once it is closed. Null while it is open. */
  seasonPoints: number | null;
  /** One per round so far, in order. */
  rounds: RoundOutcome[];
  /**
   * Who they played in each round, by user id, in the same order as `rounds`: null for a round with
   * no opponent (a bye, a requested bye, a round they were not in). A laptop's table shows each
   * opponent's place beside the round's mark.
   */
  opponents: (string | null)[];
  /** The tiebreaks swissStandings() worked out from the games, in the order it uses them. */
  tiebreaks: Tiebreaks;
  /**
   * The rounds (numbered from 1) whose result counts in this row but can still change: reported and
   * still inside its window (rule 3). Left out when there is none, and on a closed night.
   */
  waiting?: number[];
  /**
   * The rounds (numbered from 1) whose result is disputed: counted as reported until an organizer
   * settles it, and not "still playing", which it was said as. Left
   * out when there is none, and on a closed night.
   */
  disputed?: number[];
}

/**
 * Whether a night's table rests on a result that can still change: a disputed one, which counts as
 * it is until an organizer settles it, or a report from before that still waiting.
 * The tables say so while it is true (rule 3). Never on a closed night, whose table is the
 * database's.
 */
export function tableIsUnsettled(tonight: Tonight): boolean {
  if (tonight.final !== null) return false;
  return tonight.rounds.some((round) => round.boards.some((board) => resultNote(board) !== null));
}

/**
 * A night's table. While the night is open it is worked out here, for display only, with
 * swissStandings() from the rules package: a reported or settled result counts, and a disputed game
 * or one still being played counts once it has a result. Everyone checked in is in it, with nothing
 * yet if they have not played. Once the night is closed, who is where and with how many points is
 * the database's, as close-night wrote it; only each round at a glance comes from
 * the games.
 */
export function nightStandings(tonight: Tonight): StandingRow[] {
  if (tonight.rounds.length === 0) return [];
  const people = new Map<string, BoardPlayer>();
  for (const round of tonight.rounds) {
    for (const board of round.boards) {
      people.set(board.white.userId, board.white);
      if (board.black) people.set(board.black.userId, board.black);
    }
  }
  if (tonight.final === null) {
    for (const person of tonight.attendees) {
      if (person.checkedIn && !people.has(person.userId)) {
        people.set(person.userId, { userId: person.userId, displayName: person.displayName, rating: person.rating });
      }
    }
  }
  const counts = (board: Board) => board.status === "submitted" || board.status === "final";
  const history = tonight.rounds.map((round) => ({
    games: round.boards.flatMap((board) =>
      board.black === null
        ? []
        : [{ white: board.white.userId, black: board.black.userId, result: counts(board) ? board.result : null }],
    ),
    byes: round.boards.filter((board) => board.black === null && !isRequestedBye(board)).map((board) => board.white.userId),
    requestedByes: round.boards.filter(isRequestedBye).map((board) => board.white.userId),
  }));
  const standings = swissStandings(
    [...people.values()].map((player) => ({ id: player.userId, rating: player.rating ?? 0 })),
    history,
  );
  const name = (id: string) => people.get(id)?.displayName ?? "A player";
  const rating = (id: string) => people.get(id)?.rating ?? null;
  const rounds = (outcomes: readonly { outcome: RoundOutcome }[]) => outcomes.map((round) => round.outcome);
  // Each round's opponent, and the tiebreaks, as the rules work them out from the games.
  const opponents = (outcomes: readonly { opponent: string | null }[]) => outcomes.map((round) => round.opponent);
  const tiebreaks = (standing: (typeof standings)[number]): Tiebreaks => ({
    modifiedMedian: standing.modifiedMedian,
    solkoff: standing.solkoff,
    cumulative: standing.cumulative,
    opponentsCumulative: standing.opponentsCumulative,
    resultAmongTied: standing.resultAmongTied,
  });
  /** A closed night's row's rounds, opponents and tiebreaks: from the games, as for an open night. */
  const fromGames = (standing: (typeof standings)[number] | undefined) =>
    standing
      ? { rounds: rounds(standing.rounds), opponents: opponents(standing.rounds), tiebreaks: tiebreaks(standing) }
      : { rounds: [], opponents: [], tiebreaks: NO_TIEBREAKS };
  if (tonight.final === null) {
    // Each player's rounds whose counted result is still inside its window, and whose result is disputed.
    const waitingFor = new Map<string, number[]>();
    const disputedFor = new Map<string, number[]>();
    for (const round of tonight.rounds) {
      for (const board of round.boards) {
        if (board.black === null) continue;
        const note = resultNote(board);
        const into = note === "waiting" ? waitingFor : note === "disputed" ? disputedFor : null;
        if (!into) continue;
        for (const id of [board.white.userId, board.black.userId]) into.set(id, [...(into.get(id) ?? []), round.number]);
      }
    }
    return standings.map((standing) => {
      const waiting = waitingFor.get(standing.id);
      const disputed = disputedFor.get(standing.id);
      return {
        userId: standing.id,
        displayName: name(standing.id),
        rating: rating(standing.id),
        place: standing.place,
        points: standing.points,
        seasonPoints: null,
        rounds: rounds(standing.rounds),
        opponents: opponents(standing.rounds),
        tiebreaks: tiebreaks(standing),
        ...(waiting ? { waiting } : {}),
        ...(disputed ? { disputed } : {}),
      };
    });
  }
  // The database's order, and within a shared place the order the rules list players in.
  const order = new Map(standings.map((standing, index) => [standing.id, index]));
  const byId = new Map(standings.map((standing) => [standing.id, standing]));
  return [...tonight.final]
    .sort((a, b) => a.place - b.place || (order.get(a.userId) ?? 0) - (order.get(b.userId) ?? 0))
    .map((result) => ({
      userId: result.userId,
      displayName: name(result.userId),
      rating: rating(result.userId),
      place: result.place,
      points: result.gamePoints,
      seasonPoints: result.seasonPoints,
      ...fromGames(byId.get(result.userId)),
    }));
}

// Rating sections ------------------------------------------------------------------

/**
 * A night's sections, top first: the ones round 1 wrote, or before round 1 the two its split will
 * make. Null for a night of one section.
 */
export function sectionsOf(tonight: Pick<Tonight, "night" | "sections">): TonightSection[] | null {
  if (tonight.sections && tonight.sections.length > 0) return tonight.sections;
  return tonight.night.splitRating === undefined ? null : nightSections(tonight.night.splitRating);
}

/**
 * Whether each section of the night has rounds of its own: a Swiss night in sections once round 1 is paired. From then each section pairs its
 * next round as soon as it is settled, so the night has no one latest round: each section has its
 * own, and its own clock.
 */
export function pairsBySection(tonight: Pick<Tonight, "night" | "rounds">): boolean {
  return (
    tonight.night.format === "swiss" &&
    tonight.night.splitRating !== undefined &&
    tonight.rounds.some((round) => round.boards.some((board) => board.section !== undefined))
  );
}

/**
 * The section a player plays in tonight, or would be placed in when next paired: the one the
 * server placed them in, or for someone not paired yet the one their club rating puts them in now,
 * as the server will place them (a preview). Null on a night of one section, and for
 * someone whose rating the viewer cannot read.
 */
export function sectionOfOrFor(tonight: Pick<Tonight, "night" | "rounds" | "final" | "attendees">, userId: string): number | null {
  const placed = sectionOfPlayer(tonight, userId);
  const split = tonight.night.splitRating;
  if (placed !== null || split === undefined || tonight.night.format !== "swiss") return placed;
  const person = tonight.attendees.find((candidate) => candidate.userId === userId);
  if (!person) return null;
  const rating = person.hiddenRating !== undefined ? person.hiddenRating : (person.rating ?? DEFAULT_INITIAL_RATING);
  return rating === null ? null : sectionFor(rating, split);
}

/**
 * The night as one player sees its rounds: on a night whose sections pair their own rounds, their
 * section's part of it (`nightInSection()`), so "the latest round" and the next round's clock are
 * their section's. Otherwise, and for someone in no section yet, the night itself.
 */
export function yourPart(tonight: Tonight, userId: string): Tonight {
  if (!pairsBySection(tonight)) return tonight;
  const section = sectionOfOrFor(tonight, userId);
  return section === null ? tonight : nightInSection(tonight, section);
}

/** The latest round paired that the player plays in: on a night in sections, their section's. 0 before round 1. */
export function roundsPairedFor(tonight: Tonight, userId: string): number {
  return yourPart(tonight, userId).rounds.at(-1)?.number ?? 0;
}

/**
 * The section a player is in tonight, as the server placed them: their boards' section, or their
 * row's on a closed night. Null before they are first paired, and on a night of one section.
 */
export function sectionOfPlayer(tonight: Pick<Tonight, "rounds" | "final">, userId: string): number | null {
  for (const round of tonight.rounds) {
    for (const board of round.boards) {
      if (board.section !== undefined && (board.white.userId === userId || board.black?.userId === userId)) return board.section;
    }
  }
  return tonight.final?.find((row) => row.userId === userId)?.section ?? null;
}

/** One round's boards in one section: its own numbers kept, as the room reads them. */
export function roundInSection(round: Round, section: number): Round {
  return { ...round, boards: round.boards.filter((board) => board.section === section) };
}

/** One section's part of a round: its boards, and the section, or null on a night of one section. */
export interface RoundPart {
  section: NightSection | null;
  round: Round;
}

/**
 * A round as the room reads it: on a night in sections, one part for each section that has boards
 * in it, top first; otherwise the whole round as one part with no section.
 */
export function roundParts(tonight: Pick<Tonight, "night" | "sections">, round: Round): RoundPart[] {
  const sections = sectionsOf(tonight);
  if (sections === null || !round.boards.some((board) => board.section !== undefined)) return [{ section: null, round }];
  return sections
    .map((section) => ({ section, round: roundInSection(round, section.number) }))
    .filter((part) => part.round.boards.length > 0);
}

/**
 * The night as one section saw it, for its boards and its table: its own rounds (a round it has no
 * board in is not its), its rows of the final table, and those checked in whom the server has placed
 * in it. Someone checked in and not yet paired is in no section's table until they are; their
 * requested byes are the section their rating puts them in. Once each section has rounds of its
 * own, the night's next round and its hold are the section's.
 */
export function nightInSection(tonight: Tonight, section: number): Tonight {
  const placed = new Set<string>();
  for (const round of tonight.rounds) {
    for (const board of round.boards) {
      if (board.section !== section) continue;
      placed.add(board.white.userId);
      if (board.black) placed.add(board.black.userId);
    }
  }
  const own = tonight.sections?.find((candidate) => candidate.number === section);
  const clock =
    own && own.nextRoundHeld !== undefined && pairsBySection(tonight)
      ? { night: { ...tonight.night, nextRoundHeld: own.nextRoundHeld } }
      : {};
  const unplacedHere = (userId: string) => sectionOfPlayer(tonight, userId) === null && sectionOfOrFor(tonight, userId) === section;
  return {
    ...tonight,
    ...clock,
    attendees: tonight.attendees.filter((person) => placed.has(person.userId)),
    rounds: tonight.rounds.map((round) => roundInSection(round, section)).filter((round) => round.boards.length > 0),
    final: tonight.final?.filter((row) => row.section === section) ?? null,
    ...(tonight.byeRequests
      ? { byeRequests: tonight.byeRequests.filter((request) => placed.has(request.userId) || unplacedHere(request.userId)) }
      : {}),
  };
}

/** One section's table, with what the room calls it. */
export interface SectionStandings {
  section: NightSection;
  rows: StandingRow[];
}

/** A night in sections' tables, one per section, top first. Null for a night of one section, and before round 1. */
export function sectionStandings(tonight: Tonight): SectionStandings[] | null {
  const sections = sectionsOf(tonight);
  if (sections === null || tonight.rounds.length === 0) return null;
  return sections.map((section) => ({ section, rows: nightStandings(nightInSection(tonight, section.number)) }));
}

/**
 * What a night in sections says of itself, in one line: the split, and where a player fits. Null
 * for a night of one section.
 */
export function sectionsLine(night: Pick<Night, "format" | "splitRating">): string | null {
  if (night.format !== "swiss" || night.splitRating === undefined) return null;
  const [open, under] = nightSections(night.splitRating);
  return `Two sections today, by club rating: ${open!.label} for ${night.splitRating} and up, ${under!.label} for everyone else. Each is paired and tabled on its own.`;
}

/**
 * Where the player stands with the sections, for Tonight: the section they play in once paired, or
 * before that, that round 1 places everyone. Null for a night of one section.
 */
export function yourSectionLine(tonight: Tonight, userId: string): string | null {
  const sections = sectionsOf(tonight);
  if (sections === null) return null;
  const yours = sectionOfPlayer(tonight, userId);
  const label = sections.find((section) => section.number === yours)?.label;
  return label
    ? `You're playing in ${label} today.`
    : "You're placed in a section by your club rating when you're first paired.";
}

/**
 * Whether the night's table says anything yet: some game of the night has a result that
 * counts, played or forfeited. Until then every row is on nothing, or on a bye's point, and the
 * table is a long block that says nothing. A bye is not a game, so it does not start the table, and
 * nor does a requested one.
 */
export function tableHasStarted(rows: readonly StandingRow[]): boolean {
  return rows.some((row) =>
    row.rounds.some((outcome) => outcome !== "playing" && outcome !== "absent" && outcome !== "bye" && outcome !== "requested-bye"),
  );
}

/** "3½", "½", "4": points the way a chess table writes them. */
export function formatPoints(points: number): string {
  const whole = Math.floor(points);
  const half = points - whole >= 0.5;
  if (!half) return String(whole);
  return whole === 0 ? "½" : `${whole}½`;
}

/** "1st", "2nd", "3rd", "11th", "22nd". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

/**
 * "3½ points", "1 point", "½ point", "0 points", or with a kind, "26 season points". The word
 * agrees with the number as it is written: one point and half a point, and points for the rest,
 * none included.
 */
export function pointsWord(points: number, kind = ""): string {
  const written = formatPoints(points);
  return `${written} ${kind}${written === "1" || written === "½" ? "point" : "points"}`;
}

/**
 * How the player's night went, in a sentence: "You finished tied for 3rd of 30, with 3½ points,
 * and earned 26 season points." Null when they are not in the table.
 */
export function yourFinish(rows: readonly StandingRow[], me: string, section?: string): string | null {
  const mine = rows.find((row) => row.userId === me);
  if (!mine) return null;
  const tied = rows.some((row) => row.userId !== me && row.place === mine.place);
  // On a night in sections the rows are the player's section's, which the line names.
  const where = `${tied ? "tied for " : ""}${ordinal(mine.place)} of ${rows.length}${section ? ` in ${section}` : ""}`;
  const season = mine.seasonPoints === null ? "" : `, and earned ${pointsWord(mine.seasonPoints, "season ")}`;
  return `You finished ${where}, with ${pointsWord(mine.points)}${season}.`;
}
