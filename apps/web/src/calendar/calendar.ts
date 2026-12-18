// A player's calendar feed and the calendar emails' way out: the feed's two
// addresses, the unsubscribe link's secret, and the store behind both. The feed itself and the
// emails are the edge functions' (`calendar`, `send-emails`, `unsubscribe`); the app only shows the
// address, makes a new one, and turns the emails off for a link from one.
import type { CalendarEmail } from "@fscc/rules";

/** The two forms of one feed address: a calendar app subscribes to `webcal`, Google Calendar's "From URL" takes `web`. */
export interface FeedAddresses {
  /** `webcal://<host>/functions/v1/calendar?token=…`: opens the phone's calendar, which subscribes. */
  webcal: string;
  /** The same address with the Supabase URL's own scheme, https on the hosted project. */
  web: string;
}

/** How the unsubscribe page's one button went. */
export type Unsubscribed = "off" | "bad-link";

export interface CalendarStore {
  /** The signed-in player's own feed (their calendar_tokens row). */
  loadFeed(): Promise<FeedAddresses>;
  /** "Make a new address": rotate_calendar_feed(). The old address stops working at once. */
  newFeed(): Promise<FeedAddresses>;
  /**
   * The unsubscribe page's button: turns off the calendar emails of whoever the link's secret
   * is, signed in or not. "bad-link" when it is nobody's. Throws when the answer never came.
   */
  unsubscribe(linkToken: string): Promise<Unsubscribed>;
  /**
   * Optional, the demo's alone: a made-up confirmation as the signed-in player would get it, its
   * "Stop calendar emails" link to this app's /unsubscribe, so the demo can show both.
   */
  sampleEmail?(origin: string): Promise<CalendarEmail>;
}

/** The functions' address under a Supabase URL, as the edge functions' own links put it. */
export function functionsBase(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1`;
}

/** The feed's addresses for a feed token, under the Supabase URL the app talks to. */
export function feedAddresses(supabaseUrl: string, token: string): FeedAddresses {
  const web = `${functionsBase(supabaseUrl)}/calendar?token=${encodeURIComponent(token)}`;
  return { web, webcal: web.replace(/^https?:/, "webcal:") };
}

/** A calendar secret as the database makes them: 64 hex digits (new_calendar_token()). */
export function isCalendarToken(token: string | null): token is string {
  return token !== null && /^[0-9a-f]{64}$/.test(token);
}

/** Where the emails' "Stop calendar emails" link lands (send-emails' unsubscribePageUrl()). */
export const UNSUBSCRIBE_PATH = "/unsubscribe";

/**
 * A calendar email's plain text as lines to draw, for the demo's sample: each paragraph its lines,
 * and a line that is "Label: address" a link with that label.
 */
export type SampleLine = { text: string } | { label: string; href: string };

export function sampleLines(text: string): SampleLine[][] {
  return text
    .trim()
    .split("\n\n")
    .map((paragraph) =>
      paragraph.split("\n").map((line) => {
        const link = /^(.+?): ([a-z][a-z0-9+.-]*:\S+)$/i.exec(line);
        return link ? { label: link[1]!, href: link[2]! } : { text: line };
      }),
    );
}
