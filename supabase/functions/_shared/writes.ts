// The writes the functions make as the person who asked.
//
// A result, a settled claim or dispute, a sign-up and a change to a night used to be the browser's
// own writes. Each now goes through a function, which calls a service-role SQL function (`*_as`)
// that writes as that person, so the database's policies and triggers decide exactly as they did.
// What the database refuses, it refuses here too: the answer is 409 `refused` with the refusal's
// SQLSTATE, message, detail and hint, so the app says it as it said the browser's.
//
// Then, for a write that can finish a round, the next round: when the write made it ready, it is
// paired at once with pair-round's own code, as the night's organizer (scheduleActor()). A pairing
// that cannot go ahead (too few in the room, the night moved meanwhile) leaves the write as it is
// and says why, for an organizer to pair by hand.
import type { Database } from "../../../apps/web/src/lib/database.types.ts";
import { type Caller, type Client, scheduleActor } from "./auth.ts";
import { HttpError } from "./http.ts";
import type { NextRoundAfterWrite } from "../../../packages/rules/src/index.ts";
import { pairRound } from "../pair-round/pair.ts";

type Enums = Database["public"]["Enums"];

/** Every result a game can have, as the database writes it. */
export const GAME_RESULTS = [
  "1-0",
  "0-1",
  "1/2-1/2",
  "+/-",
  "-/+",
  "-/-",
] as const satisfies readonly Enums["game_result"][];

/** Every state a game's result can be in. */
export const RESULT_STATUSES = ["pending", "submitted", "flagged", "final"] as const satisfies readonly Enums[
  "result_status"
][];

/** Every state a night can be in. */
export const EVENT_STATUSES = ["draft", "open", "closed", "cancelled"] as const satisfies readonly Enums[
  "event_status"
][];

/** An error from the database, as supabase-js gives it. */
interface DatabaseError {
  code?: string | null;
  message: string;
  details?: string | null;
  hint?: string | null;
}

/** A refusal from the database, passed on as the function's own. */
export function refusedBy(error: DatabaseError): HttpError {
  return new HttpError("refused", error.message, {
    sqlState: error.code ?? null,
    ...(error.details ? { detail: error.details } : {}),
    ...(error.hint ? { hint: error.hint } : {}),
  });
}

/**
 * The answer of a `*_as` SQL function, or its refusal as `refused`. A database that answers with
 * nothing is a mismatch between a function and its migration, so it throws.
 */
export async function writeAs<T>(name: string, call: PromiseLike<{ data: unknown; error: DatabaseError | null }>) {
  const { data, error } = await call;
  if (error) throw refusedBy(error);
  if (data === null || data === undefined) throw new Error(`${name}() answered nothing.`);
  return data as T;
}

/** The round a write made ready to pair, as the `*_as` functions name it (round_ready_to_pair()). */
export interface Due {
  eventId: string;
  round: number;
  section?: number;
}

/** Whether a value is a `Due`, as the database writes it. */
export function isDue(value: unknown): value is Due {
  if (value === null || typeof value !== "object") return false;
  const due = value as Record<string, unknown>;
  return typeof due.eventId === "string" && Number.isInteger(due.round) &&
    (due.section === undefined || due.section === 1 || due.section === 2);
}

/** How the next round is paired: pairRound(), or a stand-in in a unit test. */
export type Pairer = (
  admin: Client,
  caller: Caller,
  eventId: string,
  round: number,
  roundRobin: boolean,
  section?: number,
) => Promise<unknown>;

/** Who a round that starts by itself is paired as: scheduleActor(), or a stand-in in a unit test. */
export type Actor = (admin: Client, eventId: string) => Promise<Caller>;

/**
 * Pairs the round a write made ready, as the night's organizer, and says how it
 * went; null when the write made nothing ready. Never throws: the write is already done, and the
 * person who made it is told it went in. A refusal the organizer would read on the night's page
 * comes back as its code; anything else is logged and said as `server-error`.
 */
export async function pairWhatIsDue(
  admin: Client,
  due: unknown,
  pair: Pairer = pairRound,
  actor: Actor = scheduleActor,
): Promise<NextRoundAfterWrite | null> {
  if (!isDue(due)) return null;
  const which = due.section === undefined ? {} : { section: due.section };
  try {
    await pair(admin, await actor(admin, due.eventId), due.eventId, due.round, false, due.section);
    return { paired: true, round: due.round, ...which };
  } catch (error) {
    if (error instanceof HttpError) {
      console.warn(`Round ${due.round} of ${due.eventId} was ready but not paired: ${error.code}, ${error.message}`);
      return { paired: false, round: due.round, ...which, reason: error.code };
    }
    console.error(`Round ${due.round} of ${due.eventId} was ready but pairing it failed:`, error);
    return { paired: false, round: due.round, ...which, reason: "server-error" };
  }
}
