// The organizer's start: every night and the seasons. The night and season forms are in
// NightForm.tsx and SeasonForm.tsx.
import { Icon } from "../../lib/Icon";
import { Row, RowGroup } from "../../lib/Row";
import { useMemo } from "react";
import { Link } from "react-router";
import type { EventStore } from "../../events/events";
import { pickSeason, seasonDates, type Season } from "../../events/season";
import { groupNights, headcount, nightLine, seasonsLine, STATUS_WORDS, statusLook, type OrganizerStore } from "../../organize/organize";
import {
  currentSeasonOf,
  leaguePath,
  leaguesLine,
  RUNS_NO_LEAGUE,
  runsAnything,
  runsLeague,
  whatIRun,
  type League,
  type LeagueStore,
} from "../../leagues/leagues";
import { usePerson } from "../../leagues/useWhatIRun";
import { LinkRow } from "../../lib/LinkRow";
import { nightCells } from "../../lib/nightColumns";
import { WideHead } from "../../lib/WideHead";
import { useLoaded } from "../../lib/useLoaded";
import { Waiting } from "../../lib/Waiting";

const realNow = () => new Date();

/** What the organizer's screens are given: the stores, and the time for the tests. */
export interface OrganizeProps {
  /** Null only in a build with no backend, where nobody can be signed in. */
  organize: OrganizerStore | null;
  events: EventStore | null;
  /** The leagues: their list here, and the league field on the season and night forms. */
  leagues?: LeagueStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/**
 * Each league's current season first, in the leagues' order, then the rest, the latest first. With
 * no leagues to go by, the one current season, as before there were leagues.
 */
function seasonsInOrder(seasons: readonly Season[], leagues: readonly League[], now: Date): Season[] {
  const current = leagues.length > 0 ? leagues.flatMap((league) => currentSeasonOf(seasons, league, now) ?? []) : [pickSeason(seasons, now) ?? []].flat();
  const rest = [...seasons].filter((season) => !current.includes(season)).sort((a, b) => b.startsOn.localeCompare(a.startsOn));
  return [...current, ...rest];
}


/**
 * Use inside RequireRole(canOrganize). The organizer's start: every night, drafts too,
 * each opening its own page, and the seasons. A night starts as a draft players cannot see. Only
 * the nights and seasons of the leagues the viewer runs: an admin's are every
 * league's, an organizer's the leagues they are listed for.
 */
export function OrganizeHome({ organize, events, leagues = null, now = realNow }: OrganizeProps) {
  const person = usePerson();
  const load = useMemo(
    () =>
      organize && events
        ? async () => {
            const [nights, seasons, leagueList, runs] = await Promise.all([
              organize.loadNights(),
              events.loadSeasons(),
              leagues ? leagues.loadLeagues() : Promise.resolve([]),
              whatIRun(leagues, person),
            ]);
            return {
              nights: nights.filter((night) => runsLeague(runs, night.leagueId)),
              seasons: seasons.filter((season) => runsLeague(runs, season.leagueId)),
              leagues: leagueList,
              runs,
            };
          }
        : null,
    [organize, events, leagues, person],
  );
  const loaded = useLoaded(load, "the meetups and seasons");
  if (!organize || !events) return null;
  // Nights own the screen: "Nights" with "New night" beside it, tonight's
  // open night as a card at the top, every other night a plain row, and the seasons folded at the foot.
  // On a laptop the nights take the shell's whole width, a row a night with a column for the day,
  // the format, who came, the rounds and the status. The rest keeps the
  // phone's column.
  return (
    <section className="tonight wide">
      <div className="page-top goes-wide">
        <h1 id="organize-nights">Meetups</h1>
        {/* Nothing to make a night in until they run a league. */}
        {(loaded.name !== "ready" || runsAnything(loaded.value.runs)) && (
          <Link className="button button-primary" to="/organize/nights/new">
            New meetup
          </Link>
        )}
      </div>
      {loaded.name !== "ready" ? (
        <Waiting loaded={loaded} what="the meetups" />
      ) : (
        <>
          <section className="organize-list goes-wide" aria-labelledby="organize-nights">
            {!runsAnything(loaded.value.runs) ? (
              <p className="muted">{RUNS_NO_LEAGUE}</p>
            ) : loaded.value.nights.length === 0 ? (
              <p className="muted">No meetups yet. Make one, then open it so players can see it.</p>
            ) : (
              <>
                <WideHead
                  className="night-columns"
                  cells={["Date", "Meetup", "Format", "Players", { text: "Rounds", number: true }, "Status", ""]}
                />
                {groupNights(loaded.value.nights, now()).map((group) => (
                  <section key={group.title} className="organize-group" aria-label={group.title}>
                    <h2 className="label">{group.title}</h2>
                    <ul className="past-nights night-columns">
                      {group.nights.map((night) => {
                        const tonight = group.title === "Today";
                        const when = nightLine(night, now());
                        return (
                          <LinkRow
                            key={night.id}
                            to={`/organize/nights/${night.id}`}
                            name={night.name}
                            detail={when.shown}
                            mono={{ said: when.said }}
                            tag={STATUS_WORDS[night.status]}
                            tagLook={statusLook(night.status, tonight)}
                            card={tonight && night.status === "open"}
                            // The day and time alone: who came has its own column.
                            wide={{ when: nightLine({ ...night, counts: undefined }, now()), cells: nightCells(night, headcount(night, now())) }}
                          />
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </>
            )}
          </section>
          {/* Folded, so the nights own the screen: one row that says how many seasons are running. */}
          <details className="earlier organize-seasons">
            <summary className="label">{seasonsLine(loaded.value.seasons, now())}</summary>
            <div className="organize-list">
              {runsAnything(loaded.value.runs) && (
                <Link className="button" to="/organize/seasons/new">
                  New season
                </Link>
              )}
              {loaded.value.seasons.length === 0 ? (
                <p className="muted">No seasons yet. A meetup can belong to one, so its points add up in the season table.</p>
              ) : (
                <ul className="past-nights">
                  {seasonsInOrder(loaded.value.seasons, loaded.value.leagues, now()).map((season) => (
                    <LinkRow
                      key={season.id}
                      to={`/organize/seasons/${season.id}`}
                      name={season.name}
                      // With two or more leagues, a season says whose it is.
                      detail={
                        loaded.value.leagues.length > 1
                          ? `${seasonDates(season)} · ${loaded.value.leagues.find((league) => league.id === season.leagueId)?.name ?? ""}`
                          : seasonDates(season)
                      }
                    />
                  ))}
                </ul>
              )}
            </div>
          </details>
          {/* The leagues, folded like the seasons: most clubs have one. */}
          {leagues && (
            <details className="earlier organize-seasons">
              <summary className="label">{leaguesLine(loaded.value.leagues)}</summary>
              <div className="organize-list">
                {/* Only an admin makes a league (to confirm). */}
                {loaded.value.runs.admin && (
                  <Link className="button" to="/organize/leagues/new">
                    New league
                  </Link>
                )}
                <ul className="past-nights">
                  {loaded.value.leagues.map((league) => (
                    <LinkRow key={league.id} to={leaguePath(league.slug)} name={league.name} detail={league.place ?? "Its page, its seasons and who runs it"} />
                  ))}
                </ul>
              </div>
            </details>
          )}
          {/* The one code the club prints for the door. */}
          <section className="organize-list" aria-labelledby="organize-door">
            <h2 className="label" id="organize-door">
              The door
            </h2>
            <Link className="button" to="/organize/door">
              Print the door code
            </Link>
          </section>
        </>
      )}
      {/* The organizer's other tools as rows on one card: how the nights went, as
          players answered; who was new each night and who came back within four weeks;
          and a private note for the admins about a member, since organizers can't ban. */}
      <RowGroup className="organize-tools">
        <Row to="/organize/feedback" lead={<Icon name="said" />} title="What players said" chevron />
        <Row to="/organize/came-back" lead={<Icon name="cameBack" />} title="Who came back" chevron />
        <Row to="/organize/concern" lead={<Icon name="concern" />} title="Flag a concern" chevron />
      </RowGroup>
    </section>
  );
}
