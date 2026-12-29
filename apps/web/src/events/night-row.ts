// A night as the events table stores it, and as the app reads it: one list of columns and one
// mapper, shared by the players' store (supabase-events.ts) and the organizer's (supabase-organize.ts).
import { isAccelerated, splitRating } from "@fscc/rules";
import type { Database, Json } from "../lib/database.types";
import type { Night } from "./events";

/** The columns a night is read from. */
export const NIGHT_COLUMNS =
  "id, name, status, format, starts_at, checkin_opens_at, checkin_closes_at, location, address, settings, time_control_minutes, time_control_increment, spaces, spaces_grace_minutes, auto_rounds, next_round_held, held_sections, calendar_sequence, league_id, boards";

export type NightRow = Pick<
  Database["public"]["Tables"]["events"]["Row"],
  | "id"
  | "name"
  | "status"
  | "format"
  | "starts_at"
  | "checkin_opens_at"
  | "checkin_closes_at"
  | "location"
  | "address"
  | "settings"
  | "time_control_minutes"
  | "time_control_increment"
  | "spaces"
  | "spaces_grace_minutes"
  | "auto_rounds"
  | "next_round_held"
  | "held_sections"
  | "calendar_sequence"
  | "league_id"
  | "boards"
>;

/** A night's `settings` as an object, or an empty one when it holds anything else. */
export const settingsObject = (settings: Json): Record<string, Json | undefined> =>
  settings !== null && typeof settings === "object" && !Array.isArray(settings) ? settings : {};

export function toNight(row: NightRow): Night {
  const rounds = settingsObject(row.settings).rounds;
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    format: row.format,
    startsAt: row.starts_at,
    checkinOpensAt: row.checkin_opens_at,
    checkinClosesAt: row.checkin_closes_at,
    location: row.location,
    address: row.address,
    rounds: typeof rounds === "number" ? rounds : null,
    timeControl: { minutes: row.time_control_minutes, increment: row.time_control_increment },
    spaces: row.spaces,
    spacesGraceMinutes: row.spaces_grace_minutes,
    autoRounds: row.auto_rounds,
    // Said only when on, so a night without it reads as it always has.
    ...(row.format === "swiss" && isAccelerated(row.settings) ? { accelerated: true } : {}),
    // Said only for a night in sections, so a night of one reads as it always has.
    ...splitOf(row),
    nextRoundHeld: row.next_round_held,
    // A night in sections' held sections, said only when any is. A row read
    // without the column, as a test's or a store's from before it, has none.
    ...heldOf(row),
    sequence: row.calendar_sequence,
    leagueId: row.league_id,
    // A social meetup's "Boards in the room", said only for one, so every other
    // night reads as it always has. A row read without the column has none.
    ...(row.format === "casual" ? { boards: row.boards ?? null } : {}),
  };
}

/** The sections of a night in sections whose next round is held, when any is. */
function heldOf(row: Partial<Pick<NightRow, "held_sections">>): { heldSections?: number[] } {
  const held = row.held_sections ?? [];
  return held.length > 0 ? { heldSections: [...held] } : {};
}

/** A Swiss night's split, when it is in sections. */
function splitOf(row: Pick<NightRow, "format" | "settings">): { splitRating?: number } {
  const split = row.format === "swiss" ? splitRating(row.settings) : null;
  return split === null ? {} : { splitRating: split };
}

/**
 * A Postgres interval as the API writes it, in seconds: "00:03:00" is 180, "1 day 00:30:00" is
 * 88200. Null for one this does not read (months and years have no fixed length), for none at
 * all, and for one that is not a positive length of time.
 */
export function intervalSeconds(interval: unknown): number | null {
  if (typeof interval !== "string") return null;
  const match = /^(?:(\d+) days?)?\s*(?:(\d+):(\d{2}):(\d{2}(?:\.\d+)?))?$/.exec(interval.trim());
  if (!match) return null;
  const [, days = "0", hours = "0", minutes = "0", seconds = "0"] = match;
  const total = Number(days) * 86_400 + Number(hours) * 3_600 + Number(minutes) * 60 + Number(seconds);
  return total > 0 ? total : null;
}
