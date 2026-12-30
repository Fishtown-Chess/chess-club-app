// send-emails' work with a fake outbox and a fake Resend: what it sends, to
// where, with which links, and how each answer is recorded. No network.
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import type { NightRow } from "../_shared/calendar.ts";
import {
  type DueEmail,
  type Mailer,
  messageFor,
  MOST_TAKES,
  type Outbox,
  PAUSE_MS,
  PER_RUN,
  resendMailer,
  sendDueEmails,
} from "./send.ts";

const TOKEN = "a".repeat(64);
const FEED = "f".repeat(64);
// The club as its settings row has it today: what the emails say must not move.
const club = {
  name: "Rookwood Chess Club",
  contactEmail: "hello@rookwood.example.com",
  timeZone: "America/New_York",
  timeZoneName: "Rookwood",
  siteUrl: "https://rookwood.example.com",
  senderEmail: "hello@rookwood.example.com",
};
const places = { app: "https://club.example", functions: "https://ref.supabase.co/functions/v1", club };

const night: NightRow = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Thursday Swiss",
  format: "swiss",
  status: "open",
  starts_at: "2026-12-04T00:00:00+00:00",
  checkin_opens_at: "2026-12-03T23:30:00+00:00",
  location: "The Back Room",
  address: "1200 Main St",
  rounds: 5,
  time_control_minutes: 10,
  time_control_increment: 0,
  calendar_sequence: 2,
  place: "in",
  checked_in: false,
};

function due(overrides: Partial<DueEmail> = {}): DueEmail {
  return {
    id: 7,
    kind: "signup",
    attempts: 1,
    email: "ellie@example.com",
    display_name: "Ellie",
    link_token: TOKEN,
    feed_token: FEED,
    payload: {},
    night,
    season: null,
    ...overrides,
  };
}

function fakeOutbox(rows: DueEmail[]): Outbox & { finished: [number, string | null, boolean][]; asked: number[] } {
  const finished: [number, string | null, boolean][] = [];
  const asked: number[] = [];
  return {
    finished,
    asked,
    // Hands over what is waiting, up to the limit, once: a taken row is not due again for ten minutes.
    claim(limit) {
      asked.push(limit);
      return Promise.resolve(rows.splice(0, limit));
    },
    finish(id, error, retry) {
      finished.push([id, error, retry]);
      return Promise.resolve();
    },
  };
}

/** No wait between two emails, for a test. */
const noPause = () => Promise.resolve();

Deno.test("with no Resend key nothing is taken from the outbox, so every email stays queued", async () => {
  const outbox = fakeOutbox([due()]);
  assertEquals(await sendDueEmails(outbox, null, places), { sent: 0, failed: 0, noKey: true });
  assertEquals(outbox.asked, []);
  assertEquals(outbox.finished, []);
});

Deno.test("a send takes twenty at a time, sends each, and marks it sent", async () => {
  const outbox = fakeOutbox([due(), due({ id: 8, kind: "cancelled", night: { ...night, status: "cancelled" } })]);
  const sentTo: string[] = [];
  const mailer: Mailer = (message) => {
    sentTo.push(`${message.to}: ${message.subject}`);
    return Promise.resolve({ ok: true });
  };
  assertEquals(await sendDueEmails(outbox, mailer, places, noPause), { sent: 2, failed: 0, noKey: false });
  // It asks again after the two, and stops when the outbox hands over nothing.
  assertEquals(outbox.asked, [PER_RUN, PER_RUN]);
  assertEquals(PER_RUN, 20);
  assertEquals(sentTo, [
    "ellie@example.com: You're signed up: Thursday Swiss, Thursday, December 3",
    "ellie@example.com: Cancelled: Thursday Swiss, Thursday, December 3",
  ]);
  assertEquals(outbox.finished, [[7, null, false], [8, null, false]]);
});

Deno.test("a night of thirty cancelled reaches all thirty from one send, with a wait between emails", async () => {
  const cancelled = { ...night, status: "cancelled" as const };
  const thirty = Array.from(
    { length: 30 },
    (_, index) =>
      due({ id: 100 + index, kind: "cancelled", email: `player${index + 1}@example.com`, night: cancelled }),
  );
  const outbox = fakeOutbox(thirty);
  const sentTo: string[] = [];
  let pauses = 0;
  const mailer: Mailer = (message) => {
    sentTo.push(message.to);
    return Promise.resolve({ ok: true });
  };
  const report = await sendDueEmails(outbox, mailer, places, () => {
    pauses += 1;
    return Promise.resolve();
  });
  assertEquals(report, { sent: 30, failed: 0, noKey: false });
  assertEquals(sentTo.length, 30);
  assertEquals(sentTo[0], "player1@example.com");
  assertEquals(sentTo[29], "player30@example.com");
  // Twenty, then the ten left, then nothing, which ends it.
  assertEquals(outbox.asked, [PER_RUN, PER_RUN, PER_RUN]);
  assertEquals(outbox.finished.length, 30);
  assertEquals(pauses, 29, "a wait before every email but the first");
});

