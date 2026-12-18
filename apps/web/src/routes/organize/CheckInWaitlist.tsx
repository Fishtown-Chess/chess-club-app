// Who waits for a space on a night with a limit, on the check-in list: in the order they
// joined, each checked in once spaces are released, or moved up ahead of the line before that,
// which asks first in the app's sheet (rule 5).
import type { ReactNode } from "react";
import { clockTime, ordinal, type BoardPlayer, type Tonight } from "../../events/events";
import { Sheet } from "../../lib/Sheet";
import type { Act, JustDone, OrganizerNight, OrganizerStore } from "../../organize/organize";
import { movingUp, rowOf, type ListName } from "./checkin-lists";
import { Name, type Named } from "./CheckInNames";

export function CheckInWaitlist({
  night,
  spaces,
  full,
  busy,
  act,
  organize,
  onName,
  checkIn,
  line,
  waitingDone,
  askingUp,
  setAskingUp,
}: {
  night: OrganizerNight;
  spaces: NonNullable<Tonight["spaces"]>;
  /** Every space is taken, as the database counted them. */
  full: boolean;
  busy: string | null;
  act: Act;
  organize: OrganizerStore;
  onName: ((who: Named) => void) | undefined;
  checkIn: (who: BoardPlayer, from: ListName) => void;
  /** The line with "Undo" for a tap just made. */
  line: (item: JustDone) => ReactNode;
  /** Those just checked in from the waitlist, whose line stays where their row was. */
  waitingDone: readonly JustDone[];
  /** The waiting player "Move up" is asking about, in the sheet. */
  askingUp: string | null;
  setAskingUp: (userId: string | null) => void;
}) {
  const waitlist = spaces.waiting;
  return (
    <>
      <h2 className="label">Waiting · {waitlist.length}</h2>
      <p className="small muted">
        {spaces.released
          ? `Since ${clockTime(spaces.releasesAt)}, a space is taken by checking in. In the order they joined:`
          : "In the order they joined. A space that opens up goes to the first by itself."}
      </p>
      <ol className="roster waitlist">
        {waitlist.map((person, index) => {
          const { question, lines } = movingUp(person, index + 1, waitlist, spaces, full);
          const key = `up-${person.userId}`;
          return (
            <li key={person.userId} {...rowOf(person.userId, "waiting")}>
              <span>
                <span className="waitlist-place">{ordinal(index + 1)}</span> <Name who={person} onName={onName} />
              </span>
              {spaces.released ? (
                <button type="button" className="button" disabled={busy !== null} onClick={() => checkIn(person, "waiting")}>
                  Check in
                </button>
              ) : (
                organize.moveUp && (
                  <button
                    type="button"
                    className="button"
                    disabled={busy !== null}
                    aria-label={`Move up: ${person.displayName}`}
                    onClick={() => setAskingUp(person.userId)}
                  >
                    Move up
                  </button>
                )
              )}
              {/* Out of the line's order, and over the limit if it is full: it asks first (rule 5). */}
              {(askingUp === person.userId || busy === key) && organize.moveUp && (
                <Sheet
                  question={question}
                  yes="Move up"
                  working="Moving up"
                  busy={busy === key}
                  disabled={busy !== null}
                  onYes={() => {
                    setAskingUp(null);
                    // Moved up, they hold a space: the keyboard goes to their row among those coming.
                    act(key, () => organize.moveUp!(night.id, person.userId), person.displayName, undefined, () =>
                      document.querySelector<HTMLElement>(`[data-row="person-${person.userId}:coming"]`),
                    );
                  }}
                  onBack={() => setAskingUp(null)}
                >
                  {lines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </Sheet>
              )}
            </li>
          );
        })}
        {waitingDone.map((item) => line(item))}
      </ol>
    </>
  );
}
