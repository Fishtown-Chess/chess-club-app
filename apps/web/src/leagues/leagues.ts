// Leagues: a league has seasons, a season has nights. The club rating is one
// number for the whole app, so nothing here is about ratings. Types, the rules for which league a
// player sees first and for the league form, with no React and no Supabase. Supabase implements
// LeagueStore in supabase-leagues.ts; the demo has its own in src/demo/leagues.ts.
import { pickSeason, type Season } from "../events/season";
import { sameName } from "../profile/profile";

export interface League {
  id: string;
  name: string;
  /** Its address: /leagues/<slug>. The database makes it from the name, and renaming keeps it. */
  slug: string;
  /** Where it plays, in words. */
  place: string | null;
  /** A few sentences for its page. */
  description: string | null;
}

/**
 * Someone listed as running a league: an organizer listed runs its seasons and nights,
 * and players see the list to know who to ask.
 */
export interface LeagueOrganizer {
  userId: string;
  displayName: string;
}

/** A league's page: the league, who runs it, and its seasons, the latest first. */
export interface LeagueDetails {
  league: League;
  organizers: LeagueOrganizer[];
  seasons: Season[];
}

/**
 * Where a player stands with the leagues, for which one they see first and whether a night names
 * its league. Each is a league's id.
 */
export interface PlayerLeagues {
  /** The league of the next night the player is signed up for, a space or the waitlist. */
  nextNight: string | null;
  /** The league of the last closed night the player checked in to. */
  lastPlayed: string | null;
  /** Every league the player has a night in, signed up or played, in any order. */
  playedIn: string[];
}

/** What a league is saved with. */
export interface LeagueFields {
  name: string;
  place: string | null;
  description: string | null;
  /** Who runs it: the ids of organizers and admins. */
  organizers: string[];
}

export interface LeagueStore {
  /** Every league, the club's first league first, then in the order they were made. */
  loadLeagues(): Promise<League[]>;
  /** A league's page by its slug, or null when there is no such league. */
  loadLeague(slug: string): Promise<LeagueDetails | null>;
  /** Where the player stands with the leagues (see PlayerLeagues). */
  loadPlayerLeagues(userId: string, now: Date): Promise<PlayerLeagues>;
  /** Staff only: the organizers and admins who can be listed as running a league, by name. */
  loadStaff(): Promise<LeagueOrganizer[]>;
  /** The ids of the leagues this person is listed as running, in any order. */
  loadLeaguesIRun(userId: string): Promise<string[]>;
  /** Admins only: a new league. Returns it, with the slug the database made. */
  createLeague(fields: LeagueFields): Promise<League>;
  /** Its organizers and admins only: a league's name, place, description and who runs it. */
  updateLeague(id: string, fields: LeagueFields): Promise<void>;
}

/**
 * What the signed-in person may run: an admin every league; an organizer the
 * leagues they are listed for, and a night in no league. The screens offer only that; the database
 * decides.
 */
export interface WhatIRun {
  admin: boolean;
  /** The leagues they are listed for. */
  leagueIds: readonly string[];
}

/** An admin's answer, and the answer when there is nothing to ask (no leagues in this build). */
export const RUNS_EVERY_LEAGUE: WhatIRun = { admin: true, leagueIds: [] };

/** Whether they run this league, or a night or season in it. A night in no league is any organizer's. */
export function runsLeague(runs: WhatIRun, leagueId: string | null | undefined): boolean {
  return runs.admin || leagueId == null || runs.leagueIds.includes(leagueId);
}

/** The leagues among these they run, in the same order. */
export function leaguesIRun<T extends Pick<League, "id">>(leagues: readonly T[], runs: WhatIRun): T[] {
  return leagues.filter((league) => runsLeague(runs, league.id));
}

/** Whether they run anything at all: an admin, or an organizer listed for a league. */
export const runsAnything = (runs: WhatIRun) => runs.admin || runs.leagueIds.length > 0;

/** What this person runs: an admin without asking, an organizer by asking the store. */
export async function whatIRun(store: LeagueStore | null, person: { userId: string; admin: boolean } | null): Promise<WhatIRun> {
  if (!store || !person || person.admin) return RUNS_EVERY_LEAGUE;
  return { admin: false, leagueIds: await store.loadLeaguesIRun(person.userId) };
}

/** "Not your night to run" and its like: said where a screen offers nothing to run. */
export const NOT_LISTED =
  "You aren't listed as running this league, so you can see it but not run it. One of its organizers or an admin can add you on the league's form.";

