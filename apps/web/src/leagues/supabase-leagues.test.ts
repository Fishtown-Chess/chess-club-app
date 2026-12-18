import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "../lib/database.types";
import { supabaseLeagues } from "./supabase-leagues";

type Step = [string, ...unknown[]];
type Answer = { data: unknown; error: unknown };

/**
 * A stand-in for the Supabase client: every chain of calls on a table is recorded when it is
 * awaited, and answered by `answer`, which sees the table and the steps.
 */
function fakeClient(answer: (table: string, steps: Step[]) => Answer = () => ({ data: [], error: null })) {
  const calls: { table: string; steps: Step[] }[] = [];
  const chain = (table: string, steps: Step[]): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            calls.push({ table, steps });
            const result = answer(table, steps);
            return (resolve: (value: Answer) => void) => resolve(result);
          }
          return (...args: unknown[]) => chain(table, [...steps, [String(prop), ...args]]);
        },
      },
    );
  const client = { from: (table: string) => chain(table, []) } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const has = (steps: Step[], name: string) => steps.filter(([step]) => step === name);

const CLUB = { id: "l1", name: "Rookwood Chess Club", slug: "rookwood-chess-club", place: null, description: null };
const KIDS = { id: "l2", name: "Saturday kids' league", slug: "saturday-kids-league", place: "The back room", description: "Saturday mornings." };

