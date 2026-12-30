/**
 * The edge functions' contract, as both sides see it.
 *
 * The functions in supabase/functions answer with these shapes, and the web app
 * reads them. Both already import this package, so writing them here once keeps
 * the two from drifting apart: a change on one side that the other does not
 * follow fails the type check. Types, one list and the words of one refusal;
 * no rules.
 */
import type { LadderClosingBlocker, LadderQuadTable } from "./ladder/closing.ts";
import type { LadderSeatingBlocker } from "./ladder/seating.ts";
import type { ByeRequest } from "./swiss/byes.ts";
import type { SwissPairingProblem } from "./swiss/pairing.ts";
import type { NightLifecycle, PairingBlocker } from "./swiss/readiness.ts";
import type { RoundRobinStatus } from "./swiss/round-robin.ts";
import type { EventFormat } from "./types.ts";

/**
 * The codes a function refuses with, as the `error` of its answer. The web app
 * adds one of its own for a call that never got an answer.
 */
export const FUNCTION_ERROR_CODES = [
  "bad-request",
  "not-signed-in",
  "not-staff",
  "not-found",
  "method-not-allowed",
  "cannot-pair",
  "cannot-seat",
  "cannot-unseat",
  "wrong-round",
  "cannot-unpair",
  "cannot-close",
  "cannot-recompute",
  "busy",
  "refused",
  "server-error",
] as const;

/** One of `FUNCTION_ERROR_CODES`. */
export type FunctionErrorCode = (typeof FUNCTION_ERROR_CODES)[number];

/**
 * The next round after a write that can finish one: the report, the organizer's
 * result, the settled claim or dispute that made the last result of a round count pairs the next
 * round in the same request. `paired` false says it was left for an organizer and why: the code a
 * pairing was refused with (`cannot-pair` for a room that cannot be paired, `busy`, ...). A round on
 * a night in sections names its `section`.
 */
export type NextRoundAfterWrite =
  | { paired: true; round: number; section?: number }
  | { paired: false; round: number; section?: number; reason: FunctionErrorCode };

/** What `report-result` answers: the next round, when the report finished one. */
export interface ReportResultAnswer {
  gameId: string;
  nextRound: NextRoundAfterWrite | null;
}

/**
 * What `settle-result` answers. `changed` is false when the game or claim is no longer as the
 * organizer's screen saw it, or they may not change it, and nothing was written.
 */
export interface SettleResultAnswer {
  changed: boolean;
  nextRound: NextRoundAfterWrite | null;
}

/** What `save-night` answers: the night, and whether it changed (always for a new one). */
export interface SaveNightAnswer {
  eventId: string;
  changed: boolean;
}

/** What `sign-up` answers: false when the player was signed up already. */
export interface SignUpAnswer {
  created: boolean;
}

/**
 * What `casual-night` answers: `changed` is false when the casual night had
 * its round already, or was closed already.
 */
export interface CasualNightAnswer {
  eventId: string;
  changed: boolean;
}

/**
 * What `people` answers: `changed` is false when a role was not at the role
 * the change starts from, or there was no such ban to lift.
 */
export interface PeopleAnswer {
  changed: boolean;
}

/**
 * What `leagues` answers for a season: the season, and whether it was written.
 * `changed` is false when the database gave the caller no such season to change.
 */
export interface SeasonAnswer {
  seasonId: string;
  changed: boolean;
}

/**
 * What `leagues` answers for a league: the league as saved, with the slug the
 * database gave it. `changed` is false and `league` null when the database gave the caller no such
 * league to change, and then nothing was written, its list of organizers included.
 */
export interface LeagueAnswer {
  changed: boolean;
  league: { id: string; name: string; slug: string; place: string | null; description: string | null } | null;
}

/**
 * What `round-taps` answers: `changed` is false when the bye was there already
 * or was not there to take back, or the meetup was not open, or not the caller's, to hold.
 */
export interface RoundTapAnswer {
  changed: boolean;
}