/** Said on Organize to an organizer who runs no league yet. */
export const RUNS_NO_LEAGUE = "You aren't listed as running a league yet. An admin can add you to one, and its meetups and seasons show up here.";

/** A league's page. */
export const leaguePath = (slug: string) => `/leagues/${slug}`;

/** The Season page, opened on a league. */
export const leagueSeasonPath = (slug: string) => `/season?league=${encodeURIComponent(slug)}`;

/** The longest name, place and description the database allows. */
export const LEAGUE_NAME_MAX = 80;
export const LEAGUE_PLACE_MAX = 120;
export const LEAGUE_DESCRIPTION_MAX = 1000;

/**
 * The league a player sees first: the league of the next night they are signed up
 * for; else the one they last played in; else the club's first league. A league that is not in the
 * list is passed over.
 */
export function firstLeague(leagues: readonly League[], player: PlayerLeagues | null): League | null {
  const find = (id: string | null) => (id === null ? undefined : leagues.find((league) => league.id === id));
  return find(player?.nextNight ?? null) ?? find(player?.lastPlayed ?? null) ?? leagues[0] ?? null;
}

/** A league's seasons. */
export function seasonsOf(seasons: readonly Season[], league: Pick<League, "id">): Season[] {
  return seasons.filter((season) => season.leagueId === league.id);
}

/** A league's current season, as pickSeason() chooses among its seasons alone. */
export function currentSeasonOf(seasons: readonly Season[], league: Pick<League, "id">, now: Date): Season | null {
  return pickSeason(seasonsOf(seasons, league), now);
}

/**
 * Whether a night names its league for this player: only when there is more than one league and the
 * player has nights in more than one. One league says nothing new.
 */
export function namesLeagues(leagues: readonly League[], player: PlayerLeagues | null): boolean {
  if (leagues.length < 2 || !player) return false;
  return new Set(player.playedIn.filter((id) => leagues.some((league) => league.id === id))).size >= 2;
}

/** "Leagues · 2", for the organizer's fold. */
export function leaguesLine(leagues: readonly unknown[]): string {
  return `Leagues · ${leagues.length === 0 ? "none yet" : leagues.length}`;
}

/** A league's name by its id, or null. */
export function leagueName(leagues: readonly League[], id: string | null | undefined): string | null {
  return leagues.find((league) => league.id === id)?.name ?? null;
}

/** What the league form holds while it is typed into. */
export interface LeagueDraft {
  name: string;
  place: string;
  description: string;
  organizers: string[];
}

export type LeagueProblem = "name-length" | "name-taken" | "place-length" | "description-length";

export type LeagueChecked =
  | { ok: true; fields: LeagueFields }
  | { ok: false; problems: Partial<Record<keyof LeagueDraft, LeagueProblem>> };

/** A saved league as the form starts it. */
export function draftOfLeague(details: Pick<LeagueDetails, "league" | "organizers"> | null): LeagueDraft {
  if (!details) return { name: "", place: "", description: "", organizers: [] };
  const { league, organizers } = details;
  return {
    name: league.name,
    place: league.place ?? "",
    description: league.description ?? "",
    organizers: organizers.map((organizer) => organizer.userId),
  };
}

/**
 * The league form's rules, inside what the database accepts: a name of 1 to LEAGUE_NAME_MAX
 * characters that no other league has, whatever the capitals and spaces; a place and a description
 * that are blank or within their lengths. The database holds the name as well.
 */
export function checkLeague(draft: LeagueDraft, calendar: { id?: string | null; leagues?: readonly Pick<League, "id" | "name">[] } = {}): LeagueChecked {
  const problems: Partial<Record<keyof LeagueDraft, LeagueProblem>> = {};
  const name = draft.name.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > LEAGUE_NAME_MAX) problems.name = "name-length";
  else if (calendar.leagues?.some((league) => league.id !== calendar.id && sameName(league.name, name))) problems.name = "name-taken";
  const place = draft.place.trim().replace(/\s+/g, " ");
  if (place.length > LEAGUE_PLACE_MAX) problems.place = "place-length";
  const description = draft.description.trim();
  if (description.length > LEAGUE_DESCRIPTION_MAX) problems.description = "description-length";
  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return {
    ok: true,
    fields: { name, place: place || null, description: description || null, organizers: [...new Set(draft.organizers)] },
  };
}
