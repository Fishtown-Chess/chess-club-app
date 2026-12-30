// Sending the calendar emails a write queued.
//
// The database's triggers queue them in email_outbox. Each function whose write can queue one
// (sign-up, save-night) sends what is due once its write is done, without making the person wait
// for it, and an organizer's "Send now" (send-emails) sends at once. Only a reminder before a
// meetup, for a club that has turned it on, has no write to go with: the database's job that queues
// it asks emails-due for the send. A send takes every due email, twenty at a time until none is left,
// and not only the ones its own write queued, so one that failed earlier and is due again goes with it. Without a RESEND_API_KEY function secret nothing is
// taken and every email stays queued.
import type { Client } from "./auth.ts";
import { appUrl, functionsUrl } from "./calendar.ts";
import { readClub } from "./club.ts";
import {
  type DueEmail,
  type Mailer,
  type Outbox,
  resendMailer,
  type RunReport,
  sendDueEmails,
} from "../send-emails/send.ts";

type Env = Pick<typeof Deno.env, "get">;

/** The outbox: claim_calendar_emails() and finish_calendar_email() in the database. */
export function outboxOf(admin: Client): Outbox {
  return {
    async claim(limit) {
      const { data, error } = await admin.rpc("claim_calendar_emails", { p_limit: limit });
      if (error) throw error;
      return (data ?? []) as unknown as DueEmail[];
    },
    async finish(id, problem, retry) {
      const { error } = await admin.rpc("finish_calendar_email", {
        p_id: id,
        p_error: problem ?? undefined,
        p_retry: retry,
      });
      if (error) throw error;
    },
  };
}

let saidNoKey = false;

/** Resend, with the function secret, or null without it (said in the log once per instance). */
export function mailerFrom(env: Env = Deno.env): Mailer | null {
  const key = env.get("RESEND_API_KEY");
  if (!key && !saidNoKey) {
    console.warn("RESEND_API_KEY is not set, so calendar emails stay queued until it is.");
    saidNoKey = true;
  }
  return key ? resendMailer(key) : null;
}

/** Sends what is due now, and says how it went. */
export async function sendQueuedEmails(admin: Client, env: Env = Deno.env): Promise<RunReport> {
  const club = await readClub(admin);
  const places = { app: appUrl(env, club), functions: functionsUrl(env), club };
  return await sendDueEmails(outboxOf(admin), mailerFrom(env), places);
}

/** The edge runtime's way to finish work after the answer has gone, where there is one. */
interface Runtime {
  waitUntil(promise: Promise<unknown>): void;
}

/**
 * Sends what is due once the answer has gone, so nobody waits on Resend, where the runtime can (on
 * Supabase, `EdgeRuntime.waitUntil`); otherwise before answering. A failure is logged and changes
 * nothing for the write: the email stays queued for the next send.
 */
export async function sendSoon(admin: Client, runtime: Runtime | undefined = edgeRuntime()): Promise<void> {
  const sending = (async () => {
    const { data, error } = await admin.rpc("calendar_emails_due");
    if (error) throw error;
    if ((data ?? 0) === 0) return;
    await sendQueuedEmails(admin);
  })().catch((error: unknown) => console.error("Sending calendar emails failed; they stay queued:", error));
  if (runtime) runtime.waitUntil(sending);
  else await sending;
}

function edgeRuntime(): Runtime | undefined {
  return (globalThis as { EdgeRuntime?: Runtime }).EdgeRuntime;
}
