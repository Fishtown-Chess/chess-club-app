// From a night's rows to the next round's boards, and back. Pure: no database, so it is tested on
// its own. The pairing itself is pairNightRound() in packages/rules: Swiss pairing,
// or a round robin's schedule on a night an organizer chose one for. Reading the
// night the way the rules want it is in _shared/swiss.ts, which close-night shares.
import {
  isAccelerated,
  isPlayedResult,
  pairingRefusedMessage,
  pairNightRound,
  pairSection,
  pairSectionedRound,
  type RoundPairing,
  type SectionPairings,
  SwissPairingError,
} from "../../../packages/rules/src/index.ts";
import { HttpError } from "../_shared/http.ts";
import { type NightState, roundSection, sectionState } from "../_shared/night-state.ts";
import {
  historyOf,
  isRequestedBye,
  pairingsOf,
  playersFor,
  type SectionPlan,
  sectionPlan,
  waitingByes,
} from "../_shared/swiss.ts";

/**
 * One board as write_paired_round() takes it. `black` is null for the bye, and for a requested bye,
 * which also has `requested: true`. A type rather than an interface so that it is
 * plain JSON to the generated database types.
 */
export type PlannedBoard = {
  board: number;
  white: string;
  black: string | null;
  requested?: true;
  /** On a night in sections, the board's section: 1 the top. Left out otherwise. */
  section?: number;
};

/** The next round as it is written: how it was paired, and its boards. */
export interface PlannedRound {
  pairing: RoundPairing;
  boards: PlannedBoard[];
}

/** A round as the functions answer with it. */
export interface RoundView {
  id: string;
  number: number;
  /**
   * On a night in sections, the section whose round this is: from round 2 each
   * section pairs its own. Left out for the night's round, and for round 1 of a night in sections,
   * which is both sections' at once, each board naming its own.
   */
  section?: number;
  /** How the round was paired: by Swiss pairing, or from a round robin's schedule. */
  pairing: RoundPairing;
  boards: {
    board: number;
    gameId: string;
    whiteId: string;
    /** Null for the bye and for a requested bye. */
    blackId: string | null;
    /** Nobody across the board: the odd-room bye, or a requested bye. */
    bye: boolean;
    /** A requested bye: no points, where the odd-room bye is a full one. */
    requested: boolean;
    /** These two have already played each other tonight. */
    rematch: boolean;
    /** On a night in sections, the board's section: 1 the top. Left out otherwise. */
    section?: number;
  }[];
}

/**
 * The next round: its boards from the top, then the bye when the room is odd, then a board for
 * each player sitting the round out by request, and how it was paired. `roundRobin`
 * is the organizer asking for a round robin, which only round 1 can be. A later round follows the
 * night: from the schedule while the night is a round robin and the room is the one round 1 was
 * paired for, and nobody sits it out, and by Swiss pairing otherwise. A night whose settings turn on
 * accelerated pairings has them in rounds 1 and 2 of Swiss pairing. On a night in
 * sections round 1 is both sections', and `section` names the section whose next
 * round this is from round 2.
 */
export function planRound(
  state: NightState,
  ratings: ReadonlyMap<string, number>,
  totalRounds: number,
  roundRobin = false,
  section?: number,
): PlannedRound {
  const requests = waitingByes(state);
  const accelerated = isAccelerated(state.event.settings);
  const plan = sectionPlan(state, ratings);
  if (plan !== null) return planSectionedRound(state, ratings, totalRounds, plan, roundRobin, section);
  const { pairing, boards, bye, requestedByes } = pairNightRound(playersFor(state, ratings), historyOf(state), {
    totalRounds,
    pairings: pairingsOf(state),
    ...(roundRobin ? { roundRobin } : {}),
    ...(requests.length > 0 ? { byeRequests: requests } : {}),
    ...(accelerated ? { accelerated } : {}),
  });
  const planned: PlannedBoard[] = boards.map(({ board, white, black }) => ({ board, white, black }));
  if (bye !== null) planned.push({ board: planned.length + 1, white: bye, black: null });
  for (const player of requestedByes) {
    planned.push({ board: planned.length + 1, white: player, black: null, requested: true });
  }
  return { pairing, boards: planned };
}

/**
 * The next round of a night in sections: round 1 for both
 * sections at once, or from round 2 the next round of `section` alone, each section paired on its
 * own and its boards numbered from 1: its games from the top, then its bye, then everyone in it
 * sitting the round out by request, every board naming its section. A night in sections is never a
 * round robin: asked for one, it refuses as the rules refuse what they cannot pair.
 */
