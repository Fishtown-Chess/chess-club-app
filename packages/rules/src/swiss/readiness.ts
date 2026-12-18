/**
 * Whether the next round of a Swiss night can be paired, or the night closed, and if not, what is
 * in the way.
 *
 * The `night-status` and `pair-round` edge functions decide with this, so the organizer's button
 * and the server never disagree, and the demo runs the same rule in the browser. The rules, from
 * the tickets for pairing and settling results:
 *
 * - only an open Swiss night is paired; the Ladder is a later season;
 * - the next round must be within the night's planned rounds;
 * - at least two players must be checked in and playing: a player who asked to sit the round out
 * is checked in and not playing; on a night in sections, round 1
 *   needs two in each section;
 * - on a night in sections, from round 2 each section pairs its own rounds, so the night as a whole is asked about round 1 alone, and each section
 *   about its own next round, from its own games;
 * - every game of the night must have a result, in every round: the pairing is worked out from all
 *   of them. A reported result counts the moment it is reported, disputed or not: a
 *   dispute asks an organizer to look, and holds up only closing the night. A game nobody has
 *   reported and a no-show claim nobody has settled each hold the next round up, and so does a
 *   report from before reports were final at once that is still held by its dispute (`flagged`). The latest
 *   round's are named by board; an earlier round's, which is what an organizer sending a result
 *   back after later rounds are paired leaves behind, by round and board.
 */
import type { EventFormat } from "../types.ts";
import { DEFAULT_SWISS_ROUNDS } from "./settings.ts";

/** Where a night is in its life. A player never sees a draft. */
export type NightLifecycle = "draft" | "open" | "closed" | "cancelled";

/** Where one game's result is: nobody reported, reported, disputed, settled. */
export type ReportStatus = "pending" | "submitted" | "flagged" | "final";

/** One game of the night, for the checks before pairing a round or closing the night. */
export interface NightGameStatus {
  round: number;
  board: number;
  status: ReportStatus;
  /** A no-show claim nobody has settled. */
  claimed: boolean;
  /**
   * A player says the result is wrong, and no organizer has settled it yet. The
   * result still counts, so this holds up only closing the night. Left out, nobody does.
   */
  disputed?: boolean;
  /**
   * On a night in sections, the section whose round the game is in, 1 the top:
   * each section numbers its own rounds and boards. Left out on any other night.
   */
  section?: number;
}

/**
 * Games of one round that are not settled. Boards are in order. `section` is the round's section
 * on a night in sections, where each section has rounds of its own; left out
 * otherwise.
 */
export type UnfinishedGames = { kind: "unreported" | "disputed" | "no-show-claim"; round: number; boards: number[]; section?: number };

/**
 * One thing in the way of pairing the next round. Boards are in order.
 *
 * The latest round's unsettled games come without a round: it is the round on the organizer's
 * screen. An earlier round's come after them as `UnfinishedGames`, the same three kinds with the
 * round they are in, so `"round" in blocker` tells the two apart.
 */
export type PairingBlocker =
  | { kind: "not-open"; status: NightLifecycle }
  | { kind: "not-swiss"; format: EventFormat }
  | { kind: "all-rounds-paired"; rounds: number }
  /** `sittingOut`, when there is anyone, is how many of those checked in asked to sit this round out. */
  | { kind: "too-few-players"; checkedIn: number; sittingOut?: number }
  /**
   * A night in sections starts only with two or more to pair in each: `playing` is
   * how many of round 1's would be in `section`, called `label`. Only round 1 is held up by it;
   * from round 2 a section's last player has the bye.
   */
  | { kind: "section-too-small"; section: number; label: string; playing: number }
  /**
   * A night in sections once round 1 is paired: each section pairs its own next
   * round, so the night as a whole pairs nothing. Each section is asked on its own.
   */
  | { kind: "paired-by-section" }
  | { kind: UnfinishedGames["kind"]; boards: number[] }
  | UnfinishedGames;

export interface ReadinessInput {
  status: NightLifecycle;
  format: EventFormat;
  /** The event's `settings`, as stored. A Swiss night's `rounds` is read from it. */
  settings: unknown;
  /** The highest round paired so far, 0 before the first. */
  roundsPaired: number;
  /** Every game of the night, in any round. The latest round's are those in round `roundsPaired`. */
  games: readonly NightGameStatus[];
  /** How many players are checked in. */
  checkedIn: number;
  /** How many of them asked to sit the next round out. Left out, nobody did. */
  sittingOut?: number;
  /**
   * A night in sections: each section, and how many in it would play the next
   * round. Left out for a night of one section.
   */
  sections?: readonly { number: number; label: string; playing: number }[];
  /**
   * A night in sections whose rounds are its sections': once round 1 is paired the
   * night as a whole pairs nothing, and each section is asked on its own. Left out, the night is
   * paired as a whole.
   */
  bySection?: boolean;
}

export interface Readiness {
  /** The rounds the night is planned for. Null for a format that does not say. */
  rounds: number | null;
  roundsPaired: number;
  /**
   * The round that would be paired next, or null when every planned round is paired, and on a
   * night in sections once each section pairs its own.
   */
  nextRound: number | null;
  canPair: boolean;
  /** Empty exactly when `canPair` is true. */
  blockers: PairingBlocker[];
}

