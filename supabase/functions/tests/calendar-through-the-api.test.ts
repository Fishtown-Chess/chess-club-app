// Calendar emails, season sign-ups and the feed through the API,
// against the local stack: a player signs up for a season through the sign-up function, never
// straight from the browser, and leaves it over PostgREST (where safeupdate refuses an UPDATE or
// DELETE with no WHERE, inside triggers too); the feed and a night's file over GET with no session;
// the unsubscribe page and its button; send-emails, an organizer's "Send now", refuses a player and,
// with no RESEND_API_KEY (as here), takes nothing and leaves the emails queued. Resend itself is never
// called: send-emails/send.test.ts covers that with a fake. And the "You're in" email:
// a sign-up taken back over PostgREST moves the next player into the space and queues their
// email, and emails-due, which the web app calls after such a write, is any member's. Needs
// `supabase start`.
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import {
  assertThrough,
  call,
  clientAs,
  localStack,
  makeSeason,
  person,
  serviceRole,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

/** A GET or POST the way a calendar app or a mail app makes it: no key, no session. */
async function fetchPublic(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; type: string; text: string }> {
  const { url } = await localStack();
  const response = await fetch(`${url}/functions/v1/${path}`, init);
  return { status: response.status, type: response.headers.get("Content-Type") ?? "", text: await response.text() };
}

/** An open night in the season, `days` from now. */
async function night(seasonId: string, name: string, days: number, spaces: number | null = null): Promise<string> {
  const start = Date.now() + days * 86_400_000;
  const { data, error } = await admin.from("events").insert({
    name,
    format: "swiss",
    status: "open",
    season_id: seasonId,
    starts_at: new Date(start).toISOString(),
    checkin_opens_at: new Date(start - 1_800_000).toISOString(),
    checkin_closes_at: new Date(start + 3_600_000).toISOString(),
    settings: { rounds: 4 },
    spaces,
  }).select("id").single();
  if (error) throw error;
  return data.id;
}

Deno.test("calendar emails, season sign-ups and the feed through the API", async (t) => {
  await withCleanup(admin, async (made) => {
    const ana = await person(admin, "player", "Ana Calendar");
    const bo = await person(admin, "player", "Bo Calendar");
    const organizer = await person(admin, "organizer", "Olu Calendar");
    made.people.push(ana, bo, organizer);
    const season = await makeSeason(admin, made);
    const first = await night(season, "Calendar test one", 2);
    const full = await night(season, "Calendar test full", 9, 1);
    made.nights.push(first, full);
    assertThrough(await through.signUp(bo, full), "Bo signs up");

    await t.step("a player signs up for the season and is on each night, waiting where it is full", async () => {
      const asAna = await clientAs(ana);
      const signedUp = await through.signUpForSeason(ana, season);
      assertEquals(signedUp.body, { created: true });
      const again = await through.signUpForSeason(ana, season);
      assertEquals(again.body, { created: false }, "twice is no failure");
      const { data } = await asAna.from("event_signups").select("event_id, place").eq("user_id", ana.id);
      assertEquals(
        new Map((data ?? []).map((row) => [row.event_id, row.place])),
        new Map([[first, "in"], [full, "waiting"]]),
      );
      const outbox = await admin.from("email_outbox").select("kind").eq("user_id", ana.id);
      assertEquals(outbox.data?.map((row) => row.kind), ["season"]);
    });

    await t.step("nobody reads the outbox through the API", async () => {
      const { error } = await (await clientAs(ana)).from("email_outbox").select("id");
      assertEquals(error?.code, "42501");
    });

    await t.step("the feed has the night she holds a space on, and works with no session", async () => {
      const { data: tokens } = await (await clientAs(ana)).from("calendar_tokens").select("feed_token, link_token")
        .single();
      assert(tokens);
      const feed = await fetchPublic(`calendar?token=${tokens.feed_token}`);
      assertEquals(feed.status, 200);
      assertEquals(feed.type, "text/calendar; charset=utf-8");
      const unfolded = feed.text.replace(/\r\n /g, "");
      assertStringIncludes(unfolded, `UID:${first}@rookwood.example.com`);
      assertEquals(unfolded.includes(`UID:${full}@`), false);
      const one = await fetchPublic(`calendar?token=${tokens.link_token}&event=${full}`);
      assertEquals(one.status, 200);
      assertStringIncludes(one.text.replace(/\r\n /g, ""), "SUMMARY:Calendar test full");

      const { data: rotated, error } = await (await clientAs(ana)).rpc("rotate_calendar_feed");
      if (error) throw error;
      assertEquals((await fetchPublic(`calendar?token=${tokens.feed_token}`)).status, 404);
      assertEquals((await fetchPublic(`calendar?token=${rotated}`)).status, 200);
    });

    await t.step("leaving the season takes her off both nights, through the API", async () => {
      const asAna = await clientAs(ana);
      const { error } = await asAna.from("season_signups").delete().eq("season_id", season).eq("user_id", ana.id);
      if (error) throw error;
      const { data } = await asAna.from("event_signups").select("event_id").eq("user_id", ana.id);
      assertEquals(data, []);
    });

    await t.step("the unsubscribe link shows a button, and the button turns her emails off", async () => {
      const { data: tokens } = await (await clientAs(ana)).from("calendar_tokens").select("link_token").single();
      assert(tokens);
      const page = await fetchPublic(`unsubscribe?token=${tokens.link_token}`);
      assertEquals(page.status, 200);
      assertStringIncludes(page.text, "Stop calendar emails?");
      const still = await admin.from("profiles").select("calendar_emails").eq("id", ana.id).single();
      assertEquals(still.data?.calendar_emails, true);
      const done = await fetchPublic(`unsubscribe?token=${tokens.link_token}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      });
      assertEquals(done.status, 200);
      const off = await admin.from("profiles").select("calendar_emails").eq("id", ana.id).single();
      assertEquals(off.data?.calendar_emails, false);
    });

    await t.step("the browser cannot sign up by itself: the function does, and sends", async () => {
      const direct = await (await clientAs(bo)).from("event_signups").insert({ event_id: first, user_id: bo.id });
      assertEquals(direct.error?.code, "42501");
      const forSeason = await (await clientAs(bo)).from("season_signups").insert({ season_id: season, user_id: bo.id });
      assertEquals(forSeason.error?.code, "42501");
    });

    await t.step('send-emails is an organizer\'s "Send now": no token is a 401, a player a 403', async () => {
      const none = await call("send-emails", {});
      assertEquals(none.status, 401);
      const player = await call("send-emails", { token: bo.token });
      assertEquals(player.status, 403);
      assertEquals((player.body as { error: string }).error, "not-staff");
    });

    await t.step("with no Resend key it takes nothing, and the emails stay queued", async () => {
      const before = await admin.from("email_outbox").select("id, attempts").eq("user_id", bo.id);
      assert((before.data ?? []).length > 0, "Bo's sign-up queued a confirmation");
      const { status, body } = await call("send-emails", { token: organizer.token });
      assertEquals(status, 200);
      assertEquals(body, { sent: 0, failed: 0, noKey: true });
      const after = await admin.from("email_outbox").select("id, attempts, sent_at, failed_at, skipped_at").eq(
        "user_id",
        bo.id,
      );
      assertEquals(after.data?.map((row) => [row.attempts, row.sent_at, row.failed_at, row.skipped_at]), [[
        0,
        null,
        null,
        null,
      ]]);
    });

    await t.step(
      "claiming through the API, as send-emails does with a key, writes only the rows it names",
      async () => {
        const { data, error } = await admin.rpc("claim_calendar_emails", { p_limit: 20 });
        if (error) throw error;
        const mine = (data as { kind: string; night: { id: string } | null }[]).filter((row) => row.night?.id === full);
        assertEquals(mine.map((row) => row.kind), ["signup"]);
        const ana = await admin.from("email_outbox").select("error").eq("kind", "season").eq(
          "user_id",
          made.people[0].id,
        );
        // Ana left the season and turned emails off: her season email is skipped, not sent.
        assert(["calendar emails are off", "no longer signed up for the season"].includes(ana.data?.[0]?.error ?? ""));
      },
    );
  });
});

Deno.test("a You're in email when the waitlist moves, through the API", async (t) => {
  await withCleanup(admin, async (made) => {
    const ana = await person(admin, "player", "Ana Moves");
    const bo = await person(admin, "player", "Bo Moves");
    made.people.push(ana, bo);
    const season = await makeSeason(admin, made);
    const full = await night(season, "Waitlist email test", 5, 1);
    made.nights.push(full);
    assertThrough(await through.signUp(ana, full), "Ana signs up and has the one space");
    assertThrough(await through.signUp(bo, full), "Bo signs up and waits");

    /** Bo's emails about the night, oldest first. */
    async function bos() {
      const { data, error } = await admin.from("email_outbox").select("kind, attempts, sent_at, skipped_at").eq(
        "user_id",
        bo.id,
      ).eq("event_id", full).order("id");
      if (error) throw error;
      return data;
    }

    await t.step("while his confirmation is still queued, moving in queues nothing more", async () => {
      assertEquals((await bos()).map((row) => row.kind), ["signup"]);
    });

    await t.step("Ana says she can't make it, from the browser, and Bo has her space and an email queued", async () => {
      // His confirmation has gone by the time the line moves.
      const sent = await admin.from("email_outbox").update({ sent_at: new Date().toISOString() }).eq("user_id", bo.id)
        .eq("event_id", full);
      if (sent.error) throw sent.error;
      const { error } = await (await clientAs(ana)).from("event_declines").insert({ event_id: full, user_id: ana.id });
      if (error) throw error;
      const { data } = await admin.from("event_signups").select("user_id, place").eq("event_id", full);
      assertEquals(data, [{ user_id: bo.id, place: "in" }]);
      const rows = await bos();
      assertEquals(rows.map((row) => row.kind), ["signup", "moved_in"]);
      assertEquals(rows[1].sent_at, null);
    });

    await t.step("emails-due is any signed-in member's, and nobody else's", async () => {
      const none = await call("emails-due", {});
      assertEquals(none.status, 401);
      const asked = await call("emails-due", { token: ana.token });
      assertEquals(asked.status, 200);
      assertEquals(asked.body, {}, "it says nothing about the queue");
    });

    await t.step("with no Resend key the email stays queued, untaken, for the day there is one", async () => {
      const rows = await bos();
      assertEquals([rows[1].kind, rows[1].attempts, rows[1].sent_at, rows[1].skipped_at], ["moved_in", 0, null, null]);
    });

    await t.step("what takes the emails hands it over with the night and his place on it", async () => {
      const { data, error } = await admin.rpc("claim_calendar_emails", { p_limit: 20 });
      if (error) throw error;
      const mine = (data as { kind: string; email: string; night: { id: string; place: string } | null }[]).filter(
        (row) => row.night?.id === full,
      );
      assertEquals(mine.map((row) => [row.kind, row.night?.place]), [["moved_in", "in"]]);
    });
  });
});

Deno.test("a reminder before a meetup, for a club that has turned it on, through the API", async (t) => {
  await withCleanup(admin, async (made) => {
    const ana = await person(admin, "player", "Ana Reminded");
    const bo = await person(admin, "player", "Bo Just Signed Up");
    made.people.push(ana, bo);
    const season = await makeSeason(admin, made);
    // Six hours off: inside the eight the club is about to set.
    const soon = await night(season, "Reminder test", 0.25);
    made.nights.push(soon);
    assertThrough(await through.signUp(ana, soon), "Ana signs up");
    assertThrough(await through.signUp(bo, soon), "Bo signs up");
    // Ana signed up two days ago, and her confirmation went then. Bo's sign-up is a moment old.
    const backdated = await admin.from("event_signups").update({
      created_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    }).eq("event_id", soon).eq("user_id", ana.id);
    if (backdated.error) throw backdated.error;
    const confirmed = await admin.from("email_outbox").update({ sent_at: new Date().toISOString() }).eq(
      "event_id",
      soon,
    );
    if (confirmed.error) throw confirmed.error;

    async function reminders() {
      const { data, error } = await admin.from("email_outbox").select("user_id, sent_at, skipped_at").eq(
        "event_id",
        soon,
      )
        .eq("kind", "reminder");
      if (error) throw error;
      return data;
    }
    async function setHours(hours: number | null) {
      const { error } = await admin.from("club_settings").update({ reminder_hours: hours }).eq("only_row", true);
      if (error) throw error;
    }
    const before = await admin.from("club_settings").select("reminder_hours").single();
    if (before.error) throw before.error;

    try {
      await t.step("with no hours set, the job reminds nobody", async () => {
        await setHours(null);
        const ran = await admin.rpc("remind_of_meetups");
        if (ran.error) throw ran.error;
        assertEquals(ran.data, 0);
        assertEquals(await reminders(), []);
      });

      await t.step(
        "with eight hours set, it queues one for the player who has had a space since before them",
        async () => {
          await setHours(8);
          const ran = await admin.rpc("remind_of_meetups");
          if (ran.error) throw ran.error;
          assert((ran.data ?? 0) >= 1, "it says how many it queued");
          assertEquals(await reminders(), [{ user_id: ana.id, sent_at: null, skipped_at: null }]);
          const again = await admin.rpc("remind_of_meetups");
          if (again.error) throw again.error;
          assertEquals((await reminders()).length, 1, "and not a second, the next time it runs");
        },
      );

      await t.step("the job and its key are nobody's through the API", async () => {
        const asAna = await clientAs(ana);
        assert((await asAna.rpc("remind_of_meetups")).error, "a player cannot run the job");
        assert((await asAna.rpc("email_timer_key_is", { p_key: "a-guess" })).error, "or ask about its key");
        assert((await asAna.rpc("email_timer_key")).error, "or read it");
        assert((await admin.rpc("email_timer_key")).error, "and the functions' own key does not read it either");
      });

      await t.step(
        "emails-due refuses a timer key that is not the database's, with a sign-in beside it or not",
        async () => {
          assertEquals((await call("emails-due", { body: { timer_key: "a-guess" } })).status, 401);
          assertEquals((await call("emails-due", { token: ana.token, body: { timer_key: "a-guess" } })).status, 401);
          assertEquals((await call("emails-due", { token: ana.token })).status, 200, "a member still asks as before");
        },
      );

      await t.step("what takes the emails hands the reminder over with the night", async () => {
        const { data, error } = await admin.rpc("claim_calendar_emails", { p_limit: 20 });
        if (error) throw error;
        const mine = (data as { kind: string; email: string; night: { id: string; place: string } | null }[]).filter(
          (row) => row.night?.id === soon,
        );
        assertEquals(mine.map((row) => [row.kind, row.night?.place]), [["reminder", "in"]]);
      });
    } finally {
      await setHours(before.data.reminder_hours);
    }
  });
});
