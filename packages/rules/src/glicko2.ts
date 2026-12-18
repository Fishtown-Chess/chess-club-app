/**
 * The club rating: Glicko-2.
 *
 * Every player carries three numbers: a rating, a deviation (how unsure the
 * rating is) and a volatility (how erratic the player is). A high deviation
 * lets a rating move far; it shrinks as the player plays and grows again
 * while they stay away. This takes over from the first-ten-games K
 * the club rating began with.
 *
 * The algorithm is Mark Glickman's, "Example of the Glicko-2 system"
 * (2013): `glickoPeriod()` is his steps 2 to 8, verbatim. The club runs it
 * the way Lichess does: every rated game is its own rating period, applied as
 * soon as it is final, and a full week a player misses counts
 * as an empty period.
 *
 * The database's rating trigger carries the same formula in SQL and is tested
 * against the same cases (`__fixtures__/rating-cases.json`).
 */
import type { GameResult, PlayerId } from "./types.ts";

/**
 * Rating for a player who gives no outside rating. 400 is where Chess.com
 * starts someone "new to chess", and most members compare against Chess.com.
 */
export const DEFAULT_INITIAL_RATING = 400;

/** No game takes a rating below this. 100 is also the lowest rating the profile form accepts. */
export const RATING_FLOOR = 100;

/** Deviation for a player who gave no outside rating: the paper's 350. */
export const INITIAL_DEVIATION = 350;

/** Deviation for a player who gave an outside rating: it is a fair guess, but from another pool. */
export const SEEDED_DEVIATION = 200;

/** No deviation grows past this, however long a player stays away. */
export const MAX_DEVIATION = 350;

/** Every player's starting volatility. Lichess's value; the paper suggests 0.06. */
export const INITIAL_VOLATILITY = 0.09;

/** τ, how fast volatility may change. Lichess's value; the paper suggests 0.3 to 1.2. */
export const TAU = 0.75;

/** A rating is provisional while its deviation is above this. Lichess's line. */
export const PROVISIONAL_DEVIATION = 110;

/** Glicko-2 works on a scale of (rating - 1500) / 173.7178. Only a change of units. */
const GLICKO_SCALE = 173.7178;

/** Where the volatility search stops. The paper's ε. */
const CONVERGENCE = 0.000001;

/** One player's Glicko-2 rating, on the usual rating scale. */
export interface Glicko {
  rating: number;
  deviation: number;
  volatility: number;
}

/** A game inside one rating period, from this player's side. */
export interface PeriodGame {
  rating: number;
  deviation: number;
  score: GameResult;
}

/** Where a player starts: their outside rating with a tighter deviation, or 400 with the paper's. */
export function initialGlicko(outsideRating: number | null): Glicko {
  return outsideRating === null
    ? { rating: DEFAULT_INITIAL_RATING, deviation: INITIAL_DEVIATION, volatility: INITIAL_VOLATILITY }
    : { rating: outsideRating, deviation: SEEDED_DEVIATION, volatility: INITIAL_VOLATILITY };
}

/** Whether a deviation is still too wide to call the rating settled. */
export function isProvisional(deviation: number): boolean {
  return deviation > PROVISIONAL_DEVIATION;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// One formatter per time zone: making one is slow, and a replay asks for the day of every game.
const clubDates = new Map<string, Intl.DateTimeFormat>();
function clubDate(timeZone: string): Intl.DateTimeFormat {
  let format = clubDates.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    clubDates.set(timeZone, format);
  }
  return format;
}

function clubDayNumber(at: number, timeZone: string): number {
  const parts = clubDate(timeZone).formatToParts(new Date(at));
  const value = (name: "year" | "month" | "day"): number => Number(parts.find((part) => part.type === name)!.value);
  return Date.UTC(value("year"), value("month") - 1, value("day")) / DAY_MS;
}

/**
 * Empty rating periods between two games: one for each full week missed.
 * Playing every week, or twice in one, misses none; two weeks between games
 * misses one. Count the events' calendar dates on the club's clock, `timeZone`,
 * so clock changes and an earlier start time cannot erase a missed week. The
 * database's `rules_idle_periods()` reads the same zone from the settings row.
 */
export function idlePeriods(lastPlayedAt: number | null, playedAt: number, timeZone: string): number {
  if (lastPlayedAt === null) return 0;
  return Math.max(0, Math.floor((clubDayNumber(playedAt, timeZone) - clubDayNumber(lastPlayedAt, timeZone)) / 7) - 1);
}

/** A player after `periods` empty rating periods: the paper's step 6 alone, capped at `MAX_DEVIATION`. */
export function inflate(player: Glicko, periods: number): Glicko {
  if (periods <= 0) return player;
  const phi = player.deviation / GLICKO_SCALE;
  const grown = Math.sqrt(phi * phi + periods * player.volatility * player.volatility) * GLICKO_SCALE;
  return { ...player, deviation: Math.min(grown, MAX_DEVIATION) };
}

const g = (phi: number): number => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const expected = (mu: number, muJ: number, phiJ: number): number => 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));

/**
 * One rating period for one player, exactly as the paper has it: their games
 * are scored together against the opponents' ratings at the start of the
 * period. With no games, only the deviation grows. No floor and no cap; those
 * are the club's additions in `glickoGame()`.
 */