/** `settings.rounds` of a Swiss night, or the default when it is missing. Null for the Ladder. */
export function plannedRounds(format: EventFormat, settings: unknown): number | null {
  if (format !== "swiss") return null;
  if (settings !== null && typeof settings === "object" && !Array.isArray(settings)) {
    const rounds = (settings as Record<string, unknown>).rounds;
    if (typeof rounds === "number" && Number.isInteger(rounds) && rounds > 0) return rounds;
  }
  // The database gives every Swiss night its rounds; this is for a row from before that rule.
  return DEFAULT_SWISS_ROUNDS;
}

export function pairingReadiness(input: ReadinessInput): Readiness {
  const rounds = plannedRounds(input.format, input.settings);
  const { roundsPaired, checkedIn } = input;
  if (input.bySection && roundsPaired > 0) {
    const status: PairingBlocker[] = input.status === "open" ? [] : [{ kind: "not-open", status: input.status }];
    return { rounds, roundsPaired, nextRound: null, canPair: false, blockers: [...status, { kind: "paired-by-section" }] };
  }
  const nextRound = rounds === null || roundsPaired < rounds ? roundsPaired + 1 : null;

  const blockers: PairingBlocker[] = [];
  if (input.status !== "open") blockers.push({ kind: "not-open", status: input.status });
  if (input.format !== "swiss") blockers.push({ kind: "not-swiss", format: input.format });
  if (rounds !== null && nextRound === null) blockers.push({ kind: "all-rounds-paired", rounds });
  const sittingOut = input.sittingOut ?? 0;
  if (checkedIn - sittingOut < 2) {
    blockers.push(sittingOut > 0 ? { kind: "too-few-players", checkedIn, sittingOut } : { kind: "too-few-players", checkedIn });
  } else if (roundsPaired === 0) {
    for (const { number, label, playing } of input.sections ?? []) {
      if (playing < 2) blockers.push({ kind: "section-too-small", section: number, label, playing });
    }
  }

  // The latest round first, by board alone, as it has always been named.
  const latest = input.games.filter((game) => game.round === roundsPaired);
  blockers.push(...unfinishedGames(latest).map(({ kind, boards }) => ({ kind, boards })));
  // Then every other round, with its number. An organizer can send an earlier round's game back to
  // no result after later rounds are paired, and the pairing reads every round, so that game holds
  // the next round up just as one in the latest round does.
  blockers.push(...unfinishedGames(input.games.filter((game) => game.round !== roundsPaired)));

  return { rounds, roundsPaired, nextRound, canPair: blockers.length === 0, blockers };
}

/**
 * Every game of the night that is not settled, round by round: nobody has reported it, it is held
 * by a dispute (`flagged`, a report from before reports were final at once), or it has a no-show claim nobody has
 * settled. With `disputes`, a game a player says is wrong is named too, though its result counts:
 * that is what closing the night asks, and pairing does not.
 */
export function unfinishedGames(games: readonly NightGameStatus[], { disputes = false }: { disputes?: boolean } = {}): UnfinishedGames[] {
  // Section by section on a night in sections, each round in order within it; a
  // game with no section comes first, as every game does on any other night.
  const rounds = [...new Map(games.map((game) => [`${game.section ?? 0} ${game.round}`, { section: game.section, round: game.round }])).values()].sort(
    (a, b) => (a.section ?? 0) - (b.section ?? 0) || a.round - b.round,
  );
  return rounds.flatMap(({ section, round }) => {
    const boardsWhere = (test: (game: NightGameStatus) => boolean) =>
      games
        .filter((game) => game.round === round && game.section === section && test(game))
        .map((game) => game.board)
        .sort((a, b) => a - b);
    const found: UnfinishedGames[] = [];
    const where = section === undefined ? {} : { section };
    const unreported = boardsWhere((game) => game.status === "pending" && !game.claimed);
    const disputed = boardsWhere((game) => game.status === "flagged" || (disputes && game.disputed === true && !game.claimed));
    const claimed = boardsWhere((game) => game.claimed);
    if (unreported.length > 0) found.push({ kind: "unreported", round, boards: unreported, ...where });
    if (disputed.length > 0) found.push({ kind: "disputed", round, boards: disputed, ...where });
    if (claimed.length > 0) found.push({ kind: "no-show-claim", round, boards: claimed, ...where });
    return found;
  });
}

/** One thing in the way of closing a night. */
export type ClosingBlocker =
  | { kind: "not-open"; status: NightLifecycle }
  | { kind: "not-swiss"; format: EventFormat }
  | { kind: "no-rounds" }
  | UnfinishedGames;

export interface ClosingInput {
  status: NightLifecycle;
  format: EventFormat;
  /** Every game of the night, in any round. */
  games: readonly NightGameStatus[];
  /** How many rounds were paired. */
  roundsPaired: number;
}

/**
 * Whether a night can be closed: it is an open Swiss night, at least one round was paired, and
 * every game of every round is settled, with no dispute waiting for an organizer.
 * Closing before the last planned round is allowed; the night ends with the rounds it reached.
 */
export function closingReadiness(input: ClosingInput): { canClose: boolean; blockers: ClosingBlocker[] } {
  const blockers: ClosingBlocker[] = [];
  if (input.status !== "open") blockers.push({ kind: "not-open", status: input.status });
  if (input.format !== "swiss") blockers.push({ kind: "not-swiss", format: input.format });
  if (input.roundsPaired === 0) blockers.push({ kind: "no-rounds" });
  blockers.push(...unfinishedGames(input.games, { disputes: true }));
  return { canClose: blockers.length === 0, blockers };
}
