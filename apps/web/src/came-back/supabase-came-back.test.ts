import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { supabaseCameBack } from "./supabase-came-back";

type Answer = { data: unknown; error: unknown };

/** A stand-in for the Supabase client that answers each database function by name. */
function fakeClient(answers: Record<string, Answer>) {
  const calls: { name: string; args: unknown }[] = [];
  const client = {
    rpc: (name: string, args?: unknown) => {
      calls.push({ name, args });
      return Promise.resolve(answers[name] ?? { data: [], error: null });
    },
  } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const NIGHT = {
  event_id: "c1",
  name: "Swiss night 3",
  starts_at: "2026-11-20T00:00:00+00:00",
  status: "closed",
  season_id: "s1",
  season_name: "Season 1",
  at_round_one: 14,
  came: 15,
  new_players: 3,
  came_back: 1,
  not_back: 1,
  not_known: 1,
  known_by: "2026-12-18T00:00:00+00:00",
  heard_instagram: 1,
  heard_reddit: 0,
  heard_friend: 1,
  heard_walked_by: 0,
  heard_other: 0,
};

describe("supabaseCameBack", () => {
  it("reads every night and every first-timer from the database's two functions, with no arguments", async () => {
    const fake = fakeClient({
      came_back_nights: {
        data: [NIGHT, { ...NIGHT, event_id: "c0", status: "open", season_id: null, season_name: null, at_round_one: null }],
        error: null,
      },
      came_back_first_timers: {
        data: [
          { event_id: "c1", starts_at: NIGHT.starts_at, player_id: "u1", display_name: "Iris Bellamy", former: false, came_back: true, back_event_id: "c2", back_starts_at: "2026-11-27T00:00:00+00:00", known_by: NIGHT.known_by, heard: "instagram" },
          { event_id: "c1", starts_at: NIGHT.starts_at, player_id: "u2", display_name: "Former player 3", former: true, came_back: false, back_event_id: null, back_starts_at: null, known_by: NIGHT.known_by, heard: null },
          { event_id: "c1", starts_at: NIGHT.starts_at, player_id: "u3", display_name: "Hugo Lindahl", former: false, came_back: null, back_event_id: null, back_starts_at: null, known_by: NIGHT.known_by, heard: "friend" },
        ],
        error: null,
      },
    });
    const board = await supabaseCameBack(fake.client).load();
    expect(fake.calls).toEqual([
      { name: "came_back_nights", args: undefined },
      { name: "came_back_first_timers", args: undefined },
    ]);
    expect(board.nights).toEqual([
      {
        id: "c1",
        name: "Swiss night 3",
        startsAt: NIGHT.starts_at,
        status: "closed",
        season: { id: "s1", name: "Season 1" },
        atRoundOne: 14,
        came: 15,
        newPlayers: 3,
        cameBack: 1,
        notBack: 1,
        notKnown: 1,
        knownBy: NIGHT.known_by,
        heard: { instagram: 1, reddit: 0, friend: 1, walked_by: 0, other: 0 },
      },
      expect.objectContaining({ id: "c0", status: "open", season: null, atRoundOne: null }),
    ]);
    expect(board.firstTimers.map(({ name, former, outcome, backAt, heard }) => ({ name, former, outcome, backAt, heard }))).toEqual([
      { name: "Iris Bellamy", former: false, outcome: "back", backAt: "2026-11-27T00:00:00+00:00", heard: "instagram" },
      { name: "Former player 3", former: true, outcome: "not-back", backAt: null, heard: null },
      // Null is neither a yes nor a no.
      { name: "Hugo Lindahl", former: false, outcome: "not-known", backAt: null, heard: "friend" },
    ]);
  });

  it("passes the database's refusal on, for a player who is not an organizer", async () => {
    const refused = { data: null, error: { code: "42501", message: "only an organizer or an admin can see who was new and who came back" } };
    const fake = fakeClient({ came_back_nights: refused, came_back_first_timers: refused });
    await expect(supabaseCameBack(fake.client).load()).rejects.toMatchObject({ code: "42501" });
  });
});
