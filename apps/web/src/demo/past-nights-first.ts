// For the demo's own tests: nothing in the app imports this.
import { demoPastNights } from "./demo-night";

/**
 * The demo pairs and plays its past nights through the first time anything asks for a rating or a
 * past night, and keeps them after that: most of a second on a quiet machine, past a test's five
 * seconds on a busy one. A test file that uses the demo backend calls this at its top, so the work
 * is done once for the file, with a minute for it, and not timed inside whichever test asks first.
 */
export function playPastNightsFirst() {
  beforeAll(() => void demoPastNights(new Date()), 60_000);
}
