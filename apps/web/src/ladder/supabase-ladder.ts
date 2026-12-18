// A Ladder season's ladder from the database: ladder_positions as close-night and
// seat-quads wrote them, and who moved at the season's latest closed night, from what that night
// wrote to event_results. Every member reads all of it. Nothing is worked out here
// but which of the night's places were a move, by the rule the night moved the ladder with.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { SEASON_COLUMNS, toSeason } from "../events/season-row";
import { absenceOf, ladderMoves, type LadderNightLine, type LadderPlace, type LadderTable } from "./ladder";

type Client = SupabaseClient<Database>;

/** Postgres's answer to a season id that is no id at all, as from a mistyped address. */
const NOT_AN_ID = "22P02";

export async function loadLadder(client: Client, seasonId: string): Promise<LadderTable | null> {
  const season = await client.from("seasons").select(SEASON_COLUMNS).eq("id", seasonId).maybeSingle();
  if (season.error?.code === NOT_AN_ID) return null;
  if (season.error) throw season.error;
  if (!season.data) return null;
  const [positions, nights] = await Promise.all([
    client.from("ladder_positions").select("user_id, rank, quad, missed_weeks").eq("season_id", seasonId),
    client
      .from("events")
      .select("id, name, starts_at, settings")
      .eq("season_id", seasonId)
      .eq("format", "ladder")
      .eq("status", "closed")
      .order("starts_at", { ascending: false }),
  ]);
  if (positions.error) throw positions.error;
  if (nights.error) throw nights.error;
  const last = nights.data[0] ?? null;
  const results =
    nights.data.length > 0
      ? await client
          .from("event_results")
          .select("event_id, user_id, section, place")
          .in("event_id", nights.data.map((night) => night.id))
      : { data: [], error: null };
  if (results.error) throw results.error;

  const places: LadderPlace[] = positions.data
    .map((row, index) => ({ userId: row.user_id, rank: row.rank ?? positions.data.length + index + 1, quad: row.quad, missedWeeks: row.missed_weeks }))
    .sort((a, b) => a.rank - b.rank || (a.userId < b.userId ? -1 : 1));
  const ids = places.map((place) => place.userId);
  const profiles = ids.length > 0 ? await client.from("profiles").select("id, display_name").in("id", ids) : { data: [], error: null };
  if (profiles.error) throw profiles.error;
  const names = new Map(profiles.data.map((profile) => [profile.id, profile.display_name]));

  const lines: LadderNightLine[] = last
    ? results.data.flatMap((row) =>
        row.event_id === last.id && row.section !== null && row.place !== null
          ? [{ userId: row.user_id, section: row.section, place: row.place }]
          : [],
      )
    : [];
  const before = new Set(results.data.filter((row) => row.event_id !== last?.id).map((row) => row.user_id));
  const moves = ladderMoves(places, last ? { lines, absence: absenceOf(last.settings) } : null, before);

  return {
    season: toSeason(season.data),
    rows: places.map((place) => ({
      ...place,
      displayName: names.get(place.userId) ?? "A player",
      move: moves.get(place.userId) ?? null,
    })),
    lastNight: last ? { id: last.id, name: last.name, startsAt: last.starts_at } : null,
  };
}
