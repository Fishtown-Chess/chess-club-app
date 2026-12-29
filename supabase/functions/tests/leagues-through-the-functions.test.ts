// A season, a league with who runs it, and a draft's deletion through the functions,
// against the local stack: an admin makes a league with its organizers in one call; the
// league's organizer makes and changes a season in it, changes the league, and hands it to another;
// an organizer who does not run it and a player are refused; a draft is deleted through save-night
// and an open night is not; and the browser's own write to seasons, leagues or league_organizers,
// or its deletion of a draft, is refused, an admin's too. pgTAP 91 has each write in the database.
// Needs `supabase start`.
import { assertEquals } from "@std/assert";
import { call, clientAs, person, serviceRole, sqlStateOf, through, withCleanup } from "./local.ts";

const admin = await serviceRole();

interface LeagueBody {
  changed: boolean;
  league: { id: string; name: string; slug: string; place: string | null; description: string | null } | null;
}

Deno.test("a season, a league and a draft's deletion through the functions", async (t) => {
  // This test's leagues, removed at the end with the seasons in them: a league with a season cannot be deleted.
  const leagues: string[] = [];
  const failures: unknown[] = [];
  try {
    await withCleanup(admin, async (made) => {
      const chief = await person(admin, "admin", "Mo Leagues");
      const olu = await person(admin, "organizer", "Olu Leagues", { listed: false });
      const uma = await person(admin, "organizer", "Uma Leagues", { listed: false });
      const ana = await person(admin, "player", "Ana Leagues");
      made.people.push(chief, olu, uma, ana);
      const tag = crypto.randomUUID().slice(0, 8);
      const listed = async (leagueId: string) =>
        ((await admin.from("league_organizers").select("user_id, added_by").eq("league_id", leagueId)).data ?? [])
          .map((row) => row.user_id).sort();
      let leagueId = "";
      let seasonId = "";

      await t.step("no token is a 401, a player a 403, and a body that is neither a 400", async () => {
        const season = { action: "season", name: "No", startsOn: "2031-01-01", endsOn: "2031-03-31" };
        assertEquals((await call("leagues", { body: season })).status, 401);
        assertEquals((await through.leagues(ana, season)).status, 403);
        assertEquals((await through.leagues(chief, { action: "tournament", name: "No" })).status, 400);
        assertEquals((await through.leagues(chief, { action: "season", name: "No" })).status, 400, "a season has days");
        assertEquals(
          (await through.leagues(chief, { action: "league", name: "No", organizers: "everyone" })).status,
          400,
          "a league's organizers are a list",
        );
        assertEquals(
          (await through.leagues(chief, { ...season, format: "casual" })).status,
          400,
          "a season is Swiss or the Ladder",
        );
      });

      await t.step("an admin makes a league with who runs it, in one call", async () => {
        const answer = await through.leagues(chief, {
          action: "league",
          name: `Leagues ${tag}`,
          place: "The back room",
          description: null,
          organizers: [olu.id],
        });
        assertEquals(answer.status, 200, JSON.stringify(answer.body));
        const body = answer.body as LeagueBody;
        leagueId = body.league!.id;
        leagues.push(leagueId);
        assertEquals(body, {
          changed: true,
          league: {
            id: leagueId,
            name: `Leagues ${tag}`,
            slug: `leagues-${tag}`,
            place: "The back room",
            description: null,
          },
        });
        assertEquals(await listed(leagueId), [olu.id]);
        const row = await admin.from("league_organizers").select("added_by").eq("league_id", leagueId).single();
        assertEquals(row.data?.added_by, chief.id, "the list says who added them");
      });

      await t.step("only an admin makes a league, and a player cannot be listed: both or neither", async () => {
        const byOrganizer = await through.leagues(olu, {
          action: "league",
          name: `Olu's ${tag}`,
          organizers: [olu.id],
        });
        assertEquals(byOrganizer.status, 409);
        assertEquals(sqlStateOf(byOrganizer), "42501");
        const withPlayer = await through.leagues(chief, {
          action: "league",
          name: `Half ${tag}`,
          organizers: [olu.id, ana.id],
        });
        assertEquals(withPlayer.status, 409);
        assertEquals(sqlStateOf(withPlayer), "42501");
        const half = await admin.from("leagues").select("id").in("name", [`Olu's ${tag}`, `Half ${tag}`]);
        assertEquals(half.data, [], "neither league was made");
      });

      await t.step("the browser's own write is refused, an admin's too", async () => {
        const asChief = await clientAs(chief);
        const league = await asChief.from("leagues").insert({ name: `Direct ${tag}` });
        assertEquals(league.error?.code, "42501");
        const rename = await asChief.from("leagues").update({ name: `Renamed ${tag}` }).eq("id", leagueId);
        assertEquals(rename.error?.code, "42501");
        const list = await asChief.from("league_organizers").insert({ league_id: leagueId, user_id: uma.id });
        assertEquals(list.error?.code, "42501");
        const season = await (await clientAs(olu)).from("seasons").insert({
          name: `Direct ${tag}`,
          league_id: leagueId,
          starts_on: "2031-01-01",
          ends_on: "2031-03-31",
        });
        assertEquals(season.error?.code, "42501");
        assertEquals(await listed(leagueId), [olu.id]);
      });

      await t.step("the league's organizer makes a season in it and changes it, in their own name", async () => {
        const created = await through.leagues(olu, {
          action: "season",
          name: `Spring ${tag}`,
          leagueId,
          startsOn: "2031-03-01",
          endsOn: "2031-05-31",
          format: "ladder",
        });
        assertEquals(created.status, 200, JSON.stringify(created.body));
        seasonId = (created.body as { seasonId: string }).seasonId;
        made.seasons.push(seasonId);
        assertEquals(created.body, { seasonId, changed: true });
        const changed = await through.leagues(olu, {
          action: "season",
          seasonId,
          name: `Spring ${tag}, longer`,
          startsOn: "2031-03-01",
          endsOn: "2031-06-30",
        });
        assertEquals(changed.body, { seasonId, changed: true });
        const row = await admin.from("seasons").select("name, league_id, ends_on, format").eq("id", seasonId).single();
        assertEquals(row.data, {
          name: `Spring ${tag}, longer`,
          league_id: leagueId,
          ends_on: "2031-06-30",
          format: "ladder",
        }, "the league and the format, left out, are as they were");
        const log = await admin.from("audit_log").select("actor_id").eq("table_name", "seasons").eq("row_id", seasonId);
        assertEquals([...new Set((log.data ?? []).map((entry) => entry.actor_id))], [olu.id]);
      });

      await t.step("an organizer who does not run the league is refused, by the database", async () => {
        const made409 = await through.leagues(uma, {
          action: "season",
          name: `Not theirs ${tag}`,
          leagueId,
          startsOn: "2031-09-01",
          endsOn: "2031-11-30",
        });
        assertEquals(made409.status, 409);
        assertEquals(sqlStateOf(made409), "42501");
        const change = await through.leagues(uma, {
          action: "season",
          seasonId,
          name: "Taken",
          startsOn: "2031-03-01",
          endsOn: "2031-06-30",
        });
        assertEquals(change.body, { seasonId, changed: false });
        const league = await through.leagues(uma, { action: "league", leagueId, name: "Taken", organizers: [uma.id] });
        assertEquals(league.body, { changed: false, league: null });
        assertEquals(await listed(leagueId), [olu.id], "the list is as it was");
        const notADay = await through.leagues(olu, {
          action: "season",
          seasonId,
          name: "Bad day",
          startsOn: "the first",
          endsOn: "2031-06-30",
        });
        assertEquals(notADay.status, 409, "the database reads the days");
      });

      await t.step("a draft is deleted through save-night, by one who runs it, and an open night is not", async () => {
        const start = Date.parse("2031-03-06T19:00:00-05:00");
        const night = {
          name: `Draft ${tag}`,
          format: "ladder",
          settings: {},
          season_id: seasonId,
          starts_at: new Date(start).toISOString(),
          checkin_opens_at: new Date(start - 1_800_000).toISOString(),
          checkin_closes_at: new Date(start + 3_600_000).toISOString(),
        };
        const draft = await through.makeNight(olu, night);
        assertEquals(draft.status, 200, JSON.stringify(draft.body));
        const draftId = (draft.body as { eventId: string }).eventId;
        made.nights.push(draftId);
        const direct = await (await clientAs(olu)).from("events").delete().eq("id", draftId);
        assertEquals(direct.error?.code, "42501", "not from the browser by itself");
        assertEquals((await through.deleteDraft(ana, draftId)).status, 403);
        assertEquals((await through.deleteDraft(uma, draftId)).status, 403, "nor by an organizer who does not run it");
        assertEquals((await through.deleteDraft(olu, draftId)).body, { eventId: draftId, changed: true });
        assertEquals((await admin.from("events").select("id").eq("id", draftId)).data, []);

        const second = await through.makeNight(olu, { ...night, name: `Opened ${tag}` });
        const openId = (second.body as { eventId: string }).eventId;
        made.nights.push(openId);
        assertEquals((await through.saveNight(olu, openId, { status: "open" }, ["draft"])).status, 200);
        assertEquals(
          (await through.deleteDraft(olu, openId)).body,
          { eventId: openId, changed: false },
          "opened meanwhile: left alone",
        );
        assertEquals((await admin.from("events").select("status").eq("id", openId).single()).data?.status, "open");
      });

      await t.step("the league's organizer hands it to another in one save, and no longer runs it", async () => {
        const handed = await through.leagues(olu, {
          action: "league",
          leagueId,
          name: `Leagues ${tag}`,
          place: "Upstairs",
          description: "Thursdays.",
          organizers: [uma.id],
        });
        assertEquals((handed.body as LeagueBody).league?.place, "Upstairs");
        assertEquals(await listed(leagueId), [uma.id]);
        const again = await through.leagues(olu, { action: "league", leagueId, name: "Back", organizers: [olu.id] });
        assertEquals(again.body, { changed: false, league: null });
        assertEquals(await listed(leagueId), [uma.id]);
      });
    });
  } catch (error) {
    failures.push(error);
  }
  for (const league of leagues) {
    await admin.from("events").delete().eq("league_id", league);
    await admin.from("seasons").delete().eq("league_id", league);
    const { error } = await admin.from("leagues").delete().eq("id", league);
    if (error) failures.push(error);
  }
  if (failures.length > 0) throw failures[0];
});
