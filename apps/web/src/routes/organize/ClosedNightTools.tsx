// What a closed night's page offers: its final table, on the big screen too, working the
// table and the season out again by hand, and correcting a result. A casual night's: who played whom.
import type { RefObject } from "react";
import { Link } from "react-router";
import type { Tonight } from "../../events/events";
import type { Act, OrganizerNight, OrganizerStore, Undoing } from "../../organize/organize";
import type { Settled } from "../../organize/settled";
import { WORK_TABLE_OUT } from "./organize-night";
import { ResultsBoard } from "./ResultsBoard";

export function ClosedNightTools({
  night,
  details,
  tableBehind,
  workedOut,
  workedOutRef,
  workTableOut,
  busy,
  act,
  organize,
  recompute,
  settled,
  undoing,
  now,
}: {
  night: OrganizerNight;
  details: Tonight | null;
  /** The table was not worked out again after a correction. */
  tableBehind: boolean;
  /** What working the table out again by hand came to: whether anything in it changed. */
  workedOut: "changed" | "same" | null;
  workedOutRef: RefObject<HTMLParagraphElement | null>;
  /** Works the table and the season out again, by hand. */
  workTableOut: () => void;
  busy: string | null;
  act: Act;
  organize: OrganizerStore;
  /** Works the table out again after a correction. */
  recompute: { recompute: () => Promise<unknown> } | undefined;
  settled: ReadonlyMap<string, Settled>;
  undoing: Undoing;
  now: Date;
}) {
  // A casual night wrote no table and has no result to correct.
  if (night.format === "casual") {
    return (
      <p>
        <Link to={`/nights/${night.id}`}>See who played whom</Link>
      </p>
    );
  }
  return (
    <>
      <p>
        <Link to={`/nights/${night.id}`}>See the final table</Link>
      </p>
      <p>
        <Link to={`/nights/${night.id}/big-screen`}>Put the final table on the big screen</Link>
      </p>
      {/* Always offered: a correction works the table out again by itself, and when that step
          fails this is the way to do it, on any organizer's phone, until it has gone through. */}
      <section className="organize-close" aria-labelledby="organize-table">
        <h2 className="label" id="organize-table">
          The table
        </h2>
        {tableBehind ? (
          <p className="notice" role="note" aria-label="The table is behind">
            A corrected result is saved, but the meetup&apos;s table and the season haven&apos;t been worked out again. They still
            show the old result.
          </p>
        ) : (
          <p className="muted">
            After a correction the meetup&apos;s table and the season are worked out again by themselves. If they ever look wrong,
            do it here.
          </p>
        )}
        <button type="button" className={tableBehind ? "button button-primary" : "button"} disabled={busy !== null} onClick={workTableOut}>
          {busy === "recompute" ? "Working it out" : WORK_TABLE_OUT}
        </button>
        {/* Said once the table the screen shows is the one worked out, not while it still looks behind. */}
        {workedOut && !tableBehind && (
          <p role="status" tabIndex={-1} ref={workedOutRef}>
            {workedOut === "changed"
              ? "Done. The table and the season now match the results."
              : "Done. The table already matched the results, so nothing changed."}
          </p>
        )}
      </section>
      {details && details.rounds.length > 0 && (
        <details className="earlier">
          <summary className="label">Correct a result</summary>
          {[...details.rounds].reverse().map((round) => (
            <ResultsBoard
              key={round.number}
              round={round}
              night={details}
              busy={busy}
              act={act}
              organize={organize}
              closed={recompute}
              settled={settled}
              undoing={undoing}
              now={now}
            />
          ))}
        </details>
      )}
    </>
  );
}
