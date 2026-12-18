// The club's edge functions in Supabase, behind the ClubFunctions seam. supabase-js sends the
// signed-in player's token with every call; the function checks it and their role itself.
import { FUNCTION_ERROR_CODES, type EventFormat, type NightLifecycle } from "@fscc/rules";
import { FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import {
  FunctionError,
  type CloseLadderNightAnswer,
  type ClosedNight,
  type ClosingBlocker,
  type LadderClosingBlocker,
  type LadderSeatingBlocker,
  type ClubFunctions,
  type FunctionErrorDetails,
  type NightStatus,
  type PairedRound,
  type PairingBlocker,
  type RecomputedNight,
  type SeatQuadsAnswer,
  type UnpairedRound,
  type UnseatQuadsAnswer,
} from "./functions";

type Client = SupabaseClient<Database>;

const LIFECYCLES: readonly unknown[] = ["draft", "open", "closed", "cancelled"] satisfies NightLifecycle[];
const FORMATS: readonly unknown[] = ["swiss", "ladder"] satisfies EventFormat[];

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value);
const isBoards = (value: unknown): value is number[] => Array.isArray(value) && value.every(isCount);
/** A round's number: rounds count from 1. */
const isRound = (value: unknown): value is number => isCount(value) && value >= 1;

const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === "string");

/** A blocker of one of the kinds the screens know, with the fields they read. */
function isBlocker(value: unknown): value is PairingBlocker | ClosingBlocker | LadderSeatingBlocker | LadderClosingBlocker {
  if (value === null || typeof value !== "object") return false;
  const blocker = value as Record<string, unknown>;
  switch (blocker.kind) {
    case "not-open":
      return LIFECYCLES.includes(blocker.status);
    case "not-swiss":
    case "not-ladder":
      return FORMATS.includes(blocker.format);
    // A Ladder night's: seated already, not seated yet, another night of the
    // season seated, and a quad tied for first waiting for its armageddon winner.
    case "seated":
    case "not-seated":
      return true;
    case "another-night-seated":
      return typeof blocker.eventId === "string" && typeof blocker.name === "string";
    case "armageddon":
      return isRound(blocker.quad) && isIds(blocker.tied);
    case "all-rounds-paired":
      return isCount(blocker.rounds);
    case "too-few-players":
      return isCount(blocker.checkedIn);
    case "section-too-small":
      return isCount(blocker.section) && typeof blocker.label === "string" && isCount(blocker.playing);
    case "no-rounds":
    case "paired-by-section":
      return true;
    case "unreported":
    case "disputed":
    case "no-show-claim":
      // Closing names the round of every such blocker. Pairing names it for an earlier round's
      // games and leaves it out for the latest round's. A round that is there must be a round.
      // On a night in sections a round is a section's, and says which.
      return (
        isBoards(blocker.boards) &&
        (blocker.round === undefined || isRound(blocker.round)) &&
        (blocker.section === undefined || isRound(blocker.section))
      );
    default:
      return false;
  }
}

/** A started game, as `cannot-unseat` names one: its round and board. */
function isGame(value: unknown): value is { round: number; board: number } {
  if (value === null || typeof value !== "object") return false;
  const game = value as Record<string, unknown>;
  return isRound(game.round) && isRound(game.board);
}

/**
 * What a refusal says beyond its code and message, keeping only what has the shape the screens
 * read. Anything else is dropped rather than passed on to crash a screen: the message still says
 * why.
 */
function refusalDetails(body: Record<string, unknown>): FunctionErrorDetails {
  const details: FunctionErrorDetails = {};
  if (Array.isArray(body.blockers) && body.blockers.every(isBlocker)) details.blockers = body.blockers;
  if (typeof body.scoringRule === "string") details.scoringRule = body.scoringRule;
  if (body.nextRound === null || isCount(body.nextRound)) details.nextRound = body.nextRound;
  if (isCount(body.latestRound)) details.latestRound = body.latestRound;
  if (isBoards(body.boards)) details.boards = body.boards;
  if (typeof body.status === "string") details.status = body.status;
  if (Array.isArray(body.games) && body.games.every((game: unknown) => isGame(game))) details.games = body.games;
  // The database's own refusal, passed on by a function that wrote for the player.
  if (typeof body.sqlState === "string") details.sqlState = body.sqlState;
  if (typeof body.detail === "string") details.detail = body.detail;
  if (typeof body.hint === "string") details.hint = body.hint;
  return details;
}

/** A function's refusal as a FunctionError, keeping its code when it sent one. */
async function refusal(error: unknown): Promise<FunctionError> {
  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response;
    try {
      const parsed: unknown = await response.json();
      const body: Record<string, unknown> =
        parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
      const code = FUNCTION_ERROR_CODES.find((known) => known === body.error) ?? "server-error";
      const message = typeof body.message === "string" ? body.message : `The server answered ${response.status}.`;
      // Whatever else the refusal said: the boards holding a round up, the round that is next.
      return new FunctionError(code, message, refusalDetails(body));
    } catch {
      return new FunctionError("server-error", `The server answered ${response.status}.`);
    }
  }
  // The request never got an answer from the function: offline, or the function is not deployed.
  return new FunctionError("unreachable", "Could not reach the server. Check the connection and try again.");
}

/**
 * Calls one of the club's functions with the signed-in player's token, as supabase-js sends it, and
 * answers its JSON, or throws its refusal as a FunctionError.
 */
export async function callFunction<T>(client: Client, name: string, body: Record<string, unknown>): Promise<T> {
  const result = await client.functions.invoke<T>(name, { body });
  // supabase-js types the error as `any`; it is one of its three Functions*Error classes.
  const error: unknown = result.error;
  if (error) throw await refusal(error);
  return result.data as T;
}

export function supabaseFunctions(client: Client): ClubFunctions {
  const invoke = <T>(name: string, body: Record<string, unknown>) => callFunction<T>(client, name, body);

  return {
    nightStatus: (eventId) => invoke<NightStatus>("night-status", { eventId }),
    // The choice of a round robin is sent only when it is made, so a plain pairing asks as it always did.
    pairRound: (eventId, round, options) =>
      invoke<PairedRound>("pair-round", {
        eventId,
        round,
        ...(options?.roundRobin ? { roundRobin: true } : {}),
        ...(options?.section === undefined ? {} : { section: options.section }),
      }),
    unpairRound: (eventId, round, section) =>
      invoke<UnpairedRound>("unpair-round", { eventId, round, ...(section === undefined ? {} : { section }) }),
    closeNight: (eventId) => invoke<ClosedNight>("close-night", { eventId }),
    recomputeStandings: (eventId) => invoke<RecomputedNight>("recompute-standings", { eventId }),
    // A Ladder night: seated, its seating taken back, and closed with the armageddon winners.
    seatQuads: (eventId) => invoke<SeatQuadsAnswer>("seat-quads", { eventId }),
    unseatQuads: (eventId) => invoke<UnseatQuadsAnswer>("seat-quads", { eventId, undo: true }),
    // The winners are sent only when there are any, so a close with none asks as a Swiss close does.
    closeLadderNight: (eventId, armageddon) =>
      invoke<CloseLadderNightAnswer>("close-night", { eventId, ...(armageddon.length > 0 ? { armageddon: [...armageddon] } : {}) }),
  };
}
