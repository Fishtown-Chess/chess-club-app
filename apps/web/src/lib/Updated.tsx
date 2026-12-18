// How fresh a screen that keeps itself up to date is: "Updated just now", or a red dot and
// "Live" while the night's channel is joined, with "Look again" drawn as a refresh icon,
// and what it says when its last look failed. For the screens that use usePolledLoad.
import { useState } from "react";
import { ago, JUST_NOW_MS } from "./ago";
import { Icon } from "./Icon";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
/** Said when the last look failed: what is shown is what the screen had before. */
export const STALE = "We couldn't fetch the meetup again, so this may be out of date. Check your connection.";

interface Props {
  /** When what is shown was read: usePolledLoad's `updatedAt`. */
  updatedAt: number | null;
  /** The last look failed: usePolledLoad's `loaded.stale`. */
  stale: boolean;
  /** The time now, in milliseconds, by the clock `updatedAt` was read from. */
  now: number;
  /** Looks again now: usePolledLoad's `reload`. */
  lookAgain: () => Promise<unknown>;
  /**
   * Whether this line says the out-of-date sentence itself. False on a screen that already says
   * it somewhere always in view, as the organizer's night page does at the bottom of the screen.
   */
  saysStale?: boolean;
  /** The night's channel is joined, so the screen hears changes as they happen. */
  live?: boolean;
}

/**
 * One small line, "Updated 40 seconds ago", and a quiet "Look again" that does what the timer
 * does. When the last look failed it says first that the screen may be out of date.
 *
 * "Look again" is an icon to the eye and its words to a screen reader and on hover; while it looks
 * the icon is dimmed and the words are "Looking". "Live" has the red dot of what is live (rule 2), and
 * keeps its word: a dot does not say what it is.
 *
 * The line changes as the clock does, so it is not a live region: a screen reader is not told
 * every twenty seconds that the screen is still up to date. The out-of-date sentence is one, and
 * its words never change, so it is read once, when it appears.
 */
export function Updated({ updatedAt, stale, now, lookAgain, saysStale = true, live = false }: Props) {
  const [looking, setLooking] = useState(false);
  function look() {
    if (looking) return;
    setLooking(true);
    void lookAgain().finally(() => setLooking(false));
  }
  const isLive = updatedAt !== null && live && !stale;
  const words = looking ? "Looking" : "Look again";
  return (
    <div className="updated">
      {stale && saysStale && (
        <p className="small" role="status">
          {STALE}
        </p>
      )}
      <p className="small muted updated-line">
        {/* After a failed look the age is given as it is, never rounded up to "just now". */}
        {/* "Live" only while what is shown is good: after a failed look, the age says how old it is. */}
        <span className={isLive ? "updated-live" : undefined}>
          {updatedAt === null ? "" : isLive ? "Live" : `Updated ${ago(now - updatedAt, stale ? 0 : JUST_NOW_MS)}`}
        </span>
        <button type="button" className="button button-quiet updated-again" title={words} disabled={looking} onClick={look}>
          <Icon name="again" />
          <span className="visually-hidden">{words}</span>
        </button>
      </p>
    </div>
  );
}
