// On the players' Tonight screen, when a round is over and the next one isn't paired:
// it waits for an organizer. A round that pairs by itself is paired by the write that made
// the last result count, so there is no countdown to show.
import { nextRoundLine, type Round } from "../events/events";

export function NextRound({ rounds, plannedRounds }: { rounds: readonly Round[]; plannedRounds: number | null }) {
  const line = nextRoundLine(rounds, plannedRounds);
  if (line === null) return null;
  return (
    <p className="notice next-round" role="status">
      {line}
    </p>
  );
}
