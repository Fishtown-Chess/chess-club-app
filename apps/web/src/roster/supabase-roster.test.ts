// The roster's two reads: which members, and what is made of their ratings.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { supabaseRoster } from "./supabase-roster";

type Step = [string, ...unknown[]];
type Answer = { data: unknown; error: unknown };

/**
 * A stand-in for the Supabase client: every chain of calls on a table is recorded when it is
 * awaited, and answered by `answer`, which sees the table.
 */
function fakeClient(answer: (table: string) => Answer) {
  const calls: { table: string; steps: Step[] }[] = [];
  const chain = (table: string, steps: Step[]): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            calls.push({ table, steps });
            const result = answer(table);
            return (resolve: (value: Answer) => void) => resolve(result);
          }
          return (...args: unknown[]) => chain(table, [...steps, [String(prop), ...args]]);
        },
      },
    );
  const client = { from: (table: string) => chain(table, []) } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const PROFILES = [
  { id: "u-ada", display_name: "Ada Park", rating_hidden: false },
  { id: "u-bo", display_name: "Bo Li", rating_hidden: true },
  { id: "u-cy", display_name: "Cy Moss", rating_hidden: true },
  { id: "u-di", display_name: "Di Novak", rating_hidden: false },
];
// Bo hid his rating and the viewer is staff, or Bo himself: the database gives them the row. Cy's is
// kept from this viewer. Di has no rating yet.
const RATINGS = [
  { user_id: "u-ada", rating: 1490 },
  { user_id: "u-bo", rating: 1210 },
];

describe("supabaseRoster", () => {
  it("reads every member who has saved a name, and never a removed player's placeholder", async () => {
    const fake = fakeClient((table) => ({ data: table === "profiles" ? PROFILES : RATINGS, error: null }));
    await supabaseRoster(fake.client).loadRoster();
    expect(fake.calls).toEqual([
      {
        table: "profiles",
        steps: [
          ["select", "id, display_name, rating_hidden"],
          ["is", "removed_at", null],
          ["not", "confirmed_at", "is", null],
          ["order", "display_name", { ascending: true }],
          ["limit", 1000],
        ],
      },
      { table: "ratings", steps: [["select", "user_id, rating"], ["limit", 1000]] },
    ]);
  });

  it("puts each rating beside its member, and leaves a hidden one out even when the database gave it", async () => {
    const fake = fakeClient((table) => ({ data: table === "profiles" ? PROFILES : RATINGS, error: null }));
    expect(await supabaseRoster(fake.client).loadRoster()).toEqual([
      { userId: "u-ada", displayName: "Ada Park", rating: 1490, ratingHidden: false },
      { userId: "u-bo", displayName: "Bo Li", rating: null, ratingHidden: true },
      { userId: "u-cy", displayName: "Cy Moss", rating: null, ratingHidden: true },
      { userId: "u-di", displayName: "Di Novak", rating: null, ratingHidden: false },
    ]);
  });

  it.each(["profiles", "ratings"])("fails when %s can't be read", async (broken) => {
    const refused = new Error("permission denied");
    const fake = fakeClient((table) => (table === broken ? { data: null, error: refused } : { data: [], error: null }));
    await expect(supabaseRoster(fake.client).loadRoster()).rejects.toBe(refused);
  });
});
