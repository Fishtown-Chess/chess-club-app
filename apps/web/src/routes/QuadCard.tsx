// A quad of a Ladder night: its table as results come in, and its games round by
// round with the same boards list Tonight shows a Swiss round in. Tonight shows the player's own
// quad first; the organizer's night page shows each quad's table above its results board.
import { formatPoints, type NightQuad, type Tonight } from "../events/events";
import { nightNameOf, quadBoards, quadTable, QUAD_RULE, tableNote } from "../ladder/ladder";
import { PlayerLink } from "../lib/PlayerLink";
import { Boards } from "./NightTables";

/**
 * The quad's table as it stands, first to last by the Ladder's tiebreaks (`quadTable()`). A table
 * that can still change says so under it, and so does a tie for first that wants an armageddon game.
 */
export function QuadTable({ tonight, quad, me }: { tonight: Pick<Tonight, "rounds" | "attendees">; quad: NightQuad; me: string }) {
  const table = quadTable(tonight, quad);
  const nameOf = nightNameOf(tonight);
  const note = tableNote(table, nameOf);
  const id = `quad-table-${quad.number}`;
  return (
    <section className="standings quad-table" aria-labelledby={id}>
      <h3 className="visually-hidden" id={id}>
        {quad.label} table
      </h3>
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
          </tr>
        </thead>
        {/* Dimmed while a game has no result: the order can still change (rule 3). */}
        <tbody className={table.done ? undefined : "muted"}>
          {table.order.map((userId, index) => (
            <tr key={userId} {...(userId === me ? { className: "mine" } : {})}>
              <td className="place">{index + 1}</td>
              <td>
                <span className="standing-name">
                  <PlayerLink userId={userId}>{nameOf(userId)}</PlayerLink>
                  {userId === me && <span className="muted"> (you)</span>}
                </span>
              </td>
              <td className="number">{formatPoints(table.scores[userId] ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {note && <p className="small muted">{note}</p>}
    </section>
  );
}

/**
 * One quad on Tonight: its name, who is in it, its table, and its games round by round with the
 * boards and colours. `mine` marks the player's own, which leads the screen.
 */
export function QuadCard({ tonight, quad, me, mine = false }: { tonight: Tonight; quad: NightQuad; me: string; mine?: boolean }) {
  const boards = quadBoards(tonight, quad.number);
  const rounds = [...new Set(boards.map(({ round }) => round))];
  const nameOf = nightNameOf(tonight);
  const id = `quad-${quad.number}`;
  return (
    <section className={mine ? "quad-card mine" : "quad-card"} aria-labelledby={id}>
      <h2 className="label" id={id}>
        {mine ? `Your quad · ${quad.label}` : quad.label}
      </h2>
      <p className="small muted">{quad.players.map((userId) => (userId === me ? `${nameOf(userId)} (you)` : nameOf(userId))).join(", ")}</p>
      <QuadTable tonight={tonight} quad={quad} me={me} />
      {rounds.map((round) => (
        <div key={round} className="quad-round">
          <p className="label">Round {round}</p>
          <Boards
            round={{ number: round, boards: boards.filter((game) => game.round === round).map((game) => game.board) }}
            rounds={tonight.rounds}
            me={me}
            title={`${quad.label}, round ${round}`}
          />
        </div>
      ))}
      {mine && <p className="small muted">{QUAD_RULE}</p>}
    </section>
  );
}
