// The demo's club. Nothing is asked of a database: the demo answers with these values. Which club
// it is comes from "@club/demo/club": a club's own file when the checkout has one, the core's
// made-up club when not. The tests always read the made-up one (vite.config.ts).
import { club } from "@club/demo/club";
import type { Club, ClubStore } from "../club/club";

/** The club the demo, and the tests' screens, are for. */
export const DEMO_CLUB: Club = club.club;

export const demoClub: ClubStore = {
  load: () => Promise.resolve(DEMO_CLUB),
};