describe("supabaseLeagues", () => {
  it("lists the leagues, the first made first", async () => {
    const fake = fakeClient(() => ({ data: [CLUB, KIDS], error: null }));
    expect(await supabaseLeagues(fake.client).loadLeagues()).toEqual([CLUB, KIDS]);
    expect(fake.calls[0]).toEqual({
      table: "leagues",
      steps: [
        ["select", "id, name, slug, place, description"],
        ["order", "created_at", { ascending: true }],
        ["order", "id", { ascending: true }],
      ],
    });
  });

  it("reads which leagues a person is listed as running", async () => {
    const fake = fakeClient(() => ({ data: [{ league_id: "l2" }], error: null }));
    expect(await supabaseLeagues(fake.client).loadLeaguesIRun("u-priya")).toEqual(["l2"]);
    expect(fake.calls[0]).toEqual({ table: "league_organizers", steps: [["select", "league_id"], ["eq", "user_id", "u-priya"]] });
  });

  it("reads a league's page: the league, who runs it by name, and its seasons, the latest first", async () => {
    const fake = fakeClient((table) => {
      if (table === "leagues") return { data: KIDS, error: null };
      if (table === "league_organizers") return { data: [{ user_id: "u-priya" }, { user_id: "u-jamal" }, { user_id: "u-gone" }], error: null };
      if (table === "profiles") {
        return {
          data: [
            { id: "u-priya", display_name: "Priya Raman" },
            { id: "u-jamal", display_name: "Jamal Carter" },
          ],
          error: null,
        };
      }
      return { data: [{ id: "s3", name: "Spring term", starts_on: "2026-12-05", ends_on: "2027-01-30", scoring_rule: "per_game", league_id: "l2" }], error: null };
    });
    const page = await supabaseLeagues(fake.client).loadLeague("saturday-kids-league");
    expect(page).toEqual({
      league: KIDS,
      organizers: [
        { userId: "u-jamal", displayName: "Jamal Carter" },
        { userId: "u-priya", displayName: "Priya Raman" },
      ],
      seasons: [{ id: "s3", name: "Spring term", startsOn: "2026-12-05", endsOn: "2027-01-30", scoringRule: "per_game", format: "swiss", leagueId: "l2" }],
    });
    expect(fake.calls[0]?.steps).toEqual([["select", "id, name, slug, place, description"], ["eq", "slug", "saturday-kids-league"], ["maybeSingle"]]);
    const seasons = fake.calls.find((call) => call.table === "seasons");
    expect(seasons?.steps).toEqual([
      ["select", "id, name, starts_on, ends_on, scoring_rule, format, league_id"],
      ["eq", "league_id", "l2"],
      ["order", "starts_on", { ascending: false }],
    ]);
  });

  it("says there is no such league, and asks nothing more", async () => {
    const fake = fakeClient(() => ({ data: null, error: null }));
    expect(await supabaseLeagues(fake.client).loadLeague("nowhere")).toBeNull();
    expect(fake.calls).toHaveLength(1);
  });

  it("works out the player's leagues from the nights they signed up for and checked in to", async () => {
    const fake = fakeClient((table) =>
      table === "event_signups"
        ? {
            data: [
              { events: { league_id: "l2", status: "open", starts_at: "2026-12-05T15:00:00Z" } },
              { events: { league_id: "l1", status: "open", starts_at: "2026-11-27T00:00:00Z" } },
              { events: { league_id: "l3", status: "closed", starts_at: "2026-11-01T00:00:00Z" } },
              // A night the player can't read (a draft) comes back empty.
              { events: null },
            ],
            error: null,
          }
        : {
            data: [
              { events: { league_id: "l3", status: "closed", starts_at: "2026-11-01T00:00:00Z" } },
              { events: { league_id: "l2", status: "closed", starts_at: "2026-11-14T15:00:00Z" } },
              { events: { league_id: null, status: "closed", starts_at: "2026-11-15T15:00:00Z" } },
            ],
            error: null,
          },
    );
    const answer = await supabaseLeagues(fake.client).loadPlayerLeagues("u-ellie", new Date("2026-11-20T18:00:00Z"));
    expect(answer.nextNight).toBe("l1");
    expect(answer.lastPlayed).toBe("l2");
    expect([...answer.playedIn].sort()).toEqual(["l1", "l2", "l3"]);
    expect(fake.calls.map((call) => [call.table, call.steps])).toEqual([
      ["event_signups", [["select", "events(league_id, status, starts_at)"], ["eq", "user_id", "u-ellie"]]],
      ["event_checkins", [["select", "events(league_id, status, starts_at)"], ["eq", "user_id", "u-ellie"]]],
    ]);
  });

  it("has nothing to say of a player with no nights", async () => {
    const fake = fakeClient(() => ({ data: [], error: null }));
    expect(await supabaseLeagues(fake.client).loadPlayerLeagues("u-new", new Date())).toEqual({ nextNight: null, lastPlayed: null, playedIn: [] });
  });

  it("lists the organizers and admins by name, and asks for no names when there are none", async () => {
    const fake = fakeClient((table) =>
      table === "roles"
        ? { data: [{ user_id: "u-priya" }, { user_id: "u-marcus" }], error: null }
        : {
            data: [
              { id: "u-marcus", display_name: "Marcus Bell" },
              { id: "u-priya", display_name: "Priya Raman" },
            ],
            error: null,
          },
    );
    expect(await supabaseLeagues(fake.client).loadStaff()).toEqual([
      { userId: "u-marcus", displayName: "Marcus Bell" },
      { userId: "u-priya", displayName: "Priya Raman" },
    ]);
    expect(fake.calls[0]?.steps).toEqual([["select", "user_id"], ["in", "role", ["organizer", "admin"]]]);
    const none = fakeClient(() => ({ data: [], error: null }));
    expect(await supabaseLeagues(none.client).loadStaff()).toEqual([]);
    expect(none.calls).toHaveLength(1);
  });

  it("makes a league, which takes its slug from the database, and lists who runs it", async () => {
    const fake = fakeClient((table, steps) =>
      table === "leagues" ? { data: KIDS, error: null } : has(steps, "select").length > 0 ? { data: [], error: null } : { data: null, error: null },
    );
    const made = await supabaseLeagues(fake.client).createLeague({ name: "Saturday kids' league", place: "The back room", description: "Saturday mornings.", organizers: ["u-priya"] });
    expect(made).toEqual(KIDS);
    expect(fake.calls[0]?.steps[0]).toEqual(["insert", { name: "Saturday kids' league", place: "The back room", description: "Saturday mornings." }]);
    expect(fake.calls.at(-1)).toEqual({ table: "league_organizers", steps: [["insert", [{ league_id: "l2", user_id: "u-priya" }]]] });
  });

  it("changes a league and only who runs it that differs", async () => {
    const fake = fakeClient((table, steps) => {
      if (table === "leagues") return { data: [{ id: "l2" }], error: null };
      if (has(steps, "select").length > 0) return { data: [{ user_id: "u-priya" }, { user_id: "u-jamal" }], error: null };
      return { data: null, error: null };
    });
    await supabaseLeagues(fake.client).updateLeague("l2", { name: "Kids", place: null, description: null, organizers: ["u-priya", "u-marcus"] });
    expect(fake.calls[0]?.steps).toEqual([["update", { name: "Kids", place: null, description: null }], ["eq", "id", "l2"], ["select", "id"]]);
    expect(fake.calls.slice(2).map((call) => call.steps)).toEqual([
      [["delete"], ["eq", "league_id", "l2"], ["in", "user_id", ["u-jamal"]]],
      [["insert", [{ league_id: "l2", user_id: "u-marcus" }]]],
    ]);
  });

  it("says a change the policies left out was refused, so the form asks about the role", async () => {
    const fake = fakeClient(() => ({ data: [], error: null }));
    await expect(supabaseLeagues(fake.client).updateLeague("l2", { name: "Kids", place: null, description: null, organizers: [] })).rejects.toMatchObject({
      code: "42501",
    });
  });

  it("passes a refusal from the database on", async () => {
    const refused = { message: "There is already a league called Kids. Give this one a name of its own.", code: "FSN01" };
    const fake = fakeClient(() => ({ data: null, error: refused }));
    await expect(supabaseLeagues(fake.client).createLeague({ name: "kids", place: null, description: null, organizers: [] })).rejects.toBe(refused);
    await expect(supabaseLeagues(fake.client).loadLeagues()).rejects.toBe(refused);
  });
});
