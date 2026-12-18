// What the end-of-night card reads from Supabase, for supabase-events.ts's loadEndOfNight.
// Nothing new in the database but the player's setting (profiles.end_of_night_card): their own
// games come from my_game_history(), which answers for whoever is signed in, and the next night is
// read as Tonight reads a night. Drafts are the organizers' own, and the policies keep them from
// players, so "the next night" is the next open one.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tonight } from "../events/events";
import type { Database } from "../lib/database.types";
import type { EndOfNightFacts, EndOfNightNight } from "./end-of-night";

type Client = SupabaseClient<Database>;

/** my_game_history() gives at most a hundred games a page: twenty nights of five rounds. */
const GAMES_READ = 100;

/** A row of my_game_history(), as far as the card reads it. The generated types call every column not null; these can be. */
interface GameRow {
  event_id: string;
  season_id: string | null;
  opponent_id: string | null;
  total: number;
}

/**
 * `readNext` reads the next open night after this one, as Tonight reads a night: with its list,
 * its spaces and the player's own "can't make it". Null when none is open yet.
 */
export async function loadEndOfNight(
  client: Client,
  night: EndOfNightNight,
  userId: string,
  readNext: () => Promise<Tonight | null>,
): Promise<EndOfNightFacts> {
  const [profile, event, before, next] = await Promise.all([
    client.from("profiles").select("end_of_night_card").eq("id", userId).single(),
    client.from("events").select("season_id").eq("id", night.id).single(),
    // The player's own games from the nights before this one, newest first.
    client.rpc("my_game_history", { p_before: night.startsAt, p_limit: GAMES_READ }),
    readNext(),
  ]);
  if (profile.error) throw profile.error;
  if (event.error) throw event.error;
  if (before.error) throw before.error;
  const rows = before.data as GameRow[];
  const season = event.data.season_id;
  // Every game past the first page counts as a game, byes or not: a player with a hundred games
  // before tonight is a regular, and no line says anything exact about so many.
  const total = rows[0]?.total ?? 0;
  const byes = rows.filter((row) => row.opponent_id === null).length;
  return {
    on: profile.data.end_of_night_card,
    nightsBefore: new Set(rows.map((row) => row.event_id)).size,
    seasonNightsBefore: season === null ? null : new Set(rows.filter((row) => row.season_id === season).map((row) => row.event_id)).size,
    gamesBefore: total - byes,
    next,
  };
}
