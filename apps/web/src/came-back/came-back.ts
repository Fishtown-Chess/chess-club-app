// The came-back board: for each night, who was on their first night, and whether they came
// back within four weeks. The brand guide's one number that proves the club works ("Measurement and
// weekly routine"), which organizers used to work out by hand in a weekly sheet.
//
// The database works every night's numbers out,
// for organizers and admins only. The definitions, the same sentences as there:
//
//   * A player came to a night when they have a check-in on it that still stands, or a game on it
//     (a bye included), and the night is open or closed: drafts and cancelled nights count for nobody.
//   * A player's first night is the earliest night they came to, at any time, in any season.
//     Someone who checked in and took it back before round one left no trace, so it is not theirs.
//   * A first-timer came back when they came to a later night that starts no more than four weeks
//     after their first night started, on the club's clock, across a change of the clocks too.
//   * Until those four weeks are up, a first-timer who has not come back yet is not known either way.
//   * A removed player still counts, under their placeholder ("Former player 3"),
//     so a night's numbers do not change when somebody leaves the club.
//
// This file only adds the nights up for a season and words them. Supabase implements CameBackStore
// in supabase-came-back.ts; the demo has its own in src/demo.
import { clubTimeZone } from "../club/club";
import { dayLabel } from "../events/events";
import type { HeardCounts, HeardSource } from "./heard";

/** A night on the board, with the database's counts. */
export interface CameBackNight {
  id: string;
  name: string;
  /** ISO timestamp. */
  startsAt: string;
  status: "open" | "closed";
  season: { id: string; name: string } | null;
  /** The headcount at round one, a bye included: the brand guide's attendance. Null until round one is paired. */
  atRoundOne: number | null;
  /** Everyone who came at all, early leavers and late arrivals too. */
  came: number;
  /** How many were on their first night. */
  newPlayers: number;
  /** Of those, how many came back within four weeks, how many did not, and how many are not known yet. */
  cameBack: number;
  notBack: number;
  notKnown: number;
  /** ISO timestamp: four weeks after the night started, on the club's clock. After it, nobody is "not known". */
  knownBy: string;
  /** How that night's first-timers heard about the club. The rest did not say. */
  heard: HeardCounts;
}

/** Whether a first-timer came back within four weeks: yes, no, or too soon to say. */
export type Outcome = "back" | "not-back" | "not-known";

/** Someone on their first night. */
export interface FirstTimer {
  /** Their first night. */
  eventId: string;
  userId: string;
  name: string;
  /** A removed player's placeholder: counted, and named nobody. */
  former: boolean;
  outcome: Outcome;
  /** ISO timestamp of the night they came back to, when they did. */
  backAt: string | null;
  /** ISO timestamp: when their four weeks are up. */
  knownBy: string;
  /** How they heard about the club, if they said. */
  heard: HeardSource | null;
}

export interface CameBackBoard {
  /** Newest first. */
  nights: CameBackNight[];
  firstTimers: FirstTimer[];
}

/** Where the board is read from. The database refuses anyone but an organizer or an admin. */
export interface CameBackStore {
  load(): Promise<CameBackBoard>;
}

/**
 * The brand guide's aim: a third of first-timers coming back within four weeks, by day 60.
 * `rateLine()` uses it to say whether the rate meets it. Its words say "a third", so they change
 * with it.
 */
export const AIM = 1 / 3;

/** "All nights" in the season picker. */
export const ALL_NIGHTS = "all";

/** The nights added up. `settled` and `settledBack` are the nights whose four weeks are up. */
export interface Totals {
  nights: number;
  newPlayers: number;
  cameBack: number;
  notBack: number;
  notKnown: number;
  /** First-timers on nights whose four weeks are up, and how many of them came back. */
  settled: number;
  settledBack: number;
}

/**
 * The nights added up. The rate is worked out from nights whose four weeks are up, and from all of
 * their first-timers: on a night still inside its four weeks, a yes is known early and a no is not,
 * so counting it would make the rate look better than it is.
 */
