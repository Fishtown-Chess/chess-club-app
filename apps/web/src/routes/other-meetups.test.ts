// The other open meetups: where the player stands on one, and which ones are read.
import type { Attendee, Night, Tonight, UpcomingNight } from "../events/events";
import type { Spaces } from "../events/spaces";
import { comingTo, loadOtherMeetups, standingOn } from "./other-meetups";

const night = (id: string, more: Partial<Night> = {}): Night => ({
  id,
  name: `Night ${id}`,
  status: "open",
  format: "swiss",
  startsAt: "2026-12-04T00:00:00Z",
  checkinOpensAt: "2026-12-03T23:00:00Z",
  checkinClosesAt: "2026-12-04T00:00:00Z",
  location: "The back room",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
  ...more,
});
const person = (userId: string, more: Partial<Attendee> = {}): Attendee => ({ userId, displayName: userId, rating: null, signedUp: true, checkedIn: false, ...more });
const meetup = (id: string, attendees: Attendee[] = [], spaces?: Spaces, more: Partial<Night> = {}): Tonight => ({
  night: night(id, more),
  attendees,
  rounds: [],
  final: null,
  ...(spaces ? { spaces } : {}),
});
const limit = (taken: number, waiting: string[] = []): Spaces => ({
  limit: 2,
  taken,
  releasesAt: "2026-12-04T00:30:00Z",
  released: false,
  waiting: waiting.map((userId) => ({ userId, displayName: userId, rating: null })),
});

describe("standingOn", () => {
  it("is on the list once they said they're coming, or are checked in, on a night with no limit", () => {
    expect(standingOn(meetup("a", [person("me")]), "me")).toEqual({ kind: "in" });
    expect(standingOn(meetup("a", [person("me", { signedUp: false, checkedIn: true })]), "me")).toEqual({ kind: "in" });
  });

  it("has room on a night with no limit until then, whoever else is coming", () => {
    expect(standingOn(meetup("a", [person("ann")]), "me")).toEqual({ kind: "room" });
    expect(standingOn(meetup("a", [person("me", { signedUp: false })]), "me")).toEqual({ kind: "room" });
  });

  it("follows the spaces on a night with a limit: a space, a place in line, room, or full", () => {
    expect(standingOn(meetup("a", [person("me")], limit(1)), "me")).toEqual({ kind: "in" });
    expect(standingOn(meetup("a", [person("ann"), person("ben")], limit(2, ["cy", "me"])), "me")).toEqual({ kind: "waiting", place: 2 });
    expect(standingOn(meetup("a", [person("ann")], limit(1)), "me")).toEqual({ kind: "room" });
    expect(standingOn(meetup("a", [person("ann"), person("ben")], limit(2)), "me")).toEqual({ kind: "full" });
  });

  it("is on the list for someone checked in on a night with a limit", () => {
    expect(standingOn(meetup("a", [person("me", { checkedIn: true })], limit(2)), "me")).toEqual({ kind: "in" });
  });
});

describe("comingTo", () => {
  it("counts those with a space and anyone checked in, each once", () => {
    const people = [person("ann"), person("ben", { checkedIn: true }), person("cy", { signedUp: false, checkedIn: true }), person("dee", { signedUp: false })];
    expect(comingTo(meetup("a", people))).toBe(3);
  });
});

describe("loadOtherMeetups", () => {
  const upcoming = (id: string): UpcomingNight => ({
    id,
    name: id,
    startsAt: "2026-12-04T00:00:00Z",
    location: null,
    format: "swiss",
    rounds: 5,
    timeControl: { minutes: 10, increment: 0 },
    coming: 0,
    spaces: null,
    spacesLeft: null,
  });

  it("reads every open meetup on the homepage's list but the one on the screen, in its order", async () => {
    const loadNight = vi.fn((id: string) => Promise.resolve(meetup(id)));
    const others = await loadOtherMeetups({ loadUpcoming: () => Promise.resolve([upcoming("a"), upcoming("b"), upcoming("c")]), loadNight }, "a");
    expect(others.map((other) => other.night.id)).toEqual(["b", "c"]);
    expect(loadNight.mock.calls).toEqual([["b"], ["c"]]);
  });

  it("leaves out a meetup that has gone, or is no longer open, since the list was made", async () => {
    const loadNight = (id: string) => Promise.resolve(id === "b" ? null : meetup(id, [], undefined, { status: id === "c" ? "cancelled" : "open" }));
    const others = await loadOtherMeetups({ loadUpcoming: () => Promise.resolve([upcoming("b"), upcoming("c"), upcoming("d")]), loadNight }, null);
    expect(others.map((other) => other.night.id)).toEqual(["d"]);
  });

  it("has nothing to show from a store with no list", async () => {
    expect(await loadOtherMeetups({ loadNight: () => Promise.resolve(null) }, "a")).toEqual([]);
  });
});
