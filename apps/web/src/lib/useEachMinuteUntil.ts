// Draws a component again as each whole minute passes on the way to a moment, for a line that
// counts down on the screen: exactly when its words would change, and no more often.
import { useEffect, useState } from "react";

/**
 * Until `until` (a time in milliseconds, or null for none), the component is drawn again each time
 * a whole minute less is left, and once more as it passes. The component reads the clock itself
 * when it is drawn; this only says when.
 */
export function useEachMinuteUntil(until: number | null): void {
  const [drawn, setDrawn] = useState(0);
  useEffect(() => {
    if (until === null) return;
    const left = until - Date.now();
    if (left <= 0) return;
    // To the next whole minute left, and a little past it, so the count has changed when it is read.
    const wait = (left % 60_000 || 60_000) + 50;
    const timer = window.setTimeout(() => setDrawn((n) => n + 1), wait);
    return () => window.clearTimeout(timer);
  }, [until, drawn]);
}
