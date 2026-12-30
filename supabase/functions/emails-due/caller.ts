// Who may ask emails-due for a send: any signed-in member, or the database's own reminders job.
// Kept apart from index.ts so the unit tests can hand it a fake identity and a fake key check.
import { type Identity, requireSignedIn } from "../_shared/auth.ts";
import { HttpError } from "../_shared/http.ts";

/** Asks the database whether a key is the one its reminders job shows (email_timer_key_is()). */
export type TimerKeyCheck = (key: string) => Promise<boolean>;

/** The key the request shows, if it shows one. A member's request has no body, or `{}`. */
async function timerKey(request: Request): Promise<string | null> {
  const body: unknown = await request.json().catch(() => null);
  const key = body !== null && typeof body === "object" ? (body as Record<string, unknown>).timer_key : undefined;
  return typeof key === "string" ? key : null;
}

/**
 * Lets the caller through, or refuses with a 401. A request that shows a timer key is the job's
 * or nobody's: a wrong key is refused even when a member's token comes with it, so a key is never
 * guessed at with a sign-in as cover. Anything else is a member's, as before.
 */
export async function requireMemberOrTimer(
  request: Request,
  identity: Identity,
  isTimerKey: TimerKeyCheck,
): Promise<"member" | "timer"> {
  const key = await timerKey(request);
  if (key === null) {
    await requireSignedIn(request, identity);
    return "member";
  }
  if (!(await isTimerKey(key))) throw new HttpError("not-signed-in", "Sign in first.");
  return "timer";
}
