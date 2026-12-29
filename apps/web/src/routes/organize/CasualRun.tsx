// An open casual night on the organizer's page: pairing everyone once, where they
// start, and closing the night, which writes no table.
import type { ReactNode } from "react";
import { clockTime, findsGames, type Tonight } from "../../events/events";
import { Sheet } from "../../lib/Sheet";
import { useEachMinuteUntil } from "../../lib/useEachMinuteUntil";
import type { Act, OrganizerNight, OrganizerStore, Undoing } from "../../organize/organize";
import { CASUAL_NO_SHOW_MINUTES } from "../casual-night";
import { Boards } from "../NightTables";
import { RoomMap } from "./RoomMap";

/**
 * An open casual night on the organizer's page: before the start, who is in and
 * the app pairs everyone checked in at the start time by itself ("Pair now" only once that time has
 * passed, for a start with fewer than two in: nothing starts early); then where everyone
 * starts, and "Close the night", which writes no table. The check-in list goes under it. A meetup
 * with a board count is run from a map of its boards once it has started.
 */
export function CasualRun({
  night,
  details,
  me,
  now,
  busy,
  act,
  undoing,
  organize,
  asking,
  setAsking,
  children,
}: {
  night: OrganizerNight;
  details: Tonight;
  me: string;
  /** The time as the page was drawn. */
  now: Date;
  busy: string | null;
  act: Act;
  undoing: Undoing;
  organize: OrganizerStore;
  asking: string | null;
  setAsking: (asking: "close" | null) => void;
  children: ReactNode;
}) {
  const round = details.rounds[0] ?? null;
  const here = details.attendees.filter((person) => person.checkedIn).length;
  const seated = new Set(round?.boards.flatMap((board) => [board.white.userId, board.black?.userId]) ?? []);
  const free = details.attendees.filter((person) => person.checkedIn && !seated.has(person.userId)).map((person) => person.displayName);
  const pair = organize.pairCasualNight?.bind(organize);
  // Nothing starts before the start time: the clock pairs then, and "Pair now" is for after.
  const startsAt = Date.parse(night.startsAt);
  const started = now.getTime() >= startsAt;
  // Drawn again as the start passes, so the button is there when it can be used.
  useEachMinuteUntil(started ? null : startsAt);
  const close = organize.closeCasualNight?.bind(organize);
  const room = findsGames(details.night);
  return (
    <>
      <section className="organize-rounds" aria-labelledby="organize-casual">
        <h2 className="label" id="organize-casual" tabIndex={-1}>
          Social meetup
        </h2>
        {round === null ? (
          <>
            {room ? (
              <p className="muted">
                {here} checked in. At {clockTime(night.startsAt)} everyone checked in gets a board by club rating, by itself, or a place in
                line for the next one free. After that the app keeps finding games: players ask on their phones, and you can ask for anyone
                from the map.
              </p>
            ) : (
              <p className="muted">
                {here} checked in. At {clockTime(night.startsAt)} everyone checked in gets a board by club rating, by itself. With an odd
                number, the last to check in waits. Whoever checks in after that is paired with whoever has no board.
              </p>
            )}
            {started &&
              (pair && here >= 2 ? (
                <button type="button" id="pair-next" className="button button-primary" disabled={busy !== null} onClick={() => act("pair", () => pair(night.id))}>
                  {busy === "pair" ? "Pairing" : "Pair now"}
                </button>
              ) : (
                <p>Two players need to be checked in to pair.</p>
              ))}
          </>
        ) : room ? (
          <RoomMap night={night} details={details} now={now} busy={busy} act={act} undoing={undoing} organize={organize} />
        ) : (
          <>
            <p className="muted">After the first game everyone plays whoever&apos;s free. There&apos;s nothing to report.</p>
            {free.length > 0 && <p>Without a board: {free.join(", ")}. They play the next person to check in.</p>}
            <p className="muted">
              Paired with someone who isn&apos;t here? Mark that player as left within {CASUAL_NO_SHOW_MINUTES} minutes of the pairing, and
              their opponent plays the next arrival.
            </p>
            <Boards round={round} rounds={details.rounds} me={me} title="Where everyone starts" />
          </>
        )}
      </section>
      <section className="organize-close" aria-labelledby="organize-close">
        <h2 className="label" id="organize-close">
          Close the meetup
        </h2>
        <p className="muted">A social meetup has no table to write. It closes by itself four hours after the start.</p>
        {close && (
          <button type="button" className="button" disabled={busy !== null} onClick={() => setAsking("close")}>
            Close the meetup
          </button>
        )}
        {close && (asking === "close" || busy === "close") && (
          <Sheet
            question={`Close ${night.name}?`}
            yes="Close the meetup"
            working="Closing"
            busy={busy === "close"}
            disabled={busy !== null}
            onYes={() => act("close", () => close(night.id))}
            onBack={() => setAsking(null)}
          >
            <p>Players see it as over. Nothing else changes: no results, no ratings, no season.</p>
          </Sheet>
        )}
      </section>
      {children}
    </>
  );
}
