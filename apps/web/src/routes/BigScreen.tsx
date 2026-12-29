// The big screen: one night at its own address, for a TV, a projector or a laptop at the
// front of the room, so players find their board without their phones. It shows the round being
// played with each result as it comes in, who has the bye, and the standings; between rounds the
// standings; before round 1 who is checked in; after closing the final table. On a Ladder night it
// shows every quad instead, with its boards, its table and the round it is on. At a social
// meetup that keeps finding games it shows the map of its boards. It has no header or
// navigation, never scrolls on a wide screen, and looks again on the same timer as the other live
// screens. It reads what every signed-in member may read through the same store
// as the night's page, so it is behind sign-in like the rest and adds no way to read without one.
import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { Link, Navigate, Outlet, useLocation, useParams } from "react-router";
import { useAuth } from "../auth/auth";
import { useClub } from "../club/useClub";
import { canOrganize } from "../auth/roles";
import { isSuspended } from "../bans/bans";
import { Suspended } from "../bans/Suspended";
import {
  byesOf,
  requestedByesOf,
  sittingOutLater,
  fitQuads,
  fitRows,
  fitTiles,
  gamesOf,
  hereBySection,
  pageAt,
  pageLabel,
  screenDetail,
  screenNotice,
  screenPhase,
  screenQuads,
  screenResult,
  screenRound,
  screenUnsettled,
  type Fit,
  type ScreenQuad,
} from "../events/big-screen";
import {
  clockTime,
  dayLabel,
  formatPoints,
  forPlayers,
  hadByeBefore,
  nightInSection,
  pairsBySection,
  nightStandings,
  roundInSection,
  sectionsOf,
  tableIsUnsettled,
  type Attendee,
  type EventStore,
  type Round,
  type StandingRow,
  type Tonight,
} from "../events/events";
import { REFRESH_MS, usePolledLoad } from "../lib/usePolledLoad";
import { SettingUp } from "../lib/Waiting";
import { screenLines, tilesOf, type Tile } from "./organize/room-map";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const LOAD_FAILED = "We couldn't fetch the meetup. Check this computer's connection. This screen keeps trying.";
const DRAW_FAILED = "Something went wrong showing the meetup. This screen tries again in a moment.";

/** How long a page of a list too long for the screen stays up before the next one. */
export const TURN_MS = 12_000;
/** How long the mouse and keyboard are still before the controls fade and the pointer hides. */
export const IDLE_MS = 4_000;

const realNow = () => new Date();

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  events: EventStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/** The screen's outer frame: everything the big screen shows sits in one of these. */
function Frame({ idle = false, screen, children }: { idle?: boolean; screen?: RefObject<HTMLElement | null>; children: ReactNode }) {
  return (
    <main ref={screen} className={idle ? "big-screen big-idle" : "big-screen"}>
      <div className="big-frame">{children}</div>
    </main>
  );
}

/** A few words in place of a night: no such night, signed out, could not be fetched. */
function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="big-message">
      <h1>{title}</h1>
      {children}
    </div>
  );
}

/**
 * The big screen's way of being behind sign-in. A visitor who isn't signed in goes to /sign-in,
 * like anywhere else. A session that ends while the screen is up is different: hours into a night,
 * the TV must not turn into a sign-in form without a word. The screen stays where it is, shows
 * nothing of the night, and says it is signed out. Signing in again in this browser, in this tab or
 * another, brings the night back.
 *
 * A player an admin has suspended sees the page they see in place of every other screen but their
 * own profile, here too, as RequireSession shows it: the big screen is the night's page
 * by another name. Once the ban is over, the night comes back at the same address.
 */