Deno.test("a send that never runs dry stops after ten takes", async () => {
  let handedOver = 0;
  const outbox: Outbox = {
    claim: () => {
      handedOver += 1;
      return Promise.resolve([due({ id: handedOver })]);
    },
    finish: () => Promise.resolve(),
  };
  const report = await sendDueEmails(outbox, () => Promise.resolve({ ok: true }), places, noPause);
  assertEquals(MOST_TAKES, 10);
  assertEquals(handedOver, MOST_TAKES);
  assertEquals(report, { sent: MOST_TAKES, failed: 0, noKey: false });
});

Deno.test("the wait between two emails is half a second, so a send stays inside Resend's limit", () => {
  assertEquals(PAUSE_MS, 500);
});

Deno.test("a failure is recorded with whether to try again, and one with nothing to send is given up", async () => {
  const outbox = fakeOutbox([due(), due({ id: 9, link_token: null }), due({ id: 10, kind: "moved", payload: {} })]);
  const mailer: Mailer = () => Promise.resolve({ ok: false, error: "Resend answered 503", retry: true });
  assertEquals(await sendDueEmails(outbox, mailer, places, noPause), { sent: 0, failed: 3, noKey: false });
  assertEquals(outbox.finished, [
    [7, "Resend answered 503", true],
    [9, "the player has no link token", false],
    [10, "the move does not say where the night was", false],
  ]);
});

Deno.test("each email links to the night's file, the player's unsubscribe page and the app", () => {
  const message = messageFor(due(), places);
  assert(!("problem" in message));
  assertEquals(message.to, "ellie@example.com");
  // The header's one-click goes to the function; the link a person taps opens the app's page.
  assertEquals(message.unsubscribe, `${places.functions}/unsubscribe?token=${TOKEN}`);
  assertEquals(message.idempotencyKey, "fscc-calendar-email-7-1");
  assertStringIncludes(message.text, `Add to calendar: ${places.functions}/calendar?token=${TOKEN}&event=${night.id}`);
  assertStringIncludes(message.text, `The meetup in the app: ${places.app}/nights/${night.id}`);
  assertStringIncludes(message.text, `Stop calendar emails: ${places.app}/unsubscribe?token=${TOKEN}`);
  assertStringIncludes(message.html, `href="${places.app}/unsubscribe?token=${TOKEN}"`);
  assertStringIncludes(message.text, "When: Thursday, December 3, 2026, 7:00 PM (Rookwood time)");
});

Deno.test("a waiting player's confirmation says so, and a move says where the night was", () => {
  const waiting = messageFor(due({ night: { ...night, place: "waiting" } }), places);
  assert(!("problem" in waiting));
  assertStringIncludes(waiting.subject, "You're on the waitlist");
  const moved = messageFor(
    due({
      kind: "moved",
      payload: {
        was: { starts_at: "2026-12-03T00:00:00+00:00", location: "The Back Room", address: "1200 Main St" },
      },
    }),
    places,
  );
  assert(!("problem" in moved));
  assertEquals(moved.subject, "Changed: Thursday Swiss has a new time");
  assertStringIncludes(moved.text, "It was Wednesday, December 2, 2026, 7:00 PM, The Back Room, 1200 Main St.");
});

Deno.test("a player the waitlist moved into a space is told they are in, with the night's file", () => {
  const message = messageFor(due({ id: 12, kind: "moved_in" }), places);
  assert(!("problem" in message));
  assertEquals(message.subject, "You're in: Thursday Swiss, Thursday, December 3");
  assertStringIncludes(message.text, "A space opened up on Thursday Swiss, and it's yours.");
  assertStringIncludes(message.text, `Add to calendar: ${places.functions}/calendar?token=${TOKEN}&event=${night.id}`);
  assertEquals(message.idempotencyKey, "fscc-calendar-email-12-1");
  assertEquals(messageFor(due({ kind: "moved_in", night: null }), places), { problem: "the night is gone" });
});

Deno.test("a reminder is the confirmation's layout under a line that says how soon the night is", () => {
  // 11:00 AM in Rookwood on the day of a 7:00 PM start.
  const morning = new Date("2026-12-03T16:00:00Z");
  const message = messageFor(due({ id: 13, kind: "reminder" }), places, morning);
  assert(!("problem" in message));
  assertEquals(message.subject, "Today at 7:00 PM: Thursday Swiss");
  assertStringIncludes(message.text, "Hi Ellie,\n\nThursday Swiss is today at 7:00 PM. You're signed up.");
  // From its facts on, word for word what the confirmation says: the same card, links and way out.
  const confirmation = messageFor(due({ id: 13 }), places);
  assert(!("problem" in confirmation));
  const fromTheFacts = (text: string) => text.slice(text.indexOf("When:"));
  assertEquals(fromTheFacts(message.text), fromTheFacts(confirmation.text));
  assertStringIncludes(message.text, `Add to calendar: ${places.functions}/calendar?token=${TOKEN}&event=${night.id}`);
  assertStringIncludes(message.text, `Stop calendar emails: ${places.app}/unsubscribe?token=${TOKEN}`);
  assertEquals(message.unsubscribe, `${places.functions}/unsubscribe?token=${TOKEN}`);
  assertEquals(message.idempotencyKey, "fscc-calendar-email-13-1");
  // Sent the day before, by a club that reminds further ahead, it says so.
  const dayBefore = messageFor(due({ kind: "reminder" }), places, new Date("2026-12-03T00:00:00Z"));
  assert(!("problem" in dayBefore));
  assertEquals(dayBefore.subject, "Tomorrow at 7:00 PM: Thursday Swiss");
  assertEquals(messageFor(due({ kind: "reminder", night: null }), places), { problem: "the night is gone" });
});

