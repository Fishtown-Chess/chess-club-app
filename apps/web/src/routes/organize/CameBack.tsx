// Who came back, for organizers: how many were new each night and how many of them came back
// within four weeks, the brand guide's one number that proves the club works, and the names, so an
// organizer can send a first-timer a note. The database works it out and refuses anyone but an
// organizer or an admin; this screen adds the nights of a season up and lays them out for a phone.
import { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  ALL_NIGHTS,
  firstChoice,
  firstTimersOf,
  nightLine,
  nightsIn,
  nightsSoFar,
  outcomeLine,
  percent,
  rateLine,
  rateOf,
  seasonsOf,
  shortDay,
  totals,
  type CameBackBoard,
  type CameBackNight,
  type CameBackStore,
} from "../../came-back/came-back";
import { addHeard, heardLine } from "../../came-back/heard";
import { dayLabel } from "../../events/events";
import { useLoaded } from "../../lib/useLoaded";
import { WideHead } from "../../lib/WideHead";
import { Waiting } from "../../lib/Waiting";

const realNow = () => new Date();

interface Props {
  /** Null only in a build with no backend, where nobody can be signed in. */
  cameBack: CameBackStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/** The figures that lead: how many were new, how many came back, and the share that did. */
function Headline({ nights, now }: { nights: CameBackNight[]; now: Date }) {
  const sum = totals(nights, now);
  const rate = rateOf(sum);
  const heard = heardLine(addHeard(nights.map((night) => night.heard)), sum.newPlayers);
  return (
    <section className="organize-list" aria-labelledby="came-back-totals">
      {/* The season picker above names what these add up. */}
      <h2 className="label" id="came-back-totals">
        The numbers
      </h2>
      <dl className="said-counts">
        <div>
          <dt className="label">New</dt>
          <dd>{sum.newPlayers}</dd>
        </div>
        <div>
          <dt className="label">Came back</dt>
          <dd>{sum.cameBack}</dd>
        </div>
        <div>
          <dt className="label">Rate</dt>
          <dd>{rate === null ? "Not yet" : percent(rate)}</dd>
        </div>
      </dl>
      <p>{rateLine(sum)}</p>
      {heard && <p className="small">{heard}</p>}
      {sum.notKnown > 0 && (
        <p className="small muted">
          {sum.notKnown === 1 ? "1 first-timer isn't" : `${sum.notKnown} first-timers aren't`} back yet and still inside
          their four weeks.
        </p>
      )}
    </section>
  );
}

/**
 * One row a night, newest first, so the trend reads down the page. On a laptop the table takes the
 * shell's width and the day under each night's name gets a column of its own:
 * the line under the name is display: none there, and the column is below 900px, so the day is
 * heard once.
 */
function WeekByWeek({ nights }: { nights: CameBackNight[] }) {
  return (
    <section className="organize-list standings came-back-weeks" aria-labelledby="came-back-weeks">
      <h2 className="label" id="came-back-weeks">
        Week by week
      </h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Meetup</th>
            <th scope="col" className="wide-only came-back-day">
              Date
            </th>
            <th scope="col" className="number">
              Round one
            </th>
            <th scope="col" className="number">
              New
            </th>
            <th scope="col" className="number">
              Back
            </th>
            <th scope="col" className="number">
              Too soon
            </th>
          </tr>
        </thead>
        <tbody>
          {nights.map((night) => (
            <tr key={night.id}>
              <th scope="row">
                <span className="standing-name">{night.name}</span>
                <span className="season-line">{shortDay(night.startsAt)}</span>
              </th>
              {/* On a laptop the day has its own column, and the line under the name goes. */}
              <td className="wide-only came-back-day">{shortDay(night.startsAt)}</td>
              <td className="number">{night.atRoundOne ?? "-"}</td>
              <td className="number">{night.newPlayers}</td>
              <td className="number">{night.cameBack}</td>
              <td className="number">{night.notKnown}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">
        Round one is the headcount when round one was paired, a bye included. Too soon: new at that meetup, not back yet, and
        still inside their four weeks.
      </p>
    </section>
  );
}

/**
 * Each night's first-timers by name, and what became of them. On a laptop each night is a row:
 * the night, how many came, its first-timers and what became of each, and
 * how they heard, in columns under headings for the eye. The markup is the phone's: only the
 * stylesheet lays it out in a row.
 */
function Names({ board, nights, now }: { board: CameBackBoard; nights: CameBackNight[]; now: Date }) {
  const withNew = nights.filter((night) => night.newPlayers > 0);
  return (
    <section className="organize-list goes-wide came-back-names" aria-labelledby="came-back-names">
      <h2 className="label" id="came-back-names">
        First-timers
      </h2>
      <p>A note from an organizer within two days of someone&apos;s first meetup helps them come back. The app sends nothing.</p>
      {withNew.length > 0 && <WideHead className="came-back-columns" cells={["Meetup", "Who came", "First-timers", "How they heard"]} />}
      {withNew.length === 0 ? (
        <p className="muted">Nobody new on these meetups.</p>
      ) : (
        withNew.map((night) => (
          <section key={night.id} className="said-night" aria-label={night.name}>
            <h3 className="label">
              {night.name} · {dayLabel(night.startsAt, now)}
            </h3>
            <p>{nightLine(night)}</p>
            <p className="small muted">{heardLine(night.heard, night.newPlayers)}</p>
            <ul className="said-comments" aria-label={`New on ${night.name}`}>
              {firstTimersOf(board, night.id).map((player) => (
                <li key={player.userId}>
                  <span className={player.former ? "muted" : undefined}>{player.name}</span>
                  <span className="small muted">{outcomeLine(player, now)}</span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </section>
  );
}

/**
 * Use inside RequireRole(canOrganize). The figures for a season first, then the season night by
 * night, then the names. A season picker when there is more than one to choose from.
 */
export function CameBack({ cameBack, now = realNow }: Props) {
  const load = useMemo(() => (cameBack ? () => cameBack.load() : null), [cameBack]);
  const loaded = useLoaded(load, "who came back");
  const [picked, setPicked] = useState<string | null>(null);
  if (!cameBack) return null;

  const at = now();
  const board = loaded.name === "ready" ? loaded.value : null;
  const all = board ? nightsSoFar(board.nights, at) : [];
  const seasons = seasonsOf(all);
  const choice = picked ?? firstChoice(all);
  const nights = nightsIn(all, choice);

  return (
    <section className="tonight came-back wide">
      <h1>Who came back</h1>
      <p>
        Everyone on their first meetup with us, and whether they came again within four weeks. Worked out from check-ins
        and games. Only organizers and admins can see this.
      </p>
      {loaded.name !== "ready" ? (
        <Waiting loaded={loaded} what="the first meetups" />
      ) : all.length === 0 ? (
        <p className="muted">No meetup has happened yet. First-timers show up here after the first one.</p>
      ) : (
        <>
          {seasons.length > 0 && (
            <div className="panel">
              <label htmlFor="came-back-season">Season</label>
              <select id="came-back-season" value={choice} onChange={(event) => setPicked(event.target.value)}>
                {seasons.map((season) => (
                  <option key={season.id} value={season.id}>
                    {season.name}
                  </option>
                ))}
                <option value={ALL_NIGHTS}>All meetups</option>
              </select>
            </div>
          )}
          <Headline nights={nights} now={at} />
          <WeekByWeek nights={nights} />
          {board && <Names board={board} nights={nights} now={at} />}
        </>
      )}
      <p className="past-link">
        <Link to="/organize">Back to Organize</Link>
      </p>
    </section>
  );
}
