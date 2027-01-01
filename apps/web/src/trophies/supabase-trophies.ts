// A season's trophies and awards in Supabase, behind the TrophyStore seam. Reads of season_trophies
// and season_awards, which members read as they read the season's table; season_podium() and
// season_awards_due() for who would get which; and award_season(), which decides and writes them. Nothing is worked out here.
import type { PodiumPlace } from "@fscc/rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import {
  AWARD_REFUSALS,
  AwardRefused,
  NOT_AWARDED,
  type AwardKind,
  type CardSeasonRef,
  type PlayerHonours,
  type SeasonAward,
  type Trophy,
  type TrophyStore,
} from "./trophies";

type Client = SupabaseClient<Database>;
type AwardRow = Pick<
  Database["public"]["Tables"]["season_awards"]["Row"],
  "award" | "user_id" | "rival_id" | "tally" | "wins" | "rating_from" | "rating_to"
>;

/** A text that is not an id: there is no such season or player. */
const NOT_AN_ID = "22P02";
const SEASON_REF = "id, name, starts_on, ends_on";
const toRef = (row: { id: string; name: string; starts_on: string; ends_on: string }): CardSeasonRef => ({
  id: row.id,
  name: row.name,
  startsOn: row.starts_on,
  endsOn: row.ends_on,
});

/** The names of these players, by id. A player the viewer may not read is "A player". */
async function namesOf(client: Client, ids: readonly string[]): Promise<(id: string) => string> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return () => "A player";
  const profiles = await client.from("profiles").select("id, display_name").in("id", unique);
  if (profiles.error) throw profiles.error;
  const names = new Map(profiles.data.map((profile) => [profile.id, profile.display_name]));
  return (id) => names.get(id) ?? "A player";
}

/** The award rows as the app's awards: a nemesis's two rows become one pair, in the order of their names. */
export function toAwards(rows: readonly AwardRow[], nameOf: (id: string) => string): SeasonAward[] {
  const awards: SeasonAward[] = [];
  for (const row of rows) {
    const who = { userId: row.user_id, displayName: nameOf(row.user_id) };
    if (row.award === "rating_gain" && row.rating_from !== null && row.rating_to !== null) {
      awards.push({ award: "rating_gain", ...who, from: row.rating_from, to: row.rating_to, games: row.tally });
    } else if (row.award === "meetups") {
      awards.push({ award: "meetups", ...who, meetups: row.tally });
    } else if (row.award === "games") {
      awards.push({ award: "games", ...who, games: row.tally });
    } else if (row.award === "nemesis" && row.rival_id !== null && row.user_id < row.rival_id) {
      // One pair from its two rows: this is the row of the lower id, and the other side's has their wins.
      const theirs = rows.find((other) => other.award === "nemesis" && other.user_id === row.rival_id && other.rival_id === row.user_id);
      if (!theirs) continue;
      const pair = [
        { ...who, wins: row.wins ?? 0 },
        { userId: theirs.user_id, displayName: nameOf(theirs.user_id), wins: theirs.wins ?? 0 },
      ].sort((a, b) => a.displayName.localeCompare(b.displayName)) as [(typeof who & { wins: number }), (typeof who & { wins: number })];
      awards.push({ award: "nemesis", pair, games: row.tally });
    }
  }
  return awards;
}

const isPlace = (place: number): place is PodiumPlace => place === 1 || place === 2 || place === 3;
const AWARD_KINDS: readonly string[] = ["rating_gain", "meetups", "games", "nemesis"];

