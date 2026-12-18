// The end-of-night card (phase 1), on the home screen where the night's question is:
// three lines and one button. A line about the player's night, who they played that is coming next
// time, and the next night with "Count me in", which is the same sign-up as Tonight's, waitlist and
// all. HomeCards shows it after the question, never with it. The lines are @fscc/rules' own.
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { cardFor, type EndOfNightFacts } from "../end-of-night/end-of-night";
import type { EventStore, Tonight } from "../events/events";
import { RecheckList } from "../lib/useNotOnList";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const ACTION_FAILED = "That didn't go through. Check your connection and try again.";

interface Props {
  events: EventStore;
  /** Tonight's night, as the home screen has it now. */
  tonight: Tonight;
  userId: string;
  /** What to show while the card is read, and in its place when the player turned it off. */
  fallback?: ReactNode;
  /**
   * The screen lists what is coming up under the night's result, with "Count me in" on each:
   * the card leaves out its last line and its button, so the next night is said and offered once.
   */
  nextBelow?: boolean;
}

/**
 * Reads what the card needs when it arrives, and again after "Count me in". Shows nothing (or the
 * fallback) while it reads, if the read fails, or when the player turned the card off on their
 * profile: the night is what the screen is for.
 */
export function EndOfNight({ events, tonight, userId, fallback = null, nextBelow = false }: Props) {
  const nightId = tonight.night.id;
  const startsAt = tonight.night.startsAt;
  // What was read, and for which night and player: someone else's card is never shown.
  const [found, setFound] = useState<{ key: string; facts: EndOfNightFacts } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const recheckList = useContext(RecheckList);
  const key = `${nightId} ${userId}`;
  // Each read takes the next number; only the newest read's answer is used.
  const newest = useRef(0);

  const read = useCallback((): Promise<void> => {
    if (!events.loadEndOfNight) return Promise.resolve();
    const mine = ++newest.current;
    return events.loadEndOfNight({ id: nightId, startsAt }, userId).then(
      (facts) => {
        if (mine === newest.current) setFound({ key: `${nightId} ${userId}`, facts });
      },
      (error: unknown) => console.error("Could not load the end-of-night card", error),
    );
  }, [events, nightId, startsAt, userId]);

  useEffect(() => {
    void read();
    // A read still on its way belongs to a card that has gone.
    return () => {
      newest.current += 1;
    };
  }, [read]);

  const facts = found?.key === key ? found.facts : null;
  const card = facts ? cardFor(tonight, facts, userId) : null;
  if (!facts || !card) return <>{fallback}</>;
  const next = facts.next;
  const lines = nextBelow ? card.lines.slice(0, -1) : card.lines;
  const button = nextBelow ? null : card.button;

  async function countIn() {
    if (busy || !next) return;
    setBusy(true);
    setFailed(false);
    try {
      await events.signUp(next.night.id, userId);
    } catch (error) {
      console.error("Could not count in for the next meetup", error);
      setFailed(true);
      setBusy(false);
      return;
    }
    // The card says where they stand now, and the strip and the dot may have been asking about that night.
    await read();
    recheckList();
    setBusy(false);
  }

  return (
    <section className="club-card end-of-night" aria-label="Today, and the next meetup">
      {lines.map((line) => (
        <p key={line} role={line === lines.at(-1) ? "status" : undefined}>
          {line}
        </p>
      ))}
      {failed && (
        <p className="problem" role="alert">
          {ACTION_FAILED}
        </p>
      )}
      {button && (
        <button type="button" className="button" disabled={busy} onClick={() => void countIn()}>
          {busy ? "Adding you" : button}
        </button>
      )}
    </section>
  );
}
