import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { FunctionError } from "./functions";
import { DatabaseRefusal, writeThrough } from "./write-through";

/** A stand-in for the Supabase client: just `functions.invoke`, recorded, with one answer. */
function fakeClient(answer: { data: unknown; error: unknown }) {
  const calls: unknown[] = [];
  const client = {
    functions: {
      invoke: (name: string, options: unknown) => {
        calls.push({ name, options });
        return Promise.resolve(answer);
      },
    },
  } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const refused = (body: object, status = 409) =>
  new FunctionsHttpError(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

describe("writeThrough", () => {
  it("calls the function with the body and answers what it says", async () => {
    const { client, calls } = fakeClient({ data: { gameId: "g1", nextRound: { paired: true, round: 2 } }, error: null });
    await expect(writeThrough(client, "report-result", { gameId: "g1", result: "1-0" })).resolves.toEqual({
      gameId: "g1",
      nextRound: { paired: true, round: 2 },
    });
    expect(calls).toEqual([{ name: "report-result", options: { body: { gameId: "g1", result: "1-0" } } }]);
  });

  it("throws the database's refusal as the database's own error, code, detail and hint", async () => {
    const answer = { error: "refused", sqlState: "FSR02", message: "Not yet.", detail: "2026-11-20T00:42:00Z", hint: "Wait." };
    const error: unknown = await writeThrough(fakeClient({ data: null, error: refused(answer) }).client, "f", {}).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DatabaseRefusal);
    expect(error).toMatchObject({ code: "FSR02", message: "Not yet.", details: "2026-11-20T00:42:00Z", hint: "Wait." });
    const bare: unknown = await writeThrough(fakeClient({ data: null, error: refused({ error: "refused", message: "No." }) }).client, "f", {}).then(
      () => null,
      (e: unknown) => e,
    );
    expect(bare).toMatchObject({ code: "", details: "", hint: "", name: "DatabaseRefusal" });
  });

  it("passes any other refusal, and no answer at all, on as the function's", async () => {
    const staff = await writeThrough(
      fakeClient({ data: null, error: refused({ error: "not-staff", message: "Only an organizer." }, 403) }).client,
      "f",
      {},
    ).then(
      () => null,
      (e: unknown) => e,
    );
    expect(staff).toBeInstanceOf(FunctionError);
    expect((staff as FunctionError).code).toBe("not-staff");
    const lost = await writeThrough(fakeClient({ data: null, error: new FunctionsFetchError("offline") }).client, "f", {}).then(
      () => null,
      (e: unknown) => e,
    );
    expect((lost as FunctionError).code).toBe("unreachable");
  });
});
