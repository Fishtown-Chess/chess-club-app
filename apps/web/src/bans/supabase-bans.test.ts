import { FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { BanChangedError } from "./bans";
import { supabaseBans } from "./supabase-bans";

type Step = [string, ...unknown[]];
type Answer = { data: unknown; error: unknown };

/** A stand-in for the Supabase client, as in supabase-people.test.ts: each awaited chain is recorded and answered. */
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
  // The people function a ban, a lift and a concern go through: recorded as
  // `fn:<name>`, with the body as its one step, and answered the same way; an error with a code comes
  // back as the function passes the database's refusal on.
  const functions = {
    invoke: (name: string, options: { body: unknown }) => {
      const steps: Step[] = [["invoke", options.body]];
      calls.push({ table: `fn:${name}`, steps });
      const result = answer(`fn:${name}`, steps);
      const refused = result.error as { code?: string; message?: string } | null;
      if (!refused) return Promise.resolve(result);
      const body = JSON.stringify({ error: "refused", sqlState: refused.code, message: refused.message });
      return Promise.resolve({ data: null, error: new FunctionsHttpError(new Response(body, { status: 409 })) });
    },
  };
  const client = { from: (table: string) => chain(table, []), functions } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const MARCUS = "a0000000-0000-4000-8000-000000000001";
const PRIYA = "a0000000-0000-4000-8000-000000000002";
const PETE = "a0000000-0000-4000-8000-000000000015";

describe("supabaseBans", () => {
  it("reads every ban the club keeps, newest first, with the names of who and by whom", async () => {
    const fake = fakeClient((table) =>
      table === "player_bans"
        ? {
            data: [
              {
                id: "b1",
                player_id: PETE,
                banned_by: MARCUS,
                reason: "Shouted.",
                rule: "no-harassment",
                starts_at: "2026-11-10T00:00:00+00:00",
                ends_at: null,
                lifted_at: null,
                lifted_by: null,
              },
            ],
            error: null,
          }
        : { data: [{ id: PETE, display_name: "Pete Novak" }, { id: MARCUS, display_name: "Marcus Bell" }], error: null },
    );
    await expect(supabaseBans(fake.client).loadBans()).resolves.toEqual([
      {
        id: "b1",
        player: { userId: PETE, displayName: "Pete Novak" },
        by: { userId: MARCUS, displayName: "Marcus Bell" },
        reason: "Shouted.",
        rule: "no-harassment",
        startsAt: "2026-11-10T00:00:00+00:00",
        endsAt: null,
        liftedAt: null,
        liftedBy: null,
      },
    ]);
    expect(fake.calls[0]?.steps).toContainEqual(["order", "starts_at", { ascending: false }]);
    // The names, once, for everyone the bans name.
    expect(fake.calls[1]).toEqual({ table: "profiles", steps: [["select", "id, display_name"], ["in", "id", [PETE, MARCUS]]] });
  });

  it("reads the concerns with who flagged them, and names someone whose profile has gone by their id", async () => {
    const fake = fakeClient((table) =>
      table === "player_concerns"
        ? { data: [{ id: "c1", player_id: PETE, raised_by: PRIYA, note: "Loud.", raised_at: "2026-11-14T23:00:00+00:00" }], error: null }
        : { data: [{ id: PETE, display_name: "Pete Novak" }], error: null },
    );
    await expect(supabaseBans(fake.client).loadConcerns()).resolves.toEqual([
      {
        id: "c1",
        player: { userId: PETE, displayName: "Pete Novak" },
        by: { userId: PRIYA, displayName: "Someone (a0000000)" },
        note: "Loud.",
        at: "2026-11-14T23:00:00+00:00",
      },
    ]);
  });

  it("asks for no names when there is nothing to name", async () => {
    const fake = fakeClient(() => ({ data: [], error: null }));
    await expect(supabaseBans(fake.client).loadBans()).resolves.toEqual([]);
    expect(fake.calls.map((call) => call.table)).toEqual(["player_bans"]);
  });

  // Through the people function, which writes each as the admin or organizer.
  it("asks the people function to ban, with who, why, which rule and until when, and leaves the rest to the database", async () => {
    const fake = fakeClient(() => ({ data: { changed: true }, error: null }));
    await supabaseBans(fake.client).ban({ userId: PETE, endsAt: "2026-12-15T05:00:00.000Z", reason: "Shouted.", rule: "no-harassment" });
    expect(fake.calls).toEqual([
      {
        table: "fn:people",
        steps: [["invoke", { action: "ban", userId: PETE, reason: "Shouted.", rule: "no-harassment", endsAt: "2026-12-15T05:00:00.000Z" }]],
      },
    ]);
  });

  it("says the list was out of date when the database refuses the ban for it, and passes any other refusal on", async () => {
    for (const code of ["FSB02", "FSB03"]) {
      const fake = fakeClient(() => ({ data: null, error: { code, message: "refused" } }));
      await expect(supabaseBans(fake.client).ban({ userId: PETE, endsAt: null, reason: "x", rule: null })).rejects.toBeInstanceOf(BanChangedError);
    }
    const fake = fakeClient(() => ({ data: null, error: { code: "42501", message: "only an admin can ban a player" } }));
    await expect(supabaseBans(fake.client).ban({ userId: PETE, endsAt: null, reason: "x", rule: null })).rejects.toMatchObject({
      code: "42501",
      message: "only an admin can ban a player",
    });
  });

  it("lifts a ban by its id, and says so when it was no longer in force", async () => {
    const lifted = fakeClient(() => ({ data: { changed: true }, error: null }));
    await supabaseBans(lifted.client).lift("b1");
    expect(lifted.calls).toEqual([{ table: "fn:people", steps: [["invoke", { action: "lift", banId: "b1" }]] }]);

    const ended = fakeClient(() => ({ data: null, error: { code: "FSB03", message: "this ban has ended already" } }));
    await expect(supabaseBans(ended.client).lift("b1")).rejects.toBeInstanceOf(BanChangedError);
    const gone = fakeClient(() => ({ data: { changed: false }, error: null }));
    await expect(supabaseBans(gone.client).lift("b1")).rejects.toBeInstanceOf(BanChangedError);
  });

  it("flags a concern with the note trimmed, and reads nothing back, as an organizer cannot", async () => {
    const fake = fakeClient(() => ({ data: { changed: true }, error: null }));
    await supabaseBans(fake.client).raiseConcern(PETE, "  Loud all night.  ");
    expect(fake.calls).toEqual([{ table: "fn:people", steps: [["invoke", { action: "concern", userId: PETE, note: "Loud all night." }]] }]);
  });
});
