/**
 * Shared types for every format the club runs.
 *
 * Everything here is plain data: no classes, no methods, nothing that needs a
 * particular runtime. Values of these types can be stored as JSON in Postgres,
 * sent to the browser, and handed to the pure functions in this package.
 */

/** Opaque player identifier. The app uses the database id. */
export type PlayerId = string;

/**
 * The result of a game from White's point of view.
 * 1 is a White win, 0.5 a draw, 0 a Black win.
 */
export type GameResult = 1 | 0.5 | 0;

/** A player as the rules see them. Rating is optional; new players often have none. */
export interface Player {
  id: PlayerId;
  name: string;
  /** External rating (USCF, Chess.com rapid, Lichess rapid). Null when unknown. */
  rating?: number | null;
}

/**
 * One game between two players. `result` is null until the game is played.
 * `round` is 1-based and counts within the event (or within the quad for the Ladder).
 */
export interface Game {
  round: number;
  white: PlayerId;
  black: PlayerId;
  result: GameResult | null;
  /**
   * The result is a no-show, not a game played: the player who came has the
   * point, and the one who didn't is absent for it. A Ladder quad counts the point in its table
   * but never as a win with Black, and the absent player earns no season points for it.
   * Left out, the game was played.
   */
  forfeit?: boolean;
}

/**
 * The kinds of night the club runs. Swiss is built first and the Ladder later;
 * a casual night is paired once and asks for no results.
 */
export type EventFormat = "ladder" | "swiss" | "casual";

interface EventBase {
  id: string;
  /** ISO date (YYYY-MM-DD) of the night. */
  date: string;
  season: number;
}

/** Settings that only mean something for a Ladder night. */
export interface LadderSettings {
  /**
   * Drop a player one quad after this many consecutive missed weeks.
   * 0 never drops anyone. The prototype's default is 2.
   */
  absence: number;
  /** The last night of the season. The Quad 1 winner becomes champion. */
  finale: boolean;
}

/** Settings for a Swiss event. `rounds` is how many rounds the night has; the club plays five. */
export interface SwissSettings {
  rounds: number;
}

export interface LadderEvent extends EventBase {
  format: "ladder";
  settings: LadderSettings;
}

export interface SwissEvent extends EventBase {
  format: "swiss";
  settings: SwissSettings;
}

/**
 * An event carries its format, so code can switch on `event.format` and get the
 * matching settings type. Adding a format means adding a member here, not
 * changing callers.
 */
export type Event = LadderEvent | SwissEvent;
