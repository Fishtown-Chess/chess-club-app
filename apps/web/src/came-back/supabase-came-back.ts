// The came-back board in Supabase, behind the CameBackStore seam. The database works it all
// out each time, from check-ins and games, and refuses anyone who is not an organizer or an admin
// (supabase/tests/31_who_was_new_and_who_came_back.sql).
// Nothing is added up here.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import type { CameBackNight, CameBackStore, FirstTimer, Outcome } from "./came-back";

type Client = SupabaseClient<Database>;

// The generated types say every column of a function's rows is there; these can be null.
type NightRow = Database["public"]["Functions"]["came_back_nights"]["Returns"][number];
type FirstTimerRow = Database["public"]["Functions"]["came_back_first_timers"]["Returns"][number];

function toNight(row: NightRow): CameBackNight {
  const seasonId = row.season_id as string | null;
  return {
    id: row.event_id,
    name: row.name,
    startsAt: row.starts_at,
    // The database lists open and closed nights only.
    status: row.status === "closed" ? "closed" : "open",
    season: seasonId === null ? null : { id: seasonId, name: row.season_name },
    atRoundOne: row.at_round_one,
    came: row.came,
    newPlayers: row.new_players,
    cameBack: row.came_back,
    notBack: row.not_back,
    notKnown: row.not_known,
    knownBy: row.known_by,
    heard: {
      instagram: row.heard_instagram,
      reddit: row.heard_reddit,
      friend: row.heard_friend,
      walked_by: row.heard_walked_by,
      other: row.heard_other,
    },
  };
}

function toFirstTimer(row: FirstTimerRow): FirstTimer {
  const cameBack = row.came_back as boolean | null;
  const outcome: Outcome = cameBack === null ? "not-known" : cameBack ? "back" : "not-back";
  return {
    eventId: row.event_id,
    userId: row.player_id,
    name: row.display_name,
    former: row.former,
    outcome,
    backAt: row.back_starts_at,
    knownBy: row.known_by,
    heard: row.heard,
  };
}

export function supabaseCameBack(client: Client): CameBackStore {
  return {
    async load() {
      // Every night and every first-timer: a club has a few hundred of each, and the screen picks the season.
      const [nights, firstTimers] = await Promise.all([client.rpc("came_back_nights"), client.rpc("came_back_first_timers")]);
      if (nights.error) throw nights.error;
      if (firstTimers.error) throw firstTimers.error;
      return { nights: nights.data.map(toNight), firstTimers: firstTimers.data.map(toFirstTimer) };
    },
  };
}
