import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { loadLadder } from "./supabase-ladder";

/**
 * A stand-in for the Supabase client: every query of a table answers with that table's rows,
 * whatever it is narrowed by, and each call is recorded with its filters.
 */
function fakeClient(answers: Record<string, { data: unknown; error: unknown }>) {
  const calls: { table: string; steps: unknown[] }[] = [];
  const from = (table: string) => {
    const call = { table, steps: [] as unknown[] };
    calls.push(call);
    const answer = () => Promise.resolve(answers[table] ?? { data: [], error: null });
    const builder: Record<string, unknown> = {};
    for (const step of ["select", "eq", "in", "order"]) {
      builder[step] = (...args: unknown[]) => {
        call.steps.push([step, ...args]);
        return builder;
      };
    }
    builder.maybeSingle = () => answer();
    builder.then = (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => answer().then(resolve, reject);
    return builder;
  };
  return { client: { from } as unknown as SupabaseClient<Database>, calls };
}

const season = { id: "s1", name: "The Ladder, autumn", starts_on: "2026-11-01", ends_on: "2027-01-10", scoring_rule: "per_game", format: "ladder", league_id: "l1" };

describe("loadLadder", () => {
  it("reads the season's ladder top first, with who moved at its latest closed night", async () => {
    const fake = fakeClient({
      seasons: { data: season, error: null },
      ladder_positions: {
        data: [
          { user_id: "b", rank: 2, quad: 1, missed_weeks: 0 },
          { user_id: "a", rank: 1, quad: 1, missed_weeks: 0 },
          { user_id: "c", rank: 3, quad: 1, missed_weeks: 2 },
        ],
        error: null,
      },
      events: {
        data: [
          { id: "n2", name: "Ladder night 2", starts_at: "2026-11-14T00:00:00Z", settings: {} },
          { id: "n1", name: "Ladder night 1", starts_at: "2026-11-07T00:00:00Z", settings: {} },
        ],
        error: null,
      },
      event_results: {
        data: [
          { event_id: "n1", user_id: "a", section: 1, place: 1 },
          { event_id: "n1", user_id: "c", section: 1, place: 2 },
          { event_id: "n2", user_id: "b", section: 2, place: 1 },
          { event_id: "n2", user_id: "a", section: 1, place: 1 },
        ],
        error: null,
      },
      profiles: { data: [{ id: "a", display_name: "Ada" }, { id: "b", display_name: "Ben" }], error: null },
    });
    const table = await loadLadder(fake.client, "s1");
    expect(table?.season).toEqual({ id: "s1", name: "The Ladder, autumn", startsOn: "2026-11-01", endsOn: "2027-01-10", scoringRule: "per_game", format: "ladder", leagueId: "l1" });
    expect(table?.lastNight).toEqual({ id: "n2", name: "Ladder night 2", startsAt: "2026-11-14T00:00:00Z" });
    expect(table?.rows).toEqual([
      { userId: "a", rank: 1, quad: 1, missedWeeks: 0, displayName: "Ada", move: null },
      // Won the bottom quad on his first night: up, which says more than new.
      { userId: "b", rank: 2, quad: 1, missedWeeks: 0, displayName: "Ben", move: "up" },
      // Missed night 2, the second week in a row: dropped a quad.
      { userId: "c", rank: 3, quad: 1, missedWeeks: 2, displayName: "A player", move: "down" },
    ]);
    const events = fake.calls.find((call) => call.table === "events");
    expect(events?.steps).toContainEqual(["eq", "format", "ladder"]);
    expect(events?.steps).toContainEqual(["eq", "status", "closed"]);
  });

  it("moves nobody before the season's first night closes", async () => {
    const fake = fakeClient({
      seasons: { data: season, error: null },
      ladder_positions: { data: [{ user_id: "a", rank: 1, quad: 1, missed_weeks: 0 }], error: null },
    });
    const table = await loadLadder(fake.client, "s1");
    expect(table?.lastNight).toBeNull();
    expect(table?.rows.map((row) => row.move)).toEqual([null]);
    expect(fake.calls.some((call) => call.table === "event_results")).toBe(false);
  });

  it("answers null for no such season, and for an address that is no id", async () => {
    await expect(loadLadder(fakeClient({ seasons: { data: null, error: null } }).client, "s9")).resolves.toBeNull();
    await expect(loadLadder(fakeClient({ seasons: { data: null, error: { code: "22P02" } } }).client, "nope")).resolves.toBeNull();
    await expect(loadLadder(fakeClient({ seasons: { data: null, error: { message: "offline" } } }).client, "s1")).rejects.toEqual({ message: "offline" });
  });

  it("passes on a read that fails", async () => {
    const failing = fakeClient({ seasons: { data: season, error: null }, ladder_positions: { data: null, error: { message: "offline" } } });
    await expect(loadLadder(failing.client, "s1")).rejects.toEqual({ message: "offline" });
  });
});
