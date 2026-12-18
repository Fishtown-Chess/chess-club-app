import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { supabasePeople } from "./supabase-people";

type Step = [string, ...unknown[]];
type Answer = { data: unknown; error: unknown };

/** A stand-in for the Supabase client, as in supabase-organize.test.ts: each awaited chain is recorded and answered. */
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
  // The people function a role goes through: recorded as `fn:<name>`, with the
  // body as its one step, and answered the same way; an error with a code comes back as the function
  // passes the database's refusal on, and one without as a lost connection.
  const functions = {
    invoke: (name: string, options: { body: unknown }) => {
      const steps: Step[] = [["invoke", options.body]];
      calls.push({ table: `fn:${name}`, steps });
      const result = answer(`fn:${name}`, steps);
      const refused = result.error as { code?: string; message?: string } | null;
      if (!refused) return Promise.resolve(result);
      if (!refused.code) return Promise.resolve({ data: null, error: new FunctionsFetchError(refused.message ?? "offline") });
      const body = JSON.stringify({ error: "refused", sqlState: refused.code, message: refused.message });
      return Promise.resolve({ data: null, error: new FunctionsHttpError(new Response(body, { status: 409 })) });
    },
  };
  const client = { from: (table: string) => chain(table, []), functions } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const ADMIN = "a0000000-0000-4000-8000-000000000001";
const SOFIA = "a0000000-0000-4000-8000-000000000010";

describe("supabasePeople", () => {
  it("lists everyone with a profile and their role, a missing role reading as player", async () => {
    const fake = fakeClient((table) =>
      table === "profiles"
        ? {
            data: [
              { id: ADMIN, display_name: "Marcus Bell" },
              { id: SOFIA, display_name: "Sofia Marchetti" },
              { id: "u-new", display_name: "Gina Okafor" },
            ],
            error: null,
          }
        : { data: [{ user_id: ADMIN, role: "admin" }, { user_id: SOFIA, role: "organizer" }], error: null },
    );
    await expect(supabasePeople(fake.client).loadPeople()).resolves.toEqual([
      { userId: ADMIN, displayName: "Marcus Bell", role: "admin" },
      { userId: SOFIA, displayName: "Sofia Marchetti", role: "organizer" },
      { userId: "u-new", displayName: "Gina Okafor", role: "player" },
    ]);
    // A removed player's placeholder is not listed: it has no account to make an organizer.
    expect(fake.calls.find((call) => call.table === "profiles")?.steps).toContainEqual(["is", "removed_at", null]);
    // Nor is an account nobody has signed in to and named: asking for a sign-in email makes one.
    expect(fake.calls.find((call) => call.table === "profiles")?.steps).toContainEqual(["not", "confirmed_at", "is", null]);
  });

  // Through the people function, which writes it as the admin.
  it("asks the people function to make a player an organizer, and the database records who did it", async () => {
    const fake = fakeClient(() => ({ data: { changed: true }, error: null }));
    await supabasePeople(fake.client).setOrganizer(SOFIA, true, ADMIN);
    expect(fake.calls).toEqual([{ table: "fn:people", steps: [["invoke", { action: "role", userId: SOFIA, organizer: true }]] }]);
  });

  it("asks it to make an organizer a player again", async () => {
    const fake = fakeClient(() => ({ data: { changed: true }, error: null }));
    await supabasePeople(fake.client).setOrganizer(SOFIA, false, ADMIN);
    expect(fake.calls[0]?.steps).toEqual([["invoke", { action: "role", userId: SOFIA, organizer: false }]]);
  });

  it("fails when nothing changed: an admin's row, or a list out of date", async () => {
    const fake = fakeClient(() => ({ data: { changed: false }, error: null }));
    await expect(supabasePeople(fake.client).setOrganizer(ADMIN, false, ADMIN)).rejects.toThrow("not changed");
  });

  it("passes the database's refusal on, and a lost connection", async () => {
    const refused = fakeClient(() => ({ data: null, error: { code: "42501", message: "permission denied" } }));
    await expect(supabasePeople(refused.client).setOrganizer(SOFIA, true, ADMIN)).rejects.toMatchObject({ code: "42501", message: "permission denied" });
    const offline = fakeClient(() => ({ data: null, error: { message: "Failed to fetch" } }));
    await expect(supabasePeople(offline.client).setOrganizer(SOFIA, true, ADMIN)).rejects.toThrow();
  });

  it("reads role changes from the audit log, newest first, with names", async () => {
    const fake = fakeClient((table) =>
      table === "audit_log"
        ? {
            data: [
              { id: 3, created_at: "2026-11-14T21:00:00Z", actor_id: ADMIN, row_id: SOFIA, old_value: { role: "organizer" }, new_value: { role: "player" } },
              // Only who granted it moved: nothing to show.
              { id: 2, created_at: "2026-11-14T20:30:00Z", actor_id: ADMIN, row_id: SOFIA, old_value: { role: "organizer" }, new_value: { role: "organizer" } },
              { id: 1, created_at: "2026-11-14T20:00:00Z", actor_id: ADMIN, row_id: "gone", old_value: { role: "player" }, new_value: { role: "organizer" } },
            ],
            error: null,
          }
        : { data: [{ id: ADMIN, display_name: "Marcus Bell" }, { id: SOFIA, display_name: "Sofia Marchetti" }], error: null },
    );
    const changes = await supabasePeople(fake.client).loadRoleChanges();
    expect(changes).toEqual([
      {
        id: 3,
        at: "2026-11-14T21:00:00Z",
        by: { userId: ADMIN, displayName: "Marcus Bell" },
        who: { userId: SOFIA, displayName: "Sofia Marchetti" },
        from: "organizer",
        to: "player",
      },
      {
        id: 1,
        at: "2026-11-14T20:00:00Z",
        by: { userId: ADMIN, displayName: "Marcus Bell" },
        who: { userId: "gone", displayName: "Someone (gone)" },
        from: "player",
        to: "organizer",
      },
    ]);
    expect(fake.calls[0]?.steps).toContainEqual(["eq", "table_name", "roles"]);
  });

  it("asks for no names when there are no changes", async () => {
    const fake = fakeClient(() => ({ data: [], error: null }));
    await expect(supabasePeople(fake.client).loadRoleChanges()).resolves.toEqual([]);
    expect(fake.calls).toHaveLength(1);
  });
});
