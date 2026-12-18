// The other open meetups on the Meetup screen: which ones there are, and where the player
// stands on each. Beside OtherMeetups.tsx, which draws them, as your-game.ts is beside YourGame.tsx.
// No React here, and nothing new for the stores: the homepage's list says which nights are open,
// and each is read as a night's own page reads it.
import type { EventStore, Tonight } from "../events/events";
import { yourSpace } from "../events/spaces";

/** Where the player stands on a meetup that is still to come. */
export type Standing =
  /** Said they're coming, and has a space. */
  | { kind: "in" }
  /** On the waitlist; `place` 1 is next in line. */
  | { kind: "waiting"; place: number }
  /** Not on the list, and there is room. */
  | { kind: "room" }
  /** Not on the list, and it is full: counting in joins the waitlist. */
  | { kind: "full" };

/** The player's standing on a meetup, with a limit (`yourSpace()`) or without one. */
export function standingOn(meetup: Tonight, userId: string): Standing {
  const space = yourSpace(meetup, userId);
  if (space.kind === "in") return { kind: "in" };
  if (space.kind !== "none") return space;
  const me = meetup.attendees.find((person) => person.userId === userId);
  return me?.signedUp || me?.checkedIn ? { kind: "in" } : { kind: "room" };
}

/** How many are coming: those with a space, and anyone checked in. Never the waitlist. */
export function comingTo(meetup: Tonight): number {
  return meetup.attendees.filter((person) => person.signedUp || person.checkedIn).length;
}

/**
 * The open meetups other than the one on the screen, soonest first: the homepage's list
 * (`loadUpcoming`, at most three), each read with its list and waitlist. A store with no such
 * list, or a night that has gone since, leaves nothing to show.
 */
export async function loadOtherMeetups(events: Pick<EventStore, "loadUpcoming" | "loadNight">, shownId: string | null): Promise<Tonight[]> {
  const upcoming = (await events.loadUpcoming?.()) ?? [];
  const read = await Promise.all(upcoming.filter((night) => night.id !== shownId).map((night) => events.loadNight(night.id)));
  return read.filter((meetup): meetup is Tonight => meetup !== null && meetup.night.status === "open");
}
