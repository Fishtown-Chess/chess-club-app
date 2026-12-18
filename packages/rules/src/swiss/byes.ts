/**
 * Requested byes: a player who has to miss a round asks to
 * sit it out. It is a zero-point bye: no points on the night and no season points, so stepping out
 * is always free and never pays.
 *
 * What is here is when one can be asked for. The database's `request_bye()` keeps to the same rule
 * under a lock on the night, so it is what decides; the player's card, the organizer's page and the
 * demo ask this first, so they offer only what the database will take. The rule:
 *
 * - only on an open Swiss night, and only by, or for, a player who is checked in;
 * - for any round of the night that is not paired yet, the last included, as many as the player
 *   likes, whoever asks and whenever. A bye worth nothing gives nobody an edge, so the limits that
 *   came with a half-point bye (the first half of the night, never the last round, one a night)
 *   are gone.
 *
 * Asking twice for the same round is no second request. Taking one back is allowed until its round
 * is paired, by the player or an organizer.
 */
import type { EventFormat, PlayerId } from "../types.ts";
import type { NightLifecycle } from "./readiness.ts";

/** A request waiting for its round: who, and which round they will sit out. */
export interface ByeRequest {
  player: PlayerId;
  round: number;
}

/** Why a bye cannot be asked for. */
export type ByeRefusal =
  /** The night is not an open Swiss night. */
  | "not-open"
  /** The player is not checked in. A request belongs to a check-in. */
  | "not-checked-in"
  /** The round is paired already: someone may be sitting opposite. */
  | "round-paired"
  /** A round the night does not have. */
  | "not-a-bye-round";

export interface ByeAskInput {
  status: NightLifecycle;
  format: EventFormat;
  /** The rounds the night is planned for. */
  totalRounds: number;
  /** The highest round paired so far, 0 before the first. */
  roundsPaired: number;
  /** Whether the player is checked in. */
  checkedIn: boolean;
  /** The rounds the player has a requested bye for tonight, waiting or taken: not offered again. */
  had: readonly number[];
}

/** Why the player cannot ask for a bye for `round`, or null when they can. Asking again for a round they have is no refusal. */
export function byeRefusal(input: ByeAskInput, round: number): ByeRefusal | null {
  if (input.status !== "open" || input.format !== "swiss") return "not-open";
  if (!input.checkedIn) return "not-checked-in";
  if (!Number.isInteger(round) || round < 1 || round > input.totalRounds) return "not-a-bye-round";
  if (round <= input.roundsPaired) return "round-paired";
  return null;
}

/** The rounds the player could ask to sit out now, in order: every round not yet paired that they have not asked for. */
export function byeRoundsOpen(input: ByeAskInput): number[] {
  const rounds: number[] = [];
  for (let round = input.roundsPaired + 1; round <= input.totalRounds; round++) {
    if (!input.had.includes(round) && byeRefusal(input, round) === null) rounds.push(round);
  }
  return rounds;
}

/** Whether a request can still be taken back: its round is not paired yet. */
export function byeCanBeWithdrawn(request: Pick<ByeRequest, "round">, roundsPaired: number): boolean {
  return request.round > roundsPaired;
}

/** The players who have asked to sit out `round`, among those in `room`, in the order of `room`. */
export function sittingOut(requests: readonly ByeRequest[], round: number, room: readonly PlayerId[]): PlayerId[] {
  const asked = new Set(requests.filter((request) => request.round === round).map((request) => request.player));
  return room.filter((id) => asked.has(id));
}
