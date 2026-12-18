// "N members haven't said" on the organizer's night page: the database counts
// them, and the line says it in the club's words.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { unansweredLine } from "./organize";
import { supabaseOrganize } from "./supabase-organize";

describe("how many members haven't said", () => {
  it("asks night_unanswered() about the night, and gets a number back, nothing more", async () => {
    const calls: { name: string; args: unknown }[] = [];
    const client = {
      rpc: (name: string, args: unknown) => {
        calls.push({ name, args });
        return Promise.resolve({ data: 3, error: null });
      },
    } as unknown as SupabaseClient<Database>;
    await expect(supabaseOrganize(client).unanswered!("e1")).resolves.toBe(3);
    expect(calls).toEqual([{ name: "night_unanswered", args: { p_event: "e1" } }]);
  });

  it("passes the database's refusal on: someone who is no organizer", async () => {
    const client = {
      rpc: () => Promise.resolve({ data: null, error: { code: "42501", message: "refused" } }),
    } as unknown as SupabaseClient<Database>;
    await expect(supabaseOrganize(client).unanswered!("e1")).rejects.toMatchObject({ code: "42501" });
  });

  it("says it in plain words, in the singular for one, and nothing when everyone has said", () => {
    expect(unansweredLine(3)).toBe("3 members haven't said.");
    expect(unansweredLine(1)).toBe("1 member hasn't said.");
    expect(unansweredLine(0)).toBeNull();
  });
});
