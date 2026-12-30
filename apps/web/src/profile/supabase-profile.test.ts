import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { TermsChangedError } from "../terms/terms";
import { NameTakenError } from "./profile";
import { supabaseProfiles } from "./supabase-profile";

/** A stand-in for the Supabase client: just the calls supabase-profile.ts makes. */
function fakeClient(answers: { load?: unknown; outside?: unknown; save?: unknown } = {}) {
  const calls: unknown[] = [];
  const from = (table: string) => ({
    select: (columns: string) => ({
      eq: (column: string, value: string) => ({
        single: () => {
          calls.push({ table, read: columns, where: [column, value] });
          return Promise.resolve(
            answers.load ?? {
              data: { display_name: "Rosa Rookie", confirmed_at: "2026-11-01T19:00:00+00:00", rating_hidden: false, end_of_night_card: true, calendar_emails: false },
              error: null,
            },
          );
        },
      }),
    }),
    update: (values: unknown) => ({
      eq: (column: string, value: string) => ({
        select: (columns: string) => {
          calls.push({ table, write: values, where: [column, value], returning: columns });
          return Promise.resolve(answers.save ?? { data: [{ id: value }], error: null });
        },
      }),
    }),
  });
  // The outside rating comes from outside_rating(), not from the profile's row.
  const rpc = (name: string, args: unknown) => {
    calls.push({ rpc: name, args });
    return Promise.resolve(answers.outside ?? { data: [{ rating: 1432, source: "lichess_rapid" }], error: null });
  };
  return { client: { from, rpc } as unknown as SupabaseClient<Database>, calls };
}

