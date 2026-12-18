// Writing to a night that may change underneath.
//
// A function that changes a night reads it, decides, and hands the write to a SQL function that
// checks again under a lock on the night. When the SQL function refuses for a reason the night
// itself can explain (it changed meanwhile, or no longer allows what was asked), the function reads
// the night again and decides afresh, so the organizer gets the plain answer from the checks here
// rather than the database's. After a few tries it gives up with `busy`.
import { HttpError } from "./http.ts";

/**
 * The SQLSTATEs the club's SQL functions refuse with. Pairing and unpairing, closing and rewriting a
 * night's results, removing a player, and a banned player.
 */
export const FSC = {
  /** The night changed while the work was being done: read it again and retry. */
  NIGHT_CHANGED: "FSC01",
  /**
   * Something is not settled: the round before is not finished (pairing), the round has started
   * (unpairing), or a game of the night is not settled or nothing was paired (closing, rewriting).
   */
  NOT_SETTLED: "FSC02",
  /** Not the next round, past the night's planned rounds, or not the latest round. */
  WRONG_ROUND: "FSC03",
  /**
   * The night is not one this can be done to: not an open Swiss night (pairing, closing), not open
   * (unpairing), not closed (rewriting).
   */
  WRONG_NIGHT: "FSC04",
  /** The player to remove is in a night that is still open. */
  PLAYER_IN_OPEN_NIGHT: "FSC05",
  /** The player to remove is an admin. */
  PLAYER_IS_ADMIN: "FSC06",
  /**
   * A ban refused a player: they were banned between the read and
   * the write, and the ban took their check-in away, so reading the night again leaves them out.
   */
  PLAYER_BANNED: "FSB01",
} as const;

export type FscCode = typeof FSC[keyof typeof FSC];

/** How many times to read the night again when it changes while it is being written. */
export const ATTEMPTS = 3;

/** An error from the database, as supabase-js gives it. */
export interface SqlError {
  code?: string | null;
  message: string;
}

/** What an RPC call answers with, as far as this needs. */
export interface RpcAnswer {
  data: unknown;
  error: SqlError | null;
}

/**
 * Makes the SQL function call and decodes its answer. A refusal with one of the codes the night can
 * explain starts the attempt again; any other error is thrown as it is.
 */
export type Write = <T>(call: PromiseLike<RpcAnswer>, decode: (data: unknown) => T) => Promise<T>;

/** Thrown by `write` to start the attempt again. Never leaves `retryWhileTheNightMoves`. */
class NightMoved {
  constructor(readonly error: SqlError) {}
}

/**
 * Runs `attempt` until it finishes, up to `ATTEMPTS` times. Each attempt reads the night, checks it
 * and writes through `write`. When the write is refused with one of `retryOn`, the next attempt
 * starts; after the last, the last refusal is logged and the request is refused with `busy` and the
 * sentence given.
 */
export async function retryWhileTheNightMoves<T>(
  options: { retryOn: readonly FscCode[]; busy: string },
  attempt: (write: Write) => Promise<T>,
): Promise<T> {
  const retryOn = new Set<string>(options.retryOn);
  const write: Write = async (call, decode) => {
    const { data, error } = await call;
    if (error) {
      if (error.code && retryOn.has(error.code)) throw new NightMoved(error);
      throw error;
    }
    return decode(data);
  };
  let last: SqlError | null = null;
  for (let tries = 1; tries <= ATTEMPTS; tries++) {
    try {
      return await attempt(write);
    } catch (thrown) {
      if (!(thrown instanceof NightMoved)) throw thrown;
      last = thrown.error;
    }
  }
  console.error(`The meetup kept changing: ${ATTEMPTS} attempts refused, the last with`, last);
  throw new HttpError("busy", options.busy);
}

/**
 * A decoder for a SQL function's answer that should be an object with a boolean `field`, such as
 * `{ created }`. Anything else is a mismatch between the function and its migration, so it throws.
 */
export function booleanAnswer(sqlFunction: string, field: string): (data: unknown) => boolean {
  return (data) => {
    const value = data !== null && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)[field]
      : undefined;
    if (typeof value !== "boolean") {
      throw new Error(`${sqlFunction}() answered ${JSON.stringify(data)}, not an object with a boolean ${field}.`);
    }
    return value;
  };
}
