/**
 * What a Swiss night is set up with, and the defaults the club uses.
 *
 * The database keeps the same defaults for a new event: five rounds, ten minutes each, no
 * increment. They are written here so the organizer's form, the server functions and the demo
 * all say the same thing.
 */

/** A standard night: five rounds. */
export const DEFAULT_SWISS_ROUNDS = 5;

/** The most rounds a night can have. The database refuses more. */
export const MAX_SWISS_ROUNDS = 9;

export interface TimeControl {
  /** Minutes each player starts with. */
  minutes: number;
  /** Seconds added after each move. 0 for none. */
  increment: number;
}

/** A standard night: ten minutes each, no increment. */
export const DEFAULT_TIME_CONTROL: Readonly<TimeControl> = { minutes: 10, increment: 0 };

/** The most minutes each a night's games can start with. The database refuses more. */
export const MAX_TIME_CONTROL_MINUTES = 240;

/** The most seconds a move can add. The database refuses more. */
export const MAX_TIME_CONTROL_INCREMENT = 120;

/** Ratings are meant for games of this many minutes each, at least. */
export const RATED_MINUTES_MIN = 10;

/** Ratings are meant for games of this many minutes each, at most. */
export const RATED_MINUTES_MAX = 30;

/**
 * How long a time control is, as one number: the minutes plus the increment in seconds, counted
 * as minutes. This is how US Chess sorts time controls into blitz, quick and regular, and it puts
 * 5+5 level with 10+0, which is about right over a game of sixty moves.
 */
export function timeControlLength(timeControl: TimeControl): number {
  return timeControl.minutes + timeControl.increment;
}

export type TimeControlFit = "faster" | "recommended" | "slower";

/**
 * Whether a time control is inside the range ratings are meant for (10 to 30), faster than it, or
 * slower. A night outside the range is still rated; the app says that ratings earned at other
 * speeds are less accurate.
 */
export function timeControlFit(timeControl: TimeControl): TimeControlFit {
  const length = timeControlLength(timeControl);
  if (length < RATED_MINUTES_MIN) return "faster";
  return length > RATED_MINUTES_MAX ? "slower" : "recommended";
}

/**
 * Whether a Swiss night's stored `settings` turn on accelerated pairings: its
 * `accelerated` is `true`. Anything else, left out, `false` or not a boolean at all, is off, which
 * is every night until an organizer ticks the box. Only a Swiss night has the setting; the night
 * form saves it for no other kind.
 */
export function isAccelerated(settings: unknown): boolean {
  return settings !== null && typeof settings === "object" && !Array.isArray(settings) && (settings as Record<string, unknown>).accelerated === true;
}
