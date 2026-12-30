// The send-emails function's work: take what the outbox has due, build each
// email with the rules package, send it through Resend, and say how it went. Kept apart from
// index.ts so the unit tests can hand it a fake outbox and a fake Resend.
import {
  type CalendarEmail,
  cancelledEmail,
  movedEmail,
  movedInEmail,
  reminderEmail,
  seasonEmail,
  signupEmail,
} from "../../../packages/rules/src/index.ts";
import {
  feedUrl,
  nightFileUrl,
  type NightRow,
  toCalendarNight,
  unsubscribePageUrl,
  unsubscribeUrl,
} from "../_shared/calendar.ts";
import { fromHeader, type SendingClub } from "../_shared/club.ts";

/** One due email, as claim_calendar_emails() hands it over. */
export interface DueEmail {
  id: number;
  kind: "signup" | "season" | "moved" | "moved_in" | "cancelled" | "reminder";
  attempts: number;
  email: string;
  display_name: string | null;
  link_token: string | null;
  feed_token: string | null;
  payload: { was?: { starts_at: string; location: string | null; address: string | null } };
  night: NightRow | null;
  season: { id: string; name: string; nights: NightRow[] } | null;
}

/** The outbox: claim_calendar_emails() and finish_calendar_email() in the database. */
export interface Outbox {
  claim(limit: number): Promise<DueEmail[]>;
  /** Sent, with no error; or failed, to be tried again later when `retry`, or given up. */
  finish(id: number, error: string | null, retry: boolean): Promise<void>;
}

/** One email to one person, ready for the sender. */
export interface Message extends CalendarEmail {
  /** Who it is from: the club's name and its own address, where a reply reaches the club. */
  from: string;
  to: string;
  /** Sent with the email, so the mail app's own "Unsubscribe" works (RFC 8058): the function itself, which a POST is enough for. */
  unsubscribe: string;
  /** The same for each try of the same email, so a retry after a lost answer isn't sent twice. */
  idempotencyKey: string;
}

/** How a send went: sent, or not, and whether trying again could help. */
export type Sent = { ok: true } | { ok: false; error: string; retry: boolean };

export type Mailer = (message: Message) => Promise<Sent>;

/** How many are taken from the outbox at a time, under the database's own limits (20 a take, 60 a day). */
export const PER_RUN = 20;

/**
 * The most takes in one send. A send keeps taking until the outbox hands over
 * nothing, which the day's limit of 60 reaches in three; this only stops a send that could not end.
 */
export const MOST_TAKES = 10;

/** The wait between two emails: two a second at most, well inside what Resend allows one team. */
export const PAUSE_MS = 500;

/** Waits between two emails. The tests hand over one that does not. */
export type Pause = () => Promise<void>;

const pauseBetweenEmails: Pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

/**
 * Sends through Resend's HTTP API. A 429 or a 5xx, or no answer at all, is tried again later;
 * any other refusal (a bad address, a domain not verified) would only be refused again.
 */
