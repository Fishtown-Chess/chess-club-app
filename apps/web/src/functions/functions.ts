// The club's edge functions, as the app sees them. Anything that decides who plays whom
// or what the night's table is runs on the server; the screens ask through this
// seam. Supabase implements it in supabase-functions.ts; the demo has its own in src/demo.
// The shapes match the functions in supabase/functions, which is where the answers are
// worked out; night-status's answer and the error codes are written once in packages/rules, which
// both sides import, and the pairing rule itself is pairingReadiness() there too.
import type {
  CloseLadderNightAnswer,
  ClosingBlocker,
  FunctionErrorCode as ServerErrorCode,
  LadderClosingBlocker,
  LadderNightStatus,
  LadderSeatingBlocker,
  NightStatusAnswer,
  PairingBlocker,
  RoundPairing,
  RoundRobinStatus,
  SeatQuadsAnswer,
  UnfinishedGames,
  UnseatQuadsAnswer,
} from "@fscc/rules";

export type {
  CloseLadderNightAnswer,
  ClosingBlocker,
  LadderClosingBlocker,
  LadderNightStatus,
  LadderSeatingBlocker,
  PairingBlocker,
  RoundRobinStatus,
  SeatQuadsAnswer,
  UnseatQuadsAnswer,
};

/**
 * What `night-status` answers: whether the next round can be paired, and if not, why not, and who
 * would get the bye. The shape is written once in packages/rules, which the functions use too.
 */
export type NightStatus = NightStatusAnswer;

/** One board of a paired round. */
export interface RoundBoard {
  board: number;
  gameId: string;
  whiteId: string;
  /** Null for the bye. */
  blackId: string | null;
  bye: boolean;
  /** A requested bye. Left out by a server from before requested byes. */
  requested?: boolean;
  /** These two have already played each other tonight. */
  rematch: boolean;
  /** On a night in sections, the board's section: 1 the top. Left out otherwise. */
  section?: number;
}

/** What `pair-round` answers with. */
export interface PairedRound {
  eventId: string;
  /** False when the round was already paired and the call changed nothing. */
  created: boolean;
  /**
   * `pairing` is how the round was paired. Left out by a server from before the round
   * robin. `section` is the section whose round it is, on a night in sections from round 2;
   * left out for the night's round and for round 1, which is both sections'.
   */
  round: { id: string; number: number; section?: number; pairing?: RoundPairing; boards: RoundBoard[] };
}

/** What `unpair-round` answers with. */
export interface UnpairedRound {
  eventId: string;
  round: number;
  /** On a night in sections, the section whose round it was. Left out otherwise. */
  section?: number;
  /** False when the round was already gone. */
  deleted: boolean;
}

/** One player's closed night, as `close-night` and `recompute-standings` answer with it. */
export interface NightResult {
  userId: string;
  /** On a night in sections, the player's section: 1 the top. Left out otherwise. */
  section?: number;
  /** 1 for first, in the player's section on a night in sections. Players level on every tiebreak share a place. */
  place: number;
  gamesPlayed: number;
  /** 1 for a win, a forfeit win or a first bye, a half for a draw; a second bye scores nothing. */
  gamePoints: number;
  seasonPoints: number;
  wins: number;
  draws: number;
  losses: number;
  byes: number;
  forfeitWins: number;
  forfeitLosses: number;
}

/** What `close-night` answers with. */
export interface ClosedNight {
  eventId: string;
  /** False when the night was closed already and the call changed nothing. */
  closed: boolean;
  /** The rounds the night reached. */
  rounds: number;
  /** Everyone who took part, in order. */
  results: NightResult[];
}

/** What `recompute-standings` answers with. */
export interface RecomputedNight {
  eventId: string;
  /** False when the table came out as it was. */
  changed: boolean;
  rounds: number;
  results: NightResult[];
}

/**
 * Why a function said no: one of the codes the functions answer with (FUNCTION_ERROR_CODES in
 * packages/rules), or `unreachable` when no answer came back.
 */
export type FunctionErrorCode = ServerErrorCode | "unreachable";