export function BigScreenSession() {
  const { state } = useAuth();
  const location = useLocation();
  const [wasSignedIn, setWasSignedIn] = useState(false);
  if (state.status === "signed-in" && !wasSignedIn) setWasSignedIn(true);

  if (state.status === "loading") {
    return (
      <Frame>
        <div className="big-message">
          <SettingUp />
        </div>
      </Frame>
    );
  }
  if (state.status === "signed-in") {
    const { suspended } = state.session;
    if (suspended && isSuspended(suspended, new Date())) {
      return (
        <main className="shell" id="main">
          <Suspended until={suspended.until} />
        </main>
      );
    }
    return <Outlet />;
  }
  if (!wasSignedIn) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  return (
    <Frame>
      <Message title="This screen is signed out">
        <p role="alert">
          The meetup is for signed-in members, so it can&apos;t be shown. Sign in again on this computer and it comes back on its own.
        </p>
        <p>
          {/* In a new tab, so this one stays on the night's address and picks the session up from there. */}
          <Link to="/sign-in" target="_blank" rel="noreferrer">
            Sign in, in a new tab
          </Link>
        </p>
      </Message>
    </Frame>
  );
}

/** Counts up every TURN_MS, so a list with more than one page shows its next. */
function useTurn(): number {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTurn((n) => n + 1), TURN_MS);
    return () => window.clearInterval(timer);
  }, []);
  return turn;
}

/** True once the mouse and the keyboard have been still for IDLE_MS. */
function useIdle(): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    const stir = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    const stirs = ["pointermove", "pointerdown", "keydown"] as const;
    for (const name of stirs) window.addEventListener(name, stir);
    return () => {
      window.clearTimeout(timer);
      for (const name of stirs) window.removeEventListener(name, stir);
    };
  }, []);
  return idle;
}

/**
 * Full screen, where the browser has it (an iPhone does not). The whole page goes full screen, not
 * only the night, so a demo keeps its strip. `leave` is for the way back to the app.
 */
function useFullScreen(): { supported: boolean; on: boolean; toggle: () => void; leave: () => void } {
  const supported = typeof document.documentElement.requestFullscreen === "function" && document.fullscreenEnabled === true;
  const [on, setOn] = useState(() => supported && document.fullscreenElement !== null);
  useEffect(() => {
    if (!supported) return;
    const changed = () => setOn(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, [supported]);
  const leave = () => {
    if (supported && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  const toggle = () => {
    const asked = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    asked.catch((error: unknown) => console.error("Could not change full screen", error));
  };
  return { supported, on, toggle, leave };
}

/**
 * Asks the browser to keep the screen awake while the big screen is up, so the laptop driving the
 * TV does not dim or sleep mid-round. Not every browser can, and it may say no (a low battery):
 * then the screen sleeps as the computer is set to. The browser drops the lock whenever the tab
 * is hidden, so it is asked for again each time the tab comes back.
 */
function useAwake() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const ask = () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      navigator.wakeLock.request("screen").then(
        (got) => {
          if (gone) void got.release().catch(() => {});
          else lock = got;
        },
        () => {},
      );
    };
    ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release().catch(() => {});
    };
  }, []);
}

/**
 * A TV left on all night has nobody to reload it. If drawing the night ever throws, this says so in
 * place of a blank page, and tries again after the next look.
 */
class Steady extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  private retry: number | undefined;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error("The big screen could not draw the meetup", error);
    window.clearTimeout(this.retry);
    this.retry = window.setTimeout(() => this.setState({ failed: false }), REFRESH_MS);
  }

  override componentWillUnmount() {
    window.clearTimeout(this.retry);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Message title="One moment">
        <p role="alert">{DRAW_FAILED}</p>
      </Message>
    );
  }
}

/** The columns and rows a list is set in, for the stylesheet. */
const grid = (fit: Fit) => ({ "--columns": fit.columns, "--rows": fit.rows }) as CSSProperties;

/**
 * Whether a row is on the page showing. Every row is always in the document, so paper and a narrow
 * screen get the whole list; the stylesheet hides the rest on a wide screen.
 */
const onPage = (index: number, fit: Fit, page: number) => Math.floor(index / fit.perPage) === page;

/**
 * Goes up when a name that fitted may not fit any more: the screen's box changed shape, or the
 * club's fonts arrived after the first draw.
 */
