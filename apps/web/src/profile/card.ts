// A player card anyone can open: a player's club rating, a line of it night by
// night, their record, their seasons and every game. What the card is made of, how the record adds
// up, and who may see the rating, live here, with no React and no Supabase, so they are tested on
// their own.
import type { BoardResult } from "../events/events";
import { outcomeOf, type HistoryGame } from "./history";
import type { NightPoint } from "./trend";

/** How many games the card's list adds at a time: the first fifty, then "Show more". */
export const CARD_PAGE_SIZE = 50;

/** A player's club rating as the card shows it. */
export interface CardRating {
  /** Null before the database has made the rating. */
  rating: number | null;
  /** Rated games the rating rests on. */
  gamesPlayed: number;
  /** Still finding the player's level. */
  provisional: boolean;
}

/** One column of the record: games played to a result with one colour, or with either. */
export interface RecordLine {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** The sum of each of those games' rating changes, in whole points. */
  change: number;
}

/**
 * The record table: games played to a result, in total and by colour. Byes and forfeits are
 * not games and move no rating, so they are counted apart, underneath.
 */
export interface PlayerRecord {
  total: RecordLine;
  white: RecordLine;
  black: RecordLine;
  /** The bye, and a bye the player asked for. */
  byes: number;
  /** The opponent didn't come: a bye too, and said so. */
  opponentAbsent: number;
  /** The player wasn't there, or neither was. */
  absent: number;
}

/** One season the player took part in: their place in its table, their points and their nights. */
export interface CardSeason {
  season: { id: string; name: string; startsOn: string };
  place: number;
  points: number;
  nightsPlayed: number;
}

/** The card, as a store reads it, before it is shown to anyone (see shownTo). */
export interface PlayerCard {
  player: {
    userId: string;
    /** A removed player is their placeholder, "Former player 3". */
    displayName: string;
    removed: boolean;
  };
  /** The player hid their rating from other players. */
  ratingHidden: boolean;
  /** Null when the viewer may not read it: the database gives them no row. */
  rating: CardRating | null;
  /** The line, night by night, oldest first. Empty when the rating is hidden from the viewer. */
  nights: NightPoint[];
  record: PlayerRecord;
  /** The latest first. */
  seasons: CardSeason[];
  /** How many final games the player has had, byes and forfeits too: "All games · 222". */
  gameCount: number;
}

/** One game on the card: a game of the profile's history, with the opponent's rating at the time. */
export interface CardGame extends HistoryGame {
  /**
   * The opponent's rating before the same game, from their own rating_history line. Null for the
   * bye, a game that moved no rating, and an opponent who hid theirs.
   */
  opponentRating: number | null;
  /** The player's place and points that night, from its table. Null until the night is closed. */
  nightResult: { place: number; points: number } | null;
}

/** One stretch of the games, newest first, and how many there are in all. */
export interface CardGamesPage {
  games: CardGame[];
  total: number;
}

/** Who is looking at the card. */
export interface Viewer {
  userId: string;
  /** An organizer or an admin, who read every rating to run a night. */
  staff: boolean;
}

/**
 * Whether the viewer may see the player's rating: always their own, always for staff, and anyone's
 * the player has not hidden. The one place the card decides it: the number,
 * the line, the record's rating changes and each game's change all follow it.
 */
export function mayReadRating(card: Pick<PlayerCard, "player" | "ratingHidden">, viewer: Viewer): boolean {
  return !card.ratingHidden || viewer.staff || viewer.userId === card.player.userId;
}

/** The card as the viewer sees it, `hidden` when the rating is not theirs to see. */
export interface ShownCard extends PlayerCard {
  hidden: boolean;
}

/**
 * The card for this viewer. With the rating hidden from them, the number, the line and every rating
 * change are taken out, whatever the store read: the database already gives them none, and this
 * keeps it so for any store. The screen then says "Rating hidden" where they were.
 */
export function shownTo(card: PlayerCard, viewer: Viewer): ShownCard {
  if (mayReadRating(card, viewer)) return { ...card, hidden: false };
  const unmoved = (line: RecordLine): RecordLine => ({ ...line, change: 0 });
  return {
    ...card,
    hidden: true,
    rating: null,
    nights: [],
    record: { ...card.record, total: unmoved(card.record.total), white: unmoved(card.record.white), black: unmoved(card.record.black) },
  };
}

/** A game as the viewer sees it: with the card's rating hidden from them, no change beside it. */
export function gameShown(game: CardGame, hidden: boolean): CardGame {
  return hidden ? { ...game, rating: null } : game;
}

