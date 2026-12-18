// "Close the night" on an open Swiss night's page: what closing writes, what holds it
// up, and the question before it, in the app's sheet.
import { Link } from "react-router";
import type { ClubFunctions } from "../../functions/functions";
import type { Tonight } from "../../events/events";
import { Sheet } from "../../lib/Sheet";
import type { Act, OrganizerNight } from "../../organize/organize";
import { sectionsClosingQuestion, stillWaiting } from "./organize-night";
import type { KeyboardTo } from "./useKeyboardAfterTap";

export function CloseNight({
  night,
  details,
  closeHolds,
  busy,
  act,
  functions,
  asking,
  setAsking,
  toStatus,
}: {
  night: OrganizerNight;
  details: Tonight;
  /** What keeps the night from closing, in the words a refusal to close uses. */
  closeHolds: readonly string[];
  busy: string | null;
  act: Act;
  functions: ClubFunctions;
  asking: string | null;
  setAsking: (asking: "close" | null) => void;
  /** Closing is said in the night's line at the top: the keyboard goes there. */
  toStatus: KeyboardTo;
}) {
  // What closing would do to results nobody has answered yet.
  const waiting = stillWaiting(details.rounds);
  return (
    <section className="organize-close" aria-labelledby="organize-close">
      <h2 className="label" id="organize-close">
        Close the meetup
      </h2>
      <p className="muted">
        Closing writes the final table and the season points. Ratings don&apos;t wait for it: each game&apos;s rating change counts as
        soon as its result is final. Every game has to be settled first.
      </p>
      {night.seasonId === null && (
        <p className="notice" role="note" aria-label="No season">
          This meetup is in no season, so its points will count toward no season table, and a closed meetup can&apos;t be moved into
          one. <Link to={`/organize/nights/${night.id}/edit`}>Put it in a season</Link> before closing.
        </p>
      )}
      {/* Disabled until every game is settled, with what holds it up listed under it. */}
      <button
        type="button"
        className="button"
        disabled={closeHolds.length > 0}
        aria-describedby={closeHolds.length > 0 ? "close-holds" : undefined}
        onClick={() => setAsking("close")}
      >
        Close the meetup
      </button>
      {closeHolds.length > 0 && (
        <ul className="blockers" id="close-holds" aria-label="Before the meetup can close">
          {closeHolds.map((hold) => (
            <li key={hold}>{hold}</li>
          ))}
        </ul>
      )}
      {/* Closing is big, so it asks in the app's sheet (rule 5). The
          question is sectionsClosingQuestion(), whole. It stays up, saying "Closing", until the server
          has answered. Should a game come unsettled while it is up, it says what holds the
          night, and only "Not now" can be tapped. */}
      {(asking === "close" || busy === "close") && (
        <Sheet
          question={sectionsClosingQuestion(night.name, details, night.rounds)}
          yes="Close the meetup"
          working="Closing"
          busy={busy === "close"}
          disabled={busy !== null || closeHolds.length > 0}
          onYes={() => act("close", () => functions.closeNight(night.id), undefined, undefined, toStatus)}
          onBack={() => setAsking(null)}
        >
          {/* Results reported and not answered yet do not hold closing up, and closing makes them
              final as reported: said before what closing writes. */}
          {waiting && <p>{waiting}</p>}
          <p>Closing writes the final table and the season points.</p>
          {closeHolds.length > 0 && (
            <ul className="blockers" aria-label="Before the meetup can close">
              {closeHolds.map((hold) => (
                <li key={hold}>{hold}</li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </section>
  );
}