Deno.test("the season email lists its nights and links the feed with webcal", () => {
  const message = messageFor(
    due({
      kind: "season",
      night: null,
      season: {
        id: "s",
        name: "Winter",
        nights: [night, { ...night, id: "n2", place: "waiting", starts_at: "2026-12-11T00:00:00Z" }],
      },
    }),
    places,
  );
  assert(!("problem" in message));
  assertEquals(message.subject, "You're signed up for the season: Winter");
  assertStringIncludes(
    message.text,
    `Subscribe to the calendar: webcal://ref.supabase.co/functions/v1/calendar?token=${FEED}`,
  );
  assertStringIncludes(
    message.text,
    "Thursday, December 10, 2026, 7:00 PM, Thursday Swiss, The Back Room, 1200 Main St, on the waitlist",
  );
  assertEquals(messageFor(due({ kind: "season", night: null, season: null }), places), {
    problem: "the season is gone",
  });
  assertEquals(messageFor(due({ night: null }), places), { problem: "the night is gone" });
});

Deno.test("Resend is called with the club's address, both parts and the one-click unsubscribe headers", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify({ id: "re_1" }), { status: 200 }));
  }) as unknown as typeof fetch;
  const message = messageFor(due(), places);
  assert(!("problem" in message));
  assertEquals(await resendMailer("re_test", fake)(message), { ok: true });
  assertEquals(calls[0].url, "https://api.resend.com/emails");
  const headers = calls[0].init.headers as Record<string, string>;
  assertEquals(headers.Authorization, "Bearer re_test");
  assertEquals(headers["Idempotency-Key"], "fscc-calendar-email-7-1");
  const body = JSON.parse(calls[0].init.body as string);
  assertEquals(body.from, "Rookwood Chess Club <hello@rookwood.example.com>");
  assertEquals(body.to, ["ellie@example.com"]);
  assertEquals(body.subject, message.subject);
  assertEquals(body.text, message.text);
  assertEquals(body.html, message.html);
  assertEquals(body.headers, {
    "List-Unsubscribe": `<${places.functions}/unsubscribe?token=${TOKEN}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  });
});

Deno.test("Resend's refusals: busy or down is tried again, a bad request is not, no answer is", async () => {
  const message = messageFor(due(), places);
  assert(!("problem" in message));
  const answering = (status: number) =>
    (() => Promise.resolve(new Response("nope", { status }))) as unknown as typeof fetch;
  assertEquals(await resendMailer("k", answering(429))(message), {
    ok: false,
    error: "Resend answered 429: nope",
    retry: true,
  });
  assertEquals(await resendMailer("k", answering(502))(message), {
    ok: false,
    error: "Resend answered 502: nope",
    retry: true,
  });
  assertEquals(await resendMailer("k", answering(422))(message), {
    ok: false,
    error: "Resend answered 422: nope",
    retry: false,
  });
  const down = (() => Promise.reject(new TypeError("connection refused"))) as unknown as typeof fetch;
  assertEquals(await resendMailer("k", down)(message), {
    ok: false,
    error: "Resend could not be reached: connection refused",
    retry: true,
  });
});

Deno.test("another club's email is from that club, in its name and on its clock", async () => {
  const riverside = {
    name: "Riverside Chess, Tea & Co.",
    contactEmail: "hello@riverside.example",
    timeZone: "Europe/London",
    timeZoneName: "London",
    siteUrl: "https://riverside.example",
    senderEmail: "nights@mail.riverside.example",
  };
  const message = messageFor(due(), { ...places, club: riverside });
  assert(!("problem" in message));
  // A comma in a bare name would read as two addresses, so the name is quoted.
  assertEquals(message.from, '"Riverside Chess, Tea & Co." <nights@mail.riverside.example>');
  assertStringIncludes(message.text, "When: Friday, December 4, 2026, 12:00 AM (London time)");
  assertStringIncludes(message.text, "Riverside Chess, Tea & Co.. See you at the board.");
  assertEquals(message.text.includes("Rookwood"), false);
  const calls: RequestInit[] = [];
  const fake = ((_url: string, init: RequestInit) => {
    calls.push(init);
    return Promise.resolve(new Response("{}", { status: 200 }));
  }) as unknown as typeof fetch;
  assertEquals(await resendMailer("re_test", fake)(message), { ok: true });
  assertEquals(JSON.parse(calls[0].body as string).from, message.from);
});
