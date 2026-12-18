// A season as the seasons table stores it, and as the app reads it: one list of columns and one
// mapper, shared by the players' store (supabase-events.ts) and the leagues' (supabase-leagues.ts).
import type { Database } from "../lib/database.types";
import type { Season } from "./season";

/** The columns a season is read from. */
export const SEASON_COLUMNS = "id, name, starts_on, ends_on, scoring_rule, format, league_id";
export type SeasonRow = Pick<
  Database["public"]["Tables"]["seasons"]["Row"],
  "id" | "name" | "starts_on" | "ends_on" | "scoring_rule" | "league_id"
> &
  Partial<Pick<Database["public"]["Tables"]["seasons"]["Row"], "format">>;
export const toSeason = (row: SeasonRow): Season => ({
  id: row.id,
  name: row.name,
  startsOn: row.starts_on,
  endsOn: row.ends_on,
  scoringRule: row.scoring_rule,
  // A season is Swiss or the Ladder; a casual night has no season.
  format: row.format === "ladder" ? "ladder" : "swiss",
  leagueId: row.league_id,
});