function planSectionedRound(
  state: NightState,
  ratings: ReadonlyMap<string, number>,
  totalRounds: number,
  plan: SectionPlan,
  roundRobin: boolean,
  section?: number,
): PlannedRound {
  if (roundRobin) throw new SwissPairingError("round-robin-sectioned", "A meetup in sections is not a round robin.");
  const accelerated = isAccelerated(state.event.settings) ? { accelerated: true } : {};
  let parts: SectionPairings[];
  if (section === undefined) {
    const requests = waitingByes(state);
    parts = pairSectionedRound(playersFor(state, ratings), historyOf(state), plan.sectionOf, plan.sections, {
      totalRounds,
      ...(requests.length > 0 ? { byeRequests: requests } : {}),
      ...accelerated,
    });
  } else {
    // The section's own requested byes, for its own next round.
    const requests = waitingByes(sectionState(state, plan, section));
    parts = [
      pairSection(playersFor(state, ratings), historyOf(state), plan.sectionOf, section, {
        totalRounds,
        ...(requests.length > 0 ? { byeRequests: requests } : {}),
        ...accelerated,
      }),
    ];
  }
  const planned: PlannedBoard[] = [];
  for (const { section, boards, bye, requestedByes } of parts) {
    const own: Omit<PlannedBoard, "board" | "section">[] = [
      ...boards.map(({ white, black }) => ({ white, black })),
      ...(bye === null ? [] : [{ white: bye, black: null }]),
      ...requestedByes.map((player) => ({ white: player, black: null, requested: true as const })),
    ];
    own.forEach((board, index) => planned.push({ board: index + 1, ...board, section }));
  }
  return { pairing: "swiss", boards: planned };
}

/**
 * The next round's boards as the night would pair them now, with nobody asking for a round robin,
 * and requested byes honoured: on a night in sections, from round 2 `section`'s.
 */
export function planBoards(
  state: NightState,
  ratings: ReadonlyMap<string, number>,
  totalRounds: number,
  section?: number,
): PlannedBoard[] {
  return planRound(state, ratings, totalRounds, false, section).boards;
}

/**
 * planRound() for pair-round, with a refusal from the rules answered as the function's own
 * `cannot-pair`. nightStatus() is meant to say no before the rules have to; if a night ever gets
 * past it that the rules will not pair, the organizer reads what is wrong rather than a 500, which
 * the screen can only show as a lost connection. A round robin asked for that does not fit the
 * room is refused the same way: it is never quietly paired as a Swiss. The sentence is written
 * once in packages/rules, where the demo finds it too. The rules' own message, which names the
 * players, goes to the log.
 */
export function planRoundOrRefuse(
  state: NightState,
  ratings: ReadonlyMap<string, number>,
  totalRounds: number,
  number: number,
  roundRobin = false,
  section?: number,
): PlannedRound {
  try {
    return planRound(state, ratings, totalRounds, roundRobin, section);
  } catch (error) {
    if (!(error instanceof SwissPairingError)) throw error;
    console.error(`The rules would not pair round ${number} of ${state.event.id}: ${error.message}`);
    throw new HttpError("cannot-pair", pairingRefusedMessage(number, error.problem), {
      blockers: [],
      nextRound: number,
      problem: error.problem,
    });
  }
}

/**
 * A round of the night as the functions answer with it, or null when it is not there. On a night in
 * sections `section` names the section's round; without it, the round of that number
 * of every section, as round 1 is paired for both at once.
 */
export function viewRound(state: NightState, number: number, section?: number): RoundView | null {
  const rounds = state.rounds.filter((candidate) =>
    candidate.number === number && (section === undefined || roundSection(state, candidate) === section)
  );
  const round = rounds[0];
  if (!round) return null;
  const ids = new Set(rounds.map((candidate) => candidate.id));
  const sectionNumber = new Map((state.sections ?? []).map((section) => [section.id, section.number]));
  const earlier = state.games.filter((game) => game.round < number && isPlayedResult(game.result));
  const met = (a: string, b: string) =>
    earlier.some((game) => (game.whiteId === a && game.blackId === b) || (game.whiteId === b && game.blackId === a));
  return {
    id: round.id,
    number,
    ...(section === undefined ? {} : { section }),
    pairing: round.pairing,
    boards: state.games
      .filter((game) => ids.has(game.roundId))
      .map((game) => ({
        board: game.board,
        gameId: game.id,
        whiteId: game.whiteId,
        blackId: game.blackId,
        bye: game.blackId === null,
        requested: isRequestedBye(game),
        rematch: game.blackId !== null && met(game.whiteId, game.blackId),
        ...(game.sectionId && sectionNumber.has(game.sectionId) ? { section: sectionNumber.get(game.sectionId)! } : {}),
      })),
  };
}
