// Pieces of the Tonight screen: the lists of who is here or coming, and leaving partway
// through the night.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { withRating, type BoardPlayer } from "../events/events";
import { Avatar } from "../lib/Avatar";
import { Confirm } from "../lib/Confirm";
import { PlayerLink } from "../lib/PlayerLink";
import type { Action } from "./useTonightActions";

/**
 * A short list hides at least this many names. The button is a row as tall as a name, so hiding
 * one name saves nothing: nobody taps "Show all 6" to see one more.
 */
export const WORTH_HIDING = 2;

/**
 * Who is here, or coming. A standing request to sit a round out is said quietly beside the name,
 * for everyone to see (US Chess's advice is to post the list of bye
 * requests early, for all to see).
 *
 * With `first`, a long list shows that many names and a quiet "Show all 27" under them, which
 * opens the rest in place. The rest are in the page all along, hidden, so a
 * printed sheet has every name.
 */
export function People({
  title,
  people,
  me,
  sittingOut = new Map(),
  you,
  first,
}: {
  title: string;
  people: readonly BoardPlayer[];
  me: string;
  sittingOut?: ReadonlyMap<string, number>;
  you?: ReactNode;
  /** How many names a long list shows until it is asked for the rest. Left out: every name. */
  first?: number | undefined;
}) {
  const [all, setAll] = useState(false);
  const long = first !== undefined && people.length >= first + WORTH_HIDING;
  const id = useId();
  return (
    <section className="people" aria-label={title}>
      <h2 className="label">
        {title} · {people.length}
      </h2>
      {you}
      {people.length === 0 ? (
        <p className="muted">Nobody yet.</p>
      ) : (
        <ul id={id}>
          {people.map((person, at) => (
            <li key={person.userId} hidden={long && !all && at >= first}>
              {/* Their initials, for the eye. Then the name, with the rating beside
                  it, which opens the player's card. */}
              <Avatar name={person.displayName} />
              <PlayerLink userId={person.userId}>{withRating(person)}</PlayerLink>
              {person.userId === me && <span className="muted"> (you)</span>}
              {sittingOut.has(person.userId) && <span className="muted"> · Sitting out round {sittingOut.get(person.userId)}</span>}
            </li>
          ))}
        </ul>
      )}
      {long && (
        <button type="button" className="button button-quiet people-more" aria-expanded={all} aria-controls={id} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${people.length}`}
        </button>
      )}
    </section>
  );
}

/**
 * Leaving partway through the night: the player takes their own check-in back, so the next
 * round is paired without them. Asks first. The games they played stand and count.
 */
export function Leaving({ round, busy, leave, question: asks }: { round: number; busy: Action | null; leave: () => void; /** In place of the round's question, where the meetup has no rounds. */ question?: string }) {
  const [asking, setAsking] = useState(false);
  // The question takes the keyboard and a screen reader when it appears, as the report and dispute
  // questions do, and "Go back" gives it back to "I'm leaving".
  const question = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    (asking ? question.current : opener.current)?.focus();
  }, [asking]);
  const ask = (next: boolean) => {
    moved.current = true;
    setAsking(next);
  };
  if (!asking) {
    return (
      <button ref={opener} type="button" className="button button-quiet" disabled={busy !== null} onClick={() => ask(true)}>
        I&apos;m leaving
      </button>
    );
  }
  return (
    <div className="tonight-you">
      <Confirm
        yes="Yes, I'm leaving"
        working="Taking you off"
        busy={busy === "leave"}
        disabled={busy !== null}
        onYes={leave}
        onBack={() => ask(false)}
      >
        <p className="game-question" tabIndex={-1} ref={question}>
          {asks ?? `Leave after round ${round}? You won't be paired again, and your games count.`}
        </p>
      </Confirm>
    </div>
  );
}
