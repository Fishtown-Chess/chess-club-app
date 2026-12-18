// The demo's club ratings, replayed from every rated game of the season as the database's
// recompute_ratings() does, with the same rules code.
import {
  INITIAL_DEVIATION,
  INITIAL_VOLATILITY,
  isProvisional,
  nightSections,
  rateGame,
  SEEDED_DEVIATION,
  shownRating,
  type ClubRating,
} from "@fscc/rules";
import { clubTimeZone } from "../club/club";
import { besideName, clubDate, ratingSettled, type Night, type PlayedResult } from "../events/events";
import { HISTORY_PAGE_SIZE, type HistoryGame, type HistoryPage, type HistoryQuery } from "../profile/history";
import { RECENT_GAMES, type ClubRatingRecord } from "../profile/profile";
import { DEMO_SEASON_ID, demoGameId, demoNight, demoPastNights, demoRating, demoSeason, pastGameId, type DemoRound } from "./demo-night";
import { demoLastSeason, demoLastSeasonNights, lastSeasonChange, lastSeasonStanding } from "./last-season";
import { DEMO_LADDER_SEASON_ID, demoLadderPast, demoLadderPastRounds, demoLadderSeason } from "./ladder";
import type { DemoStore } from "./store";

export interface ClubRatings {
  /** Everyone who has played a rated game, as Glicko-2 carries them: the rating is not rounded yet. */
  current: Map<string, ClubRating>;
  /** What each game moved, by game id, in whole points. */
  changes: Map<string, { white: number; black: number }>;
}

/** The Ladder season's first night and its games, while tonight is a Ladder night; null otherwise. */
function ladderPastNight(store: DemoStore, now: Date): { night: Night; rounds: DemoRound[] } | null {
  if (store.state.nightEdits.format !== "ladder") return null;
  return { night: demoLadderPast(now).night, rounds: demoLadderPastRounds(now) };
}

/**
 * Every rated game of the season so far, in the order ratings apply: the past nights, then
 * tonight's games that are final and were played to a result. Forfeits and byes move nobody.
 */
function ratedGames(store: DemoStore, now: Date) {
  const games: { gameId: string; night: Night; round: number; white: string; black: string; result: PlayedResult }[] = [];
  const add = (night: Night, rounds: readonly DemoRound[], idOf: (round: number, board: number, section?: number) => string) => {
    for (const round of rounds) {
      for (const board of round.boards) {
        const { black, result } = board;
        if (black === null || board.status !== "final") continue;
        if (result !== "1-0" && result !== "0-1" && result !== "1/2-1/2") continue;
        games.push({ gameId: idOf(round.number, board.board, round.section), night, round: round.number, white: board.white, black, result });
      }
    }
  };
  for (const past of demoPastNights(now)) add(past.night, past.rounds, (round, board) => pastGameId(past.night.id, round, board));
  // The Ladder season's first night, a week ago as Swiss night 3 was, once the demo bar has made
  // tonight a Ladder night and so the season is the club's: its games are rated as any.
  const ladder = ladderPastNight(store, now);
  if (ladder) add(ladder.night, ladder.rounds, (round, board) => pastGameId(ladder.night.id, round, board));
  const tonight = demoNight(store.state.night, now);
  if (tonight) add(store.asSeen(tonight), store.state.rounds, demoGameId);
  return games;
}

/** Where a player's deviation starts, as in the database: tighter for someone who gave a rating of their own. */
function startingDeviation(store: DemoStore, id: string): number {
  return store.ratingGivenOf(id) ? SEEDED_DEVIATION : INITIAL_DEVIATION;
}

/**
 * The club ratings as the database would hold them: everyone from the rating
 * they started the season on, ± 200 if they gave one and ± 350 if not, and each rated game applied
 * in order with the rules' Glicko-2, idle weeks first, as recompute_ratings() does. With each
 * game's changes in whole points.
 */
