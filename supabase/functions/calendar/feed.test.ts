// The calendar function's answers with a fake database. No network.
import { assertEquals, assertStringIncludes } from "@std/assert";
import type { NightRow } from "../_shared/calendar.ts";
import {
  appUrl,
  feedUrl,
  functionsUrl,
  nightFileUrl,
  toCalendarNight,
  unsubscribePageUrl,
  unsubscribeUrl,
} from "../_shared/calendar.ts";
import { calendarResponse, type CalendarSource } from "./feed.ts";

const TOKEN = "b".repeat(64);
const EVENT = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-11-20T15:00:00Z");
const APP = "https://club.example";
// The club as its settings row has it today: what the feed says must not move.
const club = {
  name: "Rookwood Chess Club",
  contactEmail: "hello@rookwood.example.com",
  timeZone: "America/New_York",
  timeZoneName: "Rookwood",
  siteUrl: "https://rookwood.example.com",
};

const night: NightRow = {
  id: EVENT,
  name: "Thursday Swiss",
  format: "swiss",
  status: "open",
  starts_at: "2026-12-04T00:00:00+00:00",
  checkin_opens_at: "2026-12-03T23:30:00+00:00",
  location: "The Back Room",
  address: null,
  rounds: 5,
  time_control_minutes: 10,
  time_control_increment: 0,
  calendar_sequence: 3,
  place: "in",
  checked_in: false,
};

const source: CalendarSource = {
  feed: (token) =>
    Promise.resolve(token === TOKEN ? [night, { ...night, id: "n-cancelled", status: "cancelled" }] : null),
  night: (token, eventId) => Promise.resolve(token === TOKEN && eventId === EVENT ? night : null),
};

const ask = (query: string, method = "GET") =>
  calendarResponse(
    new Request(`https://ref.supabase.co/functions/v1/calendar${query}`, { method }),
    source,
    APP,
    NOW,
    club,
  );

Deno.test("the feed is a calendar of the player's nights, each with its UID and version, a cancelled one marked", async () => {
  const response = await ask(`?token=${TOKEN}`);
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("Content-Type"), "text/calendar; charset=utf-8");
  assertEquals(response.headers.get("Cache-Control"), "private, max-age=300");
  // The file is named after the club.
  assertEquals(response.headers.get("Content-Disposition"), 'inline; filename="rookwood-chess-club.ics"');
  const body = (await response.text()).replace(/\r\n /g, "");
  assertStringIncludes(body, "X-WR-CALNAME:Rookwood Chess Club");
  assertStringIncludes(body, "X-WR-TIMEZONE:America/New_York");
  assertStringIncludes(body, `UID:${EVENT}@rookwood.example.com\r\nSEQUENCE:3`);
  assertStringIncludes(body, "UID:n-cancelled@rookwood.example.com");
  assertStringIncludes(body, "STATUS:CANCELLED");
  assertStringIncludes(body, `URL:${APP}/nights/${EVENT}`);
});

Deno.test("one night's file, for an email's link", async () => {
  const response = await ask(`?token=${TOKEN}&event=${EVENT}`);
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("Content-Disposition"), 'inline; filename="thursday-swiss.ics"');
  const body = await response.text();
  assertEquals(body.match(/BEGIN:VEVENT/g)?.length, 1);
  assertStringIncludes(body, "DTSTART:20261204T000000Z");
});

Deno.test("HEAD answers the headers alone, and OPTIONS the CORS preflight", async () => {
  const head = await ask(`?token=${TOKEN}`, "HEAD");
  assertEquals(head.status, 200);
  assertEquals(await head.text(), "");
  assertEquals((await ask("", "OPTIONS")).status, 204);
});

Deno.test("an address that opens nothing is a 404, and anything but GET a 405", async () => {
  for (const query of ["", "?token=short", `?token=${"c".repeat(64)}`, `?token=${TOKEN}&event=not-a-uuid`]) {
    const response = await ask(query);
    assertEquals(response.status, 404, query);
    assertEquals(response.headers.get("Content-Type"), "text/plain; charset=utf-8");
    await response.body?.cancel();
  }
  const other = await ask(`?token=${TOKEN}&event=33333333-3333-4333-8333-333333333333`);
  assertEquals(other.status, 404);
  assertEquals(await other.text(), "There is no such meetup for this address.\n");
  const post = await ask(`?token=${TOKEN}`, "POST");
  assertEquals(post.status, 405);
  await post.body?.cancel();
});

Deno.test("the links: the app, the functions from outside, the file, the feed as webcal, the unsubscribe page", () => {
  const env = (values: Record<string, string>) => ({ get: (name: string) => values[name] });
  // The club's own site, unless the function secret names another.
  assertEquals(appUrl(env({}), club), "https://rookwood.example.com");
  assertEquals(appUrl(env({}), { siteUrl: "https://riverside.example" }), "https://riverside.example");
  assertEquals(appUrl(env({ APP_URL: "http://localhost:5173/" }), club), "http://localhost:5173");
  assertEquals(functionsUrl(env({ SUPABASE_URL: "https://ref.supabase.co/" })), "https://ref.supabase.co/functions/v1");
  assertEquals(
    functionsUrl(
      env({ SUPABASE_URL: "http://kong:8000", PUBLIC_FUNCTIONS_URL: "http://127.0.0.1:54321/functions/v1/" }),
    ),
    "http://127.0.0.1:54321/functions/v1",
  );
  const functions = "https://ref.supabase.co/functions/v1";
  assertEquals(nightFileUrl(functions, TOKEN, EVENT), `${functions}/calendar?token=${TOKEN}&event=${EVENT}`);
  assertEquals(feedUrl(functions, TOKEN), `webcal://ref.supabase.co/functions/v1/calendar?token=${TOKEN}`);
  assertEquals(
    feedUrl("http://127.0.0.1:54321/functions/v1", TOKEN),
    `webcal://127.0.0.1:54321/functions/v1/calendar?token=${TOKEN}`,
  );
  assertEquals(unsubscribeUrl(functions, TOKEN), `${functions}/unsubscribe?token=${TOKEN}`);
  assertEquals(unsubscribePageUrl("https://club.example", TOKEN), `https://club.example/unsubscribe?token=${TOKEN}`);
  assertEquals(toCalendarNight(night).startsAt, "2026-12-04T00:00:00.000Z");
});
