// What a night looks like in tables: a round's boards, and the night's standings. The
// Tonight screen shows them while the night is played, and the past night's page once it is over.
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  formatPoints,
  isRequestedBye,
  metBefore,
  nightStandings,
  ordinal,
  resultLabel,
  resultNote,
  roundInSection,
  sectionsOf,
  sectionStandings,
  tableHasStarted,
  tableIsUnsettled,
  timeOddsOn,
  withRating,
  type Board,
  type BoardPlayer,
  type Night,
  type Round,
  type RoundOutcome,
  type StandingRow,
  type Tonight,
  yourFinish,
} from "../events/events";
import { closedQuads, nightNameOf, quadBoards, QUAD_MOVE_WORDS, yourQuadFinish, type ClosedQuad } from "../ladder/ladder";
import { PlayerLink } from "../lib/PlayerLink";
import { WORTH_HIDING } from "./TonightParts";
import { changedLines } from "./your-game";
import { HowThisTableWorks, YourPlace } from "./YourPlace";

/**
 * A board's result, in the middle of its row. A settled result is plain. One a player says is
 * wrong, or a report from before that still waiting, is dimmed, with a dashed tag
 * under it, "disputed" or "waiting", which a screen reader reads after the score; on the player's
 * own board the tag is red, the only red word on the list. A dispute from before reports were final at once is
 * labelled "Disputed" in place of the score, so it has no tag.
 */
function ResultCell({ board, played }: { board: Board; played: boolean }) {
  // A casual night's game has no result: once the night is over the row says only that the two played.
  if (played) return <span className="board-result">played</span>;
  const note = board.status === "flagged" ? null : resultNote(board);
  const settled = board.black !== null && board.status === "final" && note === null;
  return (
    <span className={settled ? "board-result settled" : "board-result"}>
      {resultLabel(board)}
      {note && (
        <span className="board-result-note">
          <span className="visually-hidden">, </span>
          {note}
        </span>
      )}
    </span>
  );
}

/** The smallest a name on the boards list is set, to keep a long word whole: rule 6. */
const SMALLEST_NAME_PX = 13;

/**
 * Keeps a name's words whole on a board's side. A name breaks between its words;
 * when one word is wider than the side, the name is set smaller, down to 13px, until it fits; if
 * it still does not, its side takes three fifths of the row's names in place of half; and only a
 * word too wide even then is broken inside. Whether it fits is the browser's to say, so the
 * side is measured once drawn, with breaks inside words turned off, and again whenever its width
 * changes: the window turns, or a folded list opens and the side has a width at last.
 */
function useWholeWords(text: string) {
  const side = useRef<HTMLSpanElement>(null);
  const name = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const box = side.current;
    const words = name.current;
    if (!box || !words) return;
    // A word too wide for its side even at 13px borrows from the other side of the row. It keeps
    // what it borrowed (until the name changes), so the two sides never take turns.
    const row = box.parentElement;
    const wide = box.classList.contains("board-white") ? "white-wide" : "black-wide";
    const fit = () => {
      words.style.fontSize = "";
      box.classList.add("whole-words");
      const over = box.scrollWidth / Math.max(1, box.clientWidth);
      const size = parseFloat(getComputedStyle(words).fontSize);
      if (over > 1 && size > 0) {
        words.style.fontSize = `${Math.max(SMALLEST_NAME_PX, Math.floor((size / over) * 10) / 10)}px`;
        if (size / over < SMALLEST_NAME_PX) row?.classList.add(wide);
      }
      box.classList.remove("whole-words");
    };
    fit();
    // Only a change of width: setting the name smaller changes the side's height, not its width.
    let width = box.clientWidth;
    const watch =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (box.clientWidth === width) return;
            width = box.clientWidth;
            fit();
          });
    watch?.observe(box);
    return () => watch?.disconnect();
  }, [text]);
  return { side, name };
}

