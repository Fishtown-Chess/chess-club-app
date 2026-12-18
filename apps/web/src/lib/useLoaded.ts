// Loading for a screen: one read when the screen opens, and again if what it reads changes, or
// when the night it shows says on its channel that something changed.
import { useCallback, useEffect, useState } from "react";
import { useNightChannel, type NightWatcher } from "./useNightChannel";

export type Loaded<T> = { name: "loading" } | { name: "failed" } | { name: "ready"; value: T };

const LOADING = { name: "loading" } as const;

/**
 * Runs `load` once for the screen (again if it changes), and says how it went. While a new `load`
 * is under way it says loading, never what the last one found: going from one night's form
 * straight to another's must not start the second with the first night's draft.
 */
export function useLoaded<T>(
  load: (() => Promise<T>) | null,
  what: string,
  /**
   * The night's channel, for a screen whose data a night changes: what can watch it, and which
   * night, from what was read. A nudge reads again quietly: what is shown stays until the new answer.
   */
  night?: { watcher: NightWatcher | null | undefined; eventOf: (value: T) => string | null | undefined },
): Loaded<T> {
  // What came back, with the load it answers, so an answer to an earlier load is never shown.
  const [loaded, setLoaded] = useState<{ from: () => Promise<T>; loaded: Loaded<T> } | null>(null);
  // Bumped by a nudge: the same load again, without going back to loading.
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!load) return;
    let live = true;
    load().then(
      (value) => {
        if (live) setLoaded({ from: load, loaded: { name: "ready", value } });
      },
      (error: unknown) => {
        console.error(`Could not load ${what}`, error);
        // A quiet look again that fails keeps what the screen had.
        if (live) setLoaded((before) => (before?.from === load && before.loaded.name === "ready" ? before : { from: load, loaded: { name: "failed" } }));
      },
    );
    return () => {
      live = false;
    };
  }, [load, what, again]);
  const shown = loaded !== null && loaded.from === load ? loaded.loaded : LOADING;
  const lookAgain = useCallback(() => setAgain((n) => n + 1), []);
  useNightChannel(night?.watcher, shown.name === "ready" ? night?.eventOf(shown.value) : null, lookAgain);
  return shown;
}
