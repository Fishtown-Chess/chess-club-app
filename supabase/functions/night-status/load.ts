// Reads one night for night-status. Kept apart from index.ts, which only serves, so the tests can
// call it against the local database without starting a server.
import {
  DEFAULT_INITIAL_RATING,
  type NightSectionStatus,
  type RoundRobinStatus,
  roundRobinStatus,
  splitRating,
} from "../../../packages/rules/src/index.ts";
import type { Client } from "../_shared/auth.ts";
import { ladderNightStatus } from "../_shared/ladder.ts";
import { type NightStatus, nightStatus, type NightStatusAnswer } from "../_shared/night.ts";
import {
  loadNightState,
  loadRatingsAtStart,
  type NightState,
  pairsBySection,
  sectionState,
  sittingOutNext,
  statusInput,
} from "../_shared/night-state.ts";
import { historyOf, pairingsOf, playersFor, sectionPlan, waitingByes } from "../_shared/swiss.ts";
import { planBoards, type PlannedBoard } from "../pair-round/plan.ts";

export async function loadNightStatus(admin: Client, eventId: string): Promise<NightStatusAnswer> {
  const state = await loadNightState(admin, eventId);
  // A night in sections is answered by sectionsNow(), which reads the ratings itself.
  if (state.event.format === "swiss" && splitRating(state.event.settings) !== null) {
    return await sectionsNow(admin, state);
  }
  const status = nightStatus(statusInput(state));
  // Who has asked to sit a round out: read straight from the night, so it is
  // answered even when the rest of the preview cannot be worked out.
  const answer: NightStatusAnswer = {
    ...status,
    ...(await ifPairedNow(admin, state, status)),
    byeRequests: waitingByes(state),
  };
  // A Ladder night is seated and closed rather than paired: where it stands with
  // that. Other nights answer as before, without the field.
  if (state.event.format === "ladder") answer.ladder = await ladderNightStatus(admin, state);
  return answer;
}

/**
 * What pairing the next round now would mean, on top of the status: who would sit out with the
 * bye, and where the night stands with the round robin.
 *
 * The bye is from the same planBoards() pair-round writes, from the same reads, so with the same
 * check-ins and results the two agree. The seeding also reads club ratings, which a correction to
 * an earlier night can change in between; the screen asks again often enough to catch that.
 *
 * Both are a courtesy on top of the status. If they cannot be worked out, because the rules will
 * not pair a night the checks let through or the ratings cannot be read, the status is still
 * answered, with no bye named and nothing said about a round robin: the organizer's page needs it
 * to say anything about pairing at all. pair-round then says what is wrong when it is asked.
 */
async function ifPairedNow(
  admin: Client,
  state: NightState,
  status: NightStatus,
): Promise<Pick<NightStatusAnswer, "nextBye" | "roundRobin">> {
  // Ratings are read only when there is a bye to name, as before the round robin. That is also the
  // one time the round robin needs them: to say who would sit out round 1 of one on offer. Every
  // other answer about a round robin comes from the rounds and who is checked in.
  // Those sitting the round out by request are not in it, so they decide whether the room is odd.
  const odd = status.canPair && (state.checkedIn.length - sittingOutNext(state).length) % 2 === 1;
  let ratings: ReadonlyMap<string, number> = new Map();
  if (odd) {
    try {
      ratings = await loadRatingsAtStart(admin, state);
    } catch (error) {
      console.error(`Could not read the ratings to work out who would get the bye in ${state.event.id}`, error);
      return { nextBye: null, roundRobin: null };
    }
  }
  return {
    nextBye: odd ? byeIfPairedNow(state, ratings, status.rounds!) : null,
    roundRobin: roundRobinNow(state, ratings, status),
  };
}

/**
 * night-status for a Swiss night in sections: the status, with round 1 held until
 * each section has two to pair, and each section with who is in it and who would have its bye. From
 * round 2 each section pairs its own rounds, so the night as a whole says
 * `paired-by-section`, and each section its own next round, what holds it up, and its bye. No round
 * robin is on offer: a night in sections is a Swiss in each. Who is in which section needs the club
 * ratings; if they cannot be read the status is answered with no sections said, as the bye is for
 * any other night.
 */
