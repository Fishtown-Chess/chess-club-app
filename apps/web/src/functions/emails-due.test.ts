import { afterEach, describe, expect, it, vi } from "vitest";
import { FunctionsFetchError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { sendEmailsDue } from "./emails-due";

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

describe("sendEmailsDue", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("asks the emails-due function to send what is due, and does not wait for it", () => {
    const { client, calls } = fakeClient({ data: {}, error: null });
    expect(sendEmailsDue(client)).toBeUndefined();
    expect(calls).toEqual([{ name: "emails-due", options: { body: {} } }]);
  });

  it("only logs a failure: the write it follows has happened, and the email goes with the next send", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { client } = fakeClient({ data: null, error: new FunctionsFetchError("offline") });
    expect(() => sendEmailsDue(client)).not.toThrow();
    await vi.waitFor(() => expect(logged).toHaveBeenCalledTimes(1));
    expect(logged.mock.calls[0]?.[0]).toBe("Could not ask for the calendar emails that are due");
  });
});
