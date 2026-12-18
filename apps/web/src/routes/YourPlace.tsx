// Around a table of a night or a season: the player's own place in a small card above a long
// table, with a way straight to their row, and what the table's marks and order mean folded under
// it, so the same paragraphs don't run on under every table.
import type { ReactNode } from "react";
import { formatPoints, ordinal, pointsWord } from "../events/events";
import { Tiles, type Tile } from "../lib/Tiles";

/** Past this many rows a table runs well off a phone's screen, and the card is worth its room. */
const LONG_TABLE = 10;

/** One row of a table, as far as the card needs it: where, on how many points, and the games behind them. */
export interface PlaceRow {
  userId: string;
  place: number;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  /** A season's row has it, and the card then leads with it. */
  nightsPlayed?: number;
}

/**
 * The card above a table of more than ten rows that has the player in it: their place, large
 * in the display face ("22nd"), "You, of 32 players", their points and games ("2 pts · 2W 0D 3L"),
 * and "Your row" at the right, which brings the player's row (`rowId`, which the table gives that
 * row, with tabIndex -1) into view and puts the keyboard and the screen reader on it. The table
 * itself stays open: people come to read it. Nothing at all for a short table, or one the player is
 * not in.
 *
 * Above a season's table (a row with `nightsPlayed`) the card leads with the player's own season
 * instead: "3 nights", then "15 games: 1 won, 7 drawn, 7 lost", and the place and points as a small
 * line under them ("23rd of 40 · 66 pts"). A season ranks everyone who ever came, and a first-timer
 * should see what they've played before where that puts them.
 */
export function YourPlace({ rows, me, rowId }: { rows: readonly PlaceRow[]; me: string; rowId: string }) {
  const mine = rows.find((row) => row.userId === me);
  if (!mine || rows.length <= LONG_TABLE) return null;
  const jump = () => {
    const row = document.getElementById(rowId);
    if (!row) return;
    // Centred, so the rows around it show too: who is just above and just below.
    row.scrollIntoView({ block: "center" });
    row.focus({ preventScroll: true });
  };
  const { wins, draws, losses, nightsPlayed } = mine;
  const games = wins + draws + losses;
  // The player's numbers as tiles, where a card spent three lines on them. A season's
  // lead with the player's own season, their nights and their games, and the place and the points
  // come after; a night's lead with the place. The record is the table's shorthand
  // on the screen, won, drawn and lost, and a screen reader hears the words.
  const place: Tile = { name: "Place", figure: ordinal(mine.place), of: `of ${rows.length}`, said: `${ordinal(mine.place)} of ${rows.length} players` };
  const points: Tile = { name: "Points", figure: formatPoints(mine.points), said: pointsWord(mine.points) };
  const record: Tile = { name: "W D L", figure: `${wins}-${draws}-${losses}`, said: `${wins} won, ${draws} drawn, ${losses} lost` };
  const tiles: Tile[] =
    nightsPlayed === undefined
      ? [place, points, record]
      : [
          { name: nightsPlayed === 1 ? "Meetup" : "Meetups", figure: String(nightsPlayed), of: `${games} ${games === 1 ? "game" : "games"}`, said: `${nightsPlayed} ${nightsPlayed === 1 ? "meetup" : "meetups"}, ${games} ${games === 1 ? "game" : "games"}` },
          record,
          place,
          points,
        ];
  return (
    <div className="your-place">
      <Tiles tiles={tiles} label="You" />
      {/* The space outside the span, so the button's name reads "Jump to Your row". */}
      <button type="button" className="button button-quiet" onClick={jump}>
        <span className="visually-hidden">Jump to</span> Your row
      </button>
    </div>
  );
}

/**
 * What a table's marks and order mean, folded behind one row under it. The night's table
 * calls the row "How ties are broken", as the club's design asks; a table whose notes say nothing
 * about ties keeps "How this table works".
 */
export function HowThisTableWorks({ summary = "How this table works", children }: { summary?: string; children: ReactNode }) {
  return (
    <details className="earlier table-notes">
      <summary className="label">{summary}</summary>
      {children}
    </details>
  );
}