async function sectionsNow(admin: Client, state: NightState): Promise<NightStatusAnswer> {
  let ratings: ReadonlyMap<string, number> | null = null;
  try {
    ratings = await loadRatingsAtStart(admin, state);
  } catch (error) {
    console.error(`Could not read the ratings to place the sections of ${state.event.id}`, error);
  }
  const status = nightStatus(statusInput(state, ratings ?? undefined));
  const answer: NightStatusAnswer = {
    ...status,
    nextBye: null,
    roundRobin: null,
    byeRequests: waitingByes(state),
    sections: null,
  };
  const plan = ratings ? sectionPlan(state, ratings) : null;
  if (ratings === null || plan === null) return answer;
  /** Who would have the section's bye if `boards` were paired now. */
  const byeIn = (boards: readonly PlannedBoard[], number: number) =>
    boards.find((board) => board.section === number && board.black === null && !board.requested)?.white ?? null;
  /** The boards pairing now would give, or none when they cannot be worked out. */
  const boardsNow = (rounds: number, section?: number): PlannedBoard[] => {
    try {
      return planBoards(state, ratings, rounds, section);
    } catch (error) {
      console.error(`Could not work out who would get the byes in ${state.event.id}`, error);
      return [];
    }
  };
  const seeded = [...state.checkedIn].sort((a, b) =>
    (ratings.get(b) ?? DEFAULT_INITIAL_RATING) - (ratings.get(a) ?? DEFAULT_INITIAL_RATING) || (a < b ? -1 : 1)
  );
  const bySection = pairsBySection(state);
  // Round 1 is the whole room's: each section's next round is the night's.
  const roundOne = !bySection && status.canPair ? boardsNow(status.rounds!) : [];
  const waiting: NightStatusAnswer["byeRequests"] = [];
  answer.sections = plan.sections.map(({ number, label }): NightSectionStatus => {
    const players = seeded.filter((id) => plan.sectionOf.get(id) === number);
    if (!bySection) {
      const { roundsPaired, nextRound, canPair, blockers } = status;
      return { number, label, players, nextBye: byeIn(roundOne, number), roundsPaired, nextRound, canPair, blockers };
    }
    const part = sectionState(state, plan, number);
    waiting.push(...waitingByes(part));
    const own = nightStatus(statusInput(part));
    const { roundsPaired, nextRound, canPair, blockers } = own;
    const nextBye = canPair ? byeIn(boardsNow(own.rounds!, number), number) : null;
    return { number, label, players, nextBye, roundsPaired, nextRound, canPair, blockers };
  });
  // Each section's requested byes wait for its own next rounds.
  if (bySection) {
    answer.byeRequests = waiting.sort((a, b) =>
      a.round - b.round || (a.player < b.player ? -1 : a.player > b.player ? 1 : 0)
    );
  }
  return answer;
}

/** Who would sit out with the bye if the next round were paired now, with nobody asking for a round robin. */
function byeIfPairedNow(state: NightState, ratings: ReadonlyMap<string, number>, totalRounds: number): string | null {
  try {
    const boards = planBoards(state, ratings, totalRounds);
    return boards.find((board) => board.black === null)?.white ?? null;
  } catch (error) {
    console.error(`Could not work out who would get the bye in ${state.event.id}`, error);
    return null;
  }
}

/**
 * Where an open Swiss night with a round still to pair stands with the round robin: on offer
 * before round 1, the next round coming from its schedule, or ended and why. Null for any other
 * night, and when there is nothing to say.
 */
function roundRobinNow(
  state: NightState,
  ratings: ReadonlyMap<string, number>,
  status: NightStatus,
): RoundRobinStatus | null {
  if (status.status !== "open" || status.rounds === null || status.nextRound === null) return null;
  return roundRobinStatus(
    playersFor(state, ratings),
    historyOf(state),
    pairingsOf(state),
    status.rounds,
    waitingByes(state),
  );
}