/**
 * What `check-in` answers: `changed` is false when the player was checked in
 * already, their check-in was gone already, they were no longer waiting, or there was no such profile
 * for the caller to rename. A check-out says `checkedIn`: true with `changed` false when the
 * database kept the check-in from the caller. A move up that moved them says whether it took the
 * meetup over its limit and how many were waiting ahead of them.
 */
export interface CheckInAnswer {
  changed: boolean;
  checkedIn?: boolean;
  overTheLimit?: boolean;
  waitingAhead?: number;
}

/** What `send-emails` answers: how one send went. `noKey` when there is no Resend key, and everything stays queued. */
export interface SendEmailsAnswer {
  sent: number;
  failed: number;
  noKey: boolean;
}

/** Why the rules would not pair, as the end of "Round N cannot be paired: ...". */
const PAIRING_REFUSED: Record<SwissPairingProblem, string> = {
  "too-few-players": "fewer than two players are checked in",
  "round-unfinished": "an earlier round has a game with no result",
  "player-twice-in-round": "a player is on two boards in an earlier round",
  "duplicate-player": "a player is listed twice",
  "unknown-player": "an earlier round has a player who is not part of the meetup",
  "round-robin-does-not-fit":
    "a round robin needs three or more players, and few enough that everyone can play everyone within the meetup's rounds",
  "round-robin-not-first-round": "a round robin is chosen when round 1 is paired",
  "round-robin-bye-requested":
    "a round robin needs everyone every round, and someone here has asked to sit a round out. Take the bye back first",
  "round-robin-sectioned": "a meetup in sections is paired as a Swiss in each section",
};

/**
 * The message of the `cannot-pair` refusal for a pairing the rules themselves
 * refuse (a `SwissPairingError`) after the checks before it found nothing in
 * the way. pair-round and the demo both answer with it, so the organizer reads
 * the same sentence from either. It names no one by id: the screen shows it.
 */
export function pairingRefusedMessage(round: number, problem: SwissPairingProblem): string {
  return `Round ${round} cannot be paired: ${PAIRING_REFUSED[problem]}.`;
}

/** Whether the next round of a night can be paired, and if not, why not. */
export interface NightPairingStatus {
  eventId: string;
  name: string;
  status: NightLifecycle;
  format: EventFormat;
  /** The rounds the night is planned for. Null for a format that does not say. */
  rounds: number | null;
  /** The highest round paired so far, 0 before the first; on a night in sections, by either section. */
  roundsPaired: number;
  /**
   * The round that would be paired next, or null when every planned round is paired. Null too on a
   * night in sections once round 1 is paired: each section pairs its own (`sections`).
   */
  nextRound: number | null;
  checkedIn: number;
  canPair: boolean;
  /**
   * Empty exactly when `canPair` is true. An unsettled game of the latest round is named by board;
   * one of an earlier round comes after those and carries its `round` too. On a night in sections
   * once round 1 is paired it is `paired-by-section`, and each section says its own.
   */
  blockers: PairingBlocker[];
}

/** What `night-status` answers with. */
export interface NightStatusAnswer extends NightPairingStatus {
  /**
   * Who would sit out with the bye if the next round were paired now, worked
   * out with the same code pair-round uses. Null when the round cannot be
   * paired or the count is even, and when the bye could not be worked out:
   * the status is answered all the same.
   */
  nextBye: string | null;
  /**
   * Where the night stands with the round robin: on offer before round 1, the
   * next round coming from its schedule, or ended and why. Null when there is nothing to say, and
   * when it could not be worked out. Left out by a server from before the round robin.
   */
  roundRobin?: RoundRobinStatus | null;
  /**
   * The requested byes still waiting for their rounds, by round and then by player.
   * The next round's are who will sit it out. Left out by a server from before requested byes.
   */
  byeRequests?: ByeRequest[];
  /** Where a Ladder night stands. Null for any other night; left out by a server from before the Ladder. */
  ladder?: LadderNightStatus | null;
  /**
   * A Swiss night in sections: each section, top first, with who is in it and
   * who would have its bye. `nextBye` above is null on such a night. Null for a night of one
   * section; left out by a server from before sections.
   */
  sections?: NightSectionStatus[] | null;
}

