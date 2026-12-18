/**
 * Time odds, suggested and never required.
 *
 * When two paired players' club ratings are far apart and the lower is still low, the app
 * suggests that the stronger player take less time: the lower-rated player keeps the night's
 * full time, the higher-rated one has half of it, rounded down to a whole minute, and the
 * increment stays as it is. It is a suggestion only: the game is paired, played and rated as
 * any other, and nothing here changes a clock or a rating.
 */
import type { TimeControl } from "./swiss/settings.ts";

/** Suggest time odds when the two ratings are more than this far apart. */
export const TIME_ODDS_GAP = 400;

/** ...and the lower of the two is under this. */
export const TIME_ODDS_BELOW = 800;

/** One side of a board, as the suggestion needs it. */
export interface TimeOddsPlayer {
  /**
   * The club rating as the boards show it. Null when there is none to show, and when the player
   * hid it: a hidden rating is never the reason for a suggestion, on either card.
   */
  rating: number | null;
  /** Whether the rating is still settling (`isProvisional()`): no suggestion until both have settled. */
  provisional: boolean;
}

/** Whether to suggest time odds on a board, and if so each side's clock. */
export type TimeOdds =
  | { suggest: false }
  | {
      suggest: true;
      /** Who keeps the full time: the lower-rated side. */
      lower: "white" | "black";
      white: TimeControl;
      black: TimeControl;
    };

/**
 * Whether a board gets the time-odds suggestion, and the two clocks it suggests. Suggested when
 * both ratings are shown and settled, they are more than `TIME_ODDS_GAP` apart, and the lower is
 * under `TIME_ODDS_BELOW`. The higher-rated player has half the minutes, rounded down (15 gives
 * 7), with the same increment; a night of one minute has no half to give, so it suggests nothing.
 */
export function timeOddsFor(white: TimeOddsPlayer, black: TimeOddsPlayer, timeControl: TimeControl): TimeOdds {
  if (white.rating === null || black.rating === null) return { suggest: false };
  if (white.provisional || black.provisional) return { suggest: false };
  const lower = white.rating < black.rating ? "white" : "black";
  const low = Math.min(white.rating, black.rating);
  const high = Math.max(white.rating, black.rating);
  const half = Math.floor(timeControl.minutes / 2);
  if (high - low <= TIME_ODDS_GAP || low >= TIME_ODDS_BELOW || half < 1) return { suggest: false };
  const full = { minutes: timeControl.minutes, increment: timeControl.increment };
  const given = { minutes: half, increment: timeControl.increment };
  return lower === "white" ? { suggest: true, lower, white: full, black: given } : { suggest: true, lower, white: given, black: full };
}
