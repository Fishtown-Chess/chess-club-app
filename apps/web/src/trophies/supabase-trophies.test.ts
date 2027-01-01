// The trophy store's reads and its one write: which tables and functions it asks, what it makes of
// the rows, and how a refusal from award_season() comes back.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { supabaseTrophies, toAwards } from "./supabase-trophies";
import { AwardRefused, NOT_AWARDED } from "./trophies";

type Step = [string, ...unknown[]];
type Answer = { data: unknown; error: unknown };

/**
 * A stand-in for the Supabase client: every chain of calls on a table is recorded when it is
 * awaited and answered by `answers`, by table; a function call is recorded and answered by name.
 */
function fakeClient(answers: Record<string, Answer>) {
  const calls: Step[] = [];
  const chain = (table: string, steps: Step[]): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            calls.push([table, ...steps]);
            return (resolve: (value: Answer) => void) => resolve(answers[table] ?? { data: [], error: null });
          }
          return (...args: unknown[]) => chain(table, [...steps, [String(prop), ...args]]);
        },
      },
    );
  const client = {
    from: (table: string) => chain(table, []),
    rpc: (name: string, args: unknown) => {
      calls.push([name, args]);
      return Promise.resolve(answers[name] ?? { data: null, error: null });
    },
  } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const ok = (data: unknown): Answer => ({ data, error: null });
const PROFILES = ok([
  { id: "a-ana", display_name: "Ana Quinn" },
  { id: "b-bo", display_name: "Bo Li" },
  { id: "c-cy", display_name: "Cy Park" },
]);
const AWARDS = [
  { award: "rating_gain", user_id: "a-ana", rival_id: null, tally: 18, wins: null, rating_from: 1000, rating_to: 1100 },
  { award: "meetups", user_id: "b-bo", rival_id: null, tally: 8, wins: null, rating_from: null, rating_to: null },
  { award: "games", user_id: "c-cy", rival_id: null, tally: 38, wins: null, rating_from: null, rating_to: null },
  { award: "nemesis", user_id: "b-bo", rival_id: "a-ana", tally: 5, wins: 3, rating_from: null, rating_to: null },
  { award: "nemesis", user_id: "a-ana", rival_id: "b-bo", tally: 5, wins: 2, rating_from: null, rating_to: null },
];