export function supabaseTrophies(client: Client): TrophyStore {
  return {
    async loadHonours(seasonId) {
      const [trophies, awards] = await Promise.all([
        client.from("season_trophies").select("user_id, place, points, nights_played, awarded_at").eq("season_id", seasonId),
        client.from("season_awards").select("award, user_id, rival_id, tally, wins, rating_from, rating_to").eq("season_id", seasonId),
      ]);
      if (trophies.error?.code === NOT_AN_ID) return NOT_AWARDED;
      if (trophies.error) throw trophies.error;
      if (awards.error) throw awards.error;
      const first = trophies.data[0];
      if (!first) return NOT_AWARDED;
      const nameOf = await namesOf(client, [
        ...trophies.data.map((row) => row.user_id),
        ...awards.data.flatMap((row) => (row.rival_id ? [row.user_id, row.rival_id] : [row.user_id])),
      ]);
      return {
        awardedAt: first.awarded_at,
        trophies: trophies.data.flatMap((row): Trophy[] =>
          isPlace(row.place)
            ? [{ userId: row.user_id, displayName: nameOf(row.user_id), place: row.place, points: Number(row.points), nightsPlayed: row.nights_played }]
            : [],
        ),
        awards: toAwards(awards.data, nameOf),
      };
    },

    async loadPodium(seasonId) {
      const podium = await client.rpc("season_podium", { p_season: seasonId });
      if (podium.error) throw podium.error;
      const nameOf = await namesOf(client, podium.data.map((row) => row.user_id));
      return podium.data.flatMap((row): Trophy[] =>
        isPlace(row.place)
          ? [{ userId: row.user_id, displayName: nameOf(row.user_id), place: row.place, points: Number(row.points), nightsPlayed: row.nights_played }]
          : [],
      );
    },

    // The same rows award_season() would write, and only for someone who could award the season.
    async loadAwardsDue(seasonId) {
      const due = await client.rpc("season_awards_due", { p_season: seasonId });
      if (due.error) throw due.error;
      const nameOf = await namesOf(client, due.data.flatMap((row) => (row.rival_id ? [row.user_id, row.rival_id] : [row.user_id])));
      return toAwards(due.data, nameOf);
    },

    // The database decides who gets which and whether it is time; a refusal comes back by its code.
    async award(seasonId) {
      const { error } = await client.rpc("award_season", { p_season: seasonId });
      if (!error) return;
      const reason = AWARD_REFUSALS[error.code];
      if (reason) throw new AwardRefused(reason, error.message);
      throw error;
    },

    async loadPlayerHonours(userId): Promise<PlayerHonours> {
      const [trophies, awards] = await Promise.all([
        client.from("season_trophies").select(`place, seasons(${SEASON_REF})`).eq("user_id", userId),
        client.from("season_awards").select(`award, seasons(${SEASON_REF})`).eq("user_id", userId),
      ]);
      if (trophies.error?.code === NOT_AN_ID) return { trophies: [], awards: [] };
      if (trophies.error) throw trophies.error;
      if (awards.error) throw awards.error;
      const newestFirst = <T extends { season: CardSeasonRef }>(list: T[]) => list.sort((a, b) => b.season.startsOn.localeCompare(a.season.startsOn));
      return {
        trophies: newestFirst(
          trophies.data.flatMap((row) => (row.seasons && isPlace(row.place) ? [{ season: toRef(row.seasons), place: row.place }] : [])),
        ),
        // Once for each award of a season: a nemesis shared with two rivals is two rows and one line.
        awards: newestFirst(
          awards.data.flatMap((row, index) =>
            row.seasons &&
            AWARD_KINDS.includes(row.award) &&
            awards.data.findIndex((other) => other.award === row.award && other.seasons?.id === row.seasons?.id) === index
              ? [{ season: toRef(row.seasons), award: row.award as AwardKind }]
              : [],
          ),
        ),
      };
    },

    async loadLatestAwarded() {
      const latest = await client
        .from("season_trophies")
        .select("season_id, awarded_at, seasons(name)")
        .order("awarded_at", { ascending: false })
        .limit(1);
      if (latest.error) throw latest.error;
      const row = latest.data[0];
      return row?.seasons ? { seasonId: row.season_id, name: row.seasons.name, awardedAt: row.awarded_at } : null;
    },
  };
}
