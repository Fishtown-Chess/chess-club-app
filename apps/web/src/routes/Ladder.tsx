// The ladder: a Ladder season's places, top first, in their quad bands, with who
// moved at the season's latest closed night and who has missed weeks in a row. From the season's
// page. Everything here is what seat-quads and close-night wrote; the page only reads it.
import { useMemo } from "react";
import { Link, useParams } from "react-router";
import { useAuth } from "../auth/auth";
import { dayLabel, type EventStore } from "../events/events";
import { seasonDates } from "../events/season";
import { FIRST_WEEK, LADDER_EMPTY, ladderBands, missedLine, moveKey, MOVE_WORDS, NO_MOVES_YET } from "../ladder/ladder";
import { PlayerLink } from "../lib/PlayerLink";
import { useLoaded } from "../lib/useLoaded";
import { SettingUp, Waiting } from "../lib/Waiting";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const LOAD_FAILED = "We couldn't fetch the ladder. Check your connection and reload.";

const realNow = () => new Date();

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  events: EventStore | null;
  now?: () => Date;
}

function LadderPage({ events, seasonId, now = realNow }: Props & { seasonId: string }) {
  const { state } = useAuth();
  const userId = state.status === "signed-in" ? state.session.user.id : null;
  const load = useMemo(() => (events?.loadLadder ? () => events.loadLadder!(seasonId) : null), [events, seasonId]);
  const loaded = useLoaded(load, "the ladder");
  if (!events || !userId) return null;
  const back = (
    <p className="past-link">
      <Link to={`/season/${seasonId}`}>The season&apos;s table</Link>
    </p>
  );
  if (!events.loadLadder) {
    return (
      <section className="tonight">
        <h1>The ladder</h1>
        <p className="muted">The ladder isn&apos;t in this app yet.</p>
        {back}
      </section>
    );
  }
  if (loaded.name === "loading") return <SettingUp what="the ladder" />;
  if (loaded.name === "failed") {
    return (
      <section className="tonight">
        <h1>The ladder</h1>
        <Waiting loaded={loaded} failed={LOAD_FAILED} />
        {back}
      </section>
    );
  }
  const table = loaded.value;
  if (!table || table.season.format !== "ladder") {
    return (
      <section className="tonight">
        <h1>No ladder here</h1>
        <p className="muted">{table ? "This season is a Swiss, so it has a table and no ladder." : "The link may be wrong."}</p>
        {back}
      </section>
    );
  }
  const { season, rows, lastNight } = table;
  const bands = ladderBands(rows);
  return (
    <section className="tonight ladder-page">
      <p className="label">{seasonDates(season)}</p>
      <h1>The ladder</h1>
      <p>
        {season.name}.{" "}
        {lastNight
          ? `Moves are from ${lastNight.name}, ${dayLabel(lastNight.startsAt, now())}: each quad's winner up, its last place down.${rows.some((row) => row.move === "first") ? ` ${FIRST_WEEK}` : ""}`
          : rows.length > 0
            ? NO_MOVES_YET
            : ""}
      </p>
      {rows.length === 0 ? (
        <p className="muted">{LADDER_EMPTY}</p>
      ) : (
        bands.map(({ quad, rows: inBand }) => (
          <section key={quad} className="standings ladder-band" aria-labelledby={`ladder-quad-${quad}`}>
            <h2 className="label" id={`ladder-quad-${quad}`}>
              Quad {quad}
            </h2>
            <table className="night-table">
              <thead>
                <tr>
                  <th scope="col" className="place">
                    <span aria-hidden="true">#</span>
                    <span className="visually-hidden">Rank</span>
                  </th>
                  <th scope="col">Player</th>
                  <th scope="col" className="number">
                    Move
                  </th>
                </tr>
              </thead>
              <tbody>
                {inBand.map((row) => {
                  const missed = missedLine(row.missedWeeks);
                  return (
                    <tr key={row.userId} {...(row.userId === userId ? { className: "mine over" } : {})}>
                      <td className="place">{row.rank}</td>
                      <td>
                        <span className="standing-name">
                          <PlayerLink userId={row.userId}>{row.displayName}</PlayerLink>
                          {row.userId === userId && <span className="muted"> (you)</span>}
                        </span>
                        {missed && <span className="small muted">{missed}</span>}
                      </td>
                      <td className="number">{row.move ? MOVE_WORDS[row.move] : <span className="visually-hidden">Stayed</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ))
      )}
      {rows.length > 0 && (
        <p className="small muted">{moveKey(rows)}</p>
      )}
      {back}
    </section>
  );
}

/** Use inside RequireSession. The ladder of the season in the address. */
export function LadderRoute(props: Props) {
  const { id = "" } = useParams();
  return <LadderPage key={id} {...props} seasonId={id} />;
}
