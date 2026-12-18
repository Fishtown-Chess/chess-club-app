// When the night on the home screen closes. Beside Home.tsx, which uses it, as your-game.ts
// is beside YourGame.tsx.
import type { EventStore, Night } from "../events/events";

/**
 * The same store, which also says when the night it loads for the home screen has just closed:
 * open the last time it was read, closed now. That is the moment to ask how it went, while the
 * room is still together and the screen is changing to the final table anyway. A night that was
 * already closed when the screen opened says nothing: the cards read for themselves then.
 */
export function tellWhenTheNightCloses(events: EventStore, closed: () => void): EventStore {
  let last: { id: string; status: Night["status"] } | null = null;
  return {
    ...events,
    async loadTonight(now) {
      const tonight = await events.loadTonight(now);
      const seen = tonight ? { id: tonight.night.id, status: tonight.night.status } : null;
      if (last && seen && last.id === seen.id && last.status === "open" && seen.status === "closed") closed();
      last = seen;
      return tonight;
    },
  };
}