describe("supabaseProfiles", () => {
  it("loads the player's own profile", async () => {
    const fake = fakeClient();
    await expect(supabaseProfiles(fake.client).load("u1")).resolves.toEqual({
      displayName: "Rosa Rookie",
      rating: 1432,
      ratingSource: "lichess_rapid",
      ratingHidden: false,
      endOfNightCard: true,
      calendarEmails: false,
      confirmed: true,
    });
    expect(fake.calls).toEqual([
      { table: "profiles", read: "display_name, confirmed_at, rating_hidden, end_of_night_card, calendar_emails", where: ["id", "u1"] },
      { rpc: "outside_rating", args: { p_player: "u1" } },
    ]);
  });

  it("loads a hidden rating's switch as on, and the outside rating from outside_rating()", async () => {
    const fake = fakeClient({
      load: { data: { display_name: "Rosa Rookie", confirmed_at: "2026-11-01T19:00:00+00:00", rating_hidden: true }, error: null },
    });
    await expect(supabaseProfiles(fake.client).load("u1")).resolves.toMatchObject({ rating: 1432, ratingHidden: true });
  });

  it("reads no outside rating when outside_rating() has no row", async () => {
    const fake = fakeClient({ outside: { data: [], error: null } });
    await expect(supabaseProfiles(fake.client).load("u1")).resolves.toMatchObject({ rating: null, ratingSource: null });
  });

  it("fails the load when the outside rating cannot be read", async () => {
    const fake = fakeClient({ outside: { data: null, error: { message: "offline" } } });
    await expect(supabaseProfiles(fake.client).load("u1")).rejects.toEqual({ message: "offline" });
  });

  it("says a profile the player has never saved is not confirmed", async () => {
    const fake = fakeClient({
      load: {
        data: { display_name: "Gina Okafor", confirmed_at: null, rating_hidden: false },
        error: null,
      },
      outside: { data: [], error: null },
    });
    await expect(supabaseProfiles(fake.client).load("u1")).resolves.toEqual({
      displayName: "Gina Okafor",
      rating: null,
      ratingSource: null,
      ratingHidden: false,
      confirmed: false,
    });
  });

  it("fails the load when the profile cannot be read", async () => {
    const fake = fakeClient({ load: { data: null, error: { message: "offline" } } });
    await expect(supabaseProfiles(fake.client).load("u1")).rejects.toEqual({ message: "offline" });
  });

  it("saves the name, the rating, its source and the switch to the player's own row", async () => {
    const fake = fakeClient();
    await supabaseProfiles(fake.client).save("u1", { displayName: "Rosa R.", rating: 1500, ratingSource: "uscf", ratingHidden: true });
    expect(fake.calls).toEqual([
      {
        table: "profiles",
        write: { display_name: "Rosa R.", external_rating: 1500, external_rating_source: "uscf", rating_hidden: true },
        where: ["id", "u1"],
        returning: "id",
      },
    ]);
  });

  it("saves the end-of-night card's switch when the save carries it, and leaves it alone when not", async () => {
    const fake = fakeClient();
    await supabaseProfiles(fake.client).save("u1", { displayName: "Rosa R.", ratingHidden: false, endOfNightCard: false });
    expect(fake.calls[0]).toMatchObject({ write: { display_name: "Rosa R.", rating_hidden: false, end_of_night_card: false } });
    await supabaseProfiles(fake.client).save("u1", { displayName: "Rosa R.", ratingHidden: false });
    expect(fake.calls[1]).toEqual({ table: "profiles", write: { display_name: "Rosa R.", rating_hidden: false }, where: ["id", "u1"], returning: "id" });
  });

  it("saves the calendar emails' switch when the save carries it, and leaves it alone when not", async () => {
    const fake = fakeClient();
    await supabaseProfiles(fake.client).save("u1", { displayName: "Rosa R.", ratingHidden: false, calendarEmails: false });
    expect(fake.calls[0]).toMatchObject({ write: { display_name: "Rosa R.", rating_hidden: false, calendar_emails: false } });
    await supabaseProfiles(fake.client).save("u1", { displayName: "Rosa R.", ratingHidden: false });
    expect(fake.calls[1]).toEqual({ table: "profiles", write: { display_name: "Rosa R.", rating_hidden: false }, where: ["id", "u1"], returning: "id" });
  });

  it("clears the rating and its source together", async () => {
    const fake = fakeClient();
    await supabaseProfiles(fake.client).save("u1", { displayName: "Rosa R.", rating: null, ratingSource: null, ratingHidden: false });
    expect(fake.calls[0]).toMatchObject({ write: { external_rating: null, external_rating_source: null } });
  });

  it("writes neither the rating nor its source when the save leaves them out, after the first rated game", async () => {
    const fake = fakeClient();
    await supabaseProfiles(fake.client).save("u1", { displayName: "Rosa R.", ratingHidden: false });
    expect(fake.calls).toEqual([
      { table: "profiles", write: { display_name: "Rosa R.", rating_hidden: false }, where: ["id", "u1"], returning: "id" },
    ]);
  });

  it("asks no question of its own before the write: the database tells names apart", async () => {
    const fake = fakeClient();
    await supabaseProfiles(fake.client).save("u1", { displayName: "Sam_100%", rating: null, ratingSource: null, ratingHidden: false });
    // One write and nothing before it: a look by ilike missed "Sam_100% " and names that differ by
    // what draws nothing, and stopped a member already sharing a name from saving their profile.
    expect(fake.calls).toEqual([
      {
        table: "profiles",
        write: { display_name: "Sam_100%", external_rating: null, external_rating_source: null, rating_hidden: false },
        where: ["id", "u1"],
        returning: "id",
      },
    ]);
  });

  it("refuses a name the database finds another member goes by, and so saves nothing", async () => {
    const fake = fakeClient({ save: { data: null, error: { code: "23505", message: "Someone else here already goes by that name." } } });
    await expect(
      supabaseProfiles(fake.client).save("u1", { displayName: "Sam", rating: null, ratingSource: null, ratingHidden: false }),
    ).rejects.toBeInstanceOf(NameTakenError);
    expect(fake.calls).toHaveLength(1);
  });

  it("fails the save when the database refuses it", async () => {
    const fake = fakeClient({ save: { data: null, error: { code: "23514", message: "check" } } });
    await expect(
      supabaseProfiles(fake.client).save("u1", { displayName: "Rosa", rating: null, ratingSource: null, ratingHidden: false }),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("fails the save when no row changed, which is how a policy says no", async () => {
    const fake = fakeClient({ save: { data: [], error: null } });
    await expect(
      supabaseProfiles(fake.client).save("u1", { displayName: "Rosa", rating: null, ratingSource: null, ratingHidden: false }),
    ).rejects.toThrow("no row was changed");
  });
});

// The agreement goes in the same write as the first save, which the database refuses without it.
describe("supabaseProfiles: agreeing to the rules and terms", () => {
  it("sends the version agreed to with the save, and never a time", async () => {
    const fake = fakeClient();
    await supabaseProfiles(fake.client).save("u1", { displayName: "Rosa R.", rating: null, ratingSource: null, ratingHidden: false }, 1);
    expect(fake.calls[0]).toEqual({
      table: "profiles",
      write: { display_name: "Rosa R.", external_rating: null, external_rating_source: null, rating_hidden: false, terms_version: 1 },
      where: ["id", "u1"],
      returning: "id",
    });
  });

  it("sends no version with a later save", async () => {
    const fake = fakeClient();
    await supabaseProfiles(fake.client).save("u1", { displayName: "Rosa R.", rating: null, ratingSource: null, ratingHidden: false });
    expect(fake.calls[0]).not.toHaveProperty("write.terms_version");
  });

  it("says the rules and terms have changed when the database asks for another version", async () => {
    const fake = fakeClient({ save: { data: null, error: { code: "FST01", message: "version 2" } } });
    await expect(
      supabaseProfiles(fake.client).save("u1", { displayName: "Rosa", rating: null, ratingSource: null, ratingHidden: false }, 1),
    ).rejects.toBeInstanceOf(TermsChangedError);
  });

  it("agrees, when asked again, by the version alone, to the player's own row", async () => {
    const fake = fakeClient();
    await supabaseProfiles(fake.client).agree("u1", 2);
    expect(fake.calls).toEqual([{ table: "profiles", write: { terms_version: 2 }, where: ["id", "u1"], returning: "id" }]);
  });

  it("says the rules and terms have changed when the version is not the one asked for now", async () => {
    const fake = fakeClient({ save: { data: null, error: { code: "FST01", message: "version 3" } } });
    await expect(supabaseProfiles(fake.client).agree("u1", 2)).rejects.toBeInstanceOf(TermsChangedError);
  });

  it("fails to agree when the database refuses it otherwise, or changes no row", async () => {
    const refused = fakeClient({ save: { data: null, error: { code: "42501", message: "denied" } } });
    await expect(supabaseProfiles(refused.client).agree("u1", 1)).rejects.toMatchObject({ code: "42501" });
    const nothing = fakeClient({ save: { data: [], error: null } });
    await expect(supabaseProfiles(nothing.client).agree("u1", 1)).rejects.toThrow("no row was changed");
  });
});

/**
 * A stand-in for the Supabase client that records any chain of query calls and answers per table,
 * and a call to a database function by its name.
 */
function ratingClient(answers: Record<string, unknown> = {}) {
  const calls: Record<string, unknown>[] = [];
  const from = (table: string) => {
    const call: Record<string, unknown> = { table };
    calls.push(call);
    const builder = {
      select: (columns: string) => ((call.select = columns), builder),
      eq: (column: string, value: string) => ((call.eq = [column, value]), builder),
      order: (column: string, options: unknown) => ((call.order = [column, options]), builder),
      limit: (most: number) => ((call.limit = most), builder),
      in: (column: string, values: unknown) => ((call.in = [column, values]), builder),
      not: (column: string, operator: string, value: unknown) => ((call.not = [column, operator, value]), builder),
      maybeSingle: () => ((call.maybeSingle = true), builder),
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve(answers[table] ?? { data: [], error: null }).then(resolve, reject),
    };
    return builder;
  };
  const rpc = (name: string, args: unknown) => {
    calls.push({ rpc: name, args });
    return Promise.resolve(answers[name] ?? { data: [], error: null });
  };
  return { client: { from, rpc } as unknown as SupabaseClient<Database>, calls };
}

describe("supabaseProfiles.loadRating", () => {
  /** A rating_history row as the API answers it, with its game's night. */
  const historyRow = (before: number, after: number, night: string, startsAt: string) => ({
    rating_before: before,
    rating_after: after,
    games: { rounds: { event_id: night, events: { starts_at: startsAt } } },
  });

  it("reads the rating as the database keeps it, and how many rated games it rests on", async () => {
    const fake = ratingClient({
      ratings: { data: { rating: 1198, games_played: 12 }, error: null },
      exact_rating: { data: [{ rating_exact: 1198.3, deviation: 95, volatility: 0.09, initial_deviation: 250 }], error: null },
    });
    await expect(supabaseProfiles(fake.client).loadRating("me")).resolves.toEqual({ rating: 1198, gamesPlayed: 12, provisional: false, recent: [] });
    // The rating, its deviation through exact_rating(), which only the player and staff can read,
    // and its last rated games. Every game is in the history, a page at a time.
    expect(fake.calls).toEqual([
      { table: "ratings", select: "rating, games_played", eq: ["user_id", "me"], maybeSingle: true },
      { rpc: "exact_rating", args: { p_player: "me" } },
      {
        table: "rating_history",
        select: "rating_before, rating_after, games(rounds(event_id, events(starts_at)))",
        eq: ["user_id", "me"],
        order: ["id", { ascending: false }],
        limit: 20,
      },
    ]);
  });

  it("hands back the last rated games oldest first, each with its night, as rating_history has them", async () => {
    const fake = ratingClient({
      ratings: { data: { rating: 1238, games_played: 4 }, error: null },
      // Newest first, as asked for.
      rating_history: {
        data: [
          historyRow(1216, 1238, "e3", "2026-11-20T00:00:00+00:00"),
          historyRow(1222, 1216, "e3", "2026-11-20T00:00:00+00:00"),
          historyRow(1190, 1222, "e2", "2026-11-13T00:00:00+00:00"),
        ],
        error: null,
      },
    });
    const { recent } = await supabaseProfiles(fake.client).loadRating("me");
    expect(recent).toEqual([
      { before: 1190, after: 1222, night: { id: "e2", startsAt: "2026-11-13T00:00:00+00:00" } },
      { before: 1222, after: 1216, night: { id: "e3", startsAt: "2026-11-20T00:00:00+00:00" } },
      { before: 1216, after: 1238, night: { id: "e3", startsAt: "2026-11-20T00:00:00+00:00" } },
    ]);
  });

  it("fails when the rated games cannot be read", async () => {
    const fake = ratingClient({
      ratings: { data: { rating: 1238, games_played: 4 }, error: null },
      rating_history: { data: null, error: { message: "history offline" } },
    });
    await expect(supabaseProfiles(fake.client).loadRating("me")).rejects.toEqual({ message: "history offline" });
  });

  it("calls a rating provisional while its deviation is above 110", async () => {
    const at = async (deviation: number) =>
      (
        await supabaseProfiles(
          ratingClient({ ratings: { data: { rating: 900, games_played: 4 }, error: null }, exact_rating: { data: [{ deviation }], error: null } }).client,
        ).loadRating("me")
      ).provisional;
    expect([await at(110), await at(110.01), await at(350)]).toEqual([false, true, true]);
  });

  it("has no rating before the database makes one, and calls that as unsure as a rating can be", async () => {
    const fake = ratingClient({ ratings: { data: null, error: null } });
    await expect(supabaseProfiles(fake.client).loadRating("me")).resolves.toEqual({ rating: null, gamesPlayed: 0, provisional: true, recent: [] });
  });

  it("fails when the rating cannot be read", async () => {
    const fake = ratingClient({ ratings: { data: null, error: { message: "ratings offline" } } });
    await expect(supabaseProfiles(fake.client).loadRating("me")).rejects.toEqual({ message: "ratings offline" });
  });

  it("fails when its exact numbers cannot be read", async () => {
    const fake = ratingClient({
      ratings: { data: { rating: 1238, games_played: 4 }, error: null },
      exact_rating: { data: null, error: { message: "exact offline" } },
    });
    await expect(supabaseProfiles(fake.client).loadRating("me")).rejects.toEqual({ message: "exact offline" });
  });
});

describe("supabaseProfiles.loadCard", () => {
  const ANA = "15000000-0000-4000-8000-000000000001";
  const BO = "15000000-0000-4000-8000-000000000002";
  /**
   * A stand-in for the client that writes down every call of each read, in order, and answers per
   * table; a table read twice takes its answers in turn.
   */
  function cardClient(answers: Record<string, unknown>) {
    const calls: unknown[][] = [];
    const turns = new Map<string, number>();
    const from = (table: string) => {
      const call: unknown[] = [table];
      calls.push(call);
      const turn = turns.get(table) ?? 0;
      turns.set(table, turn + 1);
      const answer = answers[table];
      const builder = {
        select: (columns: string) => (call.push(["select", columns]), builder),
        eq: (column: string, value: string) => (call.push(["eq", column, value]), builder),
        or: (filter: string) => (call.push(["or", filter]), builder),
        in: (column: string, values: unknown) => (call.push(["in", column, values]), builder),
        not: (column: string, operator: string, value: unknown) => (call.push(["not", column, operator, value]), builder),
        order: (column: string, options: unknown) => (call.push(["order", column, options]), builder),
        maybeSingle: () => (call.push(["maybeSingle"]), builder),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve((Array.isArray(answer) ? answer[turn] : answer) ?? { data: [], error: null }).then(resolve, reject),
      };
      return builder;
    };
    const rpc = (name: string, args: unknown) => {
      calls.push([name, args]);
      return Promise.resolve(answers[name] ?? { data: null, error: null });
    };
    return { client: { from, rpc } as unknown as SupabaseClient<Database>, calls };
  }
  const night = (id: string, startsAt: string) => ({ rounds: { event_id: id, events: { name: `Night ${id}`, starts_at: startsAt } } });
  const answers = {
    profiles: { data: { id: ANA, display_name: "Ana", rating_hidden: false, removed_at: null }, error: null },
    ratings: { data: { rating: 1238, games_played: 3 }, error: null },
    rating_is_provisional: { data: true, error: null },
    rating_history: {
      data: [
        { game_id: "g1", rating_before: 1200, rating_after: 1214, games: night("a", "2026-10-01T23:00:00+00:00") },
        { game_id: "g2", rating_before: 1214, rating_after: 1210, games: night("a", "2026-10-01T23:00:00+00:00") },
        { game_id: "g4", rating_before: 1210, rating_after: 1238, games: night("b", "2026-10-08T23:00:00+00:00") },
      ],
      error: null,
    },
    games: {
      data: [
        { id: "g1", white_id: ANA, black_id: BO, result: "1-0" },
        { id: "g2", white_id: BO, black_id: ANA, result: "1/2-1/2" },
        { id: "g3", white_id: ANA, black_id: null, result: "+/-" },
        { id: "g4", white_id: BO, black_id: ANA, result: "0-1" },
        { id: "g5", white_id: ANA, black_id: BO, result: "+/-" },
      ],
      error: null,
    },
    season_standings: [
      {
        data: [
          { season_id: "s-spring", points: 20, nights_played: 2, seasons: { name: "Spring", starts_on: "2026-03-01" } },
          { season_id: "s-autumn", points: 36, nights_played: 3, seasons: { name: "Autumn", starts_on: "2026-09-01" } },
        ],
        error: null,
      },
      {
        data: [
          { season_id: "s-spring", points: 20, nights_played: 2 },
          { season_id: "s-spring", points: 30, nights_played: 2 },
          { season_id: "s-autumn", points: 36, nights_played: 3 },
          { season_id: "s-autumn", points: 36, nights_played: 3 },
          { season_id: "s-autumn", points: 50, nights_played: 3 },
        ],
        error: null,
      },
    ],
  };

  it("reads the card in a handful of reads, none of them anyone's email", async () => {
    const fake = cardClient(answers);
    await supabaseProfiles(fake.client).loadCard!(ANA);
    expect(fake.calls).toEqual([
      ["profiles", ["select", "id, display_name, rating_hidden, removed_at"], ["eq", "id", ANA], ["maybeSingle"]],
      ["ratings", ["select", "rating, games_played"], ["eq", "user_id", ANA], ["maybeSingle"]],
      ["rating_is_provisional", { p_player: ANA }],
      [
        "rating_history",
        ["select", "game_id, rating_before, rating_after, games(rounds(event_id, events(name, starts_at)))"],
        ["eq", "user_id", ANA],
        ["order", "id", { ascending: true }],
      ],
      ["games", ["select", "id, white_id, black_id, result"], ["or", `white_id.eq.${ANA},black_id.eq.${ANA}`], ["eq", "result_status", "final"]],
      ["season_standings", ["select", "season_id, points, nights_played, seasons(name, starts_on)"], ["eq", "user_id", ANA]],
      ["season_standings", ["select", "season_id, points, nights_played"], ["in", "season_id", ["s-spring", "s-autumn"]]],
    ]);
    expect(JSON.stringify(fake.calls)).not.toMatch(/email/);
  });

  it("gives the rating, one point per night, the record and the seasons, the latest first", async () => {
    const card = await supabaseProfiles(cardClient(answers).client).loadCard!(ANA);
    expect(card).toMatchObject({
      player: { userId: ANA, displayName: "Ana", removed: false },
      ratingHidden: false,
      rating: { rating: 1238, gamesPlayed: 3, provisional: true },
      gameCount: 5,
    });
    expect(card!.nights.map((point) => [point.night.id, point.rating])).toEqual([
      ["a", 1210],
      ["b", 1238],
    ]);
    expect(card!.record).toEqual({
      total: { games: 3, wins: 2, draws: 1, losses: 0, change: 38 },
      white: { games: 1, wins: 1, draws: 0, losses: 0, change: 14 },
      black: { games: 2, wins: 1, draws: 1, losses: 0, change: 24 },
      byes: 1,
      opponentAbsent: 1,
      absent: 0,
    });
    expect(card!.seasons).toEqual([
      { season: { id: "s-autumn", name: "Autumn", startsOn: "2026-09-01" }, place: 2, points: 36, nightsPlayed: 3 },
      { season: { id: "s-spring", name: "Spring", startsOn: "2026-03-01" }, place: 2, points: 20, nightsPlayed: 2 },
    ]);
  });

  it("has no rating, line or changes when the policies give the viewer none, as for a hidden rating", async () => {
    const card = await supabaseProfiles(
      cardClient({
        ...answers,
        profiles: { data: { id: ANA, display_name: "Ana", rating_hidden: true, removed_at: null }, error: null },
        ratings: { data: null, error: null },
        rating_is_provisional: { data: null, error: null },
        rating_history: { data: [], error: null },
      }).client,
    ).loadCard!(ANA);
    expect(card).toMatchObject({ ratingHidden: true, rating: null, nights: [] });
    expect(card!.record.total).toEqual({ games: 3, wins: 2, draws: 1, losses: 0, change: 0 });
  });

  it("reads nothing more of a removed player than their placeholder", async () => {
    const fake = cardClient({ profiles: { data: { id: ANA, display_name: "Former player 3", rating_hidden: false, removed_at: "2026-11-01T00:00:00Z" }, error: null } });
    await expect(supabaseProfiles(fake.client).loadCard!(ANA)).resolves.toMatchObject({
      player: { displayName: "Former player 3", removed: true },
      rating: null,
      gameCount: 0,
    });
    expect(fake.calls).toHaveLength(1);
  });

  it("is nobody for a player who is not there, or an address that is not a player's, which is never sent", async () => {
    await expect(supabaseProfiles(cardClient({ profiles: { data: null, error: null } }).client).loadCard!(ANA)).resolves.toBeNull();
    const fake = cardClient(answers);
    await expect(supabaseProfiles(fake.client).loadCard!("x,white_id.neq.0")).resolves.toBeNull();
    await expect(supabaseProfiles(fake.client).loadCardGames!("x,white_id.neq.0", 0)).resolves.toEqual({ games: [], total: 0 });
    expect(fake.calls).toEqual([]);
  });

  it("asks for no other standings when the player has no season", async () => {
    const fake = cardClient({ ...answers, season_standings: [{ data: [], error: null }] });
    await expect(supabaseProfiles(fake.client).loadCard!(ANA)).resolves.toMatchObject({ seasons: [] });
    expect(fake.calls.filter((call) => call[0] === "season_standings")).toHaveLength(1);
  });

  it("fails when any read fails", async () => {
    const failing = async (part: Record<string, unknown>) => supabaseProfiles(cardClient({ ...answers, ...part }).client).loadCard!(ANA);
    const offline = { data: null, error: { message: "offline" } };
    for (const table of ["profiles", "ratings", "rating_is_provisional", "rating_history", "games"]) {
      await expect(failing({ [table]: offline })).rejects.toEqual({ message: "offline" });
    }
    await expect(failing({ season_standings: [offline] })).rejects.toEqual({ message: "offline" });
    await expect(failing({ season_standings: [answers.season_standings[0], offline] })).rejects.toEqual({ message: "offline" });
  });

  it("reads the games fifty at a time, each with the opponent's rating at the time and the night's place and points", async () => {
    const row = (part: Record<string, unknown>) => ({
      game_id: "g1",
      event_id: "e1",
      event_name: "Swiss night 1",
      starts_at: "2026-11-13T00:00:00+00:00",
      season_id: "s1",
      season_name: "Season 1",
      round: 1,
      colour: "white",
      opponent_id: BO,
      opponent_name: "Bo",
      result: "1-0",
      kind: "regular",
      rating_before: 1180,
      rating_after: 1198,
      opponent_rating_before: 1146,
      night_place: 2,
      night_points: 3.5,
      total: 120,
      ...part,
    });
    const fake = cardClient({
      player_game_history: {
        data: [row({}), row({ game_id: "g0", round: 2, opponent_id: null, opponent_name: null, result: "+/-", rating_before: null, rating_after: null, opponent_rating_before: null, night_place: null, night_points: null })],
        error: null,
      },
    });
    const page = await supabaseProfiles(fake.client).loadCardGames!(ANA, 50);
    expect(fake.calls).toEqual([
      ["player_game_history", { p_player: ANA, p_limit: 50, p_offset: 50 }],
      // The section each game was in.
      ["games", ["select", "id, event_sections(label)"], ["in", "id", ["g1", "g0"]], ["not", "section_id", "is", null]],
    ]);
    expect(page.total).toBe(120);
    expect(page.games[0]).toMatchObject({
      gameId: "g1",
      colour: "white",
      opponent: { userId: BO, displayName: "Bo" },
      rating: { before: 1180, after: 1198 },
      opponentRating: 1146,
      nightResult: { place: 2, points: 3.5 },
    });
    expect(page.games[1]).toMatchObject({ opponent: null, rating: null, opponentRating: null, nightResult: null });
  });

  it("has no games and a count of nought past the last, and fails when the database does", async () => {
    await expect(supabaseProfiles(cardClient({ player_game_history: { data: [], error: null } }).client).loadCardGames!(ANA, 0)).resolves.toEqual({
      games: [],
      total: 0,
    });
    await expect(
      supabaseProfiles(cardClient({ player_game_history: { data: null, error: { message: "offline" } } }).client).loadCardGames!(ANA, 0),
    ).rejects.toEqual({ message: "offline" });
  });
});

describe("supabaseProfiles.loadHistory", () => {
  const SEASON = "b0000000-0000-4000-8000-000000000001";
  /** A row of my_game_history(), as the API answers it. */
  const row = (part: Record<string, unknown> = {}) => ({
    game_id: "g1",
    event_id: "e1",
    event_name: "Swiss night 1",
    starts_at: "2026-11-13T00:00:00+00:00",
    season_id: SEASON,
    season_name: "Season 1",
    round: 1,
    colour: "white",
    opponent_id: "o1",
    opponent_name: "Priya Raman",
    result: "1-0",
    kind: "regular",
    rating_before: 1180,
    rating_after: 1198,
    total: 137,
    ...part,
  });
  const answers = {
    my_game_history: {
      data: [
        row({ game_id: "g5", round: 5, colour: "black", result: "0-1" }),
        row({ game_id: "g4", round: 4, opponent_id: null, opponent_name: null, result: "+/-", rating_before: null, rating_after: null }),
        row({ game_id: "g3", round: 3, colour: "black", opponent_id: "o3", opponent_name: "Former player 3", result: "+/-", rating_before: null, rating_after: null }),
        row({ game_id: "g2", round: 2, kind: "casual", rating_before: null, rating_after: null }),
        row({ game_id: "g1", event_id: "e0", event_name: "A friendly", season_id: null, season_name: null, result: "1/2-1/2", rating_before: 1180, rating_after: 1180 }),
      ],
      error: null,
    },
    seasons: { data: [{ id: SEASON, name: "Season 1" }, { id: "s0", name: "Warm-up season" }], error: null },
  };
  const all = { season: null, from: null, to: null, page: 1 };

  it("asks the database for the caller's first page: nothing to narrow by, twenty games, from the newest", async () => {
    const fake = ratingClient(answers);
    await supabaseProfiles(fake.client).loadHistory(all);
    expect(fake.calls).toEqual([
      // No player is named: the function answers for whoever is signed in. And nothing is sent
      // for a filter that is not set, so the function's own defaults stand.
      { rpc: "my_game_history", args: { p_limit: 20, p_offset: 0 } },
      { table: "seasons", select: "id, name", order: ["starts_on", { ascending: false }] },
      // Then the section each game of the page was in.
      { table: "games", select: "id, event_sections(label)", in: ["id", ["g5", "g4", "g3", "g2", "g1"]], not: ["section_id", "is", null] },
    ]);
  });

  it("asks for a later page by how many games come before it", async () => {
    const fake = ratingClient(answers);
    await supabaseProfiles(fake.client).loadHistory({ ...all, page: 7 });
    expect(fake.calls[0]).toEqual({ rpc: "my_game_history", args: { p_limit: 20, p_offset: 120 } });
  });

  it("sends the season, and the days as instants on the club's clock", async () => {
    const fake = ratingClient(answers);
    await supabaseProfiles(fake.client).loadHistory({ season: SEASON, from: "2026-09-01", to: "2026-11-19", page: 2 });
    expect(fake.calls[0]).toEqual({
      rpc: "my_game_history",
      args: {
        p_season: SEASON,
        // Midnight in Rookwood: four hours behind UTC in September, five in November.
        p_from: "2026-09-01T04:00:00.000Z",
        // The last day is counted in: nights that start before the first moment of the day after.
        p_before: "2026-11-20T05:00:00.000Z",
        p_limit: 20,
        p_offset: 20,
      },
    });
  });

  it("sends one end of the days when only one is set", async () => {
    const from = ratingClient(answers);
    await supabaseProfiles(from.client).loadHistory({ ...all, from: "2026-09-01" });
    expect(from.calls[0]).toEqual({ rpc: "my_game_history", args: { p_from: "2026-09-01T04:00:00.000Z", p_limit: 20, p_offset: 0 } });
    const to = ratingClient(answers);
    await supabaseProfiles(to.client).loadHistory({ ...all, to: "2026-09-01" });
    expect(to.calls[0]).toEqual({ rpc: "my_game_history", args: { p_before: "2026-09-02T04:00:00.000Z", p_limit: 20, p_offset: 0 } });
  });

  it("gives the games in the order the database gave them, from the player's side, with the count and the seasons", async () => {
    const page = await supabaseProfiles(ratingClient(answers).client).loadHistory(all);
    const night = { id: "e1", name: "Swiss night 1", startsAt: "2026-11-13T00:00:00+00:00" };
    const season = { id: SEASON, name: "Season 1" };
    expect(page.games).toEqual([
      { gameId: "g5", night, season, round: 5, colour: "black", opponent: { userId: "o1", displayName: "Priya Raman" }, result: "0-1", kind: "regular", rating: { before: 1180, after: 1198 } },
      // The bye: nobody across the board, and no rating change.
      { gameId: "g4", night, season, round: 4, colour: "white", opponent: null, result: "+/-", kind: "regular", rating: null },
      // A forfeit against a removed player, who is their placeholder.
      { gameId: "g3", night, season, round: 3, colour: "black", opponent: { userId: "o3", displayName: "Former player 3" }, result: "+/-", kind: "regular", rating: null },
      { gameId: "g2", night, season, round: 2, colour: "white", opponent: { userId: "o1", displayName: "Priya Raman" }, result: "1-0", kind: "casual", rating: null },
      // A night in no season, and a rated game that moved nothing: a change of nought, not no change.
      {
        gameId: "g1",
        night: { id: "e0", name: "A friendly", startsAt: "2026-11-13T00:00:00+00:00" },
        season: null,
        round: 1,
        colour: "white",
        opponent: { userId: "o1", displayName: "Priya Raman" },
        result: "1/2-1/2",
        kind: "regular",
        rating: { before: 1180, after: 1180 },
      },
    ]);
    expect(page.total).toBe(137);
    expect(page.seasons).toEqual([
      { id: SEASON, name: "Season 1" },
      { id: "s0", name: "Warm-up season" },
    ]);
  });

  it("says which section each game was in on a night in sections", async () => {
    const sections = { data: [{ id: "g5", event_sections: { label: "Under 1000" } }, { id: "g4", event_sections: { label: "Under 1000" } }], error: null };
    const page = await supabaseProfiles(ratingClient({ ...answers, games: sections }).client).loadHistory(all);
    expect(page.games.map((game) => game.section)).toEqual(["Under 1000", "Under 1000", undefined, undefined, undefined]);
    expect(page.games[2]).not.toHaveProperty("section");
  });

  it("asks nothing of the sections for a page with no games", async () => {
    const fake = ratingClient({ seasons: answers.seasons });
    await supabaseProfiles(fake.client).loadHistory(all);
    expect(fake.calls.some((call) => call.table === "games")).toBe(false);
  });

  it("has no games and a count of nought when the database has none to give", async () => {
    const page = await supabaseProfiles(ratingClient({ seasons: answers.seasons }).client).loadHistory({ ...all, page: 9 });
    expect(page).toEqual({ games: [], total: 0, seasons: answers.seasons.data });
  });

  it("names an opponent whose name did not come back, rather than calling the game a bye", async () => {
    const fake = ratingClient({ my_game_history: { data: [row({ opponent_name: null })], error: null } });
    const page = await supabaseProfiles(fake.client).loadHistory(all);
    expect(page.games[0]!.opponent).toEqual({ userId: "o1", displayName: "A player" });
  });

  it.each(["my_game_history", "seasons", "games"])("fails when %s cannot be read", async (what) => {
    const fake = ratingClient({ ...answers, [what]: { data: null, error: { message: `${what} offline` } } });
    await expect(supabaseProfiles(fake.client).loadHistory(all)).rejects.toEqual({ message: `${what} offline` });
  });
});

describe("how they heard about the club", () => {
  function heardClient(answer: { data: unknown; error: unknown }) {
    const calls: unknown[] = [];
    const client = {
      from: (table: string) => ({
        insert: (row: unknown) => {
          calls.push({ table, row });
          return Promise.resolve(answer);
        },
      }),
    } as unknown as SupabaseClient<Database>;
    return { client, calls };
  }

  it("keeps the answer in its own table, the player's own row and nothing else", async () => {
    const fake = heardClient({ data: null, error: null });
    await supabaseProfiles(fake.client).saveHeard!("u1", "friend");
    expect(fake.calls).toEqual([{ table: "how_they_heard", row: { user_id: "u1", source: "friend" } }]);
  });

  it("takes an answer already there as the one that stands", async () => {
    const fake = heardClient({ data: null, error: { code: "23505", message: "duplicate key" } });
    await expect(supabaseProfiles(fake.client).saveHeard!("u1", "reddit")).resolves.toBeUndefined();
  });

  it("passes any other failure on", async () => {
    const fake = heardClient({ data: null, error: { code: "42501", message: "refused" } });
    await expect(supabaseProfiles(fake.client).saveHeard!("u1", "reddit")).rejects.toMatchObject({ code: "42501" });
  });
});
