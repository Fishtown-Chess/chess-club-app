import { Icon } from "../lib/Icon";
import { Row, RowGroup } from "../lib/Row";
import { useEffect, useId, useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useAuth } from "../auth/auth";
import { formatPoints, type EventStore } from "../events/events";
import {
  howPointsAreEarned,
  lastSection,
  nightsUnderWay,
  pickSeason,
  seasonDates,
  seasonPlaces,
  seasonState,
  takesSignUps,
  type Season,
  type SeasonTable,
} from "../events/season";
import { firstLeague, leaguePath, seasonsOf, type League, type LeagueStore } from "../leagues/leagues";
import { LinkRow } from "../lib/LinkRow";
import { useLoaded } from "../lib/useLoaded";
import { SettingUp, Waiting } from "../lib/Waiting";
import { isPlayerId, playerPath } from "../profile/card";
import type { TrophyStore } from "../trophies/trophies";
import { LeaguePicker } from "./League";
import { SeasonHonours } from "./SeasonHonours";
import { SeasonLine } from "./SeasonLine";
import { SeasonSignUp } from "./SeasonSignUp";
import { HowThisTableWorks, YourPlace } from "./YourPlace";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const LOAD_FAILED = "We couldn't fetch the season. Check your connection and reload.";

const realNow = () => new Date();

/** The wide table's record columns: the letter shown, and the word a screen reader hears. */
const WON_DRAWN_LOST = [
  ["W", "Won"],
  ["D", "Drawn"],
  ["L", "Lost"],
] as const;

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  events: EventStore | null;
  /**
   * The leagues: the page shows one league's seasons, with a picker when there are
   * two or more. Left out, every season is one list, as before there were leagues.
   */
  leagues?: LeagueStore | null;
  /** The season's trophies and awards. Left out, the page shows none and offers none. */
  trophies?: TrophyStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/** The seasons, the league shown, and the table of the season shown, if there is one. */
interface Shown {
  seasons: Season[];
  leagues: League[];
  league: League | null;
  table: SeasonTable | null;
}

/** The season's open night that started first: the one an organizer will close next. */
function nightUnderWay(shown: Shown): string | undefined {
  return [...(shown.table?.openNights ?? [])].sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0]?.id;
}

/**
 * Use inside RequireSession. The season's table: who is where on season points, as close-night
 * wrote them, with the player's own row marked. Each name opens that player's card, which
 * has their nights; a card's link back here marks their row (`?player=`). Earlier seasons are
 * listed underneath.
 */