/**
 * One side of a board: the name, "(you)", and the club rating under it in mono. The colour
 * is where it sits, White on the left and Black on the right, and said in words to a screen
 * reader. The name is isolated, so one written right to left keeps to its own side.
 */
function Side({ player, colour, me }: { player: BoardPlayer; colour: "White" | "Black"; me: string }) {
  const { side, name } = useWholeWords(player.displayName);
  return (
    <span ref={side} className={colour === "White" ? "board-side board-white" : "board-side board-black"}>
      <span className="visually-hidden">{colour}: </span>
      {/* The name opens the player's card. */}
      <PlayerLink userId={player.userId}>
        <bdi ref={name}>{player.displayName}</bdi>
      </PlayerLink>
      {player.userId === me && <span className="muted"> (you)</span>}
      {player.rating !== null && (
        <>
          {" "}
          <span className="board-rating">{player.rating}</span>
        </>
      )}
    </span>
  );
}

/**
 * Every board of a round, from the top: White's name on the left, the result in the middle
 * and Black's name on the right, with the player's own board marked. While a result on it is still
 * inside its window, one line under the list says what the dimmed scores are.
 *
 * `over`: an earlier round, or a closed night's. Nothing on it is live or waiting on the player, so
 * their board keeps its marking with an edge of paper, not red (rule 2).
 *
 * `played`: a closed casual night's list of who played whom. Each row reads "Ann played Ben".
 *
 * `first`: a long list shows that many games, and every game of the player's own, with a quiet
 * "Show all 64 games" under them, as the lists of names do. The rest are in the
 * page all along, hidden.
 */
