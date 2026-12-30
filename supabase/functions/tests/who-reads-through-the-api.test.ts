// Who reads members' data, through the API, against the
// local stack: a new account, signed in with its own token, reads its own profile and the night, and
// nobody else's name or sign-up, until an organizer checks it in; a banned login reads nothing about
// anyone else until the ban is lifted. pgTAP 86 has every table; this is the same rule over HTTP,
// as a browser or a script with a member's token would meet it. Needs `supabase start`.
import { assert, assertEquals } from "@std/assert";
import { assertThrough, call, clientAs, makeSeason, person, serviceRole, through, withCleanup } from "./local.ts";

const admin = await serviceRole();

/** An open night with check-in open now, in the season. */
async function night(seasonId: string, name: string): Promise<string> {
  const start = Date.now() + 20 * 60_000;
  const { data, error } = await admin.from("events").insert({
    name,
    format: "swiss",
    status: "open",
    season_id: seasonId,
    starts_at: new Date(start).toISOString(),
    checkin_opens_at: new Date(start - 30 * 60_000).toISOString(),
    checkin_closes_at: new Date(start + 60 * 60_000).toISOString(),
    settings: { rounds: 4 },
  }).select("id").single();
  if (error) throw error;
  return data.id;
}

Deno.test("who reads members' data, through the API", async (t) => {
  await withCleanup(admin, async (made) => {
    const ana = await person(admin, "player", "Ana Reads");
    const nia = await person(admin, "player", "Nia Newhere", { newHere: true });
    const zed = await person(admin, "player", "Zed Reads");
    const organizer = await person(admin, "organizer", "Olu Reads");
    const boss = await person(admin, "admin", "Mo Reads");
    made.people.push(ana, nia, zed, organizer, boss);
    const season = await makeSeason(admin, made);
    const tonight = await night(season, "Who reads test");
    made.nights.push(tonight);
    assertThrough(await through.signUp(ana, tonight), "Ana signs up");
    assertThrough(await through.signUp(nia, tonight), "Nia signs up");
    const ours = [ana.id, nia.id, zed.id, organizer.id];

    await t.step("a new account reads its own profile and sign-up, and nobody else's", async () => {
      const asNia = await clientAs(nia);
      const sees = await asNia.rpc("sees_members");
      assertEquals(sees.data, false);
      const profiles = await asNia.from("profiles").select("id").in("id", ours);
      assertEquals(profiles.data?.map((row) => row.id), [nia.id]);
      const signups = await asNia.from("event_signups").select("user_id").eq("event_id", tonight);
      assertEquals(signups.data?.map((row) => row.user_id), [nia.id]);
      const ratings = await asNia.from("ratings").select("user_id").in("user_id", ours);
      assert((ratings.data ?? []).every((row) => row.user_id === nia.id));
    });

    await t.step("the night and its numbers it does read", async () => {
      const asNia = await clientAs(nia);
      const nights = await asNia.from("events").select("id").eq("id", tonight);
      assertEquals(nights.data?.length, 1);
      const counts = await asNia.rpc("night_counts", { p_event: tonight });
      assertEquals(counts.data, [{ coming: 2, here: 0, waiting: 0 }]);
    });

    await t.step("an organizer checks it in, and it reads what members read", async () => {
      // Through the check-in function, as an organizer's check-in for a player is written.
      const checkedIn = await call("check-in", {
        token: organizer.token,
        body: { action: "in", eventId: tonight, userId: nia.id },
      });
      assertEquals(checkedIn.body, { changed: true });
      const asNia = await clientAs(nia);
      assertEquals((await asNia.rpc("sees_members")).data, true);
      const profiles = await asNia.from("profiles").select("id").in("id", ours);
      assertEquals(new Set(profiles.data?.map((row) => row.id)), new Set(ours));
      const signups = await asNia.from("event_signups").select("user_id").eq("event_id", tonight);
      assertEquals(new Set(signups.data?.map((row) => row.user_id)), new Set([ana.id, nia.id]));
    });

    await t.step("nobody reads or writes the first check-ins through the API", async () => {
      const asNia = await clientAs(nia);
      assertEquals((await asNia.from("first_checkins").select("user_id")).error?.code, "42501");
      assertEquals((await asNia.from("first_checkins").insert({ user_id: nia.id })).error?.code, "42501");
    });

    await t.step("a banned login reads its own profile and no other, until the ban is lifted", async () => {
      const asZed = await clientAs(zed);
      const before = await asZed.from("profiles").select("id").in("id", ours);
      assertEquals(before.data?.length, 4, "a member, he reads everyone before the ban");
      // Only an admin bans, through the people function.
      assertThrough(await through.people(boss, { action: "ban", userId: zed.id, reason: "Test" }), "the ban");
      const banned = await admin.from("player_bans").select("id").eq("player_id", zed.id).single();
      if (banned.error) throw banned.error;
      assertEquals((await asZed.rpc("sees_members")).data, false);
      const during = await asZed.from("profiles").select("id").in("id", ours);
      assertEquals(during.data?.map((row) => row.id), [zed.id]);
      const signups = await asZed.from("event_signups").select("user_id").eq("event_id", tonight);
      assertEquals(signups.data, []);
      const ban = await asZed.rpc("my_ban");
      assertEquals(ban.data?.length, 1, "that he is banned he still reads");
      assertEquals((await through.people(boss, { action: "lift", banId: banned.data.id })).body, { changed: true });
      const after = await asZed.from("profiles").select("id").in("id", ours);
      assertEquals(after.data?.length, 4);
    });
  });
});