function SeasonPage({ events, leagues = null, trophies = null, seasonId, askedLeague, now = realNow }: Props & { seasonId: string | null; askedLeague: string | null }) {
  const { state } = useAuth();
  const userId = state.status === "signed-in" ? state.session.user.id : null;
  // The player's row, for "Jump to your row" above a long table.
  const myRow = useId();
  // The row a player card's link marks: brought into view once the table has arrived.
  const [params] = useSearchParams();
  const asked = params.get("player");
  const marked = asked !== null && isPlayerId(asked) ? asked : null;
  const markedRow = useId();

  const load = useMemo(
    () =>
      events
        ? async (): Promise<Shown> => {
            const [seasons, leagueList] = await Promise.all([events.loadSeasons(), leagues ? leagues.loadLeagues() : Promise.resolve([])]);
            const leagueOf = (season: Season | undefined) => leagueList.find((league) => league.id === season?.leagueId) ?? null;
            if (seasonId) {
              // A season in the address that the list leaves out is still asked for: the store says
              // whether there is one (the demo's last season is one, see demo/last-season.ts).
              const table = await events.loadSeason(seasonId);
              return { seasons, leagues: leagueList, league: leagueOf(table?.season), table };
            }
            // The league in the address; else, with two or more, the one the player sees first;
            // else the only one. Then that league's season, as pickSeason() chooses.
            const league = leagueList.find((one) => one.slug === askedLeague) ?? (await leagueFirst(leagues, leagueList, userId, now()));
            const season = pickSeason(league ? seasonsOf(seasons, league) : seasons, now());
            return { seasons, leagues: leagueList, league, table: season ? await events.loadSeason(season.id) : null };
          }
        : null,
    [events, leagues, seasonId, askedLeague, userId, now],
  );
  // While a night of the season is under way, the table changes when an organizer closes it.
  const loaded = useLoaded(load, "the season", { watcher: events, eventOf: nightUnderWay });
  const ready = loaded.name === "ready";
  useEffect(() => {
    if (!ready || marked === null) return;
    // Centred, so the rows around it show too, as "Your row" does.
    document.getElementById(markedRow)?.scrollIntoView?.({ block: "center" });
  }, [ready, marked, markedRow]);

  if (!events || !userId) return null;
  if (loaded.name === "loading") return <SettingUp what="the season" />;
  if (loaded.name === "failed") {
    return (
      <section className="tonight">
        <h1>Season</h1>
        <Waiting loaded={loaded} failed={LOAD_FAILED} />
      </section>
    );
  }

  const { seasons, leagues: leagueList, league, table } = loaded.value;
  // The league's seasons alone, once there is a league to show.
  const listed = league ? seasonsOf(seasons, league) : seasons;
  const picker = <LeaguePicker leagues={leagueList} current={league?.id ?? null} />;
  if (!table) {
    return (
      <section className="tonight">
        {picker}
        <h1>{seasonId ? "No such season" : "No season yet"}</h1>
        <p className="muted">
          {seasonId
            ? "The link may be wrong. Every season is in the list below."
            : "When an organizer sets one up, its table shows up here."}
        </p>
        <EarlierSeasons seasons={seasonId ? seasons : listed} current={null} />
        {!seasonId && <TheLeague league={league} />}
      </section>
    );
  }

  const { season } = table;
  const today = now();
  const rows = seasonPlaces(table.standings);
  // On a season with nights in rating sections, the section each player played in
  // on their last night: on the season line on a phone, in a column of its own on a wide screen.
  const sectionOf = new Map(rows.map((row) => [row.userId, lastSection(row)]));
  const sectioned = [...sectionOf.values()].some((section) => section !== null);
  const underWay = nightsUnderWay(table, today);
  const points = howPointsAreEarned(season.scoringRule);
  const when = seasonState(season, today);
  // A store that offers the season sign-up, and a table that says who has.
  const signUps =
    events.signUpForSeason && events.leaveSeason && table.signUps
      ? {
          events: {
            signUpForSeason: (seasonId: string, player: string) => events.signUpForSeason!(seasonId, player),
            leaveSeason: (seasonId: string, player: string) => events.leaveSeason!(seasonId, player),
          },
          list: table.signUps,
        }
      : null;
  // History, so on a laptop the table takes the shell's whole width.
  return (
    <section className="tonight wide">
      {picker}
      <p className="label">
        {when === "finished" ? "Finished" : when === "to-come" ? "Still to come" : "Under way"} · {seasonDates(season)}
      </p>
      <h1>{season.name}</h1>
      {/* A Ladder season has a ladder as well as its table. */}
      {season.format === "ladder" && events.loadLadder && (
        <p>
          <Link className="button" to={`/season/${season.id}/ladder`}>
            The ladder
          </Link>
        </p>
      )}
      {underWay.map((night) => (
        <p key={night.id} className="notice" role="status">
          {night.name} has started. It counts once an organizer closes it.
        </p>
      ))}
      {/* The player's next move on this page, before the table (rule 1): the whole season at once. */}
      {signUps && takesSignUps(season, today) && (
        <SeasonSignUp events={signUps.events} season={season} userId={userId} signedUp={signUps.list.includes(userId)} />
      )}
      {/* Once the season is over: its trophies and awards, or for its organizer the button that awards them. */}
      <SeasonHonours trophies={trophies} leagues={leagues} table={table} now={now} />
      {rows.length === 0 ? (
        <p className="muted">No meetup of this season has been closed yet. The table starts with the first.</p>
      ) : (
        <section className="standings" aria-labelledby="season-title">
          <h2 className="label" id="season-title">
            The table
          </h2>
          <YourPlace rows={rows} me={userId} rowId={myRow} />
          {!rows.some((row) => row.userId === userId) && <p className="muted">Your first meetup puts you in the table.</p>}
          {/* One table for a phone and a laptop. On a phone each record is the
              season line under the name; on a wide screen the same numbers have columns of their
              own, and the season line goes. Whichever is not shown is display: none, so a screen
              reader hears each number once. */}
          <table className="season-table">
            <thead>
              <tr>
                <th scope="col" className="place">
                  <span aria-hidden="true">#</span>
                  <span className="visually-hidden">Place</span>
                </th>
                <th scope="col">Player</th>
                <th scope="col" className="number wide-only season-nights">
                  Meetups
                </th>
                {WON_DRAWN_LOST.map(([letter, word]) => (
                  <th key={letter} scope="col" className="number wide-only season-wdl">
                    <span aria-hidden="true">{letter}</span>
                    <span className="visually-hidden">{word}</span>
                  </th>
                ))}
                {sectioned && (
                  <th scope="col" className="wide-only season-section">
                    Last played in
                  </th>
                )}
                <th scope="col" className="number wide-only season-rating">
                  Club rating
                </th>
                <th scope="col" className="number">
                  Pts
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const mine = row.userId === userId;
                // Marked from a player card: drawn as the player's own row is, and said as the one meant.
                const picked = row.userId === marked && !mine;
                return (
                  <tr
                    key={row.userId}
                    {...(mine ? { className: "mine", id: myRow, tabIndex: -1 } : {})}
                    {...(picked ? { className: "mine marked", id: markedRow, "aria-current": "true" as const } : {})}
                  >
                    <td className="place">{row.place}</td>
                    <td>
                      {/* The name opens the player's card, a 48px target (rule 6). */}
                      <Link className="row-link" to={playerPath(row.userId)}>
                        <span className="standing-name">
                          {row.displayName}
                          {/* The space outside the span, so the link's name reads "Ellie Park (you)". */}
                          {mine && (
                            <>
                              {" "}
                              <span className="muted">(you)</span>
                            </>
                          )}
                        </span>
                      </Link>
                      {/* The night table's shorthand, so the line fits on one row of a 320px phone;
a screen reader hears the words. */}
                      <SeasonLine
                        nights={row.nightsPlayed}
                        wins={row.wins}
                        draws={row.draws}
                        losses={row.losses}
                        section={sectionOf.get(row.userId) ?? null}
                      />
                    </td>
                    <td className="number wide-only season-nights">{row.nightsPlayed}</td>
                    <td className="number wide-only season-wdl">{row.wins}</td>
                    <td className="number wide-only season-wdl">{row.draws}</td>
                    <td className="number wide-only season-wdl">{row.losses}</td>
                    {sectioned && <td className="wide-only season-section">{sectionOf.get(row.userId) ?? ""}</td>}
                    {/* Empty for a hidden rating, as for none yet: no dash, no "hidden". */}
                    <td className="number wide-only season-rating">{row.rating ?? ""}</td>
                    <td className="number season-points">{formatPoints(row.points)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {/* Left off a printed table: paper has nothing to tap. */}
          <p className="muted screen-only">Tap a name to open that player&apos;s card: their rating, their meetups and every game.</p>
          {/* The key to the row's shorthand is folded with the rest of what the table means,
as the night table's key is. It holds under any scoring rule, so the fold is
              always there. */}
          <HowThisTableWorks>
            <p className="muted">W won, D drew, L lost.</p>
            {points && <p className="muted">{points}</p>}
          </HowThisTableWorks>
        </section>
      )}
      {/* A season's nights are one tap from its table: on a phone they were only in
          the menu. A laptop has Past nights in its sidebar. */}
      <RowGroup className="phone-only season-onward">
        <Row to="/nights" lead={<Icon name="history" />} title="Past meetups" detail="Final tables and pairings" chevron />
      </RowGroup>
      <EarlierSeasons seasons={listed} current={season.id} />
      <TheLeague league={league} />
    </section>
  );
}

/**
 * The league the player sees first when the address names none: with two or more,
 * by the player's nights (firstLeague()); with one, that one. A failed answer is no reason to show
 * no season: it falls back to the club's first league.
 */
async function leagueFirst(store: LeagueStore | null, leagues: League[], userId: string | null, now: Date): Promise<League | null> {
  if (leagues.length < 2 || !store || !userId) return leagues[0] ?? null;
  try {
    return firstLeague(leagues, await store.loadPlayerLeagues(userId, now));
  } catch (error) {
    console.error("Could not tell which league the player plays in", error);
    return leagues[0] ?? null;
  }
}

/** The league's own page: who runs it and every season. */
function TheLeague({ league }: { league: League | null }) {
  if (!league) return null;
  return (
    <section className="past-link" aria-label="The league">
      <h2 className="label">The league</h2>
      <ul className="past-nights">
        <LinkRow to={leaguePath(league.slug)} name={league.name} detail={league.place ?? "Who runs it, and every season"} />
      </ul>
    </section>
  );
}

/** Every other season, the latest first, each linking to its table. */
function EarlierSeasons({ seasons, current }: { seasons: Season[]; current: string | null }) {
  const others = seasons.filter((season) => season.id !== current);
  if (others.length === 0) return null;
  return (
    <section className="past-link" aria-label="Other seasons">
      <h2 className="label">Other seasons</h2>
      <ul className="past-nights">
        {others.map((season) => (
          <LinkRow key={season.id} to={`/season/${season.id}`} name={season.name} detail={seasonDates(season)} />
        ))}
      </ul>
    </section>
  );
}

/**
 * The season in the address, or the current one of the league in the address, or of the league the
 * player sees first. Keyed by both, so another season's or league's page starts afresh.
 */
export function SeasonRoute({ events, leagues = null, trophies = null, now }: Props) {
  const { id = null } = useParams();
  // The league picker's choice is in the address, so a link to it can be shared.
  const [params] = useSearchParams();
  const askedLeague = id ? null : params.get("league");
  return (
    <SeasonPage
      key={id ?? `current:${askedLeague ?? ""}`}
      events={events}
      leagues={leagues}
      trophies={trophies}
      seasonId={id}
      askedLeague={askedLeague}
      {...(now ? { now } : {})}
    />
  );
}
