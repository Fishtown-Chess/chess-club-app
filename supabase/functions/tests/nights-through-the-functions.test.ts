// A night made, changed, opened, moved and cancelled, and a sign-up for a night or a season, through
// save-night and sign-up, against the local stack: each writes as the person, so the
// database decides as it did for the browser's write, and its triggers queue the calendar emails;
// then what is due is sent (here, with no RESEND_API_KEY, nothing is
// taken and it stays queued). The browser can no longer make those writes itself. pgTAP 81 has the
// database's half. Needs `supabase start`.
import { assertEquals } from "@std/assert";
import {
  assertThrough,
  call,
  clientAs,
  makeSeason,
  person,
  serviceRole,
  sqlStateOf,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

async function queued(userId: string) {
  const { data, error } = await admin.from("email_outbox").select("kind, attempts").eq("user_id", userId)
    .is("sent_at", null).is("skipped_at", null).is("failed_at", null).order("id");
  if (error) throw error;
  return data;
}

Deno.test("save-night and sign-up write as the person, and the emails they queue wait to be sent", async (t) => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Nights Organizer");
    const unlisted = await person(admin, "organizer", "Nights Unlisted", { listed: false });
    const ana = await person(admin, "player", "Nights Ana");
    made.people.push(organizer, unlisted, ana);
    const season = await makeSeason(admin, made);
    const start = Date.now() + 3 * 86_400_000;
    const night = {
      name: "Through the functions",
      format: "swiss",
      settings: { rounds: 4 },
      season_id: season,
      location: "The Back Room",
      starts_at: new Date(start).toISOString(),
      checkin_opens_at: new Date(start - 1_800_000).toISOString(),
      checkin_closes_at: new Date(start + 3_600_000).toISOString(),
    };
    let eventId = "";

    await t.step("only staff make or change a night, and not from the browser by itself", async () => {
      assertEquals((await call("save-night", { body: { night } })).status, 401);
      assertEquals((await through.makeNight(ana, night)).status, 403);
      const direct = await (await clientAs(organizer)).from("events").insert({
        name: "Made in the browser",
        format: "swiss",
        starts_at: night.starts_at,
        checkin_opens_at: night.checkin_opens_at,
        checkin_closes_at: night.checkin_closes_at,
      });
      assertEquals(direct.error?.code, "42501");
      const unknown = await through.makeNight(organizer, { ...night, created_by: organizer.id });
      assertEquals(unknown.status, 409, JSON.stringify(unknown.body));
      assertEquals(sqlStateOf(unknown), "22023", "only the form's columns are written");
    });

    await t.step("an organizer makes a draft and opens it", async () => {
      const created = await through.makeNight(organizer, night);
      assertEquals(created.status, 200, JSON.stringify(created.body));
      eventId = (created.body as { eventId: string }).eventId;
      made.nights.push(eventId);
      const row = await admin.from("events").select("status").eq("id", eventId).single();
      assertEquals(row.data?.status, "draft");
      assertEquals((await through.saveNight(unlisted, eventId, { status: "open" }, ["draft"])).status, 403);
      assertEquals((await through.saveNight(organizer, eventId, { status: "open" }, ["cancelled"])).body, {
        eventId,
        changed: false,
      }, "a night not as the screen saw it is left alone");
      assertEquals((await through.saveNight(organizer, eventId, { status: "open" }, ["draft"])).body, {
        eventId,
        changed: true,
      });
    });

    await t.step("the night's limit and how long it holds its spaces are the organizer's", async () => {
      const held = () => admin.from("events").select("spaces, spaces_grace_minutes").eq("id", eventId).single();
      assertEquals(
        (await held()).data,
        { spaces: null, spaces_grace_minutes: 5 },
        "a night made without saying holds for five",
      );
      assertEquals((await through.saveNight(organizer, eventId, { spaces: 16, spaces_grace_minutes: 10 })).body, {
        eventId,
        changed: true,
      });
      assertEquals((await held()).data, { spaces: 16, spaces_grace_minutes: 10 });
      assertEquals((await through.saveNight(unlisted, eventId, { spaces_grace_minutes: 20 })).status, 403);
      assertEquals((await through.saveNight(ana, eventId, { spaces_grace_minutes: 20 })).status, 403);
      const tooLong = await through.saveNight(organizer, eventId, { spaces_grace_minutes: 61 });
      assertEquals(tooLong.status, 409, JSON.stringify(tooLong.body));
      assertEquals(sqlStateOf(tooLong), "23514", "0 to 60 minutes, as the database checks");
      assertEquals(
        (await held()).data,
        { spaces: 16, spaces_grace_minutes: 10 },
        "and nobody else's change was written",
      );
      // Nought through the form: the night releases its spaces at its start. Then no limit again,
      // as the steps below expect.
      assertEquals((await through.saveNight(organizer, eventId, { spaces_grace_minutes: 0 })).body, {
        eventId,
        changed: true,
      });
      assertEquals((await held()).data, { spaces: 16, spaces_grace_minutes: 0 });
      assertEquals((await through.saveNight(organizer, eventId, { spaces: null })).body, { eventId, changed: true });
    });

    await t.step("a player signs up, and the confirmation waits to be sent", async () => {
      assertEquals((await call("sign-up", { body: { eventId, userId: ana.id } })).status, 401);
      const direct = await (await clientAs(ana)).from("event_signups").insert({ event_id: eventId, user_id: ana.id });
      assertEquals(direct.error?.code, "42501");
      assertEquals((await through.signUp(ana, eventId, organizer.id)).status, 409, "a player signs only themselves up");
      assertEquals((await through.signUp(ana, eventId)).body, { created: true });
      assertEquals((await through.signUp(ana, eventId)).body, { created: false }, "twice is no failure");
      assertEquals(await queued(ana.id), [{ kind: "signup", attempts: 0 }], "queued, and with no key nothing taken");
    });

    await t.step("moving and cancelling the night are the organizer's, through save-night", async () => {
      const direct = await (await clientAs(organizer)).from("events").update({ location: "Upstairs" }).eq(
        "id",
        eventId,
      );
      assertEquals(direct.error?.code, "42501");
      const renamed = await (await clientAs(organizer)).from("events").update({ name: "Renamed" }).eq("id", eventId)
        .select("id");
      assertEquals(renamed.data?.length, 1, "a change that queues no email is still the browser's");
      // Her confirmation has gone: a move is an email of its own.
      const sent = await admin.from("email_outbox").update({ sent_at: new Date().toISOString() }).eq("user_id", ana.id);
      if (sent.error) throw sent.error;
      assertEquals((await through.saveNight(organizer, eventId, { location: "Upstairs" })).body, {
        eventId,
        changed: true,
      });
      assertEquals(await queued(ana.id), [{ kind: "moved", attempts: 0 }]);
      assertEquals((await through.saveNight(organizer, eventId, { status: "cancelled" }, ["open"])).body, {
        eventId,
        changed: true,
      });
      assertEquals(
        (await queued(ana.id)).map((row) => row.kind),
        ["cancelled"],
        "the move is dropped for the cancellation",
      );
    });

    await t.step("a season sign-up, and a banned player is refused with the ban's code", async () => {
      assertEquals((await through.signUpForSeason(ana, season)).body, { created: true });
      assertEquals((await queued(ana.id)).map((row) => row.kind), ["cancelled", "season"]);
      const chief = await person(admin, "admin", "Nights Admin");
      const banned = await person(admin, "player", "Nights Banned");
      made.people.push(chief, banned);
      assertThrough(await through.people(chief, { action: "ban", userId: banned.id, reason: "Test." }), "the ban");
      assertEquals(sqlStateOf(await through.signUpForSeason(banned, season)), "FSB01");
    });

    await t.step("Send now is an organizer's, and with no key leaves everything queued", async () => {
      assertEquals((await call("send-emails", { token: ana.token })).status, 403);
      const now = await call("send-emails", { token: organizer.token });
      assertEquals(now.body, { sent: 0, failed: 0, noKey: true });
      assertEquals((await queued(ana.id)).map((row) => row.attempts), [0, 0]);
    });
  });
});
