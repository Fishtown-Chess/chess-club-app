import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { supabaseClub } from "./supabase-club";

/** A client whose only call is club_identity(), answering `answer`, and saying what it was asked. */
function clientOf(answer: { data: unknown; error: unknown }) {
  const asked: string[] = [];
  const client = {
    rpc(name: string) {
      asked.push(name);
      return { single: () => Promise.resolve(answer) };
    },
  } as unknown as SupabaseClient<Database>;
  return { client, asked };
}

describe("the club from the database", () => {
  it("is the one row club_identity() returns, in the app's names", async () => {
    const { client, asked } = clientOf({
      data: {
        name: "Rookwood Chess Club",
        contact_email: "hello@rookwood.example.com",
        time_zone: "America/New_York",
        time_zone_name: "Rookwood",
        site_url: "https://rookwood.example.com",
      },
      error: null,
    });
    expect(await supabaseClub(client).load()).toEqual({
      name: "Rookwood Chess Club",
      contactEmail: "hello@rookwood.example.com",
      timeZone: "America/New_York",
      timeZoneName: "Rookwood",
      siteUrl: "https://rookwood.example.com",
    });
    expect(asked).toEqual(["club_identity"]);
  });

  it("throws what the database said when it could not answer", async () => {
    const refusal = { message: "permission denied for function club_identity", code: "42501" };
    await expect(supabaseClub(clientOf({ data: null, error: refusal }).client).load()).rejects.toBe(refusal);
  });
});
