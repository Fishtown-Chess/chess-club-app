// Who was new and who came back, through the API as the organizer's screen asks for it.
//
// came_back_nights() and came_back_first_timers() are database functions, not edge functions. The
// pgTAP suite (supabase/tests/31_who_was_new_and_who_came_back.sql) tests every definition as the
// database owner taking a role; this signs real people in and asks the API with the calls
// apps/web/src/came-back/supabase-came-back.ts makes: an anonymous visitor and a player are refused,
// and an organizer and an admin get the same numbers.
import { assert, assertEquals } from "@std/assert";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "../_shared/auth.ts";
import { checkIn, clientAs, localStack, member, person, serviceRole, withCleanup } from "./local.ts";

const admin = await serviceRole();

/** The refusal's code, as Postgres or the API gave it. */
const codeOf = (answer: { error: { code?: string } | null }) => answer.error?.code ?? null;

Deno.test("only organizers and admins read who came back, through the API", async (t) => {
  await withCleanup(admin, async (made) => {
    const olu = await person(admin, "organizer", "Came-back Olu");
    const ada = await person(admin, "admin", "Came-back Ada");
    const pia = await person(admin, "player", "Came-back Pia");
    const ana = await member(admin, "Came-back Ana", 1200);
    const bo = await member(admin, "Came-back Bo", 1100);
    made.people.push(olu, ada, pia, ana, bo);
    // A new account is "Player" and eight characters until its owner names it. These two have.
    for (const [who, name] of [[ana, "Came-back Ana"], [bo, "Came-back Bo"]] as const) {
      const named = await admin.from("profiles").update({ display_name: name }).eq("id", who.id);
      if (named.error) throw named.error;
    }

    const season = await admin
      .from("seasons")
      .insert({ name: "Came-back API season", starts_on: "2025-10-01", ends_on: "2025-11-30" })
      .select("id")
      .single();
    if (season.error) throw season.error;
    made.seasons.push(season.data.id);

    // Two Tuesdays at 7 PM in Rookwood, a week apart, last year. Ana and Bo are new on the
    // first; only Ana comes to the second. The clocks go back between the second and four weeks on.
    const nights: string[] = [];
    for (
      const [name, startsAt] of [["Came-back night 1", "2025-10-14T23:00:00+00:00"], [
        "Came-back night 2",
        "2025-10-21T23:00:00+00:00",
      ]] as const
    ) {
      const event = await admin
        .from("events")
        .insert({
          name,
          season_id: season.data.id,
          format: "swiss",
          status: "closed",
          starts_at: startsAt,
          checkin_opens_at: new Date(Date.parse(startsAt) - 3_600_000).toISOString(),
          checkin_closes_at: startsAt,
          settings: { rounds: 3 },
        })
        .select("id")
        .single();
      if (event.error) throw event.error;
      made.nights.push(event.data.id);
      nights.push(event.data.id);
    }
    await checkIn(admin, nights[0]!, [ana.id, bo.id]);
    await checkIn(admin, nights[1]!, [ana.id]);

    const { url, anonKey } = await localStack();
    const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

    await t.step("an anonymous visitor is refused both", async () => {
      assertEquals(codeOf(await anon.rpc("came_back_nights")), "42501");
      assertEquals(codeOf(await anon.rpc("came_back_first_timers")), "42501");
    });

    await t.step("a signed-in player is refused both, with the database's words", async () => {
      const asPia = await clientAs(pia);
      const nightsAnswer = await asPia.rpc("came_back_nights");
      assertEquals(codeOf(nightsAnswer), "42501");
      assertEquals(nightsAnswer.error?.message, "only an organizer or an admin can see who was new and who came back");
      assertEquals(nightsAnswer.data, null);
      assertEquals(codeOf(await asPia.rpc("came_back_first_timers")), "42501");
    });

    const board = async (client: Client) => {
      const [rows, firstTimers] = await Promise.all([
        client.rpc("came_back_nights"),
        client.rpc("came_back_first_timers"),
      ]);
      if (rows.error) throw rows.error;
      if (firstTimers.error) throw firstTimers.error;
      return {
        nights: rows.data
          .filter((row) => nights.includes(row.event_id))
          .map((
            row,
          ) => [row.name, row.at_round_one, row.came, row.new_players, row.came_back, row.not_back, row.not_known]),
        firstTimers: firstTimers.data
          .filter((row) => nights.includes(row.event_id))
          .map((row) => [row.display_name, row.came_back, row.former])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        knownBy: rows.data.find((row) => row.event_id === nights[0])?.known_by,
      };
    };

    await t.step("an organizer gets each night's numbers and the first-timers by name", async () => {
      const seen = await board(await clientAs(olu));
      assertEquals(seen.nights, [
        // Newest first. No round was paired on either, so there is no headcount at round one.
        ["Came-back night 2", null, 1, 0, 0, 0, 0],
        ["Came-back night 1", null, 2, 2, 1, 1, 0],
      ]);
      assertEquals(seen.firstTimers, [
        ["Came-back Ana", true, false],
        ["Came-back Bo", false, false],
      ]);
      // Four weeks on the club's clock: 7 PM on 11 November, after the clocks went back.
      assert(seen.knownBy !== undefined && Date.parse(seen.knownBy) === Date.parse("2025-11-12T00:00:00Z"));
    });

    await t.step("how they heard: a player answers for themselves once, and reads only their own", async () => {
      const asPia = await clientAs(pia);
      const answered = await asPia.from("how_they_heard").insert({ user_id: pia.id, source: "reddit" });
      assertEquals(answered.error, null);
      assertEquals(codeOf(await asPia.from("how_they_heard").insert({ user_id: pia.id, source: "friend" })), "23505");
      assertEquals(codeOf(await asPia.from("how_they_heard").insert({ user_id: ana.id, source: "friend" })), "42501");
      // Ana's answer, as she gave it on her own first visit.
      const hers = await admin.from("how_they_heard").insert({ user_id: ana.id, source: "instagram" });
      if (hers.error) throw hers.error;
      const seen = await asPia.from("how_they_heard").select("user_id, source");
      assertEquals(seen.error, null);
      assertEquals(seen.data, [{ user_id: pia.id, source: "reddit" }]);
      // No update or delete grant: refused, not just zero rows.
      assertEquals(
        codeOf(await asPia.from("how_they_heard").update({ source: "other" }).eq("user_id", pia.id)),
        "42501",
      );
      assertEquals(codeOf(await asPia.from("how_they_heard").delete().eq("user_id", pia.id)), "42501");
    });

    await t.step("how they heard: an anonymous visitor reads and writes none", async () => {
      assertEquals(codeOf(await anon.from("how_they_heard").select("user_id")), "42501");
      assertEquals(codeOf(await anon.from("how_they_heard").insert({ user_id: ana.id, source: "other" })), "42501");
    });

    await t.step("how they heard: an organizer reads every answer, and the board counts them", async () => {
      const asOlu = await clientAs(olu);
      const answers = await asOlu.from("how_they_heard").select("user_id, source").in("user_id", [ana.id, pia.id]);
      if (answers.error) throw answers.error;
      assertEquals(answers.data.length, 2);
      const rows = await asOlu.rpc("came_back_nights");
      if (rows.error) throw rows.error;
      const first = rows.data.find((row) => row.event_id === nights[0])!;
      assertEquals([first.heard_instagram, first.heard_friend, first.heard_reddit], [1, 0, 0]);
    });

    await t.step("an admin gets the same", async () => {
      assertEquals(await board(await clientAs(ada)), await board(await clientAs(olu)));
    });
  });
});
