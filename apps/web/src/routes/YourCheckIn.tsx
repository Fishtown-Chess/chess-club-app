// The player's own card on the Tonight screen before they have a board: whether they are
// on the list before check-in opens, and checking in once it has.
import type { ReactNode } from "react";
import type { NightPhase } from "../events/events";
import { NO_GAME_LEFT } from "../first-run/first-run";
import { NOT_ON_THE_LIST } from "../lib/useNotOnList";
import { ListCard, NotComingCard, OnListRow } from "./ListCard";
import type { Action } from "./useTonightActions";

/** A button for an action, as Tonight draws its own: the label, what it says while working, and whether it is the next move. */
type Button = (action: Action, label: string, working: string, primary?: boolean) => ReactNode;

/**
 * Before check-in opens: on the list, said they can't make it, or not on it yet. The two states
 * must not be mistaken at a glance: not on the list is the one red thing waiting on the
 * player, with its label in words; on the list is quiet, with a tick. Said they can't make it is
 * quiet too, and says so.
 */
export function OnTheList({
  signedUp,
  notComing,
  opens,
  busy,
  act,
  button,
}: {
  signedUp: boolean;
  notComing: boolean;
  /** When check-in opens, on the club's clock. */
  opens: string;
  busy: Action | null;
  act: (action: Action) => void;
  button: Button;
}) {
  return (
    signedUp ? (
      <OnListRow opens={opens}>
        <button type="button" className="button button-quiet" disabled={busy !== null} onClick={() => act("withdraw")}>
          {busy === "withdraw" ? "Taking you off" : "Can't make it"}
        </button>
      </OnListRow>
    ) : notComing ? (
      <NotComingCard full={false} change={button("sign-up", "Count me in", "Adding you")} />
    ) : (
      <ListCard waitingOnYou label="Not on the list yet" line={NOT_ON_THE_LIST}>
        {button("sign-up", "Count me in", "Adding you", true)}
        <p className="small muted">Check-in opens at {opens}.</p>
        {/* A member who isn't coming says so here, and is asked nothing more that night:
without it the red card, the strip and the dot stay until
            check-in opens for everyone who skips a week. */}
        {button("withdraw", "Can't make it", "Sending")}
      </ListCard>
    )
  );
}

/**
 * Once check-in has opened: checked in, or the way to check in (or back in, for a player who left),
 * or, when the last round is paired without them, that no game is left tonight.
 */
export function YourCheckIn({
  phase,
  noGameLeft,
  checkedIn,
  signedUp,
  leftLine,
  backIn,
  soon,
  closes,
  button,
}: {
  phase: NightPhase;
  noGameLeft: boolean;
  checkedIn: boolean;
  signedUp: boolean;
  /** That the player left, and how to come back, if they did. */
  leftLine: string | null;
  /** "I'm back in", for a player who left while the night is open. */
  backIn: ReactNode;
  /** When pairings show up. */
  soon: string;
  /** When check-in closes, on the club's clock. */
  closes: string;
  button: Button;
}) {
  return (
    <>
      {!noGameLeft && phase === "checkin-open" && (
        <div className="tonight-you">
          <p role="status" className="after-tap" tabIndex={-1}>
            {checkedIn
              ? `You're checked in. ${soon}`
              : (leftLine ?? `Check-in is open until ${closes}. Tap when you're in the room.`)}
          </p>
          {checkedIn
            ? button("undo-check-in", "Undo check-in", "Undoing")
            : backIn || button("check-in", "Check in", "Checking you in", true)}
          {!checkedIn && signedUp && button("withdraw", "Can't make it", "Taking you off")}
        </div>
      )}

      {!noGameLeft && phase === "checkin-closed" && (
        <div className="tonight-you">
          <p role="status" className="after-tap" tabIndex={-1}>
            {checkedIn
              ? `You're checked in. ${soon}`
              : (leftLine ?? "Check-in has closed. Find an organizer and they'll add you.")}
          </p>
          {!checkedIn && backIn}
        </div>
      )}

      {noGameLeft && (
        <div className="tonight-you">
          <p role="status" className="after-tap" tabIndex={-1}>
            {NO_GAME_LEFT}
          </p>
        </div>
      )}
    </>
  );
}