const Remeasure = createContext(0);

function useRemeasure(screen: RefObject<HTMLElement | null>): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const again = () => setCount((n) => n + 1);
    // The fonts load when the first text that uses them is drawn, so after the first measure.
    const fonts = "fonts" in document ? document.fonts : null;
    // The screen's own box, not only the window: a demo's strip grows and shrinks under it.
    const box = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(again);
    if (screen.current) box?.observe(screen.current);
    window.addEventListener("resize", again);
    fonts?.addEventListener("loadingdone", again);
    return () => {
      box?.disconnect();
      window.removeEventListener("resize", again);
      fonts?.removeEventListener("loadingdone", again);
    };
  }, [screen]);
  return count;
}

/**
 * A player's name, on one line. One too long for its column would be cut short, and a player has to
 * find their whole name, so a name that does not fit is set smaller, on two lines. Whether it fits
 * is the browser's to say, not the stylesheet's, so each name is measured once it is drawn.
 */
function Name({ name, fit, showing, role }: { name: string; fit: Fit; showing: boolean; role?: "cell" }) {
  const remeasure = useContext(Remeasure);
  const element = useRef<HTMLSpanElement>(null);
  // Everything that decides whether the name fits: the name, the size of type and the columns it
  // is set in, and the window. When any of them changes, it starts again from "it fits".
  const measured = `${name}/${fit.tier}/${fit.columns}/${remeasure}`;
  const [longAt, setLongAt] = useState<string | null>(null);
  const long = longAt === measured;
  // Again when the row comes onto the page showing: until then it has no width to measure.
  useLayoutEffect(() => {
    const span = element.current;
    if (span && !long && span.scrollWidth > span.clientWidth + 1) setLongAt(measured);
  }, [long, measured, showing]);
  return (
    <span ref={element} role={role} className={long ? "big-name big-name-long" : "big-name"}>
      {name}
    </span>
  );
}

/** A panel's title, with a quiet note beside it, and which rows are showing when the list turns. */
function Title({ children, note = null, pages }: { children: ReactNode; note?: string | null; pages: string | null }) {
  return (
    <h2 className="label big-title">
      <span>
        {children}
        {note && <span className="big-note"> · {note}</span>}
      </span>
      {pages && <span className="big-pages">{pages}</span>}
    </h2>
  );
}

/**
 * A round's boards: White, Black and the result as it comes in, then who has the bye. `rounds` is
 * the night's rounds so far, to tell a second bye of the night, which scores nothing.
 */