/**
 * What a refusal can say beyond its message: `blockers` and `nextRound` for `cannot-pair`,
 * `nextRound` or `latestRound` for `wrong-round`, `boards` or `status` for `cannot-unpair`,
 * `blockers` or `scoringRule` for `cannot-close`, `status` or `blockers` for `cannot-recompute`,
 * `blockers` for `cannot-seat`, `games` or `status` for `cannot-unseat`, and
 * `sqlState`, `detail` and `hint` for `refused`, the database's refusal of a write a function made
 * for the player.
 */
export interface FunctionErrorDetails {
  blockers?: (PairingBlocker | ClosingBlocker | LadderSeatingBlocker | LadderClosingBlocker)[];
  /** The games of a Ladder night that have started, which keep its seating from being taken back. */
  games?: { round: number; board: number }[];
  scoringRule?: string;
  nextRound?: number | null;
  latestRound?: number;
  boards?: number[];
  status?: string;
  /** For `refused`: the database's SQLSTATE, and its detail and hint, as the browser's own write would have had them. */
  sqlState?: string;
  detail?: string;
  hint?: string;
}

export class FunctionError extends Error {
  constructor(
    readonly code: FunctionErrorCode,
    message: string,
    readonly details: FunctionErrorDetails = {},
  ) {
    super(message);
    this.name = "FunctionError";
  }
}

/** The functions an organizer's screens call. Each one refuses a player. */
export interface ClubFunctions {
  nightStatus(eventId: string): Promise<NightStatus>;
  /**
   * Pairs `round` if it is the next one. Asking for a round already paired returns it unchanged.
   * `roundRobin` is the organizer choosing a round robin for a small room: round 1
   * only, and refused when the room does not fit one. Later rounds follow the night by themselves.
   * `section` names the section whose next round it is, on a night in sections from round 2:
   * each section pairs its own.
   */
  pairRound(eventId: string, round: number, options?: { roundRobin?: boolean; section?: number }): Promise<PairedRound>;
  /**
   * Takes the latest round back while nobody has played on it: on a night in sections from round 2,
   * `section`'s latest. Round 1 of a night in sections is both sections', and goes only while
   * neither has paired round 2.
   */
  unpairRound(eventId: string, round: number, section?: number): Promise<UnpairedRound>;
  /** Ends the night once every game is settled, and writes its table and the season's. */
  closeNight(eventId: string): Promise<ClosedNight>;
  /** Works a closed night's table out again after a correction. */
  recomputeStandings(eventId: string): Promise<RecomputedNight>;
  /**
   * Seats a Ladder night's quads, every game of the night at once (`seat-quads`).
   * Seated already answers with the quads unchanged. Optional: a store without it runs no Ladder.
   */
  seatQuads?(eventId: string): Promise<SeatQuadsAnswer>;
  /** Takes a Ladder night's seating back while nobody has played (`seat-quads` with `undo`). */
  unseatQuads?(eventId: string): Promise<UnseatQuadsAnswer>;
  /**
   * Closes a Ladder night (`close-night`), with the armageddon winner of every quad tied for first,
   * which its refusal asks for by quad.
   */
  closeLadderNight?(eventId: string, armageddon: readonly { quad: number; winner: string }[]): Promise<CloseLadderNightAnswer>;
}

/** The three Ladder calls, where a store has them. */
export type LadderFunctions = Required<Pick<ClubFunctions, "seatQuads" | "unseatQuads" | "closeLadderNight">>;

/** The Ladder calls of a store that has all three, or null. */
export function ladderFunctions(functions: ClubFunctions | null): LadderFunctions | null {
  if (!functions?.seatQuads || !functions.unseatQuads || !functions.closeLadderNight) return null;
  return {
    seatQuads: functions.seatQuads.bind(functions),
    unseatQuads: functions.unseatQuads.bind(functions),
    closeLadderNight: functions.closeLadderNight.bind(functions),
  };
}

