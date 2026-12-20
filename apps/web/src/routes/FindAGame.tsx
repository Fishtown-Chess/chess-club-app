// The player's card at a social meetup that keeps finding games. Its
// words are find-a-game.ts's. One button, "Find me a game" or "Stop looking"; one quiet link while
// the app has just pointed the player at a board, which opens what they can say about it; and under
// them the tap just made, with "Undo" for ten seconds. The database decides every tap: one it
// refuses says the room changed first, with the card showing how things stand now.
import { useEffect, useRef, useState } from "react";
import { RoomTapRefusedError, type EventStore, type RoomTap } from "../events/events";
import { Tray } from "../lib/Tray";
import { buttonFor, cardWords, refusalWords, ROOM_MOVED_ON, sayOffer, TAP_FAILED, tapNote, UNDO_SECONDS, UNDO_TOO_LATE, UNDONE, type Seat } from "./find-a-game";

interface Props {
  events: { roomTap: NonNullable<EventStore["roomTap"]>; takeBackTap: NonNullable<EventStore["takeBackTap"]> };
  eventId: string;
  /** Where the database has the player, as the screen last read it. */
  seat: Seat;
  /** Reads the meetup again. Every tap ends with it, whether or not it went through. */
  reload: () => Promise<unknown>;
}

export function FindAGame({ events, eventId, seat, reload }: Props) {
  const [busy, setBusy] = useState(false);
  /** The tap just made, and its id while it can be undone. */
  const [note, setNote] = useState<{ text: string; tapId: string | null } | null>(null);
  /** Why the card is not what the tap asked for: the room changed first. */
  const [movedOn, setMovedOn] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** The offer the tray was opened on: it shows only while the offer is the same (see below). */
  const [saying, setSaying] = useState<string | null>(null);

  useEffect(() => {
    if (!note) return;
    const gone = setTimeout(() => setNote(null), UNDO_SECONDS * 1000);
    return () => clearTimeout(gone);
  }, [note]);

  // A tap takes its button away or changes it, so the keyboard goes to what the tap made once the
  // screen shows it: the message when it didn't get there, or else the card (as useTonightActions does).
  const status = useRef<HTMLDivElement>(null);
  const problem = useRef<HTMLParagraphElement>(null);
  const tapped = useRef(false);
  useEffect(() => {
    if (!tapped.current || busy) return;
    tapped.current = false;
    (problem.current ?? status.current)?.focus();
  });

  /** One write at a time, then the meetup as the database has it now. */
  async function send(write: () => Promise<void>, refused: (code: string) => string) {
    if (busy) return;
    tapped.current = true;
    setBusy(true);
    setSaying(null);
    setMovedOn(null);
    setFailed(false);
    try {
      await write();
    } catch (error) {
      setNote(null);
      if (error instanceof RoomTapRefusedError) setMovedOn(refused(error.code));
      else {
        console.error("Could not send a tap at a social meetup", error);
        setFailed(true);
      }
    }
    await reload();
    setBusy(false);
  }

  const tap = (made: RoomTap) =>
    send(async () => {
      const tapId = await events.roomTap(eventId, made);
      // No tap came back: nothing changed, because the room was no longer as this screen showed it.
      if (tapId === null) setMovedOn(ROOM_MOVED_ON);
      setNote(tapId === null ? null : { text: tapNote(made, seat), tapId });
    }, refusalWords);

  const undo = (tapId: string) =>
    send(async () => {
      await events.takeBackTap(tapId);
      setNote({ text: UNDONE, tapId: null });
    }, () => UNDO_TOO_LATE);

  const words = cardWords(seat);
  const button = buttonFor(seat);
  const offer = sayOffer(seat);
  const offerKey = offer && `${offer.board} ${offer.statement} ${offer.choices.map((choice) => choice.seen).join(" ")}`;
  // The room moved on while the tray was open: it goes for good, rather than change its choices under
  // the player's thumb, or open again by itself if the same offer comes back.
  const [offerBefore, setOfferBefore] = useState(offerKey);
  if (offerBefore !== offerKey) {
    setOfferBefore(offerKey);
    setSaying(null);
  }
  const undoId = note?.tapId ?? null;
  return (
    <>
      {/* Above the card, which is not what the tap asked for: this says why. */}
      {movedOn && (
        <p className="notice" role="status">
          {movedOn}
        </p>
      )}
      <div className="your-game">
        <div className="your-game-status after-tap" role="status" aria-label="Your game" tabIndex={-1} ref={status}>
          {words.board !== null && (
            <p className="your-board-line">
              <span className="label">Your board</span> <span className="your-board">{words.board}</span>
            </p>
          )}
          <p>{words.say}</p>
          {words.more && <p className="muted">{words.more}</p>}
        </div>
        <div className="game-actions">
          {/* The next move only for someone in no game: during one, the button should not shout. */}
          <button type="button" className={seat.kind === "idle" ? "button button-primary" : "button"} disabled={busy} onClick={() => void tap(button.tap)}>
            {button.label}
          </button>
          {offer && (
            <button type="button" className="button button-quiet" disabled={busy} onClick={() => setSaying(offerKey)}>
              Not what you see at board {offer.board}?
            </button>
          )}
        </div>
        {note && (
          // The organizer's Undo line, on the player's card: what the tap did, and "Undo" beside it.
          <div className="just-done">
            <span className="small muted" role="status">
              {note.text}
            </span>
            {undoId !== null && (
              <button type="button" className="button button-quiet" disabled={busy} onClick={() => void undo(undoId)}>
                Undo
              </button>
            )}
          </div>
        )}
        {failed && (
          <p className="problem" role="alert" tabIndex={-1} ref={problem}>
            {TAP_FAILED}
          </p>
        )}
      </div>
      {saying !== null && saying === offerKey && offer && (
        <Tray title={`Board ${offer.board}`} detail={offer.statement} onClose={() => setSaying(null)}>
          {offer.choices.map((choice) => (
            <button key={choice.seen} type="button" className="button" onClick={() => void tap({ kind: "say", seen: choice.seen })}>
              {choice.label}
            </button>
          ))}
          <p className="small muted">{offer.hint}</p>
        </Tray>
      )}
    </>
  );
}
