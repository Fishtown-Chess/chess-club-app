// A player's game history as the profile shows it: every game they have had, a page at a
// time, newest first, narrowed by a season and by days. The database pages, orders and filters
// (my_game_history()); what is here is how a game reads from the player's side, and how the
// filters and the page are kept in the address. No React and no Supabase, so it is tested on its own.
import type { BoardResult } from "../events/events";
import { clubTimeToIso } from "../organize/organize";

/** How many games a page holds: four nights of five rounds. */
export const HISTORY_PAGE_SIZE = 20;

/** One game of the player's, from their side of the board: any final game, rated or not. */
export interface HistoryGame {
  gameId: string;
  night: { id: string; name: string; startsAt: string };
  /** Null for a night that is in no season. */
  season: { id: string; name: string } | null;
  round: number;
  colour: "white" | "black";
  /** Null for the bye: nobody sat across the board. A removed player is their placeholder. */
  opponent: { userId: string; displayName: string } | null;
  /** As the database writes it: `+/-` is a win for White by forfeit, and also the bye. */
  result: BoardResult;
  /** Only a regular game is rated. */
  kind: "regular" | "tiebreak" | "casual";
  /**
   * The player's rating before and after the game, as rating_history has them now: a replay
   * rewrites them. Null when the game moved no rating: a bye, a forfeit, a game of
   * another kind.
   */
  rating: { before: number; after: number } | null;
  /**
   * What the room called the section the game was in: "Open" or "Under 1000" on a Swiss night
   * in rating sections, the quad on a Ladder night. Left out for a
   * night of one section.
   */
  section?: string;
}

/** The section a player played in on a night, from its games: a player stays in one all night. Null for a night of one. */
export function sectionOfNight(games: readonly Pick<HistoryGame, "section">[]): string | null {
  return games.find((game) => game.section !== undefined)?.section ?? null;
}

/**
 * How a game went for the player: played to a result, the bye, a bye they asked for,
 * or decided by who did not come.
 */
export type HistoryOutcome = "won" | "drew" | "lost" | "bye" | "requested-bye" | "forfeit-won" | "forfeit-lost" | "neither-came";

export function outcomeOf(game: Pick<HistoryGame, "result" | "colour" | "opponent">): HistoryOutcome {
  // A bye has nobody across the board. The one the player asked for is written 1/2-1/2, its mark.
  if (game.opponent === null) return game.result === "1/2-1/2" ? "requested-bye" : "bye";
  switch (game.result) {
    case "1/2-1/2":
      return "drew";
    case "-/-":
      return "neither-came";
    case "1-0":
      return game.colour === "white" ? "won" : "lost";
    case "0-1":
      return game.colour === "black" ? "won" : "lost";
    case "+/-":
      return game.colour === "white" ? "forfeit-won" : "forfeit-lost";
    case "-/+":
      return game.colour === "black" ? "forfeit-won" : "forfeit-lost";
  }
}

// The words the night's table uses for the same things (NightTables.tsx).
const OUTCOME_WORDS: Record<HistoryOutcome, string> = {
  won: "Won",
  drew: "Drew",
  lost: "Lost",
  bye: "Bye",
  "requested-bye": "Bye, by request",
  "forfeit-won": "Bye: the opponent didn't come",
  "forfeit-lost": "Not there",
  "neither-came": "Neither came",
};

/** Whether the game was played across a board, as opposed to the bye or a forfeit. */
const played = (outcome: HistoryOutcome) => outcome === "won" || outcome === "drew" || outcome === "lost";

/**
 * "Won", "Not there", "Bye": how the game went, in the list's words. A game played to a
 * result that was not rated, a tiebreak or a casual one, says so, since it has no change beside it.
 */
export function outcomeWords(game: Pick<HistoryGame, "result" | "colour" | "opponent" | "kind">): string {
  const outcome = outcomeOf(game);
  const words = OUTCOME_WORDS[outcome];
  return played(outcome) && game.kind !== "regular" ? `${words}, not rated` : words;
}

/** What the game did to the player's rating, in whole points. Null when it moved nothing. */
export function ratingChange(game: Pick<HistoryGame, "rating">): number | null {
  return game.rating === null ? null : game.rating.after - game.rating.before;
}