export function resendMailer(apiKey: string, fetchImpl: typeof fetch = fetch): Mailer {
  return async (message) => {
    let response: Response;
    try {
      response = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": message.idempotencyKey,
        },
        body: JSON.stringify({
          from: message.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
          headers: {
            "List-Unsubscribe": `<${message.unsubscribe}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        }),
      });
    } catch (error) {
      return {
        ok: false,
        error: `Resend could not be reached: ${error instanceof Error ? error.message : String(error)}`,
        retry: true,
      };
    }
    if (response.ok) {
      await response.body?.cancel();
      return { ok: true };
    }
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    return {
      ok: false,
      error: `Resend answered ${response.status}${detail ? `: ${detail}` : ""}`,
      retry: response.status === 429 || response.status >= 500,
    };
  };
}

/** What every email is built from besides its own row: the addresses it links to, and whose it is. */
export interface Places {
  /** The web app's address. */
  app: string;
  /** Where the functions answer from outside. */
  functions: string;
  /** The club: its name, its clock, and the address its emails come from. */
  club: SendingClub;
}

/**
 * The email for one due row, or why there is none. `now` is when it is being sent: a reminder says
 * "today" or "tomorrow" by it.
 */
export function messageFor(due: DueEmail, places: Places, now: Date = new Date()): Message | { problem: string } {
  if (!due.link_token) return { problem: "the player has no link token" };
  // The email's link opens the web app's page, which asks first; the header goes to the function.
  const links = { app: places.app, unsubscribe: unsubscribePageUrl(places.app, due.link_token) };
  const name = due.display_name;
  const club = places.club;
  let email: CalendarEmail;
  if (due.kind === "season") {
    if (!due.season || !due.feed_token) return { problem: "the season is gone" };
    email = seasonEmail({
      name,
      season: due.season,
      nights: due.season.nights.map((night) => ({ night: toCalendarNight(night), place: night.place ?? "in" })),
      links: { ...links, feed: feedUrl(places.functions, due.feed_token) },
      club,
    });
  } else {
    if (!due.night) return { problem: "the night is gone" };
    const night = toCalendarNight(due.night);
    const nightLinks = { ...links, ics: nightFileUrl(places.functions, due.link_token, due.night.id) };
    const place = due.night.place ?? "in";
    if (due.kind === "signup") {
      email = signupEmail({ name, night, place, links: nightLinks, club });
    } else if (due.kind === "moved_in") {
      // The waitlist moved them into a space.
      email = movedInEmail({ name, night, links: nightLinks, club });
    } else if (due.kind === "reminder") {
      // The confirmation over again, some hours before the start, for a club that has turned it on.
      email = reminderEmail({ name, night, links: nightLinks, club, now: now.toISOString() });
    } else if (due.kind === "cancelled") {
      email = cancelledEmail({ name, night, links: nightLinks, club });
    } else {
      const was = due.payload.was;
      if (!was) return { problem: "the move does not say where the night was" };
      email = movedEmail({
        name,
        night,
        was: { startsAt: new Date(was.starts_at).toISOString(), location: was.location, address: was.address },
        place,
        links: nightLinks,
        club,
      });
    }
  }
  return {
    ...email,
    from: fromHeader(club),
    to: due.email,
    unsubscribe: unsubscribeUrl(places.functions, due.link_token),
    idempotencyKey: `fscc-calendar-email-${due.id}-${due.attempts}`,
  };
}

/** What one send did. */
export interface RunReport {
  sent: number;
  failed: number;
  /** True when there is no Resend key, so nothing was taken and everything due stays queued. */
  noKey: boolean;
}

/**
 * One send: with no mailer (no RESEND_API_KEY), takes nothing and leaves every
 * email queued for the day the key is set. Otherwise takes up to PER_RUN, sends them one at a time,
 * and takes again, until the outbox hands over nothing: everything due has gone, or the day's limit
 * is reached, or what is left failed and is due again later. So one change to a night reaches
 * everyone signed up, not only the first twenty.
 */
export async function sendDueEmails(
  outbox: Outbox,
  mailer: Mailer | null,
  places: Places,
  pause: Pause = pauseBetweenEmails,
): Promise<RunReport> {
  if (!mailer) return { sent: 0, failed: 0, noKey: true };
  let sent = 0;
  let failed = 0;
  let mailed = 0;
  for (let take = 0; take < MOST_TAKES; take += 1) {
    const due = await outbox.claim(PER_RUN);
    if (due.length === 0) break;
    for (const row of due) {
      const message = messageFor(row, places);
      if ("problem" in message) {
        await outbox.finish(row.id, message.problem, false);
        failed += 1;
        continue;
      }
      if (mailed > 0) await pause();
      mailed += 1;
      const result = await mailer(message);
      if (result.ok) {
        await outbox.finish(row.id, null, false);
        sent += 1;
      } else {
        await outbox.finish(row.id, result.error, result.retry);
        failed += 1;
      }
    }
  }
  return { sent, failed, noKey: false };
}
