// A season as the app shows it: a run of weekly nights scored together, and its table. The
// table is what close-night wrote to season_standings and event_results; the app only orders it.
// Separate from ratings.
import { perGamePointsFor } from "@fscc/rules";
import { clubDate } from "./events";

/** Today in the club's time, as YYYY-MM-DD. It lives with the rest of the club's time, in events.ts. */
export { clubDate };

export interface Season {
  id: string;
  name: string;
  /** Calendar days, YYYY-MM-DD. */
  startsOn: string;
  endsOn: string;
  /** Which rule in packages/rules turns games into season points, for example per_game. */
  scoringRule: string;
  /** Swiss or the Ladder: a night of the season follows it. Left out where it was not read, which is Swiss. */
  format?: "swiss" | "ladder";
  /** The league it belongs to. */
  leagueId: string;
}

/** One closed night of the season, from one player's side. */
export interface SeasonNight {
  eventId: string;
  name: string;
  /** ISO timestamp. */
  startsAt: string;
  place: number;
  /** 1 for a win, a forfeit win or a first bye, a half for a draw; a second bye scores nothing. */
  gamePoints: number;
  seasonPoints: number;
  /**
   * On a Swiss night in two rating sections, the section they played in, by its
   * label ("Open", "Under 1000"); `place` is in it. Left out on any other night.
   */
  section?: string;
}

/** One player's line in the season's table, as close-night wrote it. */
export interface SeasonStanding {
  userId: string;
  displayName: string;
  points: number;
  nightsPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  /**
   * Their club rating as it stands, for the wide table's column: null when
   * there is none yet, or when they hid it. See `besideName`.
   */
  rating: number | null;
  /** The closed nights they took part in, most recent first. */
  nights: SeasonNight[];
}

export interface SeasonTable {
  season: Season;
  /** Everyone with points this season, in any order: seasonPlaces() orders them. */
  standings: SeasonStanding[];
  /**
   * Nights of the season still open, so not counted yet: the page says so once one has started.
   * `paired` is whether round 1 has been paired, which an organizer may do before the start time.
   */
  openNights: { id: string; name: string; startsAt: string; paired: boolean }[];
  /**
   * Who signed up for the whole season, first to sign up first: every member
   * may read it, as who is coming to a night. Left out by a store that offers no season sign-up.
   */
  signUps?: string[];
}

/**
 * "Sign me up for the season" is offered until the season's last day is over, on the club's clock,
 * as the database takes it (season_takes_signups()). Leaving it is too.
 */
export function takesSignUps(season: Season, now: Date): boolean {
  return seasonState(season, now) !== "finished";
}

/** The database refused a season sign-up because a ban is in force on the player (FSB01). */
export class SuspendedError extends Error {
  constructor(message = "A banned player cannot be signed up.") {
    super(message);
    this.name = "SuspendedError";
  }
}

/** The database refused a season sign-up, or leaving one, because the season is over (its policy, 42501). */
export class SeasonOverError extends Error {
  constructor(message = "The season is over.") {
    super(message);
    this.name = "SeasonOverError";
  }
}

/**
 * Which season the Season page opens on: the one under way today; else the latest that has
 * started; else, before the first one, the one that starts soonest.
 */
export function pickSeason(seasons: readonly Season[], now: Date): Season | null {
  const today = clubDate(now);
  const byStart = [...seasons].sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  return (
    byStart.find((season) => season.startsOn <= today && today <= season.endsOn) ??
    byStart.find((season) => season.startsOn <= today) ??
    byStart.at(-1) ??
    null
  );
}

/** Whether the season is under way, finished, or still to come, in the club's time. */
export function seasonState(season: Season, now: Date): "under-way" | "finished" | "to-come" {
  const today = clubDate(now);
  if (today < season.startsOn) return "to-come";
  return today > season.endsOn ? "finished" : "under-way";
}

/**
 * The table in order: most points first, then the fewer meetups those points took, which is the
 * order the season's trophies go by (season_podium_of()). Players level on both share a place, and
 * are listed by name. Places are the only thing worked out here: the points are the database's.
 */
export function seasonPlaces(standings: readonly SeasonStanding[]): (SeasonStanding & { place: number })[] {
  const ahead = (a: SeasonStanding, b: SeasonStanding) => b.points - a.points || a.nightsPlayed - b.nightsPlayed;
  const ordered = [...standings].sort((a, b) => ahead(a, b) || a.displayName.localeCompare(b.displayName));
  // Level on points and meetups, level in place: each shares the place of the first of them.
  return ordered.map((standing) => ({ ...standing, place: ordered.findIndex((other) => ahead(other, standing) === 0) + 1 }));
}

/**
 * The section a player played in on their last night of the season, for the season
 * table to say: the label of their most recent closed night's section, or null when that night was
 * not in sections. A section is a night's, so a season in which some nights had sections and some
 * did not names one only for a player whose last night did.
 */
export function lastSection(standing: Pick<SeasonStanding, "nights">): string | null {
  const last = [...standing.nights].sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0];
  return last?.section ?? null;
}

const day = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(`${iso}T12:00:00Z`));

/** "October 31 to December 26, 2026", or across a new year, "November 1, 2026 to January 9, 2027". */
export function seasonDates(season: Pick<Season, "startsOn" | "endsOn">): string {
  const sameYear = season.startsOn.slice(0, 4) === season.endsOn.slice(0, 4);
  const from = day(season.startsOn, sameYear ? { month: "long", day: "numeric" } : { month: "long", day: "numeric", year: "numeric" });
  return `${from} to ${day(season.endsOn, { month: "long", day: "numeric", year: "numeric" })}`;
}

/**
 * How a season's rule turns games into points, in a few sentences; null for a rule the app does not
 * know. Each kind of round without a game says what it earns, as swissSeasonPoints() counts it: the
 * odd-room bye what a draw does, a forfeit win what a win does, and a bye the player asked for, a
 * forfeit loss or a round they were not there for nothing.
 */
export function howPointsAreEarned(rule: string): string | null {
  const points = perGamePointsFor(rule);
  if (!points) return null;
  const { win, draw, loss } = points;
  return `Every game earns season points: ${win} for a win, ${draw} for a draw, ${loss} for a loss. Your first free round of a meetup counts as a win: a bye for an odd number in the room, or an opponent who didn't come. A second free round at that meetup earns nothing, and neither does a bye you asked for or a round you weren't there for. Ratings are separate.`;
}

/**
 * The season's nights that have started and are not closed yet, which count once an organizer
 * closes them. Started means a round is paired or the start time has passed. Check-in opening is
 * not it: that can be hours before, and a night nobody has sat down to is not one the table is
 * waiting on.
 */
export function nightsUnderWay(table: SeasonTable, now: Date): { id: string; name: string }[] {
  return table.openNights.filter((night) => night.paired || Date.parse(night.startsAt) <= now.getTime());
}
