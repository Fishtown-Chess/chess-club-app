// Can the next round of a night be paired, and if not, why not.
//
// The rule itself is pairingReadiness() in packages/rules, so the demo in the browser runs the same
// one. This adds what the functions answer with: the night's id and name and how many are checked
// in. `night-status` answers with it so the organizer's screen can say what is in the way, and
// `pair-round` refuses on it, so the button and the function never disagree.
import {
  type EventFormat,
  type NightLifecycle,
  type NightPairingStatus,
  type NightStatusAnswer,
  type PairingBlocker,
  pairingReadiness,
  type ReportStatus,
} from "../../../packages/rules/src/index.ts";

export type { EventFormat };
export type EventStatus = NightLifecycle;
export type ResultStatus = ReportStatus;
export type Blocker = PairingBlocker;

export interface NightInput {
  event: { id: string; name: string; status: EventStatus; format: EventFormat; settings: unknown };
  /** Every round of the night: its number. */
  rounds: readonly { id: string; number: number }[];
  /**
   * Every game of the night, with the number of its round. An organizer can send an earlier round's
   * game back to no result, and the pairing reads every round, so every round is checked.
   */
  games: readonly { id: string; round: number; board: number; resultStatus: ResultStatus }[];
  /** Ids of games, in any round, with a no-show claim nobody has settled. */
  pendingClaimGameIds: readonly string[];
  /** How many players are checked in. */
  checkedIn: number;
  /** How many of them asked to sit the next round out. Left out, nobody did. */
  sittingOut?: number;
  /**
   * Before round 1 of a night in sections: each section and how many in it would
   * play. Left out for a night of one section, and after round 1.
   */
  sections?: readonly { number: number; label: string; playing: number }[];
  /**
   * A night in sections once round 1 is paired: each section pairs its own rounds,
   * so the night as a whole pairs nothing. Left out otherwise, and for one section's part of it.
   */
  bySection?: boolean;
}

/**
 * What night-status and pair-round decide on. The shape is the functions' contract with the web
 * app, written once in packages/rules.
 */
export type NightStatus = NightPairingStatus;

/** What night-status answers with: the status, and who would get the bye if the round were paired now. */
export type { NightStatusAnswer };

export function nightStatus(input: NightInput): NightStatus {
  const { event, checkedIn } = input;
  const claimed = new Set(input.pendingClaimGameIds);
  const readiness = pairingReadiness({
    status: event.status,
    format: event.format,
    settings: event.settings,
    roundsPaired: input.rounds.reduce((highest, round) => Math.max(highest, round.number), 0),
    games: input.games.map((game) => ({
      round: game.round,
      board: game.board,
      status: game.resultStatus,
      claimed: claimed.has(game.id),
    })),
    checkedIn,
    ...(input.sittingOut ? { sittingOut: input.sittingOut } : {}),
    ...(input.sections ? { sections: input.sections } : {}),
    ...(input.bySection ? { bySection: true } : {}),
  });
  return {
    eventId: event.id,
    name: event.name,
    status: event.status,
    format: event.format,
    rounds: readiness.rounds,
    roundsPaired: readiness.roundsPaired,
    nextRound: readiness.nextRound,
    checkedIn,
    canPair: readiness.canPair,
    blockers: readiness.blockers,
  };
}
