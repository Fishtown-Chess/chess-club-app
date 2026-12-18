// The demo's player cards: any made-up player's card, from the same games the
// profile's history lists (ratings.ts), as the database's reads would give them to the viewer.
import type { EventStore } from "../events/events";
import { seasonPlaces } from "../events/season";
import { CARD_PAGE_SIZE, recordOf, type CardGamesPage, type CardSeason, type PlayerCard } from "../profile/card";
import { ratingChange, type HistoryGame } from "../profile/history";
import { nightPoints } from "../profile/trend";
import { demoName, demoPastNights, demoNight, DEMO_SEASON_ID } from "./demo-night";
import { DEMO_LAST_SEASON_ID, demoLastSeasonNights } from "./last-season";
import { personById } from "./personas";
import { clubRatings, gamesOf, ratingRecord, readable, type ClubRatings } from "./ratings";
import type { DemoStore } from "./store";

/** Whether the demo has such a player: a persona, or one of the seed's. */
function exists(userId: string): boolean {
  return personById(userId) !== undefined || demoName(userId) !== null;
}

/**
 * A player's card as the database's reads give it to the viewer: with a rating they may not read,
 * no rating row, no history and no changes, as the policies leave them.
 */
export async function demoCard(
  store: DemoStore,
  seasons: Pick<EventStore, "loadSeason">,
  userId: string,
  now: Date,
): Promise<PlayerCard | null> {
  if (!exists(userId)) return null;
  const ratings = clubRatings(store, now);
  const games = gamesOf(store, userId, now, ratings);
  const may = readable(store, userId);
  const record = ratingRecord(store, userId, ratings, now);
  const theirs: CardSeason[] = [];
  for (const seasonId of [DEMO_SEASON_ID, DEMO_LAST_SEASON_ID]) {
    const table = await seasons.loadSeason(seasonId);
    const row = table ? seasonPlaces(table.standings).find((standing) => standing.userId === userId) : undefined;
    if (table && row) {
      theirs.push({
        season: { id: table.season.id, name: table.season.name, startsOn: table.season.startsOn },
        place: row.place,
        points: row.points,
        nightsPlayed: row.nightsPlayed,
      });
    }
  }
  return {
    player: { userId, displayName: store.nameOf(userId), removed: false },
    ratingHidden: store.ratingHiddenOf(userId),
    rating: may ? { rating: record.rating, gamesPlayed: record.gamesPlayed, provisional: record.provisional } : null,
    // Oldest first, in the order the ratings applied: the history is newest first.
    nights: may ? nightPoints([...games].reverse().flatMap((game) => (game.rating ? [{ night: game.night, after: game.rating.after }] : []))) : [],
    record: recordOf(
      games.map((game) => ({ colour: game.colour, opponent: game.opponent, result: game.result, change: may ? ratingChange(game) : null })),
    ),
    seasons: theirs.sort((a, b) => b.season.startsOn.localeCompare(a.season.startsOn)),
    gameCount: games.length,
  };
}

/** Each closed night's table, by night and player: their place and points, as close-night wrote them. */
function nightTables(store: DemoStore, now: Date): Map<string, Map<string, { place: number; points: number }>> {
  const tables = new Map<string, Map<string, { place: number; points: number }>>();
  for (const past of [...demoPastNights(now), ...demoLastSeasonNights(now)]) {
    tables.set(past.night.id, new Map(past.results.map((result) => [result.id, { place: result.place, points: result.points }])));
  }
  const tonight = demoNight(store.state.night, now);
  if (tonight && store.state.closedResults) {
    tables.set(tonight.id, new Map(store.state.closedResults.map((result) => [result.userId, { place: result.place, points: result.gamePoints }])));
  }
  return tables;
}

/** The opponent's rating before a game, from their own history: never beside a hidden one's name. */
function opponentRatingOf(store: DemoStore, game: HistoryGame, now: Date, ratings: ClubRatings, cache: Map<string, HistoryGame[]>): number | null {
  const opponent = game.opponent?.userId;
  if (opponent === undefined || store.ratingHiddenOf(opponent)) return null;
  const theirs = cache.get(opponent) ?? gamesOf(store, opponent, now, ratings);
  cache.set(opponent, theirs);
  return theirs.find((other) => other.gameId === game.gameId)?.rating?.before ?? null;
}

/** The next CARD_PAGE_SIZE of a player's games, newest first, as player_game_history() gives them. */
export function demoCardGames(store: DemoStore, userId: string, offset: number, now: Date): CardGamesPage {
  const ratings = clubRatings(store, now);
  const all = gamesOf(store, userId, now, ratings);
  const may = readable(store, userId);
  const tables = nightTables(store, now);
  const cache = new Map<string, HistoryGame[]>();
  const games = all.slice(offset, offset + CARD_PAGE_SIZE).map((game) => ({
    ...game,
    rating: may ? game.rating : null,
    opponentRating: opponentRatingOf(store, game, now, ratings, cache),
    nightResult: tables.get(game.night.id)?.get(userId) ?? null,
  }));
  // As the database answers: the count rides on the rows, so a page past the last one has none.
  return { games, total: games.length === 0 ? 0 : all.length };
}
