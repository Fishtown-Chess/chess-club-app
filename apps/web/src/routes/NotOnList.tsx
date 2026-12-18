// The strip under the header while the player isn't on the list for tonight.
import { Link } from "react-router";
import type { Night } from "../events/events";
import type { ListAsk } from "../lib/useNotOnList";

/**
 * The strip under the header, on every page but Tonight, which has the card itself. It names what
 * the card asks: "Count me in", or "Join the waitlist" when the night is full.
 *
 * It is a landmark of its own, "Reminder", between the header and the page: outside every landmark
 * a screen reader moving from one to the next passed it by.
 */
export function NotOnListStrip({ night, ask = "Count me in" }: { night: Night; ask?: ListAsk }) {
  return (
    <aside className="list-strip" aria-label="Reminder">
      <Link to="/">
        <span className="list-strip-label">Not on the list</span>
        <span>{night.name}</span>
        <span className="list-strip-action">{ask}</span>
      </Link>
    </aside>
  );
}