/** A final game as the record counts it. `change` is null when it moved no rating. */
export interface RecordGame {
  colour: "white" | "black";
  /** Null for the bye. */
  opponent: unknown;
  result: BoardResult;
  change: number | null;
}

const emptyLine = (): RecordLine => ({ games: 0, wins: 0, draws: 0, losses: 0, change: 0 });

/**
 * The record from a player's final games: won, drew and lost in total and by colour, with
 * the sum of each one's rating change, and the byes and forfeits apart. Total is White and Black
 * added together, so the columns always add up.
 */
export function recordOf(games: readonly RecordGame[]): PlayerRecord {
  const white = emptyLine();
  const black = emptyLine();
  let byes = 0;
  let opponentAbsent = 0;
  let absent = 0;
  for (const game of games) {
    const outcome = outcomeOf({ result: game.result, colour: game.colour, opponent: game.opponent === null ? null : { userId: "", displayName: "" } });
    if (outcome === "bye" || outcome === "requested-bye") byes += 1;
    else if (outcome === "forfeit-won") opponentAbsent += 1;
    else if (outcome === "forfeit-lost" || outcome === "neither-came") absent += 1;
    else {
      const line = game.colour === "white" ? white : black;
      line.games += 1;
      if (outcome === "won") line.wins += 1;
      else if (outcome === "drew") line.draws += 1;
      else line.losses += 1;
      line.change += game.change ?? 0;
    }
  }
  const total: RecordLine = {
    games: white.games + black.games,
    wins: white.wins + black.wins,
    draws: white.draws + black.draws,
    losses: white.losses + black.losses,
    change: white.change + black.change,
  };
  return { total, white, black, byes, opponentAbsent, absent };
}

/** "50%": a share of the games, rounded. Nothing for a column with no games. */
export function percentOf(count: number, games: number): string | null {
  return games === 0 ? null : `${Math.round((count / games) * 100)}%`;
}

/** What a season's table orders a player by. */
export interface PlaceLine {
  points: number;
  nightsPlayed: number;
}

/**
 * A player's place in a season's table, as the Season page counts it (seasonPlaces): more points
 * first, then the more meetups played, and players level on both share the place of the first of them.
 */
export function seasonPlace(mine: PlaceLine, everyone: readonly PlaceLine[]): number {
  return everyone.filter((other) => other.points > mine.points || (other.points === mine.points && other.nightsPlayed > mine.nightsPlayed)).length + 1;
}

/** "Rating hidden": what the card says in place of a number the viewer may not see. */
export const RATING_HIDDEN = "Rating hidden";

/**
 * Under the number, how many rated games it rests on, and that it is still settling while it is.
 * The player reads it as "you"; anyone else reads it plainly.
 */
export function ratingNote(rating: CardRating, you: boolean): string {
  const { gamesPlayed, provisional } = rating;
  if (gamesPlayed === 0) return you ? "No rated games yet. Your first game here sets it moving." : "No rated games yet.";
  const games = `${gamesPlayed} rated ${gamesPlayed === 1 ? "game" : "games"}`;
  if (provisional) return you ? `Still settling after ${games}, so each game moves it further for now.` : `Still settling, from ${games}.`;
  return `From ${games}.`;
}

/** "won", "drew", "lost": the result in full, for a screen reader beside W, D or L. */
const RESULT_WORDS = { W: "won", D: "drew", L: "lost" } as const;

/**
 * How a game on the card reads: W, D or L for a game played to a result, with the word for a
 * screen reader; and for the rest, the words the profile's list uses ("Bye", "Not there").
 */
export function cardResult(game: Pick<HistoryGame, "result" | "colour" | "opponent">): { letter: "W" | "D" | "L"; words: string } | null {
  const outcome = outcomeOf(game);
  if (outcome === "won") return { letter: "W", words: RESULT_WORDS.W };
  if (outcome === "drew") return { letter: "D", words: RESULT_WORDS.D };
  if (outcome === "lost") return { letter: "L", words: RESULT_WORDS.L };
  return null;
}

/** A player's id in an address is a uuid. Anything else is nobody's card, and is not asked for. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isPlayerId(text: string): boolean {
  return UUID.test(text);
}

/** Where a player's card is. */
export function playerPath(userId: string): string {
  return `/players/${userId}`;
}

/** Where a season's table is, with the player's row marked. */
export function seasonPathFor(seasonId: string, userId: string): string {
  return `/season/${seasonId}?player=${userId}`;
}
