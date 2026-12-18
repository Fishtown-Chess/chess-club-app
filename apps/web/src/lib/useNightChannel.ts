// A night's screens hear when something on the night changed, and look again.
//
// The database sends an empty nudge on the night's private channel; nothing about the change comes
// with it. The screen answers by reading the night as it always does, so what it shows still comes
// through the same queries and the same rules. Polling goes on beside it, slower while the channel
// is joined, as the safety net for a socket that drops.
import { useEffect, useRef, useState } from "react";
import type { NightWatch } from "../events/events";

export type { NightWatch };

/** Something that can watch a night: the event store, where Realtime is there to do it. */
export interface NightWatcher {
  /** Watches a night. Returns the way to stop. Optional: the demo has no channel. */
  watchNight?(eventId: string, watch: NightWatch): () => void;
}

/** How long to wait after a nudge before looking, so a burst of nudges becomes one look. */
export const SETTLE_MS = 300;
/** Up to this much more, at random, so forty phones don't all read in the same moment. */
export const SPREAD_MS = 200;

/**
 * Looks again (`reload`) shortly after each nudge on the night's channel, and once for a burst.
 * Returns whether the channel is joined, for the slower poll and the "Live" line.
 *
 * Does nothing without a way to watch (no store, or one without `watchNight`) or a night to watch.
 */
export function useNightChannel(
  watcher: NightWatcher | null | undefined,
  eventId: string | null | undefined,
  reload: () => unknown,
  /** Where the random part of the wait comes from; tests pass their own. */
  random: () => number = Math.random,
): boolean {
  const [live, setLive] = useState(false);
  // The newest `reload` and `random`, so a new function on every draw doesn't leave and rejoin.
  const look = useRef(reload);
  const spread = useRef(random);
  useEffect(() => {
    look.current = reload;
    spread.current = random;
  });

  useEffect(() => {
    if (!watcher?.watchNight || !eventId) return;
    let waiting: number | null = null;
    const stop = watcher.watchNight(eventId, {
      changed() {
        if (waiting !== null) return;
        waiting = window.setTimeout(
          () => {
            waiting = null;
            void look.current();
          },
          SETTLE_MS + Math.floor(spread.current() * SPREAD_MS),
        );
      },
      joined: setLive,
    });
    return () => {
      if (waiting !== null) window.clearTimeout(waiting);
      stop();
      setLive(false);
    };
  }, [watcher, eventId]);

  return live;
}
