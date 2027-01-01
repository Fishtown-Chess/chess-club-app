/**
 * A season's trophies and its four awards.
 *
 * The database decides both, when an organizer awards a season (award_season(), in
 * supabase/migrations). This is the same rule a second time, on purpose, for the demo, which has
 * no database, and its tests use the cases of supabase/tests/94 and 95. Change both together.
 */

/** One row of a season's table. */
export interface PodiumRow {
  id: string;
  points: number;
  /** Closed meetups of the season the player took part in. */
  meetups: number;
}

/** A place in the top three: 1 gold, 2 silver, 3 bronze. */
export type PodiumPlace = 1 | 2 | 3;

export interface PodiumStanding extends PodiumRow {
  place: PodiumPlace;
}

/** A season's table in order: most points first, then the fewer meetups those points took. */
function ahead(a: PodiumRow, b: PodiumRow): number {
  return b.points - a.points || a.meetups - b.meetups;
}

/**
 * The top three of a season's table. Players level on points and meetups share a place and the
 * next is skipped, so two firsts are followed by a third. Someone with no points is not placed.
 */
export function seasonPodium(rows: readonly PodiumRow[]): PodiumStanding[] {
  const scored = rows.filter((row) => row.points > 0).sort((a, b) => ahead(a, b) || a.id.localeCompare(b.id));
  return scored.flatMap((row) => {
    const place = scored.findIndex((other) => ahead(other, row) === 0) + 1;
    return place <= 3 ? [{ ...row, place: place as PodiumPlace }] : [];
  });
}

/**
 * An award names only a player with at least this many rated games in the season. It matters most
 * for the rating gain, where fewer is a new rating finding its level, and it holds for all four.
 */
export const AWARD_MIN_GAMES = 15;
/** A nemesis needs this many games won by one or the other. */
export const NEMESIS_MIN_DECIDED = 3;
/** And the two players' wins no further apart than this. */
export const NEMESIS_MAX_DIFFERENCE = 1;

/** A rated game of the season played to a result: no bye and no forfeit. */
export interface AwardGame {
  white: string;
  black: string;
  result: "1-0" | "0-1" | "1/2-1/2";
}

export interface SeasonAwardsInput {
  games: readonly AwardGame[];
  /**
   * Who is in the table of each of the season's closed meetups: one list of players a meetup. A
   * meetup counts for everyone in its table, as the season's table counts it, whether or not they
   * were still checked in when it closed. A check-in alone counts for nothing.
   */
  tables: readonly (readonly string[])[];
  /** Each player's club rating before their first rated game of the season and after their last. */
  ratings: readonly { id: string; from: number; to: number }[];
  /** Players no award names: anyone under a ban, and a removed account's placeholder. */
  unnamed?: ReadonlySet<string>;
  /** Players who hide their rating: left out of the rating gain and the rated games. */
  hidden?: ReadonlySet<string>;
}

export interface SeasonAwards {
  /** The biggest rise in club rating as a share of where it began. `games` is their rated games of the season. */
  ratingGain: { id: string; from: number; to: number; games: number }[];
  /** The most of the season's closed meetups played in. */
  meetups: { id: string; meetups: number }[];
  /** The most rated games played. */
  games: { id: string; games: number }[];
  /** The pair, or pairs, whose games against each other came out closest to even. `games` counts draws too. */
  nemesis: { one: { id: string; wins: number }; other: { id: string; wins: number }; games: number }[];
}

/** Everyone level with the best by `order`, which sorts the best first. None from an empty list. */
function best<T>(items: readonly T[], order: (a: T, b: T) => number): T[] {
  const sorted = [...items].sort(order);
  return sorted.filter((item) => order(sorted[0]!, item) === 0);
}

/**
 * The four awards of a season, each for a player with at least AWARD_MIN_GAMES rated games in it.
 * Players level on one share it; an award nobody qualifies for is
 * empty. Each list is in order of id, so the same season always reads the same way.
 */
export function seasonAwards(input: SeasonAwardsInput): SeasonAwards {
  const unnamed = input.unnamed ?? new Set<string>();
  const hidden = input.hidden ?? new Set<string>();
  const named = (id: string) => !unnamed.has(id);
  const shown = (id: string) => named(id) && !hidden.has(id);
  const played = new Map<string, number>();
  for (const game of input.games) {
    for (const id of [game.white, game.black]) played.set(id, (played.get(id) ?? 0) + 1);
  }
  const eligible = (id: string) => (played.get(id) ?? 0) >= AWARD_MIN_GAMES;
  const byId = <T extends { id: string }>(list: T[]): T[] => list.sort((a, b) => a.id.localeCompare(b.id));

  const cameTo = new Map<string, number>();
  for (const table of input.tables) {
    for (const id of new Set(table)) cameTo.set(id, (cameTo.get(id) ?? 0) + 1);
  }

  // By share of the starting rating, compared as whole numbers so two equal shares are level.
  const byShare = (a: { from: number; to: number }, b: { from: number; to: number }) => (b.to - b.from) * a.from - (a.to - a.from) * b.from;
  const risers = input.ratings
    .map((rating) => ({ ...rating, games: played.get(rating.id) ?? 0 }))
    .filter((rating) => shown(rating.id) && eligible(rating.id) && rating.from > 0 && rating.to > rating.from);

  const pairs = new Map<string, { one: { id: string; wins: number }; other: { id: string; wins: number }; games: number }>();
  for (const game of input.games) {
    const [one, other] = game.white < game.black ? [game.white, game.black] : [game.black, game.white];
    const pair = pairs.get(`${one} ${other}`) ?? { one: { id: one, wins: 0 }, other: { id: other, wins: 0 }, games: 0 };
    pair.games += 1;
    const winner = game.result === "1-0" ? game.white : game.result === "0-1" ? game.black : null;
    if (winner === one) pair.one.wins += 1;
    if (winner === other) pair.other.wins += 1;
    pairs.set(`${one} ${other}`, pair);
  }
  const apart = (pair: { one: { wins: number }; other: { wins: number } }) => Math.abs(pair.one.wins - pair.other.wins);
  const close = [...pairs.values()].filter(
    (pair) =>
      named(pair.one.id) &&
      named(pair.other.id) &&
      eligible(pair.one.id) &&
      eligible(pair.other.id) &&
      pair.one.wins + pair.other.wins >= NEMESIS_MIN_DECIDED &&
      apart(pair) <= NEMESIS_MAX_DIFFERENCE,
  );

  return {
    ratingGain: byId(best(risers, byShare)),
    meetups: byId(best([...cameTo].filter(([id]) => named(id) && eligible(id)).map(([id, meetups]) => ({ id, meetups })), (a, b) => b.meetups - a.meetups)),
    games: byId(best([...played].filter(([id]) => shown(id) && eligible(id)).map(([id, games]) => ({ id, games })), (a, b) => b.games - a.games)),
    nemesis: best(close, (a, b) => b.games - a.games || apart(a) - apart(b)).sort((a, b) => a.one.id.localeCompare(b.one.id) || a.other.id.localeCompare(b.other.id)),
  };
}
