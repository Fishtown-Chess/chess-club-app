// For a card that arrives a moment after its screen (HomeCards, OtherMeetups): see SETTLE_MS in
// routes/HomeCards.tsx for why its buttons wait.
import { useEffect, useState } from "react";

/**
 * False for the first moment a card is on the screen, then true. `arrived` is for a card that is
 * drawn some time after its component is (OtherMeetups): the moment starts when it turns true.
 */
export function useSettled(settleMs: number, arrived = true): boolean {
  const [settled, setSettled] = useState(settleMs <= 0);
  useEffect(() => {
    if (settleMs <= 0 || !arrived) return;
    const timer = window.setTimeout(() => setSettled(true), settleMs);
    return () => window.clearTimeout(timer);
  }, [settleMs, arrived]);
  return settled;
}
