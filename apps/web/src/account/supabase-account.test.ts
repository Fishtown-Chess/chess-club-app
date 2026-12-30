import { FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { DeleteRefusedError } from "./account";
import { supabaseAccount } from "./supabase-account";

type Step = [string, ...unknown[]];
type Answer = { data: unknown; error: unknown };

/** A stand-in for the Supabase client, as in supabase-bans.test.ts: each awaited chain and each function call is recorded and answered. */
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

const ELLIE = "a0000000-0000-4000-8000-000000000020";
const PETE = "a0000000-0000-4000-8000-000000000015";

describe("supabaseAccount", () => {
  it("asks through the account function with the name and no player, and answers the date", async () => {
    const fake = fakeClient(() => ({ data: { changed: true, removeAfter: "2027-01-29T15:00:00+00:00" }, error: null }));
    await expect(supabaseAccount(fake.client).askToDelete("Ellie Park")).resolves.toEqual({ removeAfter: "2027-01-29T15:00:00+00:00" });
    expect(fake.calls).toEqual([{ table: "fn:account", steps: [["invoke", { action: "delete", name: "Ellie Park" }]] }]);
  });

  it("answers the date there was when the account was marked already", async () => {
    const fake = fakeClient(() => ({ data: { changed: false, removeAfter: "2027-01-20T15:00:00+00:00" }, error: null }));
    await expect(supabaseAccount(fake.client).askToDelete("Ellie Park")).resolves.toEqual({ removeAfter: "2027-01-20T15:00:00+00:00" });
  });

  it.each([
    ["22023", "name"],
    ["FSA01", "staff"],
    ["FSA02", "suspended"],
    ["FSC05", "in-meetup"],
  ] as const)("says why the database refused: %s is %s", async (code, why) => {
    const fake = fakeClient(() => ({ data: null, error: { code, message: "refused" } }));
    const refused = await supabaseAccount(fake.client)
      .askToDelete("Ellie Park")
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(DeleteRefusedError);
    expect((refused as DeleteRefusedError).why).toBe(why);
  });

  it("passes on any other refusal as it came", async () => {
    const fake = fakeClient(() => ({ data: null, error: { code: "40P01", message: "deadlock" } }));
    await expect(supabaseAccount(fake.client).askToDelete("Ellie Park")).rejects.toMatchObject({ name: "DatabaseRefusal", code: "40P01" });
  });

  it("keeps through the account function, and already kept is not an error", async () => {
    const fake = fakeClient(() => ({ data: { changed: false, removeAfter: null }, error: null }));
    await expect(supabaseAccount(fake.client).keep()).resolves.toBeUndefined();
    expect(fake.calls).toEqual([{ table: "fn:account", steps: [["invoke", { action: "keep" }]] }]);
  });

  it("reads who is leaving, soonest first, with their names and what held the job up", async () => {
    const fake = fakeClient((table) =>
      table === "account_removals"
        ? {
            data: [
              { user_id: PETE, remove_after: "2026-12-28T15:00:00+00:00", tries: 2, last_refusal: "FSC05" },
              { user_id: ELLIE, remove_after: "2027-01-29T15:00:00+00:00", tries: 0, last_refusal: null },
            ],
            error: null,
          }
        : { data: [{ id: ELLIE, display_name: "Ellie Park" }], error: null },
    );
    await expect(supabaseAccount(fake.client).loadLeaving()).resolves.toEqual([
      { userId: PETE, displayName: `Someone (${PETE.slice(0, 8)})`, removeAfter: "2026-12-28T15:00:00+00:00", heldUp: { tries: 2, code: "FSC05" } },
      { userId: ELLIE, displayName: "Ellie Park", removeAfter: "2027-01-29T15:00:00+00:00", heldUp: null },
    ]);
    expect(fake.calls[0]).toEqual({
      table: "account_removals",
      steps: [
        ["select", "user_id, remove_after, tries, last_refusal"],
        ["order", "remove_after"],
        ["limit", 200],
      ],
    });
    expect(fake.calls[1]?.steps).toEqual([
      ["select", "id, display_name"],
      ["in", "id", [PETE, ELLIE]],
    ]);
  });

  it("asks for no names when nobody is leaving", async () => {
    const fake = fakeClient();
    await expect(supabaseAccount(fake.client).loadLeaving()).resolves.toEqual([]);
    expect(fake.calls).toHaveLength(1);
  });
});
