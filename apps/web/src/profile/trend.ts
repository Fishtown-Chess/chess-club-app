// The rating trend on the club rating card, and on the player card: where the
// rating has been, night by night. One point per night, at the rating the player finished that
// night on: a point per game got too busy. What the line is made of and what it says in
// words live here, with no React, so they can be tested on their own.

/** One night on the line: the night, and the rating the player finished it on. */
export interface NightPoint {
  night: { id: string; name: string; startsAt: string };
  rating: number;
}

/** A rated game, as rating_history keeps it, in the order the database applied the ratings. */
export interface AppliedGame {
  night: { id: string; name: string; startsAt: string };
  /** The rating after the game, in whole points. */
  after: number;
}

/** The fewest nights the line is drawn for: with one, a line says nothing the number doesn't. */
export const TREND_FROM = 2;

/**
 * One point per night, oldest first: the rating after the player's last rated game that night, in
 * the order the games were applied. A night with only byes or forfeits has no rated
 * game, so it adds no point.
 */
export function nightPoints(games: readonly AppliedGame[]): NightPoint[] {
  const points: NightPoint[] = [];
  for (const game of games) {
    const last = points.at(-1);
    if (last && last.night.id === game.night.id) last.rating = game.after;
    else points.push({ night: game.night, rating: game.after });
  }
  return points;
}

/** The ratings the line joins, oldest first. Null with fewer than TREND_FROM nights. */
export function trendRatings(nights: readonly NightPoint[]): number[] | null {
  return nights.length < TREND_FROM ? null : nights.map((point) => point.rating);
}

/**
 * "Rating over your last 12 nights, from 540 to 612.", or with a name, "Ellie Park's rating over
 * their last 12 nights, from 540 to 612.": the line, for anyone who cannot see it.
 */
export function trendWords(nights: readonly NightPoint[], name: string | null = null): string | null {
  const ratings = trendRatings(nights);
  if (!ratings) return null;
  const whose = name === null ? "Rating over your" : `${name}'s rating over their`;
  return `${whose} last ${nights.length} meetups, from ${ratings[0]} to ${ratings.at(-1)}.`;
}

/** The lowest and highest ratings on the line, for its side. */
export function trendRange(nights: readonly NightPoint[]): { low: number; high: number } | null {
  const ratings = trendRatings(nights);
  return ratings ? { low: Math.min(...ratings), high: Math.max(...ratings) } : null;
}

/**
 * Where each rating sits in a drawing 100 wide and 100 tall, oldest at the left and newest at the
 * right, the highest at the top and the lowest at the bottom. A rating that never moved is a level
 * line across the middle. Each to a hundredth: finer is past what any screen draws.
 */
export function trendPoints(ratings: readonly number[]): { x: number; y: number }[] {
  const low = Math.min(...ratings);
  const high = Math.max(...ratings);
  const last = Math.max(1, ratings.length - 1);
  const hundredths = (value: number) => Math.round(value * 100) / 100;
  return ratings.map((rating, index) => ({
    x: hundredths((index / last) * 100),
    y: high === low ? 50 : hundredths(((high - rating) / (high - low)) * 100),
  }));
}