export function Boards({
  round,
  rounds,
  me,
  title,
  over = false,
  played = false,
  first,
  timeOddsOf,
}: {
  round: Round;
  /** Every round of the night, so a board whose two players met earlier tonight is marked "Rematch". */
  rounds: readonly Round[];
  me: string;
  title: string;
  over?: boolean;
  played?: boolean;
  /** How many games a long list shows until it is asked for the rest. Left out: every game. */
  first?: number;
  /**
   * The night, on the organizer's list alone: a board the app suggests time odds for is marked
   * "Time odds?" until it has a result. The players' list has no mark; their cards say it.
   */
  timeOddsOf?: Pick<Night, "format" | "timeControl">;
}) {
  const [all, setAll] = useState(false);
  const id = useId();
  const waiting = round.boards.some((board) => resultNote(board) !== null);
  const isMine = (board: Board) => board.white.userId === me || board.black?.userId === me;
  const folds = (board: Board, at: number) => first !== undefined && at >= first && !isMine(board);
  const long = round.boards.filter(folds).length >= WORTH_HIDING;
  return (
    <section className="boards" aria-label={title}>
      <ol id={id}>
        {round.boards.map((board, at) => {
          const mine = isMine(board);
          return (
            // The spaces between the parts are for anything that reads the row as text; a grid
            // lays out none of them. Keyed by the game: at a meetup that kept finding games a
            // board has one game after another.
            <li key={board.gameId} hidden={long && !all && folds(board, at)} className={mine ? (over ? "board mine over" : "board mine") : "board"}>
              <span className="board-number">
                <span className="visually-hidden">Board </span>
                {board.board}
              </span>{" "}
              <Side player={board.white} colour="White" me={me} /> <ResultCell board={board} played={played} />{" "}
              {/* For the odd-room bye, "Bye" in the middle says it on the screen; Black's side is left empty. */}
              {board.black ? (
                <Side player={board.black} colour="Black" me={me} />
              ) : isRequestedBye(board) ? (
                // The player asked to sit the round out. "Sat out" in the middle says
                // so; Black's side says why, on the screen too, so it reads apart from the odd-room bye.
                <span className="board-side board-black muted">Asked to sit this round out</span>
              ) : (
                // Not "a point": a second bye on the same night scores nothing.
                <span className="board-side board-black visually-hidden">Sitting out this round</span>
              )}
              {board.black && metBefore(rounds, round.number, board.white.userId, board.black.userId) && (
                // In words, not colour: these two played earlier tonight and the room had nobody new left.
                <span className="board-rematch">Rematch</span>
              )}
              {timeOddsOf && board.result === null && timeOddsOn(timeOddsOf, board) && (
                // In words: a suggestion the organizer may pass on, never a rule. No ratings named.
                <span className="board-odds">Time odds?</span>
              )}
            </li>
          );
        })}
      </ol>
      {long && (
        <button type="button" className="button button-quiet people-more" aria-expanded={all} aria-controls={id} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${round.boards.length} games`}
        </button>
      )}
      {waiting && (
        <p className="small muted board-key">
          <span className="board-key-final">1-0</span> final · <span className="board-key-dimmed">½-½</span> dimmed, still
          inside its window
        </p>
      )}
    </section>
  );
}

/** Each round at a glance, one character each: won, drew, lost, bye, a bye they asked for, a forfeit either way. */
const MARK: Record<RoundOutcome, string> = {
  win: "W",
  draw: "D",
  loss: "L",
  bye: "B",
  // A round sat out by request: no points, so S for sat out, apart from B.
  "requested-bye": "S",
  // A no-show is an absence, not a forfeit: the player who was there had a bye, the other was not there.
  "forfeit-win": "B",
  "forfeit-loss": "·",
  playing: "·",
  absent: "·",
};

/** The same, for a screen reader. */
const SAID: Record<RoundOutcome, string> = {
  win: "won",
  draw: "drew",
  loss: "lost",
  bye: "a bye",
  "requested-bye": "sat out, as they asked, no points",
  "forfeit-win": "a bye, the opponent didn't come",
  "forfeit-loss": "not there",
  playing: "still playing",
  absent: "not there",
};

/**
 * A disputed game, while the night is played: over, and counting as reported until an organizer
 * settles it. It was marked and said as still being played. In the
 * dashed box, as it can still change.
 */
const DISPUTED_MARK = "?";
const DISPUTED_SAID = "disputed, counts as reported until an organizer settles it";

/**
 * What each mark stands for. The dot is two things while the night is played: a game with no
 * result that counts yet, and a round the player was not in. On a closed night every game has a
 * result, so it is only the second: they arrived after the round was paired, or had left. A closed
 * night has no disputed game either.
 */
const keyFor = (closed: boolean) =>
  `W won, D drew, L lost, B a bye (an odd room, or an opponent who didn't come: the first of a meetup counts as a win, a second scores nothing), S sat out as they asked (no points), ${closed ? "· not in that round" : `${DISPUTED_MARK} disputed, · no result yet, or not in that round`}.`;
/**
 * How swissStandings() breaks ties, in its order (packages/rules/README.md, "Tiebreaks, in plain
 * words"; US Chess rule 34E): Modified Median, Solkoff, Cumulative, Cumulative of
 * Opposition, then the result between the players still level.
 */
const TIES =
  "Ties go first to whoever's opponents scored more, leaving out the least telling one; then counting them all; then to whoever scored earlier in the meetup; then to whoever's opponents did; then to the games between the players still level. A round without a game counts a half for the opponent and nothing for the player. Anyone still level shares the place.";

/** The result between the tied players as a chess table writes a plus score: +1, 0, -1. */
const plusMinus = (value: number) => (value > 0 ? `+${value}` : String(value));

/**
 * The tiebreak columns of a laptop's table, in the order swissStandings() uses them (the
 * paragraph above): what the header says, and how a row's value is written. "Between them" is empty
 * for a player it did not separate.
 */
const TIEBREAK_COLUMNS: readonly { header: string; value: (row: StandingRow) => string }[] = [
  { header: "Median", value: (row) => formatPoints(row.tiebreaks.modifiedMedian) },
  { header: "Solkoff", value: (row) => formatPoints(row.tiebreaks.solkoff) },
  { header: "Cumulative", value: (row) => formatPoints(row.tiebreaks.cumulative) },
  { header: "Opp. cumulative", value: (row) => formatPoints(row.tiebreaks.opponentsCumulative) },
  { header: "Between them", value: (row) => (row.tiebreaks.resultAmongTied === null ? "" : plusMinus(row.tiebreaks.resultAmongTied)) },
];

/**
 * One round of one row, in its own column on a laptop: the round's mark, as the phone shows
 * it under the name, with the dashed waiting box unchanged, and beside it the place of the player
 * they met. A screen reader hears it in words: "won against Priya Raman, 5th".
 */
function RoundCell({ row, index, byId }: { row: StandingRow; index: number; byId: ReadonlyMap<string, StandingRow> }) {
  const outcome = row.rounds[index];
  if (outcome === undefined) return <td className="wide-only night-round" />;
  const disputed = row.disputed?.includes(index + 1) ?? false;
  const waiting = disputed || (row.waiting?.includes(index + 1) ?? false);
  const opponentId = row.opponents[index] ?? null;
  const opponent = opponentId === null ? undefined : byId.get(opponentId);
  const against = opponent ? ` against ${opponent.displayName}, ${ordinal(opponent.place)}` : "";
  // "disputed against Cy, 3rd, counts as reported until an organizer settles it", "drew against Eve, 2nd, still waiting".
  const said = disputed
    ? DISPUTED_SAID.replace("disputed", `disputed${against}`)
    : `${SAID[outcome]}${against}${row.waiting?.includes(index + 1) ? ", still waiting" : ""}`;
  return (
    <td className="wide-only night-round">
      <span className="marks" aria-hidden="true">
        <span {...(waiting ? { className: "waiting" } : {})}>{disputed ? DISPUTED_MARK : MARK[outcome]}</span>
        {opponent && <span className="round-opponent">{opponent.place}</span>}
      </span>
      <span className="visually-hidden">{said}.</span>
    </td>
  );
}

/**
 * A row's games as the card above a long table counts them: a win, a draw or a loss on the
 * board. A bye is none of them, and nor is a no-show, either side, or a game with no result yet.
 */
function recordOf(rounds: readonly RoundOutcome[]) {
  const count = (...kinds: RoundOutcome[]) => rounds.filter((outcome) => kinds.includes(outcome)).length;
  return { wins: count("win"), draws: count("draw"), losses: count("loss") };
}

/** Keep the waiting line in view; only a started table folds away on the organizer's page. */
export function StandingsSoFar({
  rows,
  me,
  folded = false,
  titleShown = true,
  unsettled = false,
  title = "Standings so far",
}: {
  rows: StandingRow[];
  me: string;
  folded?: boolean;
  titleShown?: boolean;
  unsettled?: boolean;
  /** "Standings so far", or on a night in sections each section's: "Standings so far · Open". */
  title?: string;
}) {
  const table = <StandingsTable rows={rows} me={me} title={title} closed={false} titleShown={titleShown} unsettled={unsettled} />;
  if (!folded || !tableHasStarted(rows)) return table;
  return (
    <details className="earlier">
      <summary className="label">{title}</summary>
      {table}
    </details>
  );
}

/**
 * The night's table so far: one, or on a night in sections one for each section, top first, each
 * named for it. Each section is tabled on its own, as the server tables it.
 */
export function NightStandingsSoFar({
  tonight,
  me,
  folded = false,
  titleShown = true,
}: {
  tonight: Tonight;
  me: string;
  folded?: boolean;
  titleShown?: boolean;
}) {
  const unsettled = tableIsUnsettled(tonight);
  const parts = sectionStandings(tonight);
  if (parts === null) return <StandingsSoFar rows={nightStandings(tonight)} me={me} folded={folded} titleShown={titleShown} unsettled={unsettled} />;
  return (
    <>
      {parts.map(({ section, rows }) => (
        <StandingsSoFar
          key={section.number}
          rows={rows}
          me={me}
          folded={folded}
          titleShown={titleShown}
          unsettled={unsettled}
          title={`Standings so far · ${section.label}`}
        />
      ))}
    </>
  );
}

/**
 * A round's boards: as one list, or on a night in sections one list for each section, top first,
 * under its name. The boards keep their numbers, which are the room's tables.
 */
export function RoundBoards({
  tonight,
  round,
  me,
  title,
  over = false,
  timeOddsOf,
}: {
  tonight: Pick<Tonight, "night" | "sections" | "rounds">;
  round: Round;
  me: string;
  title: string;
  over?: boolean;
  timeOddsOf?: Pick<Night, "format" | "timeControl">;
}) {
  const sections = sectionsOf(tonight);
  const odds = timeOddsOf ? { timeOddsOf } : {};
  if (sections === null || !round.boards.some((board) => board.section !== undefined)) {
    return <Boards round={round} rounds={tonight.rounds} me={me} title={title} over={over} {...odds} />;
  }
  return (
    <>
      {sections.map((section) => {
        const part = roundInSection(round, section.number);
        if (part.boards.length === 0) return null;
        return (
          <div key={section.number} className="section-boards">
            <p className="label section-name">{section.label}</p>
            <Boards
              round={part}
              rounds={tonight.rounds.map((each) => roundInSection(each, section.number))}
              me={me}
              title={`${title}, ${section.label}`}
              over={over}
              {...odds}
            />
          </div>
        );
      })}
    </>
  );
}

/**
 * The night's table: place, name, points, and each round at a glance, with the player's own row
 * marked. Once the night is closed it adds the season points each player earned.
 *
 * Every screen calls it by one of two names: "Standings so far" while the night is played, and
 * "Final table" once it is closed. Inside a fold whose summary already says the name, the
 * heading is for a screen reader only (`titleShown` false), so the name is not said twice on the
 * screen.
 *
 * A result that can still change never looks final (rule 3). The table counts
 * a reported result as it stands: its mark sits in the boards list's dashed box and the row's
 * points are dimmed until it stands. While any result waits, or a game is disputed (counted as
 * reported until an organizer settles it), a line under the title says so (`unsettled`, from tableIsUnsettled()),
 * in the big screen's words.
 */
export function StandingsTable({
  rows,
  me,
  title,
  closed,
  titleShown = true,
  unsettled = false,
  wide = false,
}: {
  rows: StandingRow[];
  me: string;
  title: string;
  closed: boolean;
  titleShown?: boolean;
  unsettled?: boolean;
  /**
   * On a screen that shows history (a past night's page), a wide screen's columns too:
   * one per round and one per tiebreak. The stylesheet shows them, and hides the
   * marks under each name, once the shell has room. Tonight leaves them out.
   */
  wide?: boolean;
}) {
  // The player's row, for "Jump to your row" above a long table.
  const myRow = useId();
  // A night in sections has a table each, so each names its own heading.
  const titleId = useId();
  // A laptop's table has a column for each round, and names each round's opponent by place.
  const roundCount = wide ? Math.max(0, ...rows.map((row) => row.rounds.length)) : 0;
  const tiebreakColumns = wide ? TIEBREAK_COLUMNS : [];
  const byId = new Map(rows.map((row) => [row.userId, row]));
  // Everyone in place 1 on nothing says nothing: one line until the first result is in.
  if (!closed && !tableHasStarted(rows)) {
    return (
      <section className="standings" aria-label={title}>
        <p className="muted">The table starts when the first result is in.</p>
      </section>
    );
  }
  return (
    <section className="standings" aria-labelledby={titleId}>
      <h2 className={titleShown ? "label" : "visually-hidden"} id={titleId}>
        {title}
      </h2>
      {unsettled && (
        <p className="small muted">
          {rows.some((row) => row.waiting)
            ? `Results waiting: a dashed mark and dimmed points can still change.${rows.some((row) => row.disputed) ? ` A disputed game, marked ${DISPUTED_MARK}, counts as reported until an organizer settles it.` : ""}`
            : `Results waiting: a disputed game${rows.some((row) => row.disputed) ? `, marked ${DISPUTED_MARK},` : ""} counts as reported until an organizer settles it.`}
        </p>
      )}
      <YourPlace rows={rows.map((row) => ({ ...row, ...recordOf(row.rounds) }))} me={me} rowId={myRow} />
      {/* One table for a phone and a laptop. On a phone each round is a mark
          under the name; on a wide screen each round, and each tiebreak, has a column of its own,
          and the marks under the name go. Whichever is not shown is display: none, so a screen
          reader hears each round once. Only a screen marked .wide (a past night's page) shows the
          wide columns. */}
      <table className="night-table">
        <thead>
          <tr>
            <th scope="col" className="place">
              <span aria-hidden="true">#</span>
              <span className="visually-hidden">Place</span>
            </th>
            <th scope="col">Player</th>
            {Array.from({ length: roundCount }, (_, index) => (
              <th key={index} scope="col" className="wide-only night-round">
                <span aria-hidden="true">R{index + 1}</span>
                <span className="visually-hidden">Round {index + 1}</span>
              </th>
            ))}
            <th scope="col" className="number">
              Pts
            </th>
            {tiebreakColumns.map((column) => (
              <th key={column.header} scope="col" className="number wide-only night-tiebreak">
                {column.header}
              </th>
            ))}
            {closed && (
              <th scope="col" className="number">
                Season
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.userId}
              // A closed night's table is neither live nor waiting on the player: paper, not red.
              {...(row.userId === me ? { className: closed ? "mine over" : "mine", id: myRow, tabIndex: -1 } : {})}
            >
              <td className="place">{row.place}</td>
              <td>
                <span className="standing-name">
                  {/* The name, with the rating beside it, opens the player's card. */}
                  <PlayerLink userId={row.userId}>{withRating(row)}</PlayerLink>
                  {row.userId === me && <span className="muted"> (you)</span>}
                </span>
                <span className="marks" aria-hidden="true">
                  {row.rounds.map((outcome, index) => {
                    const disputed = row.disputed?.includes(index + 1) ?? false;
                    return (
                      <span key={index} {...(disputed || row.waiting?.includes(index + 1) ? { className: "waiting" } : {})}>
                        {disputed ? DISPUTED_MARK : MARK[outcome]}
                      </span>
                    );
                  })}
                </span>
                <span className="visually-hidden round-words">
                  {row.rounds
                    .map((outcome, index) =>
                      row.disputed?.includes(index + 1)
                        ? `Round ${index + 1}: ${DISPUTED_SAID}.`
                        : `Round ${index + 1}: ${SAID[outcome]}${row.waiting?.includes(index + 1) ? ", still waiting" : ""}.`,
                    )
                    .join(" ")}
                </span>
              </td>
              {Array.from({ length: roundCount }, (_, index) => (
                <RoundCell key={index} row={row} index={index} byId={byId} />
              ))}
              {/* A disputed game's points are still to come, one way or the other: dimmed too. */}
              <td className={row.waiting || row.disputed ? "number night-points waiting" : "number night-points"}>{formatPoints(row.points)}</td>
              {tiebreakColumns.map((column) => (
                <td key={column.header} className="number wide-only night-tiebreak">
                  {column.value(row)}
                </td>
              ))}
              {closed && <td className="number night-season">{row.seasonPoints === null ? "" : formatPoints(row.seasonPoints)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <HowThisTableWorks summary="How ties are broken">
        <p className="muted">{keyFor(closed)}</p>
        {/* Only where the table has a column for each round. */}
        {wide && <p className="muted wide-note">Beside each round's mark, the place of the player they met.</p>}
        {!closed && (
          <p className="muted">
            A reported result counts as it stands. One a player says is wrong still counts as reported, its mark in a dashed box and its
            points dimmed, until an organizer settles it.
          </p>
        )}
        <p className="muted">{TIES}</p>
      </HowThisTableWorks>
    </section>
  );
}

/**
 * A closed Ladder night: that it is over, how the player did in their quad,
 * and each quad's places, points, season points and who moved, as close-night wrote them, with the
 * quad's games under it, folded away. A quad's places are its own, so there is no one table.
 */
function ClosedLadderNight({ tonight, quads, me, next }: { tonight: Tonight; quads: ClosedQuad[]; me: string; next: ReactNode }) {
  const finish = yourQuadFinish(quads, me);
  const changed = changedLines(tonight, me);
  const nameOf = nightNameOf(tonight);
  return (
    <>
      <p className="notice notice-over" role="status">
        This meetup is over. {finish ? <span className="screen-only">{finish}</span> : "Here is how each quad finished."}
      </p>
      {changed.map((line) => (
        <p key={line} className="screen-only">
          {line}
        </p>
      ))}
      {next}
      <div className="closed-quads">
        {quads.map((quad) => {
          const boards = quadBoards(tonight, quad.number);
          const rounds = [...new Set(boards.map(({ round }) => round))];
          const id = `closed-quad-${quad.number}`;
          return (
            <section key={quad.number} className="standings closed-quad" aria-labelledby={id}>
              <h2 className="label" id={id}>
                {quad.label}
              </h2>
              <table className="night-table">
                <thead>
                  <tr>
                    <th scope="col" className="place">
                      <span aria-hidden="true">#</span>
                      <span className="visually-hidden">Place</span>
                    </th>
                    <th scope="col">Player</th>
                    <th scope="col" className="number">
                      Pts
                    </th>
                    <th scope="col" className="number">
                      Season
                    </th>
                    <th scope="col" className="number">
                      Move
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {quad.rows.map((row) => (
                    <tr key={row.userId} {...(row.userId === me ? { className: "mine over" } : {})}>
                      <td className="place">{row.place}</td>
                      <td>
                        <span className="standing-name">
                          <PlayerLink userId={row.userId}>{row.displayName}</PlayerLink>
                          {row.userId === me && <span className="muted"> (you)</span>}
                        </span>
                      </td>
                      <td className="number night-points">{formatPoints(row.points)}</td>
                      <td className="number night-season">{formatPoints(row.seasonPoints)}</td>
                      <td className="number">{row.move ? QUAD_MOVE_WORDS[row.move] : <span className="visually-hidden">Stays</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {quad.pick && <p className="small muted">{nameOf(quad.pick)} won the armageddon game for first.</p>}
              {rounds.length > 0 && (
                <details className="earlier">
                  <summary className="label">{quad.label}&apos;s games</summary>
                  {rounds.map((round) => (
                    <div key={round} className="quad-round">
                      <p className="label">Round {round}</p>
                      <Boards
                        round={{ number: round, boards: boards.filter((game) => game.round === round).map((game) => game.board) }}
                        rounds={tonight.rounds}
                        me={me}
                        title={`${quad.label}, round ${round}`}
                        over
                      />
                    </div>
                  ))}
                </details>
              )}
            </section>
          );
        })}
      </div>
      <p className="small muted">{CLOSED_QUAD_KEY}</p>
    </>
  );
}

/** Under a closed Ladder night's quads: what the columns and the move words mean. */
const CLOSED_QUAD_KEY =
  "Pts: a win is 1 and a draw ½ in the quad. Season: the season points the meetup earned. Up: won the quad and climbs one. Down: last in the quad and drops one.";

/**
 * A closed night: that it is over, how the player did, the final table as the database has
 * it, and every round's pairings, folded away. `wide` on a past night's page: on a laptop the
 * table has a column per round and per tiebreak, and the pairings are open, three across. A Ladder
 * night is shown quad by quad instead, and a casual night as who played whom.
 */
export function ClosedNight({
  tonight,
  me,
  wide = false,
  next = null,
}: {
  tonight: Tonight;
  me: string;
  wide?: boolean;
  /** What the home screen puts under the result and above the tables: the meetups coming up. */
  next?: ReactNode;
}) {
  if (tonight.night.format === "casual") return <ClosedCasualNight tonight={tonight} me={me} next={next} />;
  const quads = tonight.night.format === "ladder" ? closedQuads(tonight) : [];
  if (quads.length > 0) return <ClosedLadderNight tonight={tonight} quads={quads} me={me} next={next} />;
  return <ClosedSwissNight tonight={tonight} me={me} wide={wide} next={next} />;
}

/**
 * A closed casual night: who played whom, and nothing else. It had no rounds to
 * name, no results and no table, so nothing here is a league night's. One list, in the phone's column
 * on a laptop too.
 */
function ClosedCasualNight({ tonight, me, next }: { tonight: Tonight; me: string; next: ReactNode }) {
  const one = tonight.rounds[0];
  // At a meetup that kept finding games the one round holds every game of the evening, by board:
  // the list is in the order they were played. Games made together keep board order.
  const round = one && { ...one, boards: [...one.boards].sort((a, b) => Date.parse(a.pairedAt ?? "") - Date.parse(b.pairedAt ?? "")) };
  return (
    <>
      <p className="notice notice-over" role="status">
        {round ? "This meetup is over. Here is who played whom." : "This meetup is over."}
      </p>
      {next}
      {round && <h2 className="label">Who played whom</h2>}
      {round && <Boards round={round} rounds={tonight.rounds} me={me} title="Who played whom" over played first={10} />}
    </>
  );
}

/** A closed night of one table: a Swiss night's. */
function ClosedSwissNight({ tonight, me, wide, next }: { tonight: Tonight; me: string; wide: boolean; next: ReactNode }) {
  const rows = nightStandings(tonight);
  // A night in sections has a final table for each; the player's finish is in theirs.
  const parts = sectionStandings(tonight);
  const yours = parts?.find((part) => part.rows.some((row) => row.userId === me));
  const finish = yourFinish(yours?.rows ?? rows, me, yours?.section.label);
  // A result of the player's an organizer changed, after the night closed too.
  const changed = changedLines(tonight, me);
  return (
    <>
      <p className="notice notice-over" role="status">
        {/* How the player did is for their screen: a printed table is for the wall. */}
        This meetup is over. {finish ? <span className="screen-only">{finish}</span> : "Here is how it finished."}
      </p>
      {changed.map((line) => (
        <p key={line} className="screen-only">
          {line}
        </p>
      ))}
      {next}
      {parts === null
        ? rows.length > 0 && <StandingsTable rows={rows} me={me} title="Final table" closed wide={wide} />
        : parts.map(
            ({ section, rows: sectionRows }) =>
              sectionRows.length > 0 && (
                <StandingsTable key={section.number} rows={sectionRows} me={me} title={`Final table · ${section.label}`} closed wide={wide} />
              ),
          )}
      {tonight.rounds.length > 0 && (
        <div className="all-rounds">
          <h2 className="label">Pairings</h2>
          {/* On a phone each round is folded, one under the other. On a laptop, on a past
              night's page, every round is open, two or three across, and the folds go. Whichever is
              not shown is display: none, so a screen reader hears each board once. Only a past night's
          page (`wide`) has the second copy. */}
          {tonight.rounds.map((round) => (
            <details key={round.number} className="earlier">
              <summary className="label">Round {round.number}</summary>
              <RoundBoards tonight={tonight} round={round} me={me} title={`Round ${round.number}`} over />
            </details>
          ))}
          {wide && (
            <div className="rounds-across">
              {tonight.rounds.map((round) => (
                <div key={round.number} className="round-across">
                  <h3 className="label">Round {round.number}</h3>
                  <RoundBoards tonight={tonight} round={round} me={me} title={`Round ${round.number}`} over />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