/** Where a Ladder night stands, from `night-status`: null for any other night, or a server from before the Ladder. */
export const ladderStatusOf = (status: NightStatus | null): LadderNightStatus | null => status?.ladder ?? null;

const boardList = (boards: readonly number[]) => {
  const names = boards.map(String);
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

const boardsWord = (boards: readonly number[]) => (boards.length === 1 ? "Board" : "Boards");

/**
 * An earlier round's game holding the next round up. That is what "Send back to no result" leaves
 * when it is used on a round the night has played past. Players see only the latest round on their
 * phones, so nobody can report this game again: the organizer settles it, and the sentence says
 * where on the night's page.
 */
function describeEarlierRound(blocker: UnfinishedGames): string {
  const one = blocker.boards.length === 1;
  const boards = `Round ${blocker.round}: ${boardsWord(blocker.boards).toLowerCase()} ${boardList(blocker.boards)}`;
  const them = one ? "it" : "them";
  const settle = `Settle ${them} under Earlier rounds, below.`;
  switch (blocker.kind) {
    case "unreported":
      return `${boards} ${one ? "has" : "have"} no result. Set ${them} again under Earlier rounds, below.`;
    case "disputed":
      return `${boards} ${one ? "is" : "are"} disputed. ${settle}`;
    case "no-show-claim":
      return `${boards} ${one ? "has a no-show claim" : "have no-show claims"}. ${settle}`;
  }
}

/**
 * A blocker in plain words, for the organizer's screen. A blocker with a `round` is an earlier
 * round's; the latest round's are named by board alone.
 */
export function describeBlocker(blocker: PairingBlocker): string {
  if ("round" in blocker) return describeEarlierRound(blocker);
  switch (blocker.kind) {
    case "not-open":
      return blocker.status === "draft"
        ? "The meetup is still a draft. Open it first."
        : `The meetup is ${blocker.status}.`;
    case "not-swiss":
      return "A Ladder meetup is seated, not paired. Seat the quads instead.";
    case "all-rounds-paired":
      return `All ${blocker.rounds} rounds are paired.`;
    case "too-few-players": {
      // Some of those checked in asked to sit the round out: they aren't playing.
      const sitting = blocker.sittingOut ?? 0;
      if (sitting > 0) {
        const playing = blocker.checkedIn - sitting;
        return `${blocker.checkedIn} checked in and ${sitting} sitting this round out, so ${playing === 1 ? "1 is" : `${playing} are`} playing. Pairing needs at least 2. Take a bye back to pair it.`;
      }
      return blocker.checkedIn === 0
        ? "Nobody is checked in yet. Pairing needs at least 2."
        : blocker.checkedIn === 1
          ? "Only 1 player is checked in. Pairing needs at least 2."
          : `${blocker.checkedIn} players are checked in. Pairing needs at least 2.`;
    }
    case "section-too-small":
      // A night in sections starts with two to pair in each.
      return `${blocker.label} has ${blocker.playing === 0 ? "nobody" : "only 1 player"} to pair. Each section needs at least 2 for round 1. Move the split on the meetup's form, or make it one section.`;
    case "paired-by-section":
      // Each section pairs its own next round.
      return "Each section pairs its own next round, as soon as its games are in.";
    case "unreported":
      return `${boardsWord(blocker.boards)} ${boardList(blocker.boards)} ${blocker.boards.length === 1 ? "has" : "have"} no result yet.`;
    case "disputed":
      return `${boardsWord(blocker.boards)} ${boardList(blocker.boards)} ${blocker.boards.length === 1 ? "has a disputed result" : "have disputed results"}.`;
    case "no-show-claim":
      return `${boardsWord(blocker.boards)} ${boardList(blocker.boards)} ${blocker.boards.length === 1 ? "has a no-show claim" : "have no-show claims"} to settle.`;
  }
}

/** "Ada Quill", "Ada Quill and Ben Okafor", "Ada Quill, Ben Okafor and Cora Lindqvist". */
const nameList = (names: readonly string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** "Round 4 is", "Rounds 4 and 5 are", "Rounds 4, 5 and 6 are", for the rounds from `from` to `to`. */
function roundsAre(from: number, to: number): string {
  const rounds = Array.from({ length: to - from + 1 }, (_, index) => String(from + index));
  return rounds.length === 1 ? `Round ${rounds[0]} is` : `Rounds ${nameList(rounds)} are`;
}

/**
 * What choosing a round robin would mean for the room as it is, for the organizer to read before
 * round 1 is paired: one paragraph each. `nightRounds` is how many rounds the
 * night has, and `nameOf` gives a player's name.
 */
export function describeRoundRobinOffer(
  offer: Extract<RoundRobinStatus, { state: "offered" }>,
  nightRounds: number | null,
  nameOf: (userId: string) => string,
): string[] {
  const lines = [`With ${offer.players} here, everyone can play everyone once in ${offer.rounds} rounds, and nobody meets twice.`];
  if (offer.bye !== null) {
    lines.push(`Each round one person sits out with a point, a different one every time. ${nameOf(offer.bye)} sits out round 1.`);
  }
  if (nightRounds !== null && nightRounds > offer.rounds) {
    const one = nightRounds === offer.rounds + 1;
    lines.push(
      `${roundsAre(offer.rounds + 1, nightRounds)} then paired as a Swiss, so ${one ? "it is a rematch" : "they are rematches"}. Or close the meetup after round ${offer.rounds}.`,
    );
  }
  lines.push("It needs the same players for the whole meetup. If someone arrives late or leaves, the rounds left are paired as a Swiss.");
  return lines;
}

/**
 * Where a night that began as a round robin stands, in a sentence or two for the organizer's page:
 * the next round comes from the schedule, or it will be paired as a Swiss and why. `warns` is true
 * when it is something to read before tapping: the room has changed, and pairing now ends the round
 * robin for the night. Null when there is nothing to say: no round robin, one only on offer, or no
 * round left to pair.
 */
export function describeRoundRobin(
  status: RoundRobinStatus | null | undefined,
  nextRound: number | null,
  nameOf: (userId: string) => string,
): { line: string; warns: boolean } | null {
  if (!status || status.state === "offered" || nextRound === null) return null;
  if (status.state === "scheduled") {
    return { line: `A round robin: everyone plays everyone once. Round ${status.round} of ${status.rounds} is next.`, warns: false };
  }
  // A requested bye: a schedule needs everyone every round.
  if (status.state === "not-offered") {
    const has = status.requested.length === 1 ? "has" : "have";
    return {
      line: `A round robin would fit this room, but ${nameList(status.requested.map(nameOf))} ${has} asked to sit a round out, and a round robin needs everyone every round. Take the bye back to be offered one.`,
      warns: false,
    };
  }
  switch (status.reason) {
    case "bye-requested": {
      const is = status.requested.length === 1 ? "is" : "are";
      return {
        line: `${nameList(status.requested.map(nameOf))} ${is} sitting round ${nextRound} out. Paired now, round ${nextRound} is a Swiss round, and so is the rest of the meetup. If that's a mistake, take the bye back first.`,
        warns: true,
      };
    }
    case "complete":
      return { line: `Everyone has played everyone once. Round ${nextRound} is paired as a Swiss, so expect rematches.`, warns: false };
    case "paired-as-swiss":
      return { line: `This meetup began as a round robin. Since round ${status.since} it is paired as a Swiss.`, warns: false };
    case "room-changed": {
      const has = (ids: readonly string[]) => (ids.length === 1 ? "has" : "have");
      const who = [
        ...(status.arrived.length > 0 ? [`${nameList(status.arrived.map(nameOf))} ${has(status.arrived)} arrived`] : []),
        ...(status.left.length > 0 ? [`${nameList(status.left.map(nameOf))} ${has(status.left)} left`] : []),
      ].join(" and ");
      const mistake = status.left.length > 0 ? " If that's a mistake, put them back in first." : "";
      return {
        line: `${who}. Paired now, round ${nextRound} is a Swiss round, and so is the rest of the meetup.${mistake}`,
        warns: true,
      };
    }
  }
}
