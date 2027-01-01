import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { dayLabel, shortDayLabel } from "../events/events";
import { SettingUp } from "../lib/Waiting";
import { forgetReturn, readReturn, rememberReturn } from "../profile/history-return";
import {
  byNight,
  sectionOfNight,
  hasFilters,
  historySearch,
  historySummary,
  outcomeOf,
  outcomeWords,
  pageCount,
  ratingChange,
  readHistoryQuery,
  NO_FILTERS,
  type HistoryFilters,
  type HistoryGame,
  type HistoryPage,
  type HistoryQuery,
} from "../profile/history";
import { formatChange, type ProfileStore } from "../profile/profile";


/**
 * A day in the table's Date column. A day of another year carries it, "Dec 25, 2026", and on one
 * line that took the room the opponent's name needs, so every name wrapped and a page of games no
 * longer fitted the window. The year goes under the day instead: the cell spans its meetup's rows,
 * so it has the height to spare. A screen reader still hears the day as one, comma and all.
 */
function DayInColumn({ day }: { day: string }) {
  const year = /^(.*), (\d{4})$/.exec(day);
  if (!year) return <>{day}</>;
  return (
    <>
      {year[1]}
      <span className="visually-hidden">, </span>
      <span className="history-year">{year[2]}</span>
    </>
  );
}

/** The heading of the games, which the link under the rating goes down to, and a new page starts from. */
export const GAMES_TITLE = "your-games";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const LOAD_FAILED = "We couldn't fetch your games. Check your connection and reload.";

type Showing =
  /** Nothing has arrived yet. */
  | { name: "loading" }
  /** The page the address asks for. */
  | { name: "ready"; page: HistoryPage; query: HistoryQuery }
  /** The page asked for did not arrive. `seasons` are the last ones that did, so the filters stay. */
  | { name: "failed"; seasons: HistoryPage["seasons"] | null };

/**
 * Reads the page the address asks for. While the next one is on its way the last one stays on the
 * screen, marked as out of date: a list that vanished and came back on every tap would throw the
 * player to the top of the page, and take the filter they are using out from under their thumb.
 */
function useHistory(profiles: ProfileStore, query: HistoryQuery): { showing: Showing; busy: boolean } {
  const { season, from, to, page } = query;
  const asked = useMemo((): HistoryQuery => ({ season, from, to, page }), [season, from, to, page]);
  const [arrived, setArrived] = useState<{ for: HistoryQuery | null; showing: Showing }>({ for: null, showing: { name: "loading" } });

  useEffect(() => {
    let live = true;
    profiles.loadHistory(asked).then(
      (found) => {
        if (live) setArrived({ for: asked, showing: { name: "ready", page: found, query: asked } });
      },
      (error: unknown) => {
        console.error("Could not load the games", error);
        if (!live) return;
        setArrived((before) => ({
          for: asked,
          showing: { name: "failed", seasons: before.showing.name === "ready" ? before.showing.page.seasons : before.showing.name === "failed" ? before.showing.seasons : null },
        }));
      },
    );
    return () => {
      live = false;
    };
  }, [profiles, asked]);

  return { showing: arrived.showing, busy: arrived.for !== asked };
}

/** One game: the round, who it was against, how it went, and what it did to the rating. */
function GameRow({ game }: { game: HistoryGame }) {
  const outcome = outcomeOf(game);
  const change = ratingChange(game);
  if (outcome === "bye" || outcome === "requested-bye") {
    return (
      <li>
        <span className="muted">Round {game.round}</span>
        <span className="history-bye">{outcomeWords(game)}</span>
      </li>
    );
  }
  return (
    <li>
      <span className="muted">Round {game.round}</span>
      <span>{game.opponent?.displayName}</span>
      {/* With no change beside it, how the game went has the room of both. */}
      <span className={change === null ? "history-unrated" : undefined}>{outcomeWords(game)}</span>
      {change !== null && <span className="rating-change">{formatChange(change)}</span>}
    </li>
  );
}