function Pairings({
  round,
  rounds,
  turn,
  later = [],
  section = null,
  social = false,
}: {
  round: Round;
  rounds: readonly Round[];
  turn: number;
  later?: string[];
  /** On a night in sections, the section these boards are: "Open". */
  section?: string | null;
  /** A social meetup's first games: no result to show. */
  social?: boolean;
}) {
  const games = gamesOf(round);
  const byes = byesOf(round);
  const again = byes.length > 0 && byes.every((player) => hadByeBefore({ rounds }, player.userId, round.number));
  const sitting = requestedByesOf(round);
  // The lines under the boards: the bye, who sits out by request, and who has asked to sit a later
  // round out, each on a line of its own so none wraps in a row the stylesheet keeps
  // one line tall; the first also says which boards are showing when they turn.
  const lines: ReactNode[] = [];
  if (byes.length > 0) {
    lines.push(
      <span>
        <span className="label">Bye</span> {byes.map((player) => player.displayName).join(", ")}
        <span className="big-aside">{again ? " a second bye today, so no point" : " a point without a game"}</span>
      </span>,
    );
  }
  if (sitting.length > 0) {
    lines.push(
      <span>
        <span className="label">Sitting out</span> {sitting.map((player) => player.displayName).join(", ")}
        <span className="big-aside"> asked to, no points</span>
      </span>,
    );
  }
  if (later.length > 0) {
    lines.push(
      <span>
        <span className="label">Sitting out later</span> {later.join(" · ")}
      </span>,
    );
  }
  const foot = lines.length > 0 || fitRows(games.length, 1).pages > 1;
  const fit = fitRows(games.length, 1, Math.max(lines.length, foot ? 1 : 0));
  const page = pageAt(turn, fit.pages);
  return (
    <section className={`big-panel tier-${fit.tier}`}>
      {/* A table to a screen reader. Laid out as a grid, not a <table>, so every row is exactly as
          tall as the stylesheet says and a full page of them is known to fit. */}
      <div
        role="table"
        aria-label={social ? "Where everyone starts" : section ? `Round ${round.number} pairings, ${section}` : `Round ${round.number} pairings`}
      >
        <div role="row" className={social ? "label big-title big-board big-board-social" : "label big-title big-board"}>
          <span role="columnheader">
            <span aria-hidden="true">#</span>
            <span className="visually-hidden">Board</span>
          </span>
          <span role="columnheader">White</span>
          <span role="columnheader">Black</span>
          {!social && (
            <span role="columnheader" className="big-result">
              Result
            </span>
          )}
        </div>
        {games.map((board, index) => {
          const result = screenResult(board);
          const unsettled = screenUnsettled(board);
          const showing = onPage(index, fit, page);
          // A result that can still change is dimmed (rule 3). One reported and inside its
          // window has "waiting" beside it, as the phones' boards list has under it, read
          // after the score; a dispute's own word says why.
          const classes = [
            "big-result",
            ...(result !== null && result.length > 3 ? ["big-result-long"] : []),
            ...(unsettled ? ["big-unsettled"] : []),
            ...(unsettled === "waiting" ? ["big-waiting"] : []),
          ];
          return (
            <div role="row" key={board.gameId} className={`big-board${social ? " big-board-social" : ""}${showing ? "" : " off"}`}>
              <span role="cell" className="big-number">
                {board.board}
              </span>
              <Name role="cell" name={board.white.displayName} fit={fit} showing={showing} />
              <Name role="cell" name={board.black?.displayName ?? ""} fit={fit} showing={showing} />
              {!social && (
                <span role="cell" className={classes.join(" ")}>
                  {result ?? <span className="visually-hidden">Still playing</span>}
                  {unsettled === "waiting" && (
                    <span className="big-waiting-tag">
                      <span className="visually-hidden">, </span>waiting
                    </span>
                  )}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {(lines.length > 0 ? lines : foot ? [null] : []).map((line, index) => (
        <p className="big-bye" key={index}>
          {line}
          {index === 0 && fit.pages > 1 && <span className="label big-pages">Boards {pageLabel(page, fit, games.length)}</span>}
        </p>
      ))}
    </section>
  );
}

/** The night's table: place, name and points. In one column beside the boards, or across the screen. */
function Standings({
  rows,
  title,
  maxColumns,
  turn,
  later = [],
  unsettled = false,
}: {
  rows: StandingRow[];
  title: string;
  maxColumns: number;
  turn: number;
  /** Who has asked to sit a round out that is not paired yet, for the line under the table between rounds. */
  later?: string[];
  /**
   * The table counts a reported result that can still change, or leaves a disputed game out: said
   * beside the title, as the player's own table says it under its tie-breaks (rule 3).
   */
  unsettled?: boolean;
}) {
  const fit = fitRows(rows.length, maxColumns, later.length > 0 ? 1 : 0);
  const page = pageAt(turn, fit.pages);
  return (
    <section className={`big-panel tier-${fit.tier}`} aria-label={title}>
      <Title note={unsettled ? "Results waiting" : null} pages={fit.pages > 1 ? pageLabel(page, fit, rows.length) : null}>
        {title}
      </Title>
      <ol className="big-list big-standings" style={grid(fit)}>
        {rows.map((row, index) => {
          const showing = onPage(index, fit, page);
          return (
            <li key={row.userId} className={showing ? undefined : "off"}>
              <span className="big-place">{row.place}</span>
              <Name name={row.displayName} fit={fit} showing={showing} />
              {/* Points that count a result still inside its window are dimmed, as that result is, and so
                  are the points of a player whose game is disputed and left out until it is settled, as
                  on the phones' table. */}
              <span className={row.waiting || row.disputed ? "big-points big-unsettled" : "big-points"}>{formatPoints(row.points)}</span>
            </li>
          );
        })}
      </ol>
      {later.length > 0 && (
        <p className="big-bye">
          <span>
            <span className="label">Sitting out</span> {later.join(" · ")}
          </span>
        </p>
      )}
    </section>
  );
}

/** The words for a move on a closed Ladder night's quad, beside the points. */
const MOVED = { up: "Up", down: "Down" } as const;

/** Every quad's type is set at one size, for the rows of the grid they share: the stylesheet's. */
const QUAD_FIT: Fit = { tier: 16, columns: 1, rows: 1, perPage: 1, pages: 1 };

/**
 * One quad of a Ladder night: its name and boards, its table as it stands, and the games of
 * the round it is on with each result as it comes in, then who in it sits that round out. Once its
 * games are all in, or the night is closed, the table alone, with who moved on a closed night.
 */
function Quad({ quad, closed, showing }: { quad: ScreenQuad; closed: boolean; showing: boolean }) {
  const where = quad.round === null ? (closed ? null : "Finished") : `Round ${quad.round} of ${quad.rounds}`;
  return (
    <section className={showing ? "big-quad" : "big-quad off"} aria-label={quad.label}>
      <h2 className="label big-title">
        <span>
          {quad.label}
          <span className="big-note"> · {quad.boards}</span>
        </span>
        {where && <span className="big-pages">{where}</span>}
      </h2>
      <ol className="big-quad-table" aria-label={`${quad.label} table`}>
        {quad.rows.map((row) => (
          <li key={row.userId}>
            <span className="big-place">{row.place}</span>
            <Name name={row.displayName} fit={QUAD_FIT} showing={showing} />
            <span className="big-points">{formatPoints(row.points)}</span>
            {closed && <span className="big-move">{row.move ? MOVED[row.move] : <span className="visually-hidden">Stays</span>}</span>}
          </li>
        ))}
      </ol>
      {quad.note && <p className="big-quad-line big-aside">{quad.note}</p>}
      {quad.games.length > 0 && (
        <div role="table" aria-label={`${quad.label}, round ${quad.round}`} className="big-quad-games">
          {quad.games.map((board) => {
            const result = screenResult(board);
            const unsettled = screenUnsettled(board);
            const classes = ["big-result", ...(result !== null && result.length > 3 ? ["big-result-long"] : []), ...(unsettled ? ["big-unsettled"] : [])];
            return (
              <div role="row" key={board.gameId} className="big-quad-board">
                <span role="cell" className="big-number">
                  <span className="visually-hidden">Board </span>
                  {board.board}
                </span>
                <Name role="cell" name={board.white.displayName} fit={QUAD_FIT} showing={showing} />
                <Name role="cell" name={board.black?.displayName ?? ""} fit={QUAD_FIT} showing={showing} />
                <span role="cell" className={classes.join(" ")}>
                  {result ?? <span className="visually-hidden">Still playing</span>}
                  {unsettled && <span className="visually-hidden">, {unsettled}</span>}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {quad.sittingOut.length > 0 && (
        <p className="big-quad-line">
          <span className="label">Sits out</span> {quad.sittingOut.join(", ")}
        </p>
      )}
    </section>
  );
}

/**
 * A Ladder night's quads, top first, in a grid that fits the screen: up to
 * eight on a page, and more turn a page at a time. Every quad is always in the document, so paper
 * and a narrow screen get them all.
 */
function Quads({ quads, closed, turn }: { quads: ScreenQuad[]; closed: boolean; turn: number }) {
  const fit = fitQuads(quads.length);
  const page = pageAt(turn, fit.pages);
  const first = page * fit.perPage + 1;
  const last = Math.min(quads.length, (page + 1) * fit.perPage);
  return (
    <section className={`big-panel big-quads-panel big-quads-rows-${fit.rows}`} aria-label={closed ? "Final tables" : "Quads"}>
      {fit.pages > 1 && (
        <p className="label big-title">
          <span />
          <span className="big-pages">
            Quads {first} to {last} of {quads.length}
          </span>
        </p>
      )}
      <div className="big-quads" style={{ "--columns": fit.columns, "--rows": fit.rows } as CSSProperties}>
        {quads.map((quad, index) => (
          <Quad key={quad.number} quad={quad} closed={closed} showing={Math.floor(index / fit.perPage) === page} />
        ))}
      </div>
    </section>
  );
}

/**
 * Who is in the room before round 1, by name, and under them who has asked to sit a round out. On
 * a night in sections, one section's (`section`), and who the pairing will place (`unplaced`).
 */
function Here({
  people,
  turn,
  later = [],
  section = null,
  unplaced = [],
}: {
  people: Attendee[];
  turn: number;
  later?: string[];
  section?: string | null;
  unplaced?: Attendee[];
}) {
  const fit = fitRows(people.length, 4, (later.length > 0 ? 1 : 0) + (unplaced.length > 0 ? 1 : 0));
  const page = pageAt(turn, fit.pages);
  const title = section ? `Here · ${section}` : "Here";
  return (
    <section className={`big-panel tier-${fit.tier}`} aria-label={title}>
      <Title pages={fit.pages > 1 ? pageLabel(page, fit, people.length) : null}>
        {title} · {people.length}
      </Title>
      {people.length === 0 ? (
        <p className="big-empty">{section ? `Nobody in ${section} is checked in yet.` : "Nobody is checked in yet."}</p>
      ) : (
        <ol className="big-list big-here" style={grid(fit)}>
          {people.map((person, index) => {
            const showing = onPage(index, fit, page);
            return (
              <li key={person.userId} className={showing ? undefined : "off"}>
                <Name name={person.displayName} fit={fit} showing={showing} />
              </li>
            );
          })}
        </ol>
      )}
      {later.length > 0 && (
        <p className="big-bye">
          <span>
            <span className="label">Sitting out</span> {later.join(" · ")}
          </span>
        </p>
      )}
      {/* A rating the screen can't read is placed when round 1 is paired. */}
      {unplaced.length > 0 && (
        <p className="big-bye">
          <span>
            <span className="label">Placed at round 1</span> {unplaced.map((person) => person.displayName).join(" · ")}
          </span>
        </p>
      )}
    </section>
  );
}

/**
 * A social meetup's boards as a map: the organizer's map, read from across the room,
 * with the names of who plays and who waits. One page, whatever the count.
 */
function RoomMap({ tiles }: { tiles: Tile[] }) {
  const { columns, rows } = fitTiles(tiles.length);
  // For Name, which measures each name once drawn: one too long for its tile is set smaller on two lines.
  const fit: Fit = { tier: 16, columns, rows, perPage: tiles.length, pages: 1 };
  return (
    <section className="big-room" aria-label="Boards">
      <ol className="big-tiles" style={grid(fit)}>
        {tiles.map((tile) => {
          const [first, second] = screenLines(tile);
          const named = tile.kind === "playing" || tile.kind === "waiting";
          return (
            <li key={tile.board} className={`big-tile big-tile-${tile.kind === "waiting" && tile.long ? "long" : tile.kind}`}>
              <span className="big-tile-board">
                <span className="visually-hidden">Board </span>
                {tile.board}
              </span>
              <span className="big-tile-lines">
                {named ? <Name name={first} fit={fit} showing /> : <span>{first}</span>}
                {tile.kind === "playing" ? <Name name={second} fit={fit} showing /> : <span className="big-tile-sub">{second}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** One night as the room sees it: its name, where it is in its evening, and what goes with that. */
function Night({ tonight, turn: shownTurn, now }: { tonight: Tonight; turn: number; now: Date }) {
  const club = useClub();
  const { night } = tonight;
  const nightPhase = screenPhase(tonight);
  // A night in sections: each section in turn, under its name. Before round 1 it is
  // who is checked in for it by club rating; after, its own boards and table. Each one's
  // pages turn once every time it comes round.
  const here = nightPhase.kind === "before-round-1" ? hereBySection(tonight) : null;
  const sections =
    nightPhase.kind === "cancelled"
      ? null
      : nightPhase.kind === "before-round-1"
        ? (here?.sections.map((part) => part.section) ?? null)
        : sectionsOf(tonight);
  const section = sections ? sections[shownTurn % sections.length]! : null;
  const hereNow = here && section ? here.sections.find((part) => part.section.number === section.number)! : null;
  const turn = sections ? Math.floor(shownTurn / sections.length) : shownTurn;
  const shown = section ? nightInSection(tonight, section.number) : tonight;
  // Once each section pairs its own rounds, the section
  // shown is where its own night is: its own round, in play or over, under its own count.
  const phase = section && pairsBySection(tonight) && nightPhase.kind !== "closed" ? screenPhase(shown) : nightPhase;
  const detail = screenDetail(shown, phase);
  const titled = (title: string) => (section ? `${title} · ${section.label}` : title);
  const table = () => nightStandings(shown);
  return (
    <>
      <header className="big-head">
        <img src="/favicon.svg" alt="" className="big-mark" />
        <div className="big-night">
          <p className="label">{club.name} · {dayLabel(night.startsAt, now)}</p>
          <h1>{night.name}</h1>
        </div>
        <div className="big-where">
          {detail && <p className="label">{detail}</p>}
          {section && sections && (
            <p className="label">
              {section.label} · section {section.number} of {sections.length}
            </p>
          )}
          <p className="big-round">{screenRound(shown, phase)}</p>
        </div>
      </header>
      <p className={phase.kind === "closed" ? "big-notice big-notice-over" : "big-notice"} role="status">
        {screenNotice(shown, phase, now)}
      </p>
      {phase.kind === "before-round-1" && (
        <div className="big-body">
          {here && hereNow ? (
            <Here people={hereNow.people} turn={turn} later={hereNow.later} section={hereNow.section.label} unplaced={here.unplaced} />
          ) : (
            <Here people={tonight.attendees.filter((person) => person.checkedIn)} turn={turn} later={sittingOutLater(tonight)} />
          )}
        </div>
      )}
      {/* A social meetup with no board count: where everyone started, and no table. */}
      {phase.kind === "playing" && night.format === "casual" && (
        <div className="big-body">
          <Pairings round={phase.round} rounds={shown.rounds} turn={turn} social />
        </div>
      )}
      {phase.kind === "playing" && night.format !== "casual" && (
        <div className="big-body big-two">
          <Pairings
            round={section && !pairsBySection(tonight) ? roundInSection(phase.round, section.number) : phase.round}
            rounds={shown.rounds}
            turn={turn}
            later={sittingOutLater(shown)}
            section={section?.label ?? null}
          />
          <Standings rows={table()} title={titled("Standings so far")} maxColumns={1} turn={turn} unsettled={tableIsUnsettled(shown)} />
        </div>
      )}
      {(phase.kind === "between-rounds" || phase.kind === "last-round-over") && (
        <div className="big-body">
          <Standings
            rows={table()}
            title={titled("Standings so far")}
            maxColumns={3}
            turn={turn}
            later={phase.kind === "between-rounds" ? sittingOutLater(shown) : []}
            unsettled={tableIsUnsettled(shown)}
          />
        </div>
      )}
      {phase.kind === "quads" && (
        <div className="big-body">
          <Quads quads={screenQuads(tonight)} closed={false} turn={turn} />
        </div>
      )}
      {phase.kind === "room" && (
        <div className="big-body">
          <RoomMap tiles={tilesOf(shown, now)} />
        </div>
      )}
      {/* A social meetup has no table: who played whom is on its page in the app. */}
      {phase.kind === "closed" && night.format === "casual" && <div className="big-body" />}
      {phase.kind === "closed" && night.format !== "casual" && (
        <div className="big-body">
          {/* A Ladder night is shown quad by quad: each quad's places are its own. */}
          {night.format === "ladder" && screenQuads(tonight).length > 0 ? (
            <Quads quads={screenQuads(tonight)} closed turn={turn} />
          ) : (
            <Standings rows={table()} title={titled("Final table")} maxColumns={3} turn={turn} />
          )}
        </div>
      )}
      {phase.kind === "cancelled" && <div className="big-body" />}
    </>
  );
}

/**
 * Use inside BigScreenSession. It looks again every twenty seconds, as the other live screens do.
 * When a look fails it keeps what it had, with a quiet line saying since when, and keeps trying.
 */
function BigScreen({ events, id, now = realNow }: Props & { id: string }) {
  const { state } = useAuth();
  const organizer = state.status === "signed-in" && canOrganize(state.session.roles);
  // Each look is kept with when it was made, so a stale screen can say how old it is.
  const read = useMemo(() => (events ? async () => ({ shown: await events.loadNight(id), at: now() }) : null), [events, id, now]);
  // It hears the night's channel, so the room sees a result as soon as it is reported.
  const eventOf = useCallback(() => id, [id]);
  const { loaded, reload } = usePolledLoad(read, "the meetup for the big screen", Date.now, { watcher: events, eventOf });
  // The demo calls back when its strip moves the night on.
  useEffect(() => events?.onChange?.(() => void reload()), [events, reload]);
  const turn = useTurn();
  const screen = useRef<HTMLElement>(null);
  const remeasure = useRemeasure(screen);
  const idle = useIdle();
  const fullScreen = useFullScreen();
  useAwake();

  if (!events) return null;

  const shown = loaded.name === "ready" && loaded.value.shown ? forPlayers(loaded.value.shown) : null;
  // Back to where the big screen was opened from: the organizer's page, or the night as a player sees it.
  const back = organizer ? `/organize/nights/${id}` : shown?.night.status === "closed" ? `/nights/${id}` : "/";

  return (
    <Frame idle={idle} screen={screen}>
      {loaded.name === "loading" && (
        <div className="big-message">
          <SettingUp what="the meetup" />
        </div>
      )}
      {loaded.name === "failed" && (
        <Message title="Trying again">
          <p role="alert">{LOAD_FAILED}</p>
        </Message>
      )}
      {loaded.name === "ready" && !shown && (
        <Message title="No such meetup">
          <p>The link may be wrong. Open the big screen from the meetup&apos;s own page.</p>
        </Message>
      )}
      {shown && (
        <Steady>
          <Remeasure.Provider value={remeasure}>
            <Night tonight={shown} turn={turn} now={now()} />
          </Remeasure.Provider>
        </Steady>
      )}
      <footer className="big-foot">
        <nav className="big-controls" aria-label="Big screen">
          <Link to={back} onClick={fullScreen.leave}>
            Back to the app
          </Link>
          {fullScreen.supported && (
            <button type="button" onClick={fullScreen.toggle}>
              {fullScreen.on ? "Leave full screen" : "Full screen"}
            </button>
          )}
          {shown && (
            <button type="button" onClick={() => window.print()}>
              Print
            </button>
          )}
        </nav>
        {loaded.name === "ready" && loaded.stale && (
          <p className="big-stale" role="status">
            Couldn&apos;t refresh. This is the meetup as of {clockTime(loaded.value.at.toISOString())}. Still trying.
          </p>
        )}
      </footer>
    </Frame>
  );
}

/** The night named in the address. Keyed by it, so another night's screen starts afresh. */
export function BigScreenRoute({ events, now }: Props) {
  const { id = "" } = useParams();
  return <BigScreen key={id} events={events} id={id} {...(now ? { now } : {})} />;
}
