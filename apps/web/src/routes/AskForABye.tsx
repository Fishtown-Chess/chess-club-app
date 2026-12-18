// Requested byes from the player's side: ask to sit a
// round out, for no points, and take it back until the round is paired. Any round not yet paired,
// the last included, as many as the player likes. Neither asks "are you sure" (rule 5):
// asking leaves "Take it back" beside it, and taking it back leaves "Undo" for a few seconds, as the
// organizer's one-tap actions do.
import { useEffect, useRef, useState } from "react";
import { byeChoices, ByeRefusedError, byeRefusedNote, type EventStore, type Tonight } from "../events/events";
import { UNDO_ARMS_MS, UNDO_FOR_MS } from "../organize/organize";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const ACTION_FAILED = "That didn't go through. Check your connection and try again.";

type Busy = { kind: "ask" | "take-back"; round: number } | null;

interface Props {
  /** Needs requestBye and withdrawBye; the screen shows this only when the store has them. */
  events: Required<Pick<EventStore, "requestBye" | "withdrawBye">>;
  tonight: Tonight;
  userId: string;
  /** Looks at the night again, after a write. */
  reload: () => Promise<unknown>;
  /** The time, in milliseconds, for the tests. */
  now?: () => number;
}

/**
 * The player's requested byes: each one waiting, with "Take it back", then a quiet "I have to miss
 * a round" that opens the rounds they can still ask for. Nothing at all when there is nothing to
 * say: none waiting, and no round left that a bye can be for.
 */
export function AskForABye({ events, tonight, userId, reload, now = Date.now }: Props) {
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [said, setSaid] = useState<string | null>(null);
  /** A bye just taken back, which "Undo" asks for again for a few seconds. */
  const [undone, setUndone] = useState<{ round: number; at: number } | null>(null);
  /** When the buttons last moved under the player's finger: a second tap must not land on what took their place. */
  const [movedAt, setMovedAt] = useState(0);
  const [, setTick] = useState(0);
  const question = useRef<HTMLParagraphElement>(null);

  // While something waits on the clock (Undo arming or going), the card is drawn again each second.
  const waitingOnClock = (undone !== null && now() - undone.at < UNDO_FOR_MS) || now() - movedAt < UNDO_ARMS_MS;
  useEffect(() => {
    if (!waitingOnClock) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), 1_000);
    return () => window.clearInterval(timer);
  }, [waitingOnClock]);
  useEffect(() => {
    if (choosing) question.current?.focus();
  }, [choosing]);
  // Asking, taking back, Undo and "Go back" each draw the card anew, and the keyboard dropped to the
  // top of the page. Once the write is done it goes to what the tap made: the
  // message when it didn't go through, else what the card says now, else its first button.
  const box = useRef<HTMLDivElement>(null);
  const tapped = useRef(false);
  useEffect(() => {
    if (!tapped.current || busy !== null) return;
    tapped.current = false;
    const card = box.current;
    (card?.querySelector<HTMLElement>(".problem") ?? card?.querySelector<HTMLElement>(".after-tap") ?? card?.querySelector<HTMLElement>("button"))?.focus();
  });

  const { waiting, open } = byeChoices(tonight, userId);
  const armed = now() - movedAt >= UNDO_ARMS_MS;
  // "Undo" stays up for a few seconds, unless the round has been asked for again or can't be any more.
  const undoUp = undone !== null && now() - undone.at < UNDO_FOR_MS && open.includes(undone.round);

  async function write(kind: "ask" | "take-back", round: number) {
    if (busy) return;
    tapped.current = true;
    setBusy({ kind, round });
    setSaid(null);
    try {
      if (kind === "ask") await events.requestBye(tonight.night.id, userId, round);
      else await events.withdrawBye(tonight.night.id, userId, round);
    } catch (error) {
      console.error(`Could not ${kind === "ask" ? "ask for" : "take back"} a bye`, error);
      setSaid(error instanceof ByeRefusedError ? byeRefusedNote(error.reason, error.round) : ACTION_FAILED);
      setBusy(null);
      void reload();
      return;
    }
    setChoosing(false);
    setUndone(kind === "take-back" ? { round, at: now() } : null);
    setMovedAt(now());
    await reload();
    setBusy(null);
  }

  const problem = said && (
    <p className="problem" role="alert" tabIndex={-1}>
      {said}
    </p>
  );

  if (waiting.length === 0 && !undoUp && open.length === 0) return problem ? <div className="bye-request" ref={box}>{problem}</div> : null;

  return (
    <div className="bye-request" ref={box}>
      {waiting.map((request, index) => (
        <div key={request.round} className="bye-waiting">
          <p role={index === 0 ? "status" : undefined} className={index === 0 ? "after-tap" : undefined} tabIndex={-1}>
            You&apos;re sitting out round {request.round}, for no points.
          </p>
          <p className="small muted">You can take it back until round {request.round} is paired.</p>
          <button
            type="button"
            className="button button-quiet"
            disabled={busy !== null || !armed}
            aria-label={waiting.length > 1 ? `Take it back: round ${request.round}` : undefined}
            onClick={() => void write("take-back", request.round)}
          >
            {busy?.kind === "take-back" && busy.round === request.round ? "Taking it back" : "Take it back"}
          </button>
        </div>
      ))}
      {undone && undoUp && (
        <div className="just-done">
          <span role="status" className={waiting.length === 0 ? "after-tap" : undefined} tabIndex={-1}>
            You&apos;ll play round {undone.round} after all.
          </span>
          <button type="button" className="button button-quiet" disabled={busy !== null || !armed} onClick={() => void write("ask", undone.round)}>
            Undo
          </button>
        </div>
      )}
      {open.length > 0 &&
        (choosing ? (
          <>
            <p className="game-question" tabIndex={-1} ref={question}>
              Which round will you miss?
            </p>
            <p className="muted">You sit it out for no points, at the meetup or for the season. Come back for any round after it.</p>
            <div className="choices">
              {open.map((round) => (
                <button key={round} type="button" className="button" disabled={busy !== null} onClick={() => void write("ask", round)}>
                  {busy?.kind === "ask" && busy.round === round ? "Asking" : `Round ${round}`}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="button button-quiet"
              disabled={busy !== null}
              onClick={() => {
                tapped.current = true;
                setChoosing(false);
              }}
            >
              Go back
            </button>
          </>
        ) : (
          <button
            type="button"
            className="button button-quiet"
            disabled={busy !== null || !armed}
            onClick={() => {
              setSaid(null);
              setChoosing(true);
            }}
          >
            {waiting.length > 0 ? "I have to miss another round" : "I have to miss a round"}
          </button>
        ))}
      {problem}
    </div>
  );
}