/** The games grouped by night, in the order they came: newest night first, each night's games newest first. */
export function byNight<Game extends Pick<HistoryGame, "night">>(games: readonly Game[]): { night: Game["night"]; games: Game[] }[] {
  const groups: { night: Game["night"]; games: Game[] }[] = [];
  for (const game of games) {
    const group = groups.find((candidate) => candidate.night.id === game.night.id);
    if (group) group.games.push(game);
    else groups.push({ night: game.night, games: [game] });
  }
  return groups;
}

/** What narrows the history. Days are calendar days in the club's time, YYYY-MM-DD, both counted in. */
export interface HistoryFilters {
  season: string | null;
  from: string | null;
  to: string | null;
}

/** The filters and the page: everything the address keeps, so a reload shows the same games. */
export interface HistoryQuery extends HistoryFilters {
  /** From 1, the newest games. */
  page: number;
}

/** One page of the history, as a store answers. */
export interface HistoryPage {
  games: HistoryGame[];
  /** How many games match the filters, on every page. Nought when the page is past the last one. */
  total: number;
  /** Every season there is to narrow by, newest first. */
  seasons: { id: string; name: string }[];
}

export const NO_FILTERS: HistoryFilters = { season: null, from: null, to: null };

export function hasFilters(filters: HistoryFilters): boolean {
  return filters.season !== null || filters.from !== null || filters.to !== null;
}

/** A season's id is a uuid. Anything else in the address would be refused by the database, so it is dropped here. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A real calendar day, written YYYY-MM-DD. */
export function isDay(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** The furthest page the address may name: far past any history, and still a number the database takes. */
const LAST_PAGE_ALLOWED = 100_000;

/**
 * The filters and page an address asks for: `?season=<id>&from=2026-09-01&to=2026-11-30&page=2`.
 * Anything missing or malformed is left out, so a mistyped address shows more games, never an error.
 */
export function readHistoryQuery(params: URLSearchParams): HistoryQuery {
  const season = params.get("season");
  const from = params.get("from");
  const to = params.get("to");
  const page = params.get("page");
  const number = page !== null && /^\d{1,9}$/.test(page) ? Number(page) : 1;
  return {
    season: season !== null && UUID.test(season) ? season : null,
    from: from !== null && isDay(from) ? from : null,
    to: to !== null && isDay(to) ? to : null,
    page: Math.min(Math.max(number, 1), LAST_PAGE_ALLOWED),
  };
}

/**
 * The address for these filters and this page, as a search string: "" for everything, newest first.
 * Whatever else the address held is kept.
 */
export function historySearch(params: URLSearchParams, query: HistoryQuery): string {
  const next = new URLSearchParams(params);
  const set = (name: string, value: string | null) => {
    if (value === null) next.delete(name);
    else next.set(name, value);
  };
  set("season", query.season);
  set("from", query.from);
  set("to", query.to);
  set("page", query.page > 1 ? String(query.page) : null);
  const search = next.toString();
  return search === "" ? "" : `?${search}`;
}

/** How many pages hold that many games. At least one, so "page 1 of 1" is never "of 0". */
export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));
}

/** The day after a calendar day, YYYY-MM-DD. */
function dayAfter(day: string): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
}

/**
 * The days as the instants the database compares a night's start with: from the first moment of
 * the first day, to before the first moment of the day after the last, both on the club's clock.
 * A night that starts at 7 PM in Rookwood is on that day, though it is already tomorrow in UTC.
 */
export function dayRange(from: string | null, to: string | null): { from: string | null; before: string | null } {
  return {
    from: from === null ? null : clubTimeToIso(from, "00:00"),
    before: to === null ? null : clubTimeToIso(dayAfter(to), "00:00"),
  };
}

/**
 * The line above the list: how many games there are, or which of them these are, or why there are
 * none. Copy follows design/design-system/README.md: an empty state says what will turn up and when.
 */
export function historySummary(page: Pick<HistoryPage, "games" | "total">, query: HistoryQuery): string {
  if (page.games.length === 0) {
    if (query.page > 1) return "Nothing this far back.";
    if (hasFilters(query)) return "No games match. Try another season or other days.";
    return "No games yet. Each one shows up here once its result is final.";
  }
  if (page.total <= HISTORY_PAGE_SIZE) return `${page.total} ${page.total === 1 ? "game" : "games"}.`;
  const first = (query.page - 1) * HISTORY_PAGE_SIZE + 1;
  return `Games ${first} to ${first + page.games.length - 1} of ${page.total}.`;
}
