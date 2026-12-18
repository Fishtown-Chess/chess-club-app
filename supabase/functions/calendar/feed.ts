// The calendar function's work: a player's feed, or one night's file, from a
// token, as text/calendar. Kept apart from index.ts so the unit tests can hand it a fake database.
import { calendarFeed, type Club, icsFileName, nightIcs } from "../../../packages/rules/src/index.ts";
import { type NightRow, toCalendarNight } from "../_shared/calendar.ts";

/** What the function reads: calendar_feed() and calendar_night_for_token() in the database. */
export interface CalendarSource {
  /** The nights in the feed this token opens, or null when it opens none. */
  feed(token: string): Promise<NightRow[] | null>;
  /** One night for this token, or null when the token or the night isn't one. */
  night(token: string, eventId: string): Promise<NightRow | null>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[0-9a-f]{64}$/;

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" };

function plain(status: number, text: string, extra: Record<string, string> = {}): Response {
  return new Response(`${text}\n`, {
    status,
    headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8", ...extra },
  });
}

/**
 * Answers one request. `app` is the web app's address, for the links back to each night, and `club`
 * whose calendar it is: its name, its clock and the site its entries are named after.
 */
export async function calendarResponse(
  request: Request,
  source: CalendarSource,
  app: string,
  now: Date,
  club: Club,
): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return plain(405, "Use GET.", { Allow: "GET, HEAD, OPTIONS" });
  }
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const event = url.searchParams.get("event");
  // A token that can't be one is told the same as one that isn't anybody's.
  if (!TOKEN.test(token) || (event !== null && !UUID.test(event))) {
    return plain(404, "This calendar address doesn't work. Find the current one on your profile in the app.");
  }
  let body: string;
  let name: string;
  if (event !== null) {
    const night = await source.night(token, event);
    if (!night) return plain(404, "There is no such meetup for this address.");
    body = nightIcs(toCalendarNight(night), app, now, club);
    name = icsFileName(night);
  } else {
    const nights = await source.feed(token);
    if (!nights) {
      return plain(
        404,
        "This calendar address doesn't work any more. Find the current one on your profile in the app.",
      );
    }
    body = calendarFeed(nights.map(toCalendarNight), app, now, club);
    // The feed's file is named after the club, as one night's file is after the night.
    name = icsFileName(club);
  }
  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      ...CORS,
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${name}"`,
      // It shows which nights the player is coming to: no shared cache keeps it.
      "Cache-Control": "private, max-age=300",
    },
  });
}