export function glickoPeriod(player: Glicko, games: readonly PeriodGame[], tau: number = TAU): Glicko {
  const mu = (player.rating - 1500) / GLICKO_SCALE;
  const phi = player.deviation / GLICKO_SCALE;
  const sigma = player.volatility;
  if (games.length === 0) {
    return { ...player, deviation: Math.sqrt(phi * phi + sigma * sigma) * GLICKO_SCALE };
  }

  // Steps 3 and 4: the estimated variance from these games, and the estimated improvement.
  let inverseV = 0;
  let sum = 0;
  for (const game of games) {
    const muJ = (game.rating - 1500) / GLICKO_SCALE;
    const phiJ = game.deviation / GLICKO_SCALE;
    const e = expected(mu, muJ, phiJ);
    inverseV += g(phiJ) * g(phiJ) * e * (1 - e);
    sum += g(phiJ) * (game.score - e);
  }
  const v = 1 / inverseV;
  const delta = v * sum;

  // Step 5: the new volatility, by the Illinois algorithm.
  const a = Math.log(sigma * sigma);
  const f = (x: number): number => {
    const ex = Math.exp(x);
    const d = phi * phi + v + ex;
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (tau * tau);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * tau) < 0) k++;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > CONVERGENCE) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA = fA / 2;
    }
    B = C;
    fB = fC;
  }
  const newSigma = Math.exp(A / 2);

  // Steps 6 to 8: the pre-period deviation, then the new deviation and rating.
  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * sum;
  return { rating: newMu * GLICKO_SCALE + 1500, deviation: newPhi * GLICKO_SCALE, volatility: newSigma };
}

/**
 * One rated game for one player: the club's whole formula.
 *
 * Both `player` and `opponent` are as they stand when the game starts, after
 * any idle weeks (`inflate()`). The game is its own rating period. The new
 * deviation never goes above `MAX_DEVIATION`, and the new rating never falls
 * below `RATING_FLOOR`; a player seeded below the floor is not lifted to it by
 * a loss, they just cannot fall further.
 */
export function glickoGame(player: Glicko, opponent: Glicko, score: GameResult): Glicko {
  const next = glickoPeriod(player, [{ rating: opponent.rating, deviation: opponent.deviation, score }]);
  return {
    rating: Math.max(next.rating, Math.min(player.rating, RATING_FLOOR)),
    deviation: Math.min(next.deviation, MAX_DEVIATION),
    volatility: next.volatility,
  };
}

/** A rated game as the replay needs it. */
export interface TimedGame {
  white: PlayerId;
  black: PlayerId;
  /** From White's point of view: 1, 0.5 or 0. */
  result: GameResult;
  /** When the game's event started, in milliseconds. Decides the idle weeks. */
  at: number;
}

/** A player's club rating, the games it rests on, and when they last played. */
export interface ClubRating extends Glicko {
  games: number;
  lastPlayedAt: number | null;
}

/**
 * One rated game, the club's whole step for it, as the database's `recompute_ratings()` takes it:
 * both players' idle weeks up to `at` first (`inflate()`), then each rated against the other as
 * they stood before the game (`glickoGame()`), and the game counted, with `at` as when each last
 * played. `result` is from White's point of view. The replay, and the demo's own replays, all
 * apply a game through this.
 */
export function rateGame(
  white: ClubRating,
  black: ClubRating,
  result: GameResult,
  at: number,
  timeZone: string,
): { white: ClubRating; black: ClubRating } {
  const whiteNow = inflate(white, idlePeriods(white.lastPlayedAt, at, timeZone));
  const blackNow = inflate(black, idlePeriods(black.lastPlayedAt, at, timeZone));
  const nextWhite = glickoGame(whiteNow, blackNow, result);
  const nextBlack = glickoGame(blackNow, whiteNow, (1 - result) as GameResult);
  return {
    white: { ...nextWhite, games: white.games + 1, lastPlayedAt: at },
    black: { ...nextBlack, games: black.games + 1, lastPlayedAt: at },
  };
}

/**
 * Every club rating recomputed from scratch, as the database's
 * `recompute_ratings()` does. Each player starts from `initialGlicko()` of
 * their outside rating in `seed` (absent or null: 400), and `games` are
 * applied in order, their days read on the club's clock, `timeZone`. Both players' idle weeks are counted first, then each is
 * rated against the other as they stood before the game.
 */
export function replayClubRatings(
  games: readonly TimedGame[],
  timeZone: string,
  seed: Readonly<Record<PlayerId, number | null>> = {},
): Record<PlayerId, ClubRating> {
  const out: Record<PlayerId, ClubRating> = {};
  const fresh = (outside: number | null): ClubRating => ({ ...initialGlicko(outside), games: 0, lastPlayedAt: null });
  for (const [id, outside] of Object.entries(seed)) out[id] = fresh(outside);
  const get = (id: PlayerId): ClubRating => (out[id] ??= fresh(null));
  for (const game of games) {
    const next = rateGame(get(game.white), get(game.black), game.result, game.at, timeZone);
    out[game.white] = next.white;
    out[game.black] = next.black;
  }
  return out;
}

/** A rating as players see it: a whole number. */
export function shownRating(rating: number): number {
  return Math.round(rating);
}
