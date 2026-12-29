// The end-of-night card in the demo: the player's nights and games before the
// demo's own night, from the season's past nights and last season's, and a made-up next night a
// week on. The next night is casual, so the card shows how it names a night's kind, and some of the
// seed's players have counted in for it, so it names who the player played tonight that's coming.
import type { Night, Tonight } from "../events/events";
import type { EndOfNightFacts, EndOfNightNight } from "../end-of-night/end-of-night";
import { demoNight, demoPastNights, type DemoPastNight } from "./demo-night";
import { demoLastSeasonNights } from "./last-season";
import { personById } from "./personas";
import type { DemoStore } from "./store";

export const DEMO_NEXT_NIGHT_ID = "c0000000-0000-4000-8000-000000000009";

const WEEK = 7 * 24 * 60 * 60_000;
const seedId = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/**
 * Who of the seed's players has counted in for the next night already: about two in three of them,
 * by number, so whoever the player met tonight, some are coming and some are not. Not Ellie Park
 * (20), the demo's player, who is asked.
 */
export const DEMO_NEXT_NIGHT_COMING: readonly string[] = Array.from({ length: 24 }, (_, index) => index + 1)
  .filter((n) => n % 3 !== 0 && n !== 20)
  .map(seedId);

/** A casual night a week after the demo's own, open for counting in. */
function demoNextNight(now: Date): Night {
  const tonight = demoNight("open", now)!;
  const later = (iso: string) => new Date(Date.parse(iso) + WEEK).toISOString();
  return {
    ...tonight,
    id: DEMO_NEXT_NIGHT_ID,
    name: "Social meetup",
    format: "casual",
    rounds: null,
    spaces: null,
    startsAt: later(tonight.startsAt),
    checkinOpensAt: later(tonight.checkinOpensAt),
    checkinClosesAt: later(tonight.checkinClosesAt),
  };
}

/** The next night as Tonight would read it: who has counted in, the seed's and the demo's own. */
export function demoNextTonight(store: DemoStore, now: Date): Tonight {
  const ids = [...new Set([...DEMO_NEXT_NIGHT_COMING, ...store.state.nextNightIn])];
  return {
    night: demoNextNight(now),
    attendees: ids.map((userId) => ({ userId, displayName: store.nameOf(userId), rating: null, signedUp: true, checkedIn: false })),
    rounds: [],
    final: null,
  };
}

const playedIn = (night: DemoPastNight, userId: string) =>
  night.rounds.flatMap((round) => round.boards).filter((board) => board.white === userId || board.black === userId);

/** What the card needs beyond tonight, as the database would answer it for the demo's player. */
export function demoEndOfNight(store: DemoStore, night: EndOfNightNight, userId: string, now: Date): EndOfNightFacts {
  const before = [...demoLastSeasonNights(now), ...demoPastNights(now)].filter(
    (past) => Date.parse(past.night.startsAt) < Date.parse(night.startsAt) && playedIn(past, userId).length > 0,
  );
  const person = personById(userId);
  return {
    on: person ? (store.profileOf(person).endOfNightCard ?? true) : true,
    nightsBefore: before.length,
    // The demo's own night is in the season the past nights are in; last season's are not.
    seasonNightsBefore: before.filter((past) => demoPastNights(now).some((same) => same.night.id === past.night.id)).length,
    gamesBefore: before.flatMap((past) => playedIn(past, userId)).filter((board) => board.black !== null).length,
    next: demoNextTonight(store, now),
  };
}
