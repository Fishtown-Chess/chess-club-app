// calendar: a player's calendar feed, or one night's .ics.
//
//   GET /functions/v1/calendar?token=<feed token>                  the feed: text/calendar
//   GET /functions/v1/calendar?token=<link or feed token>&event=<night id>   one night's file
//
// Public: a calendar app fetches it with no session, so the secret in the address is the only check
// (`verify_jwt = false` in config.toml, as every function here). The feed has every night the
// token's player holds a space on or is checked in to, from 90 days back, a cancelled one marked
// cancelled; each night's UID and SEQUENCE are the same as in the web's "Add to calendar", so a
// calendar keeps one entry per night and moves it when the night moves. A rotated feed token
// (rotate_calendar_feed()) opens nothing. One night's file is any night that isn't a draft, for the
// links in the emails. Refusals are plain text: 404 for a token or night that opens nothing, 405
// for anything but GET or HEAD.
import { serviceClient } from "../_shared/auth.ts";
import { appUrl, type NightRow } from "../_shared/calendar.ts";
import { readClub } from "../_shared/club.ts";
import { calendarResponse, type CalendarSource } from "./feed.ts";

const admin = serviceClient();

const source: CalendarSource = {
  async feed(token) {
    const { data, error } = await admin.rpc("calendar_feed", { p_token: token });
    if (error) throw error;
    const answer = data as { nights: NightRow[] } | null;
    return answer ? answer.nights : null;
  },
  async night(token, eventId) {
    const { data, error } = await admin.rpc("calendar_night_for_token", { p_token: token, p_event: eventId });
    if (error) throw error;
    return (data as NightRow | null) ?? null;
  },
};

Deno.serve(async (request) => {
  try {
    const club = await readClub(admin);
    return await calendarResponse(request, source, appUrl(Deno.env, club), new Date(), club);
  } catch (error) {
    console.error(error);
    return new Response("Something went wrong on the server.\n", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
});