export function clubRatings(store: DemoStore, now: Date): ClubRatings {
  const current = new Map<string, ClubRating>();
  const changes = new Map<string, { white: number; black: number }>();
  const get = (id: string): ClubRating =>
    current.get(id) ?? {
      rating: demoRating(id),
      deviation: startingDeviation(store, id),
      volatility: INITIAL_VOLATILITY,
      games: 0,
      lastPlayedAt: null,
    };
  for (const game of ratedGames(store, now)) {
    const at = new Date(game.night.startsAt).getTime();
    const w = get(game.white);
    const b = get(game.black);
    const next = rateGame(w, b, game.result === "1-0" ? 1 : game.result === "0-1" ? 0 : 0.5, at, clubTimeZone());
    current.set(game.white, next.white);
    current.set(game.black, next.black);
    changes.set(game.gameId, {
      white: shownRating(next.white.rating) - shownRating(w.rating),
      black: shownRating(next.black.rating) - shownRating(b.rating),
    });
  }
  return { current, changes };
}

/** A player's club rating as it stands: where they started the season if they have not played. */
export function ratingOf(ratings: ClubRatings, id: string): number {
  const rating = ratings.current.get(id)?.rating;
  return rating === undefined ? demoRating(id) : shownRating(rating);
}

/**
 * Whether the viewer may read someone's rating, as the database's policies decide it:
 * anyone's that is not hidden, and a hidden one only for the player and staff.
 */
export function readable(store: DemoStore, id: string): boolean {
  return !store.ratingHiddenOf(id) || store.viewerCanOrganize() || store.viewerId() === id;
}

/**
 * A club rating as the demo hands it to the screens: what the viewer may read of it, through
 * besideName() as the Supabase stores do. Every demo store that shows a rating beside a name asks
 * here, so a hidden one is never beside a name and reaches the check-in list for staff alone.
 */
export function ratingShown(store: DemoStore, ratings: ClubRatings, id: string): { rating: number | null; hiddenRating?: number | null } {
  return besideName(readable(store, id) ? ratingOf(ratings, id) : null, store.ratingHiddenOf(id));
}

/** How many rated games a player has behind their rating, as `ratings.games_played` counts them: last season's too. */
function gamesPlayedOf(ratings: ClubRatings, id: string): number {
  return (ratings.current.get(id)?.games ?? 0) + (lastSeasonStanding(id)?.games ?? 0);
}

/**
 * A player on a board as the Supabase store reads them: the rating beside their name, and whether
 * it has settled, by the same count of rated games, where the viewer may read the row.
 */
export function boardRating(store: DemoStore, ratings: ClubRatings, id: string): { rating: number | null; settled?: true } {
  const { rating } = ratingShown(store, ratings, id);
  return readable(store, id) && ratingSettled(gamesPlayedOf(ratings, id)) ? { rating, settled: true } : { rating };
}

/** What a game did to each player's rating, without a side the viewer may not read. */
export function changeShown(
  store: DemoStore,
  change: { white: number; black: number },
  white: string,
  black: string,
): { white: number | null; black: number | null } {
  return { white: readable(store, white) ? change.white : null, black: readable(store, black) ? change.black : null };
}

/**
 * The rating as the profile shows it. Someone who was here last season (last-season.ts) has those
 * rated games behind the number too, and a rating that had a season to settle before this one.
 * Their last rated games are the history's, oldest first, as rating_history gives them.
 */
export function ratingRecord(store: DemoStore, userId: string, ratings: ClubRatings, now: Date): ClubRatingRecord {
  const before = lastSeasonStanding(userId);
  const deviation = ratings.current.get(userId)?.deviation ?? startingDeviation(store, userId);
  const recent = gamesOf(store, userId, now, ratings)
    .flatMap(({ rating, night }) => (rating === null ? [] : [{ ...rating, night: { id: night.id, startsAt: night.startsAt } }]))
    .slice(0, RECENT_GAMES)
    .reverse();
  return {
    rating: ratingOf(ratings, userId),
    gamesPlayed: gamesPlayedOf(ratings, userId),
    provisional: isProvisional(Math.min(deviation, before?.deviation ?? Infinity)),
    recent,
  };
}

/**
 * Every final game a player has had, newest first, as the database's my_game_history() lists them:
 * tonight's, the season's past nights, then last season's. Byes and forfeits are among
 * them, with no rating change. Each rated game's rating before and after is strung backwards from
 * the rating as it stands, so the list runs on from game to game.
 */
