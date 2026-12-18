// A player's own game history, read through the API as the profile screen reads it.
//
// my_game_history() is a database function, not an edge function. The pgTAP suite
// (supabase/tests/26_a_players_own_game_history.sql) tests it as the database owner taking a role;
// this calls it the way the app does: over the API, as a signed-in player, with the arguments
// apps/web/src/profile/supabase-profile.ts sends. Paging, the season and date filters, whose
// history it is, and that the pages hold still when the ratings are replayed between two of them.
import { assert, assertEquals } from "@std/assert";
import { createClient } from "@supabase/supabase-js";
import type { Client } from "../_shared/auth.ts";
import type { Database } from "../../../apps/web/src/lib/database.types.ts";
import { clientAs, localStack, person, serviceRole, withCleanup } from "./local.ts";

const admin = await serviceRole();

/** The page size the app asks for (HISTORY_PAGE_SIZE in apps/web/src/profile/history.ts). */
const PAGE = 20;

type Result = "1-0" | "0-1" | "1/2-1/2" | "+/-";

Deno.test("a player reads their own game history through the API", async (t) => {
  await withCleanup(admin, async (made) => {
    const ana = await person(admin, "player", "History Ana");
    const bo = await person(admin, "player", "History Bo");
    made.people.push(ana, bo);
    // A new account is "Player" and eight characters until its owner names it. These two have.
    for (const [who, name] of [[ana, "History Ana"], [bo, "History Bo"]] as const) {
      const named = await admin.from("profiles").update({ display_name: name }).eq("id", who.id);
      if (named.error) throw named.error;
    }

    // Two seasons last year, well before anything else in the database: two nights in the first
    // and one in the second, nine rounds each. Ana and Bo play each other every round but two.
    const seasons = await admin
      .from("seasons")
      .insert([
        { name: "History spring", starts_on: "2025-03-01", ends_on: "2025-06-30" },
        { name: "History autumn", starts_on: "2025-09-01", ends_on: "2025-12-31" },
      ])
      .select("id, name");
    if (seasons.error) throw seasons.error;
    made.seasons.push(...seasons.data.map((season) => season.id));
    const spring = seasons.data.find((season) => season.name === "History spring")!.id;
    const autumn = seasons.data.find((season) => season.name === "History autumn")!.id;

    const plans = [
      { name: "History night 1", season: spring, startsAt: "2025-03-07T00:00:00+00:00" },
      { name: "History night 2", season: spring, startsAt: "2025-03-14T00:00:00+00:00" },
      { name: "History night 3", season: autumn, startsAt: "2025-09-12T00:00:00+00:00" },
    ];
    /** Ana's games as they should come back: newest first. */
    const expected: { id: string; night: string; round: number; colour: string; result: Result; bye: boolean }[] = [];
    const results: Result[] = ["1-0", "1/2-1/2", "0-1"];
    for (const [n, plan] of plans.entries()) {
      const event = await admin
        .from("events")
        .insert({
          name: plan.name,
          season_id: plan.season,
          format: "swiss",
          status: "closed",
          starts_at: plan.startsAt,
          checkin_opens_at: new Date(Date.parse(plan.startsAt) - 3_600_000).toISOString(),
          checkin_closes_at: plan.startsAt,
          settings: { rounds: 9 },
        })
        .select("id")
        .single();
      if (event.error) throw event.error;
      made.nights.push(event.data.id);
      for (let round = 1; round <= 9; round++) {
        const paired = await admin.from("rounds").insert({ event_id: event.data.id, number: round, status: "complete" })
          .select("id")
          .single();
        if (paired.error) throw paired.error;
        // Night 1, round 3: Ana has the bye. Night 3, round 2: Ana, with Black, does not come.
        const bye = n === 0 && round === 3;
        const forfeit = n === 2 && round === 2;
        const anaIsWhite = bye || (!forfeit && (n + round) % 2 === 0);
        const result: Result = bye || forfeit ? "+/-" : results[(n + round) % 3]!;
        const game = await admin
          .from("games")
          .insert({
            round_id: paired.data.id,
            board: 1,
            white_id: anaIsWhite ? ana.id : bo.id,
            black_id: bye ? null : anaIsWhite ? bo.id : ana.id,
            result,
            result_status: "final",
          })
          .select("id")
          .single();
        if (game.error) throw game.error;
        expected.unshift({
          id: game.data.id,
          night: plan.name,
          round,
          colour: anaIsWhite ? "white" : "black",
          result,
          bye,
        });
      }
    }
    assertEquals(expected.length, 27);

    const asAna = await clientAs(ana);
    const asBo = await clientAs(bo);
    const history = async (client: Client, args: Database["public"]["Functions"]["my_game_history"]["Args"] = {}) => {
      const { data, error } = await client.rpc("my_game_history", args);
      if (error) throw error;
      return data;
    };
    const ids = (rows: { game_id: string }[]) => rows.map((row) => row.game_id);

    await t.step("the first page is her newest twenty, and says how many there are in all", async () => {
      const page = await history(asAna, { p_limit: PAGE, p_offset: 0 });
      assertEquals(ids(page), expected.slice(0, PAGE).map((game) => game.id));
      assertEquals([...new Set(page.map((row) => row.total))], [27]);
      const newest = page[0]!;
      assertEquals(
        [
          newest.event_name,
          newest.season_name,
          newest.round,
          newest.colour,
          newest.opponent_name,
          newest.result,
          newest.kind,
        ],
        ["History night 3", "History autumn", 9, expected[0]!.colour, "History Bo", expected[0]!.result, "regular"],
      );
      assertEquals(newest.opponent_id, bo.id);
      assertEquals(newest.starts_at, "2025-09-12T00:00:00+00:00");
    });

    await t.step("the second page carries on, down to her oldest game", async () => {
      const page = await history(asAna, { p_limit: PAGE, p_offset: PAGE });
      assertEquals(ids(page), expected.slice(PAGE).map((game) => game.id));
      assertEquals(page.length, 7);
      assertEquals([page.at(-1)!.event_name, page.at(-1)!.round], ["History night 1", 1]);
      assertEquals((await history(asAna, { p_limit: PAGE, p_offset: 2 * PAGE })).length, 0);
    });

    await t.step("a rated game carries its rating change; the bye and the forfeit carry none", async () => {
      const page = await history(asAna, { p_limit: 100 });
      const stored = await admin.from("rating_history").select("game_id, rating_before, rating_after").eq(
        "user_id",
        ana.id,
      );
      if (stored.error) throw stored.error;
      const changeOf = new Map(stored.data.map((row) => [row.game_id, row]));
      assertEquals(stored.data.length, 25);
      // The generated types call these columns numbers; for a game that moved no rating they are null.
      const changes = page as (Omit<(typeof page)[number], "rating_before" | "rating_after" | "opponent_id"> & {
        rating_before: number | null;
        rating_after: number | null;
        opponent_id: string | null;
      })[];
      for (const row of changes) {
        const change = changeOf.get(row.game_id);
        assertEquals([row.rating_before, row.rating_after], [
          change?.rating_before ?? null,
          change?.rating_after ?? null,
        ]);
      }
      const bye = changes.find((row) => row.event_name === "History night 1" && row.round === 3)!;
      assertEquals([bye.opponent_id, bye.result, bye.rating_before], [null, "+/-", null]);
      const forfeit = changes.find((row) => row.event_name === "History night 3" && row.round === 2)!;
      assertEquals([forfeit.opponent_id, forfeit.colour, forfeit.result, forfeit.rating_before], [
        bo.id,
        "black",
        "+/-",
        null,
      ]);
    });

    await t.step("a season narrows it to that season's nights", async () => {
      const inSpring = await history(asAna, { p_season: spring, p_limit: PAGE, p_offset: 0 });
      assertEquals(ids(inSpring), expected.filter((game) => game.night !== "History night 3").map((game) => game.id));
      assertEquals([...new Set(inSpring.map((row) => row.total))], [18]);
      const inAutumn = await history(asAna, { p_season: autumn, p_limit: PAGE, p_offset: 0 });
      assertEquals(ids(inAutumn), expected.filter((game) => game.night === "History night 3").map((game) => game.id));
      assertEquals([...new Set(inAutumn.map((row) => row.season_name))], ["History autumn"]);
    });

    await t.step(
      "a date range takes the nights that start in it, the first instant counted in and the last not",
      async () => {
        // Night 2 started at 7 PM on 13 March in Rookwood, which is midnight UTC on the 14th.
        // The app asks for a day as midnight to midnight on the club's clock, as instants.
        const onThe13th = await history(asAna, {
          p_from: "2025-03-13T04:00:00.000Z",
          p_before: "2025-03-14T04:00:00.000Z",
          p_limit: PAGE,
        });
        assertEquals(
          ids(onThe13th),
          expected.filter((game) => game.night === "History night 2").map((game) => game.id),
        );
        assertEquals([...new Set(onThe13th.map((row) => row.total))], [9]);
        const onThe14th = await history(asAna, {
          p_from: "2025-03-14T04:00:00.000Z",
          p_before: "2025-03-15T04:00:00.000Z",
          p_limit: PAGE,
        });
        assertEquals(onThe14th.length, 0);
        // The edges: a night starting exactly at the beginning is in, one starting exactly at the end is out.
        assertEquals(
          (await history(asAna, { p_from: "2025-03-14T00:00:00.000Z", p_before: "2025-09-12T00:00:00.000Z" })).length,
          9,
        );
        assertEquals((await history(asAna, { p_before: "2025-03-14T00:00:00.000Z" })).length, 9);
        // With a season as well: what is in both.
        assertEquals((await history(asAna, { p_season: autumn, p_before: "2025-09-01T00:00:00.000Z" })).length, 0);
        assertEquals((await history(asAna, { p_season: spring, p_from: "2025-03-10T00:00:00.000Z" })).length, 9);
      },
    );

    await t.step("it is the caller's own history: Bo gets his, and there is no way to ask for Ana's", async () => {
      const his = await history(asBo, { p_limit: 100 });
      // Every game but Ana's bye, each from his side of the board.
      assertEquals(his.length, 26);
      assert(his.every((row) => row.opponent_id === ana.id && row.opponent_name === "History Ana"));
      const hers = await history(asAna, { p_limit: 100 });
      const herColour = new Map(hers.map((row) => [row.game_id, row.colour]));
      assert(his.every((row) => row.colour !== herColour.get(row.game_id)));
      // A stray argument naming a player is not something the function takes.
      const sneaky = await asBo.rpc("my_game_history", { p_user: ana.id } as never);
      assert(sneaky.error !== null, "an argument the function does not have is refused");
    });

    await t.step("nobody signed in gets nothing", async () => {
      const { url, anonKey } = await localStack();
      const anonymous = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await anonymous.rpc("my_game_history", {});
      assertEquals(data, null);
      assert(error !== null, "an anonymous visitor is refused");
    });

    await t.step("the pages hold still when the ratings are replayed between two of them", async () => {
      const first = await history(asAna, { p_limit: PAGE, p_offset: 0 });
      const before = await admin.from("rating_history").select("id").eq("user_id", ana.id).order("id", {
        ascending: false,
      }).limit(1);
      if (before.error) throw before.error;
      // An organizer corrects her oldest game, which replays every rating and rewrites rating_history.
      const oldest = expected.at(-1)!;
      const corrected = await admin.from("games").update({ result: oldest.result === "1-0" ? "0-1" : "1-0" }).eq(
        "id",
        oldest.id,
      );
      assertEquals(corrected.error, null);
      const after = await admin.from("rating_history").select("id").eq("user_id", ana.id).order("id", {
        ascending: true,
      }).limit(1);
      if (after.error) throw after.error;
      assert(after.data[0]!.id > before.data[0]!.id, "the replay wrote every row of rating_history again");

      const second = await history(asAna, { p_limit: PAGE, p_offset: PAGE });
      assertEquals(ids(second), expected.slice(PAGE).map((game) => game.id));
      assertEquals(ids(await history(asAna, { p_limit: PAGE, p_offset: 0 })), ids(first));
      // The corrected game is where it was, with the new result and the replayed change.
      const last = second.at(-1)!;
      assertEquals([last.game_id, last.result], [oldest.id, oldest.result === "1-0" ? "0-1" : "1-0"]);
      const stored = await admin.from("rating_history").select("rating_before, rating_after").eq("user_id", ana.id).eq(
        "game_id",
        oldest.id,
      )
        .single();
      if (stored.error) throw stored.error;
      assertEquals([last.rating_before, last.rating_after], [stored.data.rating_before, stored.data.rating_after]);
    });
  });
});
