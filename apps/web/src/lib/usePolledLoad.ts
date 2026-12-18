// Loading for a screen that stays up through a night: it looks again every so often while it is in
// front of someone, when the phone wakes, and whenever the screen asks (after a write, or when the
// night's channel nudges it: useNightChannel).
import { useCallback, useEffect, useRef, useState } from "react";
import { useNightChannel, type NightWatcher } from "./useNightChannel";

/** How often the screen looks again while it is in front of someone. */
export const REFRESH_MS = 20_000;
/** How often while the night's channel is joined and will say when something changes. */
export const LIVE_REFRESH_MS = 60_000;

export type Polled<T> =
  | { name: "loading" }
  | { name: "failed" }
  /** `stale` once the last look again failed: what is shown may be out of date. */
  | { name: "ready"; value: T; stale: boolean };

/**
 * Runs `read` now, every `REFRESH_MS` while the page is visible (`LIVE_REFRESH_MS` while the night's
 * channel is joined), and when it becomes visible again.
 * `reload` looks again on demand and gives back what it read, or undefined when that failed.
 *
 * Several looks can be in flight at once (the timer, the phone waking, a look after a write, a
 * nudge), and they can answer in any order. Only the newest look's answer is shown, and a look a
 * newer one overtook gives its answer back only once the newest has come back too, so a slow look from before
 * a write can never put back what the write changed. A failed look keeps what the screen had,
 * marked stale, rather than blanking a screen that was working.
 *
 * The screen is also drawn again on every tick, visible or not, for screens that follow the clock.
 *
 * `updatedAt` is when what is shown was read: the moment the look whose answer is on screen
 * came back, by `now`. Null until a look has worked. A failed look leaves it where it was,
 * so "Updated 40 seconds ago" goes on counting from the last one that did.
 */
export function usePolledLoad<T>(
  read: (() => Promise<T>) | null,
  what: string,
  /** The clock, in milliseconds, for a screen that has its own (tests do). */
  now: () => number = Date.now,
  /**
   * The night's channel, for a screen that shows a night: what can watch it, and
   * which night what was read is about. While it is joined the screen looks again soon after each
   * nudge, and on the timer only every `LIVE_REFRESH_MS`.
   */
  night?: { watcher: NightWatcher | null | undefined; eventOf: (value: T) => string | null | undefined },
): { loaded: Polled<T>; reload: () => Promise<T | undefined>; updatedAt: number | null; live: boolean } {
  const [loaded, setLoaded] = useState<Polled<T>>({ name: "loading" });
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [, setTick] = useState(0);
  // Each look takes the next number; an answer is shown only if no later look has started.
  const newest = useRef(0);
  // The caller's clock, read when a look answers. Kept beside `reload`, not in it, so a caller
  // that passes a new function on every draw does not get a new `reload` and start looking afresh.
  const clock = useRef(now);
  useEffect(() => {
    clock.current = now;
  });

  // The newest look in flight, so a look that a newer one overtook can wait for it.
  const latest = useRef<Promise<unknown>>(Promise.resolve());

  const reload = useCallback((): Promise<T | undefined> => {
    if (!read) return Promise.resolve(undefined);
    const mine = ++newest.current;
    const look = read().then(
      (value) => {
        if (mine === newest.current) {
          setLoaded({ name: "ready", value, stale: false });
          setUpdatedAt(clock.current());
        }
        return value;
      },
      (error: unknown) => {
        console.error(`Could not load ${what}`, error);
        if (mine === newest.current) setLoaded((before) => (before.name === "ready" ? { ...before, stale: true } : { name: "failed" }));
        return undefined;
      },
    );
    latest.current = look;
    // A look that a newer one overtook (the night's nudge, after a write) gives back what it read
    // only once the screen shows the newest answer: a screen that waits on it after a write then
    // draws what the write made, and puts the keyboard there, not on what the write took away.
    return look.then(async (value) => {
      let waited = mine;
      while (newest.current !== waited) {
        waited = newest.current;
        await latest.current;
      }
      return value;
    });
  }, [read, what]);

  const live = useNightChannel(night?.watcher, loaded.name === "ready" ? night?.eventOf(loaded.value) : null, reload);
  const every = live ? LIVE_REFRESH_MS : REFRESH_MS;

  useEffect(() => {
    if (!read) return;
    void reload();
    const again = () => {
      setTick((n) => n + 1);
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [read, reload]);

  // The timer on its own, so a change of pace (the channel joined or dropped) doesn't look again
  // there and then. The screen is still drawn again every REFRESH_MS, for screens that follow the
  // clock; it looks again only every `every`.
  useEffect(() => {
    if (!read) return;
    let since = 0;
    const timer = window.setInterval(() => {
      setTick((n) => n + 1);
      since += REFRESH_MS;
      if (since < every) return;
      since = 0;
      if (document.visibilityState === "visible") void reload();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [read, reload, every]);

  return { loaded, reload, updatedAt, live };
}