/** One section of a Swiss night in sections, in `night-status`'s answer. */
export interface NightSectionStatus {
  /** 1 is the top section. */
  number: number;
  /** What the room calls it: "Open", "Under 1000". */
  label: string;
  /**
   * Who is checked in and in it: those placed in it already, and anyone not paired yet whom their
   * club rating would put in it, highest seed first.
   */
  players: string[];
  /** Who would sit out with the section's bye if the next round were paired now; null as for `nextBye`. */
  nextBye: string | null;
  /**
   * The section's own rounds: from round 2 each section
   * pairs its next round as soon as it is settled. Before round 1 these are the night's, since
   * round 1 is paired for the whole room at once.
   */
  roundsPaired: number;
  /** The section's next round, or null when it has paired every planned round. */
  nextRound: number | null;
  canPair: boolean;
  /** Empty exactly when `canPair` is true, and named within the section: its rounds and boards. */
  blockers: PairingBlocker[];
}

/**
 * One quad of a seated Ladder night: an `event_sections` row, its members in seat
 * order, and its games, which are ordinary games in the night's rounds.
 */
export interface LadderQuadView {
  sectionId: string;
  /** 1 is the top quad. */
  number: number;
  /** What the room calls it: "Quad 1". */
  label: string;
  /** Its players in seat order, which is ladder order coming into the night. */
  players: string[];
  /** How many rounds it plays: 3 for four players, 5 for five, 6 for three (twice round), 2 for two. */
  rounds: number;
  /** Its games by round and then board. A player a round sits out in a quad of three or five has no game in it. */
  games: { gameId: string; round: number; board: number; whiteId: string; blackId: string }[];
}

/** What `seat-quads` answers with when it seats a night, or when it was seated already. */
export interface SeatQuadsAnswer {
  eventId: string;
  /** False when the night was seated already and this call changed nothing. */
  created: boolean;
  /** The night's rounds: the most any quad plays. */
  rounds: number;
  quads: LadderQuadView[];
}

/** What `seat-quads` answers with when asked to take the seating back (`undo: true`). */
export interface UnseatQuadsAnswer {
  eventId: string;
  /** False when the night had no seating to take back. */
  deleted: boolean;
}

/** One player's closed Ladder night: a row of `event_results`. */
export interface LadderResultView {
  userId: string;
  /** The quad they played in, 1 the top. */
  section: number;
  /** Their place in the quad, 1 the winner. */
  place: number;
  gamesPlayed: number;
  /** The quad table's points. */
  gamePoints: number;
  seasonPoints: number;
  wins: number;
  draws: number;
  losses: number;
  forfeitWins: number;
  forfeitLosses: number;
}

/** A place on the season's ladder: a row of `ladder_positions`. */
export interface LadderPositionView {
  userId: string;
  /** 1 is the top of the ladder. */
  rank: number;
  /** The quad the place is in on a full ladder: ranks 1 to 4 are Quad 1, and so on. */
  quad: number;
  /** Weeks missed in a row. */
  missedWeeks: number;
}

/** What `close-night` answers with for a Ladder night. */
export interface CloseLadderNightAnswer {
  eventId: string;
  format: "ladder";
  /** False when the night was closed already and this call changed nothing. */
  closed: boolean;
  /** Everyone seated, quad by quad, first to last. */
  results: LadderResultView[];
  /** The season's whole ladder after the night, top first. Empty for a night that belongs to no season. */
  ladder: LadderPositionView[];
}

/** Where a Ladder night stands, in `night-status`'s answer for one. */
export interface LadderNightStatus {
  seated: boolean;
  canSeat: boolean;
  /** Empty exactly when `canSeat` is true. */
  seatBlockers: LadderSeatingBlocker[];
  /** Who would sit in each quad if it were seated now, top first. Null when it cannot be seated. */
  ifSeatedNow: string[][] | null;
  /** The seating can be taken back: the night is open and seated and nobody has played a game of it. */
  canUnseat: boolean;
  /** Each quad, with its table as it stands. Empty before seating. */
  quads: (LadderQuadView & { table: LadderQuadTable })[];
  canClose: boolean;
  /** Empty exactly when `canClose` is true. */
  closeBlockers: LadderClosingBlocker[];
}
