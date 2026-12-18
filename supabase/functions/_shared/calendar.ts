// What the calendar functions share: a night as the database hands it over
// (calendar_night() in the migration), turned into the rules package's CalendarNight, and the public
// addresses the emails and the feed link to.
import type { CalendarNight, Club, SignupPlace } from "../../../packages/rules/src/index.ts";

/** A night as calendar_night() writes it, in the database's own names. */
export interface NightRow {
  id: string;
  name: string;
  format: CalendarNight["format"];
  status: "draft" | "open" | "closed" | "cancelled";
  starts_at: string;
  checkin_opens_at: string;
  location: string | null;
  address: string | null;
  rounds: number | null;
  time_control_minutes: number;
  time_control_increment: number;
  calendar_sequence: number;
  place: SignupPlace | null;
  checked_in: boolean;
}

/** The night as the rules package builds a calendar entry or an email from it. */
export function toCalendarNight(row: NightRow): CalendarNight {
  return {
    id: row.id,
    name: row.name,
    format: row.format,
    startsAt: new Date(row.starts_at).toISOString(),
    checkinOpensAt: new Date(row.checkin_opens_at).toISOString(),
    location: row.location,
    address: row.address,
    rounds: row.rounds,
    timeControl: { minutes: row.time_control_minutes, increment: row.time_control_increment },
    sequence: row.calendar_sequence,
    cancelled: row.status === "cancelled",
  };
}

type Env = Pick<typeof Deno.env, "get">;

/**
 * The web app's address, for the links back to a night: the club's own site, from its settings.
 * The `APP_URL` function secret overrides it, for a preview or a local stack whose app is elsewhere.
 */
export function appUrl(env: Env, club: Pick<Club, "siteUrl">): string {
  return (env.get("APP_URL") || club.siteUrl).replace(/\/+$/, "");
}

/**
 * Where the functions answer from outside, for the links in an email and the feed's address. On the
 * hosted project that is `SUPABASE_URL`/functions/v1. Locally `SUPABASE_URL` is the stack's inside
 * address, so `PUBLIC_FUNCTIONS_URL` may say the outside one.
 */
export function functionsUrl(env: Env): string {
  const own = env.get("PUBLIC_FUNCTIONS_URL");
  if (own) return own.replace(/\/+$/, "");
  const url = env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL is not set.");
  return `${url.replace(/\/+$/, "")}/functions/v1`;
}

/** One night's .ics, for an email's "Add to calendar". */
export function nightFileUrl(functions: string, token: string, eventId: string): string {
  return `${functions}/calendar?token=${encodeURIComponent(token)}&event=${encodeURIComponent(eventId)}`;
}

/** The player's feed, as a calendar app subscribes to it: the same address with `webcal:`. */
export function feedUrl(functions: string, token: string): string {
  return `${functions}/calendar?token=${encodeURIComponent(token)}`.replace(/^https?:/, "webcal:");
}

/**
 * The one-click unsubscribe itself, the function: what the List-Unsubscribe header names, so a mail
 * app's own "Unsubscribe" POSTs there and is done at once, with no page (RFC 8058).
 */
export function unsubscribeUrl(functions: string, token: string): string {
  return `${functions}/unsubscribe?token=${encodeURIComponent(token)}`;
}

/**
 * The web app's /unsubscribe page, the email's "Stop calendar emails" link. It shows one button that
 * POSTs to the function: Supabase serves a function's HTML as plain text on its own address.
 */
export function unsubscribePageUrl(app: string, token: string): string {
  return `${app}/unsubscribe?token=${encodeURIComponent(token)}`;
}
