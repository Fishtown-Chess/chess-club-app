import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { supabaseOrganize } from "./supabase-organize";

describe("who at the door is banned, for the quiet mark", () => {
  it("asks banned_among() about the people on the list, and gets their ids back, nothing more", async () => {
    const calls: { name: string; args: unknown }[] = [];
    const client = {
      rpc: (name: string, args: unknown) => {
        calls.push({ name, args });
        return Promise.resolve({ data: ["u-pete"], error: null });
      },
    } as unknown as SupabaseClient<Database>;
    await expect(supabaseOrganize(client).bannedAmong!(["u-pete", "u-ana"])).resolves.toEqual(new Set(["u-pete"]));
    expect(calls).toEqual([{ name: "banned_among", args: { p_players: ["u-pete", "u-ana"] } }]);
  });

  it("asks nothing about nobody", async () => {
    const rpc = vi.fn();
    const client = { rpc } as unknown as SupabaseClient<Database>;
    await expect(supabaseOrganize(client).bannedAmong!([])).resolves.toEqual(new Set());
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes the database's refusal on", async () => {
    const client = {
      rpc: () => Promise.resolve({ data: null, error: { code: "42501", message: "refused" } }),
    } as unknown as SupabaseClient<Database>;
    await expect(supabaseOrganize(client).bannedAmong!(["u-pete"])).rejects.toMatchObject({ code: "42501" });
  });
});
