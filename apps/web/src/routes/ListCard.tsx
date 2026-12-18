// The card before check-in opens: whether the player is on the list for the night, said in
// words first, under the night's name. Tonight draws it for a night with no limit and YourSpace for
// a night with one, so the states look alike whichever night it is. Three states: not on the
// list yet (red, the one thing waiting on them), on the list or the waitlist (quiet), and said they
// can't make it (quiet).
import type { ReactNode } from "react";

interface Props {
  /**
   * Whether the player still has something to do: not on the list yet, on a night with room or a
   * full one. That is the one red thing on the screen (rule 2). On the list, or waiting for a
   * space, the card is quiet.
   */
  waitingOnYou: boolean;
  /** The card's label, in words, so the state is never told by colour alone. */
  label: string;
  /** A tick before the label: on the list. */
  tick?: boolean;
  /** The card's sentence, which a screen reader hears when it changes. */
  line: string;
  /** What the player can do about it, and anything else the card says. */
  children?: ReactNode;
}

/**
 * The card for a player who said they can't make it. The database keeps that
 * they said no, so the card says it plainly and is quiet: nothing waits on them, so no red, and the
 * strip and the dot stay away. `change` is the quiet way to change their mind: "Count me in", or on
 * a full night "Join the waitlist".
 *
 * "Take me off the waitlist" keeps the same "no", and the database keeps nothing more, so only the
 * screen the tap was made on knows which it was. Straight after that tap (`offWaitlist`) the card
 * says what the player did, not words they never said; on a later visit, the "no".
 */
export function NotComingCard({ full, change, offWaitlist = false }: { full: boolean; change: ReactNode; offWaitlist?: boolean }) {
  return (
    <ListCard waitingOnYou={false} label="Not coming" line={offWaitlist ? "You took yourself off the waitlist." : "You said you can't make it."}>
      <p className="small">{full ? "Changed your mind? The meetup is full now, so you'd join the waitlist." : "Changed your mind?"}</p>
      {change}
    </ListCard>
  );
}

/**
 * On the list, before check-in opens: one quiet row. The state on the left, with when
 * check-in opens under it in small type, and the way out on the right. Nothing waits on the
 * player, so it takes little room. A screen reader still hears the whole sentence, "You're on the
 * list. Check-in opens at 3:00 PM."; the eye has the label for the first half. `news` is said in
 * its place, in sight and at reading size, when the space only just became theirs.
 */
export function OnListRow({ opens, news, children }: { opens: string; news?: string | undefined; children: ReactNode }) {
  return (
    <div className="tonight-you list-card on-list on-list-row">
      <div>
        <p className="list-card-label">
          <span aria-hidden="true">✓ </span>On the list
        </p>
        <p role="status" className="small muted after-tap" tabIndex={-1}>
          {news ? <span className="on-list-news">{news}</span> : <span className="visually-hidden">You&apos;re on the list.</span>} Check-in opens at {opens}.
        </p>
      </div>
      {children}
    </div>
  );
}

export function ListCard({ waitingOnYou, label, tick = false, line, children }: Props) {
  return (
    <div className={`tonight-you list-card ${waitingOnYou ? "not-on-list" : "on-list"}`}>
      <p className="list-card-label">
        {tick && <span aria-hidden="true">✓ </span>}
        {label}
      </p>
      <p role="status" className="list-card-line after-tap" tabIndex={-1}>
        {line}
      </p>
      {children}
    </div>
  );
}
