// An organizer's writes at the door through the check-in function, against the local stack: the
// night's organizer checks a player in and out, moves a waiting player up, which queues their
// "You're in" email, and fixes a name; a player is refused, an organizer who does not run the night
// is refused by the database, and the browser's own version of each is refused, whoever makes it,
// while a player's own check-in and name are still the browser's writes. pgTAP 95 has each write in
// the database. Needs `supabase start`.
import { assertEquals } from "@std/assert";
import {
  call,
  clientAs,
  makeNight,
  member,
  type Person,
  person,
  serviceRole,
  sqlStateOf,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

const door = (someone: Person, body: Record<string, unknown>) => call("check-in", { token: someone.token, body });

Deno.test("a check-in, a move up and a name through the check-in function", async (t) => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Olu Door");
    const elsewhere = await person(admin, "organizer", "Uma Door", { listed: false });
    const ana = await person(admin, "player", "Ana Door");
    const bo = await member(admin, "Bo Door", 1500);
    const cy = await member(admin, "Cy Door", 1400);
    made.people.push(organizer, elsewhere, ana, bo, cy);
    const night = await makeNight(admin, "Door function test");
    made.nights.push(night);
    const here = async () =>
      (await admin.from("event_checkins").select("user_id").eq("event_id", night).order("checked_in_at")).data
        ?.map((row) => row.user_id);
    const nameOf = async (id: string) =>
      (await admin.from("profiles").select("display_name").eq("id", id).single()).data?.display_name;
    // A new account goes by a made-up name until its profile is saved, which is what an organizer fixes.
    const bosName = await nameOf(bo.id);
    const terms = (await admin.rpc("terms_version")).data as number;

    await t.step("no token is a 401, a player a 403, and a body that is none of the four a 400", async () => {
      const checkIn = { action: "in", eventId: night, userId: bo.id };
      assertEquals((await call("check-in", { body: checkIn })).status, 401);
      assertEquals((await door(ana, checkIn)).status, 403);
      assertEquals((await door(organizer, { ...checkIn, action: "arrive" })).status, 400);
      assertEquals((await door(organizer, { action: "in", eventId: night })).status, 400, "a check-in says who");
      assertEquals((await door(organizer, { action: "name", userId: bo.id })).status, 400, "a name fix says the name");
      assertEquals(await here(), []);
    });

    await t.step("the browser's own version is refused, an organizer's too", async () => {
      const browser = await clientAs(organizer);
      const checkIn = await browser.from("event_checkins").insert({ event_id: night, user_id: bo.id });
      assertEquals(checkIn.error?.code, "42501");
      const moved = await browser.rpc("move_up", { p_event: night, p_player: bo.id });
      assertEquals(moved.error?.code, "42501");
      const named = await browser.from("profiles").update({ display_name: "Bo Changed" }).eq("id", bo.id);
      assertEquals(named.error?.code, "42501");
      assertEquals([await here(), await nameOf(bo.id)], [[], bosName]);
    });

    await t.step("a player's own check-in, check-out and name are still the browser's", async () => {
      const browser = await clientAs(ana);
      assertEquals((await browser.from("event_checkins").insert({ event_id: night, user_id: ana.id })).error, null);
      assertEquals(await here(), [ana.id]);
      const left = await browser.from("event_checkins").delete().eq("event_id", night).eq("user_id", ana.id)
        .select("user_id");
      assertEquals(left.data, [{ user_id: ana.id }]);
      // A first save agrees to the rules and terms, as the profile screen's does.
      const saved = await browser.from("profiles").update({ display_name: "Ana At The Door", terms_version: terms })
        .eq("id", ana.id);
      assertEquals(saved.error, null);
      assertEquals(await nameOf(ana.id), "Ana At The Door");
    });

    await t.step("the organizer checks a player in and out, in their own name", async () => {
      const checkIn = { action: "in", eventId: night, userId: bo.id };
      const notTheirs = await door(elsewhere, checkIn);
      assertEquals(
        [notTheirs.status, sqlStateOf(notTheirs)],
        [409, "42501"],
        "the database refuses a night not theirs",
      );
      assertEquals((await door(organizer, checkIn)).body, { changed: true });
      assertEquals((await door(organizer, checkIn)).body, { changed: false }, "checked in already is no failure");
      assertEquals(await here(), [bo.id]);
      assertEquals((await door(elsewhere, { ...checkIn, action: "out" })).body, { changed: false, checkedIn: true });
      assertEquals(await here(), [bo.id], "an organizer who does not run the night takes nobody out");
      assertEquals((await door(organizer, { ...checkIn, action: "out" })).body, { changed: true, checkedIn: false });
      assertEquals((await door(organizer, { ...checkIn, action: "out" })).body, { changed: false, checkedIn: false });
      assertEquals(await here(), []);
    });

    await t.step("moves a waiting player up, over the limit, and their email is queued and asked for", async () => {
      // A night next week with one space: Bo has it and Cy waits.
      const limited = await makeNight(admin, "Door function test, one space", { startsInHours: 7 * 24 });
      made.nights.push(limited);
      const spaces = await admin.from("events").update({ spaces: 1 }).eq("id", limited);
      assertEquals(spaces.error, null);
      for (const player of [bo, cy]) {
        const signedUp = await admin.from("event_signups").insert({ event_id: limited, user_id: player.id });
        assertEquals(signedUp.error, null);
      }
      const placeOf = async (id: string) =>
        (await admin.from("event_signups").select("place").eq("event_id", limited).eq("user_id", id).single()).data
          ?.place;
      assertEquals([await placeOf(bo.id), await placeOf(cy.id)], ["in", "waiting"]);

      const moveUp = { action: "move-up", eventId: limited, userId: cy.id };
      const notTheirs = await door(elsewhere, moveUp);
      assertEquals([notTheirs.status, sqlStateOf(notTheirs)], [409, "42501"]);
      assertEquals((await door(organizer, moveUp)).body, { changed: true, overTheLimit: true, waitingAhead: 0 });
      assertEquals(await placeOf(cy.id), "in");
      const queued = await admin.from("email_outbox").select("kind").eq("event_id", limited).eq("user_id", cy.id)
        .eq("kind", "moved_in");
      assertEquals(queued.data?.length, 1, 'their "You\'re in" email was queued by the move');
      assertEquals((await door(organizer, moveUp)).body, { changed: false }, "they no longer wait");
      const log = await admin.from("audit_log").select("actor_id").eq("table_name", "event_signups")
        .eq("row_id", `${limited}/${cy.id}`);
      assertEquals(log.data?.map((row) => row.actor_id), [organizer.id]);

      // A night that has started checks in, and does not move up.
      const started = await door(organizer, { ...moveUp, eventId: night });
      assertEquals(started.status, 200, "nobody waits there, so nothing is moved");
      assertEquals(started.body, { changed: false });
    });

    await t.step("fixes a player's name, and the database keeps one member to a name", async () => {
      const fix = { action: "name", userId: bo.id, name: "  Bo   Door-Li " };
      assertEquals((await door(organizer, fix)).body, { changed: true });
      assertEquals(await nameOf(bo.id), "Bo Door-Li", "tidied by the database");
      const log = await admin.from("audit_log").select("actor_id").eq("table_name", "profiles").eq("row_id", bo.id)
        .eq("action", "UPDATE").order("id", { ascending: false }).limit(1);
      assertEquals(log.data?.[0]?.actor_id, organizer.id);
      const taken = await door(organizer, { ...fix, name: "ana at the door" });
      assertEquals([taken.status, sqlStateOf(taken)], [409, "23505"], "another member goes by it");
      assertEquals((await door(organizer, { ...fix, userId: crypto.randomUUID() })).body, { changed: false });
      assertEquals(await nameOf(bo.id), "Bo Door-Li");
    });
  });
});
