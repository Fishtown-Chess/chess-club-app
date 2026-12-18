// A night's limit and its waitlist, as the screens show them. The database
// decides every place, one at a time, and counts them (night_spaces()); nothing here decides who
// gets a space. It only reads what the stores hand over and words it.
//
// A night holds its spaces for a grace period after its start: "the release" below
// is the start plus the night's grace, which night_spaces() answers as `releases_at`.
import { ordinal, type BoardPlayer, type Tonight } from "./events";

/**
 * How many minutes after its start a night holds its spaces unless the organizer says otherwise, as
 * the database's default has it.
 */
export const DEFAULT_SPACES_GRACE_MINUTES = 5;

/** The longest a night can hold its spaces after its start, in minutes, as the database allows. */
export const MAX_SPACES_GRACE_MINUTES = 60;

/**
 * When a night's unclaimed spaces are released: its start plus its grace in minutes, as the
 * database's spaces_release_at() answers. The screens read the time from night_spaces(); this is
 * for the demo, which has no database to ask.
 */
export function spacesReleaseAt(startsAt: string, graceMinutes: number): string {
  return new Date(Date.parse(startsAt) + graceMinutes * 60_000).toISOString();
}

/**
 * Where a night with a limit stands, as the database counts it. A night with no limit has none.
 */
export interface Spaces {
  /** The most who can come: the night's Spaces. */
  limit: number;
  /**
   * How many hold a space now. Until the release: those with a space and those checked in. From
   * it: those checked in. More than `limit` when an organizer let someone in over it, or lowered it.
   */
  taken: number;
  /** When spaces nobody has claimed open up to whoever is in the room: the night's start plus its grace. */
  releasesAt: string;
  /** Whether that has happened, when the night was read. */
  released: boolean;
  /** Who is waiting, first in line first. */
  waiting: BoardPlayer[];
}

/**
 * A check-in the database refused because the night is full and the player has no space of their
 * own (FSP01): a waiting player before the release, or anyone once the room is full. Not a lost
 * connection: the screen says where they stand and to find an organizer.
 */
export class NightFullError extends Error {
  constructor(message = "The meetup is full.") {
    super(message);
    this.name = "NightFullError";
  }
}

/** How many spaces are free: none when the night is full or over its limit. */
export function spacesFree(spaces: Spaces): number {
  return Math.max(spaces.limit - spaces.taken, 0);
}

/** "14 of 16 spaces taken · 3 waiting", or "16 of 16 spaces taken" with nobody waiting. */
export function spacesLine(spaces: Spaces): string {
  const taken = `${spaces.taken} of ${spaces.limit} ${spaces.limit === 1 ? "space" : "spaces"} taken`;
  return spaces.waiting.length === 0 ? taken : `${taken} · ${spaces.waiting.length} waiting`;
}

/** "You're 2nd on the waitlist." */
export function waitlistLine(place: number): string {
  return `You're ${ordinal(place)} on the waitlist.`;
}

/** Where the signed-in player stands on a night with a limit. */
export type YourSpace =
  /** No limit, or checked in already: there is nothing to say about spaces. */
  | { kind: "none" }
  /** They said they're coming and have a space. `movedIn`: they waited for it. */
  | { kind: "in"; movedIn: boolean }
  /** On the waitlist; `place` 1 is next in line. */
  | { kind: "waiting"; place: number }
  /** Not on the list, and saying they're coming takes a space. */
  | { kind: "room" }
  /** Not on the list, and the night is full: saying they're coming joins the waitlist. */
  | { kind: "full" };

export function yourSpace(tonight: Tonight, userId: string): YourSpace {
  const { spaces } = tonight;
  const me = tonight.attendees.find((person) => person.userId === userId);
  if (!spaces || me?.checkedIn) return { kind: "none" };
  const line = spaces.waiting.findIndex((person) => person.userId === userId);
  if (line !== -1) return { kind: "waiting", place: line + 1 };
  if (me?.signedUp) return { kind: "in", movedIn: me.movedIn ?? false };
  // As the database has it: a free space goes to a new sign-up only when nobody is waiting.
  return spacesFree(spaces) > 0 && spaces.waiting.length === 0 ? { kind: "room" } : { kind: "full" };
}

/**
 * Whether the database would let the player check themselves in, as far as spaces go: on a night
 * with no limit, always; until the release, with a space of their own or a free one; from the
 * release, while one is free. The check-in window is the screen's to look at, as before, with
 * `holdsSpaceInGrace()` and `waitsOnceReleased()` for the two cases that get past it.
 */
export function spaceToCheckIn(tonight: Tonight, userId: string): boolean {
  const { spaces } = tonight;
  if (!spaces) return true;
  const yours = yourSpace(tonight, userId);
  if (yours.kind === "none") return true;
  if (yours.kind === "in" && !spaces.released) return true;
  return spacesFree(spaces) > 0;
}

/**
 * Whether the player holds a space while the night still holds it after its start, as the
 * database's holds_a_space_in_the_grace() answers: an open night with a limit, a
 * space of their own (not a place on the waitlist), and now from the night's start until the
 * release. Such a player checks themselves in though the check-in window has closed. Never with a
 * grace of 0, and before the start the window decides as it always has.
 */
export function holdsSpaceInGrace(tonight: Tonight, userId: string, now: Date): boolean {
  const { spaces, night } = tonight;
  if (!spaces || spaces.released || night.status !== "open") return false;
  const at = now.getTime();
  return yourSpace(tonight, userId).kind === "in" && at >= Date.parse(night.startsAt) && at < Date.parse(spaces.releasesAt);
}

/**
 * Whether the player is on the waitlist of a night whose spaces have been released, as the
 * database's waits_once_spaces_are_released() answers: an open night with a limit,
 * a place on the waitlist, and the release behind it. Such a player checks themselves in though the
 * check-in window has closed, into a space while one is free: `spacesFree()` says whether one is,
 * and the database refuses the check-in when none is. Not a player who had a space and came after
 * the release, and not someone with no sign-up: the window still decides for them.
 */
export function waitsOnceReleased(tonight: Tonight, userId: string): boolean {
  const { spaces, night } = tonight;
  if (!spaces || !spaces.released || night.status !== "open") return false;
  return yourSpace(tonight, userId).kind === "waiting";
}
