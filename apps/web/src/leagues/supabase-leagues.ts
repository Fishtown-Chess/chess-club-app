// Leagues in Supabase, behind the LeagueStore seam. Every member reads the leagues
// and who runs each; admins add them, a league's own organizers and the admins
// change it and its list, and only an organizer or admin can be listed as running one
// (69_leagues.sql, 77_a_leagues_organizers_run_it.sql). A league saved without a slug gets one from
// its name, in the database.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { SEASON_COLUMNS, toSeason } from "../events/season-row";
import type { League, LeagueFields, LeagueOrganizer, LeagueStore, PlayerLeagues } from "./leagues";

type Client = SupabaseClient<Database>;

const LEAGUE_COLUMNS = "id, name, slug, place, description";
type LeagueRow = Pick<Database["public"]["Tables"]["leagues"]["Row"], "id" | "name" | "slug" | "place" | "description">;
const toLeague = (row: LeagueRow): League => ({ id: row.id, name: row.name, slug: row.slug, place: row.place, description: row.description });

/** A night as a sign-up or a check-in names it: what the player's leagues are worked out from. */
type NightOf = { events: { league_id: string | null; status: Database["public"]["Enums"]["event_status"]; starts_at: string } | null };

/** These people's names, by id, in the order given; anyone not found is left out. */
async function namesOf(client: Client, ids: readonly string[]): Promise<LeagueOrganizer[]> {
  if (ids.length === 0) return [];
  const people = await client.from("profiles").select("id, display_name").in("id", [...ids]);
  if (people.error) throw people.error;
  const names = new Map(people.data.map((person) => [person.id, person.display_name ?? ""]));
  return ids.flatMap((id) => (names.has(id) ? [{ userId: id, displayName: names.get(id)! }] : []));
}

/** Who runs the league, by name, A to Z. */
async function organizersOf(client: Client, leagueId: string): Promise<LeagueOrganizer[]> {
  const rows = await client.from("league_organizers").select("user_id").eq("league_id", leagueId);
  if (rows.error) throw rows.error;
  const people = await namesOf(
    client,
    rows.data.map((row) => row.user_id),
  );
  return people.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/** Makes the league's list of who runs it these people, adding and taking off only what differs. */
async function setOrganizers(client: Client, leagueId: string, wanted: readonly string[]) {
  const rows = await client.from("league_organizers").select("user_id").eq("league_id", leagueId);
  if (rows.error) throw rows.error;
  const listed = new Set(rows.data.map((row) => row.user_id));
  const off = [...listed].filter((id) => !wanted.includes(id));
  const on = wanted.filter((id) => !listed.has(id));
  if (off.length > 0) {
    const removed = await client.from("league_organizers").delete().eq("league_id", leagueId).in("user_id", off);
    if (removed.error) throw removed.error;
  }
  if (on.length > 0) {
    const added = await client.from("league_organizers").insert(on.map((user_id) => ({ league_id: leagueId, user_id })));
    if (added.error) throw added.error;
  }
}

export function supabaseLeagues(client: Client): LeagueStore {
  return {
    async loadLeagues() {
      const leagues = await client.from("leagues").select(LEAGUE_COLUMNS).order("created_at", { ascending: true }).order("id", { ascending: true });
      if (leagues.error) throw leagues.error;
      return leagues.data.map(toLeague);
    },

    async loadLeague(slug) {
      const league = await client.from("leagues").select(LEAGUE_COLUMNS).eq("slug", slug).maybeSingle();
      if (league.error) throw league.error;
      if (!league.data) return null;
      const [organizers, seasons] = await Promise.all([
        organizersOf(client, league.data.id),
        client.from("seasons").select(SEASON_COLUMNS).eq("league_id", league.data.id).order("starts_on", { ascending: false }),
      ]);
      if (seasons.error) throw seasons.error;
      return { league: toLeague(league.data), organizers, seasons: seasons.data.map(toSeason) };
    },

    // The nights the player is signed up for and has checked in to, each with its league. A player
    // reads no draft, so only nights an organizer has opened count.
    async loadPlayerLeagues(userId) {
      const [signUps, checkIns] = await Promise.all([
        client.from("event_signups").select("events(league_id, status, starts_at)").eq("user_id", userId),
        client.from("event_checkins").select("events(league_id, status, starts_at)").eq("user_id", userId),
      ]);
      if (signUps.error) throw signUps.error;
      if (checkIns.error) throw checkIns.error;
      const nightsOf = (rows: NightOf[]) => rows.flatMap((row) => (row.events ? [row.events] : []));
      const signedUp = nightsOf(signUps.data);
      const played = nightsOf(checkIns.data);
      const next = signedUp.filter((night) => night.status === "open" && night.league_id !== null).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
      const last = played.filter((night) => night.status === "closed" && night.league_id !== null).sort((a, b) => b.starts_at.localeCompare(a.starts_at))[0];
      const answer: PlayerLeagues = {
        nextNight: next?.league_id ?? null,
        lastPlayed: last?.league_id ?? null,
        playedIn: [...new Set([...signedUp, ...played].flatMap((night) => (night.league_id ? [night.league_id] : [])))],
      };
      return answer;
    },

    // Organizers and admins read every role.
    async loadStaff() {
      const roles = await client.from("roles").select("user_id").in("role", ["organizer", "admin"]);
      if (roles.error) throw roles.error;
      const people = await namesOf(
        client,
        roles.data.map((row) => row.user_id),
      );
      return people.sort((a, b) => a.displayName.localeCompare(b.displayName));
    },

    // Every member reads the lists; the database asks the same rows (runs_league()).
    async loadLeaguesIRun(userId) {
      const rows = await client.from("league_organizers").select("league_id").eq("user_id", userId);
      if (rows.error) throw rows.error;
      return rows.data.map((row) => row.league_id);
    },

    async createLeague(fields: LeagueFields) {
      const inserted = await client
        .from("leagues")
        .insert({ name: fields.name, place: fields.place, description: fields.description })
        .select(LEAGUE_COLUMNS)
        .single();
      if (inserted.error) throw inserted.error;
      await setOrganizers(client, inserted.data.id, fields.organizers);
      return toLeague(inserted.data);
    },

    async updateLeague(id, fields) {
      const updated = await client
        .from("leagues")
        .update({ name: fields.name, place: fields.place, description: fields.description })
        .eq("id", id)
        .select("id");
      if (updated.error) throw updated.error;
      // An update the policies leave out changes no row and is no error: said as the policies saying
      // no, so the form asks about the role, as the season form does.
      if (updated.data.length !== 1) throw Object.assign(new Error("The league was not changed."), { code: "42501" });
      await setOrganizers(client, id, fields.organizers);
    },
  };
}