export function gamesOf(store: DemoStore, userId: string, now: Date, ratings = clubRatings(store, now)): HistoryGame[] {
  const games: HistoryGame[] = [];
  let rating = ratingOf(ratings, userId);

  const add = (
    night: Night,
    season: HistoryGame["season"],
    rounds: readonly DemoRound[],
    idOf: (round: number, board: number, section?: number) => string,
    changeOf: (gameId: string) => { white: number; black: number } | undefined,
  ) => {
    for (const round of [...rounds].reverse()) {
      for (const board of [...round.boards].reverse()) {
        if (board.status !== "final" || board.result === null) continue;
        if (board.white !== userId && board.black !== userId) continue;
        const colour = board.white === userId ? ("white" as const) : ("black" as const);
        const opponent = colour === "white" ? board.black : board.white;
        const gameId = idOf(round.number, board.board, round.section);
        const change = changeOf(gameId)?.[colour];
        // What the room called the board's section: a rating section's label, or the quad.
        const section =
          board.section !== undefined && night.splitRating !== undefined
            ? nightSections(night.splitRating)[board.section - 1]?.label
            : board.quad !== undefined
              ? `Quad ${board.quad}`
              : undefined;
        games.push({
          ...(section !== undefined ? { section } : {}),
          gameId,
          night: { id: night.id, name: night.name, startsAt: night.startsAt },
          season,
          round: round.number,
          colour,
          opponent: opponent === null ? null : { userId: opponent, displayName: store.nameOf(opponent) },
          result: board.result,
          kind: "regular",
          rating: change === undefined ? null : { before: rating - change, after: rating },
        });
        if (change !== undefined) rating -= change;
      }
    }
  };

  const thisSeason = { id: DEMO_SEASON_ID, name: store.state.seasonEdits.name ?? demoSeason(now).name };
  const tonight = demoNight(store.state.night, now);
  // Tonight is in the Ladder season while it is a Ladder night.
  const ladder = ladderPastNight(store, now);
  const ladderSeason = { id: DEMO_LADDER_SEASON_ID, name: demoLadderSeason(now).name };
  if (tonight) {
    add(store.asSeen({ ...tonight, ...store.state.nightEdits }), ladder ? ladderSeason : thisSeason, store.state.rounds, demoGameId, (id) =>
      ratings.changes.get(id),
    );
  }
  // Rated after Swiss night 3, which started at the same time, so listed before it.
  if (ladder) add(ladder.night, ladderSeason, ladder.rounds, (round, board) => pastGameId(ladder.night.id, round, board), (id) => ratings.changes.get(id));
  for (const past of [...demoPastNights(now)].reverse()) {
    add(past.night, thisSeason, past.rounds, (round, board) => pastGameId(past.night.id, round, board), (id) => ratings.changes.get(id));
  }
  const lastSeason = demoLastSeason(now);
  for (const past of [...demoLastSeasonNights(now)].reverse()) {
    add(past.night, { id: lastSeason.id, name: lastSeason.name }, past.rounds, (round, board) => pastGameId(past.night.id, round, board), lastSeasonChange);
  }
  return games;
}

/**
 * One page of a player's history, narrowed as the database narrows it: a season, and the club's
 * days a night started on, both ends counted in. The seasons to narrow by are the two with games
 * in them.
 */
export function historyPage(store: DemoStore, userId: string, query: HistoryQuery, now: Date): HistoryPage {
  const matching = gamesOf(store, userId, now).filter((game) => {
    const day = clubDate(new Date(game.night.startsAt));
    return (
      (query.season === null || game.season?.id === query.season) &&
      (query.from === null || day >= query.from) &&
      (query.to === null || day <= query.to)
    );
  });
  const games = matching.slice((query.page - 1) * HISTORY_PAGE_SIZE, query.page * HISTORY_PAGE_SIZE);
  const lastSeason = demoLastSeason(now);
  return {
    games,
    // As the database answers: the count rides on the rows, so a page past the last one has none.
    total: games.length === 0 ? 0 : matching.length,
    seasons: [
      ...(ladderPastNight(store, now) ? [{ id: DEMO_LADDER_SEASON_ID, name: demoLadderSeason(now).name }] : []),
      { id: DEMO_SEASON_ID, name: store.state.seasonEdits.name ?? demoSeason(now).name },
      { id: lastSeason.id, name: lastSeason.name },
    ],
  };
}
