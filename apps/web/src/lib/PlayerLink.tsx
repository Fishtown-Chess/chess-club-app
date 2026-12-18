import type { ReactNode } from "react";
import { Link } from "react-router";
import { playerPath } from "../profile/card";

/**
 * A player's name as a link to their card, on the boards, the night's table, the season
 * table and the list of who is coming. A 48px target that looks no taller than the name (rule 6),
 * underlined in the hairline: a list of names in red would read as a list of things waiting on the
 * player (rule 2). "(you)" stays outside it, so the link is named by the player alone.
 */
export function PlayerLink({ userId, children }: { userId: string; children: ReactNode }) {
  return (
    <Link className="player-link" to={playerPath(userId)}>
      {children}
    </Link>
  );
}
