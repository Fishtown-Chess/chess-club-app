// A league's page: its name, where it plays, what it is, who runs it and its seasons.
// The picker over the Season page is here too, which appears only when there are two or more leagues.
import { useMemo } from "react";
import { Link, useParams } from "react-router";
import { useAuth } from "../auth/auth";
import { canOrganize, isAdmin } from "../auth/roles";
import { seasonDates, seasonState } from "../events/season";
import { leagueSeasonPath, type League, type LeagueStore } from "../leagues/leagues";
import { LinkRow } from "../lib/LinkRow";
import { PlayerLink } from "../lib/PlayerLink";
import { useLoaded } from "../lib/useLoaded";
import { SettingUp, Waiting } from "../lib/Waiting";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const LOAD_FAILED = "We couldn't fetch the league. Check your connection and reload.";

const realNow = () => new Date();

/**
 * The leagues, one link each, over the Season page: shown only when there are two or more.
 * The one shown is marked as the current page, as the header's links are.
 */
export function LeaguePicker({ leagues, current }: { leagues: readonly League[]; current: string | null }) {
  if (leagues.length < 2) return null;
  return (
    <nav className="league-picker" aria-labelledby="league-picker">
      <h2 className="label" id="league-picker">
        League
      </h2>
      <ul>
        {leagues.map((league) => (
          <li key={league.id}>
            <Link to={leagueSeasonPath(league.slug)} {...(league.id === current ? { "aria-current": "page" as const } : {})}>
              {league.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

interface Props {
  /** Null only in a build with no backend, where nobody can be signed in. */
  leagues: LeagueStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/** Use inside RequireSession. A league's page, by the slug in the address. */
export function LeagueRoute({ leagues, now = realNow }: Props) {
  const { slug = "" } = useParams();
  const { state } = useAuth();
  const session = state.status === "signed-in" ? state.session : null;
  const load = useMemo(() => (leagues ? () => leagues.loadLeague(slug) : null), [leagues, slug]);
  const loaded = useLoaded(load, "the league");
  if (!leagues) return null;
  if (loaded.name === "loading") return <SettingUp what="the league" />;
  if (loaded.name === "failed") {
    return (
      <section className="tonight">
        <h1>League</h1>
        <Waiting loaded={loaded} failed={LOAD_FAILED} />
      </section>
    );
  }
  const details = loaded.value;
  if (!details) {
    return (
      <section className="tonight">
        <h1>No such league</h1>
        <p className="muted">
          The link may be wrong. <Link to="/season">Back to the season</Link>
        </p>
      </section>
    );
  }
  const { league, organizers, seasons } = details;
  // Its own organizers and the admins change a league: the list on the page says who.
  const runsIt =
    session !== null &&
    (isAdmin(session.roles) || (canOrganize(session.roles) && organizers.some((person) => person.userId === session.user.id)));
  const today = now();
  return (
    <section className="tonight">
      <p className="label">League</p>
      <h1>{league.name}</h1>
      {league.place && <p>{league.place}</p>}
      {league.description && <p className="league-description">{league.description}</p>}
      <section aria-labelledby="league-organizers">
        <h2 className="label" id="league-organizers">
          Who runs it
        </h2>
        {organizers.length === 0 ? (
          <p className="muted">Nobody is listed yet. An admin can help.</p>
        ) : (
          <ul className="league-organizers">
            {organizers.map((person) => (
              <li key={person.userId}>
                <PlayerLink userId={person.userId}>{person.displayName}</PlayerLink>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="past-link" aria-labelledby="league-seasons">
        <h2 className="label" id="league-seasons">
          Seasons
        </h2>
        {seasons.length === 0 ? (
          <p className="muted">No season yet. When an organizer sets one up, it shows up here.</p>
        ) : (
          <ul className="past-nights">
            {seasons.map((season) => (
              <LinkRow
                key={season.id}
                to={`/season/${season.id}`}
                name={season.name}
                detail={seasonDates(season)}
                {...(seasonState(season, today) === "under-way" ? { tag: "Under way" } : {})}
              />
            ))}
          </ul>
        )}
      </section>
      {runsIt && (
        <p className="past-link">
          <Link to={`/organize/leagues/${league.slug}`}>Change the league</Link>
        </p>
      )}
    </section>
  );
}