/** The words for a player's side of the board. */
const COLOUR_WORDS = { white: "White", black: "Black" } as const;

/**
 * The same page of games as a table, for a wide screen: a column each for the
 * date, the night, the round, the opponent, the colour, how it went and the rating change. Each
 * night is a group of rows, its date and its name (a link, with its season under it) spanning
 * them. Only the stylesheet decides which of this and the list by night is shown, by the room the
 * shell has, and the other is display: none, so a screen reader hears each game once.
 */
function GamesTable({
  games,
  busy,
  now,
  onOpen,
}: {
  games: readonly HistoryGame[];
  busy: boolean;
  now: () => Date;
  onOpen: (nightId: string, top: number) => void;
}) {
  if (games.length === 0) return null;
  return (
    <table className="history-table" aria-labelledby={GAMES_TITLE} aria-busy={busy}>
      <thead>
        <tr>
          <th scope="col" className="history-date">
            Date
          </th>
          <th scope="col" className="history-night-name">
            Meetup
          </th>
          <th scope="col" className="number history-round">
            <span aria-hidden="true">Rd</span>
            <span className="visually-hidden">Round</span>
          </th>
          <th scope="col">Opponent</th>
          <th scope="col" className="history-colour">
            Colour
          </th>
          <th scope="col" className="history-result">
            Result
          </th>
          <th scope="col" className="number history-change">
            <span aria-hidden="true">Change</span>
            <span className="visually-hidden">Rating change</span>
          </th>
        </tr>
      </thead>
      {byNight(games).map(({ night, games: ofNight }) => (
        <tbody key={night.id}>
          {ofNight.map((game, index) => {
            const outcome = outcomeOf(game);
            const bye = outcome === "bye" || outcome === "requested-bye";
            const change = ratingChange(game);
            return (
              <tr key={game.gameId}>
                {index === 0 && (
                  <>
                    <td className="history-date" rowSpan={ofNight.length}>
                      <DayInColumn day={shortDayLabel(night.startsAt, now())} />
                    </td>
                    <th scope="rowgroup" className="history-night-name" rowSpan={ofNight.length}>
                      <Link
                        to={`/nights/${night.id}`}
                        data-night={night.id}
                        onClick={(event) => onOpen(night.id, event.currentTarget.getBoundingClientRect().top)}
                      >
                        {night.name}
                      </Link>
                      {game.season && <span className="history-season">{game.season.name}</span>}
                      {/* The section the player played in, on a night in sections. */}
                      {sectionOfNight(ofNight) && <span className="history-season">{sectionOfNight(ofNight)}</span>}
                    </th>
                  </>
                )}
                <td className="number history-round">{game.round}</td>
                <td className="history-opponent">{game.opponent?.displayName}</td>
                {/* Nobody sat across the board from a bye, so it had no colour. */}
                <td className="history-colour">{bye ? "" : COLOUR_WORDS[game.colour]}</td>
                <td className="history-result">{outcomeWords(game)}</td>
                {/* Empty when the game moved no rating, as in the list. */}
                <td className="number history-change">{change === null ? "" : formatChange(change)}</td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}

/** The season and the days to narrow the games by. Each takes effect as it is chosen. */
function Filters({
  filters,
  seasons,
  onChange,
}: {
  filters: HistoryFilters;
  seasons: HistoryPage["seasons"];
  onChange: (next: HistoryFilters) => void;
}) {
  return (
    <div className="history-filters" role="group" aria-label="Narrow your games">
      <label htmlFor="history-season">Season</label>
      <select
        id="history-season"
        value={filters.season ?? ""}
        onChange={(event) => onChange({ ...filters, season: event.target.value === "" ? null : event.target.value })}
      >
        <option value="">All seasons</option>
        {seasons.map((season) => (
          <option key={season.id} value={season.id}>
            {season.name}
          </option>
        ))}
        {/* A season in the address that is not in the list still shows as the choice it is. */}
        {filters.season !== null && !seasons.some((season) => season.id === filters.season) && (
          <option value={filters.season}>Another season</option>
        )}
      </select>
      <div className="history-days">
        <div>
          <label htmlFor="history-from">From</label>
          <input
            id="history-from"
            type="date"
            value={filters.from ?? ""}
            max={filters.to ?? undefined}
            onChange={(event) => onChange({ ...filters, from: event.target.value === "" ? null : event.target.value })}
          />
        </div>
        <div>
          <label htmlFor="history-to">To</label>
          <input
            id="history-to"
            type="date"
            value={filters.to ?? ""}
            min={filters.from ?? undefined}
            onChange={(event) => onChange({ ...filters, to: event.target.value === "" ? null : event.target.value })}
          />
        </div>
      </div>
      {hasFilters(filters) && (
        <button type="button" className="button button-quiet" onClick={() => onChange(NO_FILTERS)}>
          Show all games
        </button>
      )}
    </div>
  );
}

/**
 * The player's games on their profile: every game they have had, newest first, grouped by
 * night, a page at a time, narrowed by a season and by days. The filters and the page are in the
 * address, so a reload, or the Back button, shows the same games. Byes and forfeits are here too,
 * marked, with no rating change. Read-only: the database pages and filters, and each change is the
 * one it holds now, replayed if a result was corrected.
 */
export function GameHistory({
  profiles,
  now,
  settled = true,
  className,
}: {
  /** A class beside `game-history`: where the list is not always shown, or goes wide. */
  className?: string;
  profiles: ProfileStore;
  now: () => Date;
  /** Whether everything above the games on the page has arrived, so they will not move down again. */
  settled?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const query = readHistoryQuery(params);
  const { showing, busy } = useHistory(profiles, query);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLElement>(null);
  const { key: entry } = useLocation();

  // Back from a night opened in the list: once the games and everything above them
  // have arrived, the night's link goes back where it was on the screen, and takes the focus, so the
  // player carries on down the list from the night they looked at. Once only, for this entry.
  useEffect(() => {
    if (!settled || busy || showing.name !== "ready") return;
    const back = readReturn(entry);
    if (!back) return;
    forgetReturn(entry);
    // The night is in the list and in the wide table; only the one on the screen has a box.
    const links = [...(list.current?.querySelectorAll<HTMLAnchorElement>("a[data-night]") ?? [])].filter((a) => a.dataset.night === back.nightId);
    const link = links.find((a) => a.getClientRects().length > 0) ?? links[0];
    // A night that is not on this page any more: the page stays at the top, as it would have.
    if (!link) return;
    (document.scrollingElement ?? document.documentElement).scrollTop += link.getBoundingClientRect().top - back.top;
    link.focus({ preventScroll: true });
  }, [settled, busy, showing, entry]);
  const opened = (nightId: string, top: number) => rememberReturn(entry, { nightId, top });
  // Set when a page link is followed: the new page starts from the top of the list, not from the
  // foot of it, where the link was.
  const turned = useRef(false);

  useEffect(() => {
    if (busy || !turned.current) return;
    turned.current = false;
    heading.current?.scrollIntoView?.({ block: "start" });
    // So the keyboard and a screen reader carry on from the top of the new page.
    heading.current?.focus({ preventScroll: true });
  }, [busy, showing]);

  const to = (page: number) => ({ search: historySearch(params, { ...query, page }) });
  const turn = () => {
    turned.current = true;
  };
  // A new filter starts from its newest games. It replaces the address rather than adding to the
  // tab's history, so Back leaves the profile instead of undoing the filters one by one.
  const narrow = (filters: HistoryFilters) => setParams(new URLSearchParams(historySearch(params, { ...filters, page: 1 })), { replace: true });

  const seasons = showing.name === "ready" ? showing.page.seasons : showing.name === "failed" ? showing.seasons : null;
  // A player with no games at all has nothing to narrow.
  const noGamesAtAll = showing.name === "ready" && showing.page.total === 0 && showing.query.page === 1 && !hasFilters(showing.query);

  return (
    <section className={className ? `game-history ${className}` : "game-history"} aria-labelledby={GAMES_TITLE} ref={list}>
      {/* It takes focus when the link under the rating or a page link is followed; it is not a stop for the Tab key. */}
      <h2 className="label" id={GAMES_TITLE} tabIndex={-1} ref={heading}>
        Your games
      </h2>
      {showing.name === "loading" && (
        <SettingUp what="your games" />
      )}
      {seasons !== null && (hasFilters(query) || !noGamesAtAll) && <Filters filters={query} seasons={seasons} onChange={narrow} />}
      {showing.name === "failed" && (
        <p className="problem" role="alert">
          {LOAD_FAILED}
        </p>
      )}
      {showing.name === "ready" && (
        <Games page={showing.page} query={showing.query} busy={busy} now={now} to={to} onTurn={turn} onOpen={opened} />
      )}
    </section>
  );
}

/** One page: the line that says which games these are, the games by night, and the way to the next page. */
function Games({
  page,
  query,
  busy,
  now,
  to,
  onTurn,
  onOpen,
}: {
  page: HistoryPage;
  /** The filters and page these games answer, which trail the address while the next page loads. */
  query: HistoryQuery;
  busy: boolean;
  now: () => Date;
  to: (page: number) => { search: string };
  onTurn: () => void;
  /** A night's link was followed: which night, and how far down the screen its link was. */
  onOpen: (nightId: string, top: number) => void;
}) {
  const pages = pageCount(page.total);
  const pastTheEnd = page.games.length === 0 && query.page > 1;
  const unmoved = page.games.some((game) => game.rating === null);
  return (
    <>
      <p className="muted" role="status">
        {historySummary(page, query)}
      </p>
      {pastTheEnd && (
        <p>
          <Link to={to(1)} onClick={onTurn}>
            Newest games
          </Link>
        </p>
      )}
      <div className="history-list" aria-busy={busy}>
        {byNight(page.games).map(({ night, games }) => (
          <section key={night.id} className="history-night" aria-label={night.name}>
            {/* The night on a line of its own, then when it was and in which season: three things to a heading wrap badly on a phone. */}
            <h3 className="label">
              <Link
                to={`/nights/${night.id}`}
                data-night={night.id}
                onClick={(event) => onOpen(night.id, event.currentTarget.getBoundingClientRect().top)}
              >
                {night.name}
              </Link>{" "}
              <span className="history-when">
                {dayLabel(night.startsAt, now())}
                {games[0]?.season && ` · ${games[0].season.name}`}
                {sectionOfNight(games) && ` · ${sectionOfNight(games)}`}
              </span>
            </h3>
            <ol>
              {games.map((game) => (
                <GameRow key={game.gameId} game={game} />
              ))}
            </ol>
          </section>
        ))}
      </div>
      <GamesTable games={page.games} busy={busy} now={now} onOpen={onOpen} />
      {unmoved &&<p className="small muted">Byes, forfeits and unrated games don&apos;t move your rating.</p>}
      {pages > 1 && !pastTheEnd && (
        <nav className="history-pages" aria-label="More of your games">
          {/* Each keeps its side on every page, so "Older games" is under the same thumb all the way back. */}
          {query.page > 1 ? (
            <Link className="button" to={to(query.page - 1)} onClick={onTurn}>
              Newer games
            </Link>
          ) : (
            <span />
          )}
          {query.page < pages ? (
            <Link className="button" to={to(query.page + 1)} onClick={onTurn}>
              Older games
            </Link>
          ) : (
            <span />
          )}
          <p className="small muted">
            {query.page > 1 ? (
              <Link to={to(1)} onClick={onTurn}>
                Newest
              </Link>
            ) : (
              <span />
            )}
            <span>
              Page {query.page} of {pages}
            </span>
            {query.page < pages ? (
              <Link to={to(pages)} onClick={onTurn}>
                Oldest
              </Link>
            ) : (
              <span />
            )}
          </p>
        </nav>
      )}
    </>
  );
}
