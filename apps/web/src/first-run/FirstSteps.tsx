// The three steps of a new player's first visit: an account, a
// name, and saying they're coming. "Signing up" meant both the account and the night, and players
// who had made an account believed they were on the list. The line keeps the three apart, the third
// still to do. Tonight shows it above the card whose button is that third step, on the visit "How
// the night works" hands on to, and only while the step is there to do: once they count in,
// it goes. It is not on "How the night works" itself, whose own numbered lines it would be read with.
import type { ListAsk } from "../lib/useNotOnList";

/**
 * Done steps have a tick and the one to do its number, so the line is never told by colour alone; a
 * screen reader hears "done" and "still to do". `ask` is the third step as the card's button names
 * it: "Count me in", or "Join the waitlist" on a full night.
 */
export function FirstSteps({ ask }: { ask: ListAsk }) {
  return (
    <ol className="first-steps" aria-label="Your first steps">
      <li className="first-step-done">
        <span className="first-step-mark" aria-hidden="true">
          ✓
        </span>
        Account<span className="visually-hidden">, done</span>
      </li>
      <li className="first-step-done">
        <span className="first-step-mark" aria-hidden="true">
          ✓
        </span>
        Your name<span className="visually-hidden">, done</span>
      </li>
      <li className="first-step-next">
        <span className="first-step-mark" aria-hidden="true">
          3
        </span>
        {ask}
        <span className="visually-hidden">, still to do</span>
      </li>
    </ol>
  );
}