export function totals(nights: readonly CameBackNight[], now: Date): Totals {
  const sum: Totals = { nights: 0, newPlayers: 0, cameBack: 0, notBack: 0, notKnown: 0, settled: 0, settledBack: 0 };
  for (const night of nights) {
    sum.nights += 1;
    sum.newPlayers += night.newPlayers;
    sum.cameBack += night.cameBack;
    sum.notBack += night.notBack;
    sum.notKnown += night.notKnown;
    if (Date.parse(night.knownBy) < now.getTime()) {
      sum.settled += night.newPlayers;
      sum.settledBack += night.cameBack;
    }
  }
  return sum;
}

/** The share who came back, of first-timers whose four weeks are up. Null when there are none. */
export function rateOf(sum: Pick<Totals, "settled" | "settledBack">): number | null {
  return sum.settled === 0 ? null : sum.settledBack / sum.settled;
}

/** "Nov 5", in the club's time: a night's day in the week-by-week table. */
export function shortDay(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: clubTimeZone(), month: "short", day: "numeric" }).format(new Date(iso));
}

/** "33%". */
export function percent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

/** The line under the rate: what it was worked out from, and how it compares with the aim. */
export function rateLine(sum: Totals): string {
  const rate = rateOf(sum);
  if (rate === null) {
    return sum.newPlayers === 0 ? "Nobody new yet." : "Too soon to say. No meetup here has had its four weeks yet.";
  }
  const aim = rate >= AIM ? "That meets the club's aim of a third." : "The club aims for a third.";
  return `${sum.settledBack} of ${sum.settled} came back, counting meetups whose four weeks are up. ${aim}`;
}

/** The seasons the nights belong to, newest first, each once. */
export function seasonsOf(nights: readonly CameBackNight[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const night of nights) if (night.season && !seen.has(night.season.id)) seen.set(night.season.id, night.season.name);
  return [...seen].map(([id, name]) => ({ id, name }));
}

/** What the board opens on: the season of the newest night, or every night when it is in none. */
export function firstChoice(nights: readonly CameBackNight[]): string {
  return nights[0]?.season?.id ?? ALL_NIGHTS;
}

/**
 * The nights that have happened or are happening: a night opened for next week is on the database's
 * list with nobody yet, and is left off until somebody comes or it starts.
 */
export function nightsSoFar(nights: readonly CameBackNight[], now: Date): CameBackNight[] {
  return nights.filter((night) => night.came > 0 || Date.parse(night.startsAt) <= now.getTime());
}

/** The nights of a season, or all of them. */
export function nightsIn(nights: readonly CameBackNight[], choice: string): CameBackNight[] {
  return choice === ALL_NIGHTS ? [...nights] : nights.filter((night) => night.season?.id === choice);
}

/** Each night's first-timers, in the board's order: members by name, former players after them. */
export function firstTimersOf(board: CameBackBoard, eventId: string): FirstTimer[] {
  return board.firstTimers
    .filter((player) => player.eventId === eventId)
    .sort((a, b) => Number(a.former) - Number(b.former) || a.name.localeCompare(b.name));
}

/** "14 at round one. 3 on their first night." and its variations. */
export function nightLine(night: CameBackNight): string {
  const here = night.atRoundOne === null ? `${night.came} came.` : `${night.atRoundOne} at round one.`;
  const fresh = night.newPlayers === 0 ? "Nobody new." : `${night.newPlayers} on their first meetup.`;
  return `${here} ${fresh}`;
}

/** What became of a first-timer, in a few words: when they came back, or that they have not. */
export function outcomeLine(player: FirstTimer, now: Date): string {
  if (player.outcome === "back" && player.backAt) return `Came back ${dayLabel(player.backAt, now)}`;
  if (player.outcome === "not-back") return "Not back within four weeks";
  return `Not back yet. Four weeks are up ${dayLabel(player.knownBy, now)}.`;
}