describe("supabaseTrophies", () => {
  it("reads a season's trophies and awards, then the names, and nothing else", async () => {
    const fake = fakeClient({
      season_trophies: ok([
        { user_id: "b-bo", place: 2, points: 110.5, nights_played: 8, awarded_at: "2026-11-01T02:00:00Z" },
        { user_id: "a-ana", place: 1, points: 124, nights_played: 8, awarded_at: "2026-11-01T02:00:00Z" },
        // A place the app has no trophy for is left out, whatever wrote it.
        { user_id: "c-cy", place: 4, points: 90, nights_played: 8, awarded_at: "2026-11-01T02:00:00Z" },
      ]),
      season_awards: ok(AWARDS),
      profiles: PROFILES,
    });
    const honours = await supabaseTrophies(fake.client).loadHonours("s1");
    expect(fake.calls).toEqual([
      ["season_trophies", ["select", "user_id, place, points, nights_played, awarded_at"], ["eq", "season_id", "s1"]],
      ["season_awards", ["select", "award, user_id, rival_id, tally, wins, rating_from, rating_to"], ["eq", "season_id", "s1"]],
      ["profiles", ["select", "id, display_name"], ["in", "id", ["b-bo", "a-ana", "c-cy"]]],
    ]);
    expect(honours.awardedAt).toBe("2026-11-01T02:00:00Z");
    expect(honours.trophies).toEqual([
      { userId: "b-bo", displayName: "Bo Li", place: 2, points: 110.5, nightsPlayed: 8 },
      { userId: "a-ana", displayName: "Ana Quinn", place: 1, points: 124, nightsPlayed: 8 },
    ]);
    expect(honours.awards).toEqual([
      { award: "rating_gain", userId: "a-ana", displayName: "Ana Quinn", from: 1000, to: 1100, games: 18 },
      { award: "meetups", userId: "b-bo", displayName: "Bo Li", meetups: 8 },
      { award: "games", userId: "c-cy", displayName: "Cy Park", games: 38 },
      // One pair from the two rows, in the order of the names.
      {
        award: "nemesis",
        pair: [
          { userId: "a-ana", displayName: "Ana Quinn", wins: 2 },
          { userId: "b-bo", displayName: "Bo Li", wins: 3 },
        ],
        games: 5,
      },
    ]);
  });

  it("says a season is not awarded when it has no trophies, or its id is not one", async () => {
    expect(await supabaseTrophies(fakeClient({}).client).loadHonours("s1")).toBe(NOT_AWARDED);
    const notAnId = fakeClient({ season_trophies: { data: null, error: { code: "22P02" } } });
    expect(await supabaseTrophies(notAnId.client).loadHonours("nonsense")).toBe(NOT_AWARDED);
    expect(notAnId.calls.some(([table]) => table === "profiles")).toBe(false);
  });

  it("throws what a read could not fetch", async () => {
    const offline = { data: null, error: { message: "offline" } };
    await expect(supabaseTrophies(fakeClient({ season_trophies: offline }).client).loadHonours("s1")).rejects.toEqual({ message: "offline" });
    await expect(
      supabaseTrophies(fakeClient({ season_trophies: ok([{ user_id: "a-ana", place: 1, points: 1, nights_played: 1, awarded_at: "x" }]), season_awards: offline }).client).loadHonours("s1"),
    ).rejects.toEqual({ message: "offline" });
    await expect(
      supabaseTrophies(fakeClient({ season_trophies: ok([{ user_id: "a-ana", place: 1, points: 1, nights_played: 1, awarded_at: "x" }]), profiles: offline }).client).loadHonours("s1"),
    ).rejects.toEqual({ message: "offline" });
    await expect(supabaseTrophies(fakeClient({ season_podium: offline }).client).loadPodium("s1")).rejects.toEqual({ message: "offline" });
    await expect(supabaseTrophies(fakeClient({ season_trophies: offline }).client).loadPlayerHonours("a-ana")).rejects.toEqual({ message: "offline" });
    await expect(supabaseTrophies(fakeClient({ season_awards: offline }).client).loadPlayerHonours("a-ana")).rejects.toEqual({ message: "offline" });
    await expect(supabaseTrophies(fakeClient({ season_trophies: offline }).client).loadLatestAwarded()).rejects.toEqual({ message: "offline" });
  });

  it("asks the database who would get which, and names them", async () => {
    const fake = fakeClient({
      season_podium: ok([
        { user_id: "a-ana", place: 1, points: 124, nights_played: 8 },
        { user_id: "b-bo", place: 2, points: 110, nights_played: 8 },
        { user_id: "c-cy", place: 9, points: 1, nights_played: 1 },
      ]),
      profiles: PROFILES,
    });
    const podium = await supabaseTrophies(fake.client).loadPodium("s1");
    expect(fake.calls[0]).toEqual(["season_podium", { p_season: "s1" }]);
    expect(podium.map((row) => [row.displayName, row.place, row.points])).toEqual([
      ["Ana Quinn", 1, 124],
      ["Bo Li", 2, 110],
    ]);
    // Nobody in the table: nobody to name, and no names asked for.
    const empty = fakeClient({ season_podium: ok([]) });
    expect(await supabaseTrophies(empty.client).loadPodium("s1")).toEqual([]);
    expect(empty.calls).toHaveLength(1);
  });

  it("asks the database which awards the season would get, and names the players", async () => {
    const fake = fakeClient({ season_awards_due: ok(AWARDS), profiles: PROFILES });
    const due = await supabaseTrophies(fake.client).loadAwardsDue("s1");
    expect(fake.calls).toEqual([
      ["season_awards_due", { p_season: "s1" }],
      ["profiles", ["select", "id, display_name"], ["in", "id", ["a-ana", "b-bo", "c-cy"]]],
    ]);
    expect(due.map((award) => award.award)).toEqual(["rating_gain", "meetups", "games", "nemesis"]);
    expect(due[0]).toEqual({ award: "rating_gain", userId: "a-ana", displayName: "Ana Quinn", from: 1000, to: 1100, games: 18 });
    // Nobody who could award it, or nothing to give: no rows, and no names asked for.
    const none = fakeClient({ season_awards_due: ok([]) });
    expect(await supabaseTrophies(none.client).loadAwardsDue("s1")).toEqual([]);
    expect(none.calls).toHaveLength(1);
    await expect(supabaseTrophies(fakeClient({ season_awards_due: { data: null, error: { message: "offline" } } }).client).loadAwardsDue("s1")).rejects.toEqual({
      message: "offline",
    });
  });

  it("awards through award_season() and turns each refusal into its reason", async () => {
    const fake = fakeClient({});
    await supabaseTrophies(fake.client).award("s1");
    expect(fake.calls).toEqual([["award_season", { p_season: "s1" }]]);

    for (const [code, reason] of [
      ["42501", "not-yours"],
      ["FSN11", "not-swiss"],
      ["FSN12", "not-over"],
      ["FSN13", "meetup-not-closed"],
      ["FSN14", "already"],
      ["FSN15", "nobody"],
    ] as const) {
      const refused = fakeClient({ award_season: { data: null, error: { code, message: "no" } } });
      const error = await supabaseTrophies(refused.client).award("s1").then(
        () => null,
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(AwardRefused);
      expect((error as AwardRefused).reason).toBe(reason);
    }
    const offline = fakeClient({ award_season: { data: null, error: { code: "", message: "offline" } } });
    await expect(supabaseTrophies(offline.client).award("s1")).rejects.toEqual({ code: "", message: "offline" });
  });

  it("reads a player's trophies and awards for their card, the newest season first, each award once", async () => {
    const autumn = { id: "s-autumn", name: "Autumn", starts_on: "2026-09-05", ends_on: "2026-10-31" };
    const spring = { id: "s-spring", name: "Spring", starts_on: "2026-03-01", ends_on: "2026-05-30" };
    const fake = fakeClient({
      season_trophies: ok([
        { place: 3, seasons: spring },
        { place: 1, seasons: autumn },
        { place: 7, seasons: autumn },
      ]),
      season_awards: ok([
        { award: "nemesis", seasons: spring },
        { award: "nemesis", seasons: spring },
        { award: "games", seasons: autumn },
        { award: "something else", seasons: autumn },
      ]),
    });
    const mine = await supabaseTrophies(fake.client).loadPlayerHonours("a-ana");
    expect(fake.calls).toEqual([
      ["season_trophies", ["select", "place, seasons(id, name, starts_on, ends_on)"], ["eq", "user_id", "a-ana"]],
      ["season_awards", ["select", "award, seasons(id, name, starts_on, ends_on)"], ["eq", "user_id", "a-ana"]],
    ]);
    const autumnRef = { id: "s-autumn", name: "Autumn", startsOn: "2026-09-05", endsOn: "2026-10-31" };
    const springRef = { id: "s-spring", name: "Spring", startsOn: "2026-03-01", endsOn: "2026-05-30" };
    expect(mine).toEqual({
      trophies: [
        { season: autumnRef, place: 1 },
        { season: springRef, place: 3 },
      ],
      awards: [
        { season: autumnRef, award: "games" },
        { season: springRef, award: "nemesis" },
      ],
    });
    const notAnId = fakeClient({ season_trophies: { data: null, error: { code: "22P02" } } });
    expect(await supabaseTrophies(notAnId.client).loadPlayerHonours("nonsense")).toEqual({ trophies: [], awards: [] });
  });

  it("finds the season awarded most recently, or none", async () => {
    const fake = fakeClient({ season_trophies: ok([{ season_id: "s-autumn", awarded_at: "2026-11-01T02:00:00Z", seasons: { name: "Autumn" } }]) });
    expect(await supabaseTrophies(fake.client).loadLatestAwarded()).toEqual({ seasonId: "s-autumn", name: "Autumn", awardedAt: "2026-11-01T02:00:00Z" });
    expect(fake.calls).toEqual([
      ["season_trophies", ["select", "season_id, awarded_at, seasons(name)"], ["order", "awarded_at", { ascending: false }], ["limit", 1]],
    ]);
    expect(await supabaseTrophies(fakeClient({}).client).loadLatestAwarded()).toBeNull();
  });
});

describe("toAwards", () => {
  it("leaves out half a nemesis and a row that lacks what its award needs, and names a player it cannot read", () => {
    const awards = toAwards(
      [
        { award: "nemesis", user_id: "a-ana", rival_id: "b-bo", tally: 5, wins: 2, rating_from: null, rating_to: null },
        { award: "rating_gain", user_id: "a-ana", rival_id: null, tally: 18, wins: null, rating_from: null, rating_to: null },
        { award: "meetups", user_id: "z-zed", rival_id: null, tally: 4, wins: null, rating_from: null, rating_to: null },
      ],
      () => "A player",
    );
    expect(awards).toEqual([{ award: "meetups", userId: "z-zed", displayName: "A player", meetups: 4 }]);
  });
});
