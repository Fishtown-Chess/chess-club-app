import type { Attendee, Night, Tonight } from "./events";
import {
  DEFAULT_SPACES_GRACE_MINUTES,
  NightFullError,
  holdsSpaceInGrace,
  spaceToCheckIn,
  spacesFree,
  spacesLine,
  spacesReleaseAt,
  waitlistLine,
  waitsOnceReleased,
  yourSpace,
  type Spaces,
} from "./spaces";

const night: Night = {
  id: "n1",
  name: "Swiss night 3",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: null,
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
  spaces: 2,
};

const person = (userId: string, signedUp: boolean, checkedIn = false, movedIn?: boolean): Attendee => ({
  userId,
  displayName: userId,
  rating: null,
  signedUp,
  checkedIn,
  ...(movedIn === undefined ? {} : { movedIn }),
});
const waiting = (...ids: string[]) => ids.map((userId) => ({ userId, displayName: userId, rating: null }));

function tonightWith(attendees: Attendee[], spaces: Partial<Spaces> | null): Tonight {
  return {
    night,
    attendees,
    rounds: [],
    final: null,
    ...(spaces ? { spaces: { limit: 2, taken: 0, releasesAt: night.startsAt, released: false, waiting: [], ...spaces } } : {}),
  };
}

describe("when a night's spaces are released", () => {
  it("is the start plus the night's grace, as the database's spaces_release_at() answers", () => {
    expect(spacesReleaseAt("2026-11-21T00:00:00Z", 5)).toBe("2026-11-21T00:05:00.000Z");
    expect(spacesReleaseAt("2026-11-21T00:00:00+00:00", 60)).toBe("2026-11-21T01:00:00.000Z");
    // Nought is the start itself.
    expect(spacesReleaseAt("2026-11-21T00:00:00Z", 0)).toBe("2026-11-21T00:00:00.000Z");
    expect(Date.parse(spacesReleaseAt("2026-11-20T23:58:00-05:00", DEFAULT_SPACES_GRACE_MINUTES))).toBe(Date.parse("2026-11-21T00:03:00-05:00"));
  });
});

describe("a player whose space is still held after the start", () => {
  // The night starts at 7:00 PM (midnight UTC) and holds its spaces until 7:05 PM.
  const held = { taken: 2, releasesAt: "2026-11-20T00:05:00Z" };
  const at = (time: string) => new Date(`2026-11-20T00:${time}Z`);
  const mine = tonightWith([person("me", true), person("b", true)], held);

  it("holds a space from the start until the release, as the database answers", () => {
    expect(holdsSpaceInGrace(mine, "me", at("00:00"))).toBe(true);
    expect(holdsSpaceInGrace(mine, "me", at("04:59"))).toBe(true);
    // At the release, to the second, the space is released.
    expect(holdsSpaceInGrace(mine, "me", at("05:00"))).toBe(false);
    // Before the start the check-in window decides, as it always has.
    expect(holdsSpaceInGrace(mine, "me", new Date("2026-11-19T23:59:59Z"))).toBe(false);
    // Moved in off the waitlist is a space like any other.
    expect(holdsSpaceInGrace(tonightWith([person("me", true, false, true), person("b", true)], held), "me", at("02:00"))).toBe(true);
  });

  it("is nobody but a player with a space of their own on an open night with a limit", () => {
    const waiting2 = tonightWith([person("a", true), person("b", true)], { ...held, waiting: waiting("me") });
    expect(holdsSpaceInGrace(waiting2, "me", at("02:00"))).toBe(false);
    // Not signed up, with room or without.
    expect(holdsSpaceInGrace(tonightWith([person("a", true)], { ...held, taken: 1 }), "me", at("02:00"))).toBe(false);
    expect(holdsSpaceInGrace(mine, "stranger", at("02:00"))).toBe(false);
    // Checked in already: nothing to do.
    expect(holdsSpaceInGrace(tonightWith([person("me", true, true)], held), "me", at("02:00"))).toBe(false);
    // No limit: nobody holds a space.
    expect(holdsSpaceInGrace(tonightWith([person("me", true)], null), "me", at("02:00"))).toBe(false);
    // A cancelled night holds nothing.
    expect(holdsSpaceInGrace({ ...mine, night: { ...night, status: "cancelled" } }, "me", at("02:00"))).toBe(false);
    // Read as released already: the room counts.
    expect(holdsSpaceInGrace(tonightWith([person("me", true)], { ...held, released: true }), "me", at("02:00"))).toBe(false);
  });

  it("is never, with a grace of 0", () => {
    const none = tonightWith([person("me", true)], { taken: 1, releasesAt: night.startsAt });
    expect(holdsSpaceInGrace(none, "me", at("00:00"))).toBe(false);
    expect(holdsSpaceInGrace(none, "me", new Date("2026-11-19T23:59:00Z"))).toBe(false);
  });
});

describe("a waiting player once the spaces are released", () => {
  const released = { taken: 1, released: true, waiting: waiting("a", "me") };
  const room = tonightWith([person("b", true, true)], released);

  it("is one who checks themselves in, as the database answers, wherever they are in the line", () => {
    expect(waitsOnceReleased(room, "me")).toBe(true);
    expect(waitsOnceReleased(room, "a")).toBe(true);
  });

  it("is so with the room full too: whether a space is free is a separate question", () => {
    const full = tonightWith([person("b", true, true), person("c", false, true)], { ...released, taken: 2 });
    expect(waitsOnceReleased(full, "me")).toBe(true);
    expect(spacesFree(full.spaces!)).toBe(0);
    expect(spaceToCheckIn(full, "me")).toBe(false);
    expect(spaceToCheckIn(room, "me")).toBe(true);
  });

  it("is nobody before the release, where every space is still held", () => {
    expect(waitsOnceReleased(tonightWith([person("b", true, true)], { ...released, released: false }), "me")).toBe(false);
  });

  it("is nobody but a player on the waitlist of an open night with a limit", () => {
    // Had a space and came after the release: the window still decides.
    expect(waitsOnceReleased(tonightWith([person("me", true)], { taken: 0, released: true }), "me")).toBe(false);
    // No sign-up at all.
    expect(waitsOnceReleased(room, "stranger")).toBe(false);
    // Checked in already.
    expect(waitsOnceReleased(room, "b")).toBe(false);
    // No limit: nobody waits.
    expect(waitsOnceReleased(tonightWith([person("b", true, true)], null), "me")).toBe(false);
    // A closed or cancelled night takes no check-in.
    expect(waitsOnceReleased({ ...room, night: { ...night, status: "closed" } }, "me")).toBe(false);
    expect(waitsOnceReleased({ ...room, night: { ...night, status: "cancelled" } }, "me")).toBe(false);
  });
});

describe("the line about a night's spaces", () => {
  it("says how many are taken of how many, and how many wait", () => {
    expect(spacesLine({ limit: 16, taken: 14, releasesAt: "", released: false, waiting: waiting("a", "b", "c") })).toBe(
      "14 of 16 spaces taken · 3 waiting",
    );
    expect(spacesLine({ limit: 16, taken: 16, releasesAt: "", released: false, waiting: [] })).toBe("16 of 16 spaces taken");
    expect(spacesLine({ limit: 1, taken: 0, releasesAt: "", released: false, waiting: [] })).toBe("0 of 1 space taken");
    // Over the limit, as an organizer can let it go.
    expect(spacesLine({ limit: 2, taken: 3, releasesAt: "", released: false, waiting: waiting("a") })).toBe("3 of 2 spaces taken · 1 waiting");
  });

  it("counts the free spaces, and none over the limit", () => {
    expect(spacesFree({ limit: 16, taken: 14, releasesAt: "", released: false, waiting: [] })).toBe(2);
    expect(spacesFree({ limit: 2, taken: 3, releasesAt: "", released: false, waiting: [] })).toBe(0);
  });

  it("says a place on the waitlist the way it is spoken", () => {
    expect(waitlistLine(1)).toBe("You're 1st on the waitlist.");
    expect(waitlistLine(2)).toBe("You're 2nd on the waitlist.");
    expect(waitlistLine(11)).toBe("You're 11th on the waitlist.");
  });

  it("is a refusal of its own, so the screen can tell it from a lost connection", () => {
    const error = new NightFullError();
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("NightFullError");
  });
});

describe("where the player stands", () => {
  it("has nothing to say on a night with no limit, or once they are checked in", () => {
    expect(yourSpace(tonightWith([person("me", false)], null), "me")).toEqual({ kind: "none" });
    expect(yourSpace(tonightWith([person("me", true, true)], { taken: 2 }), "me")).toEqual({ kind: "none" });
  });

  it("knows a space of their own, and whether they waited for it", () => {
    expect(yourSpace(tonightWith([person("me", true)], { taken: 1 }), "me")).toEqual({ kind: "in", movedIn: false });
    expect(yourSpace(tonightWith([person("me", true, false, true)], { taken: 2 }), "me")).toEqual({ kind: "in", movedIn: true });
  });

  it("gives their place in line, from the database's order", () => {
    const tonight = tonightWith([person("a", true), person("b", true)], { taken: 2, waiting: waiting("x", "me", "y") });
    expect(yourSpace(tonight, "me")).toEqual({ kind: "waiting", place: 2 });
    expect(yourSpace(tonight, "x")).toEqual({ kind: "waiting", place: 1 });
  });

  it("says whether saying they're coming takes a space or joins the waitlist", () => {
    expect(yourSpace(tonightWith([person("a", true)], { taken: 1 }), "me")).toEqual({ kind: "room" });
    expect(yourSpace(tonightWith([person("a", true), person("b", true)], { taken: 2 }), "me")).toEqual({ kind: "full" });
    // From the start a space can be free while people still wait: a new sign-up waits behind them.
    expect(yourSpace(tonightWith([], { taken: 1, released: true, waiting: waiting("x") }), "me")).toEqual({ kind: "full" });
  });
});

describe("whether the player can check themselves in, as far as spaces go", () => {
  it("always can on a night with no limit", () => {
    expect(spaceToCheckIn(tonightWith([], null), "me")).toBe(true);
  });

  it("can with a space of their own until the start, or with a free one", () => {
    expect(spaceToCheckIn(tonightWith([person("me", true), person("b", true)], { taken: 2 }), "me")).toBe(true);
    expect(spaceToCheckIn(tonightWith([person("a", true)], { taken: 1 }), "me")).toBe(true);
  });

  it("cannot while waiting, nor on a full night with no space of their own", () => {
    const full = tonightWith([person("a", true), person("b", true)], { taken: 2, waiting: waiting("me") });
    expect(spaceToCheckIn(full, "me")).toBe(false);
    expect(spaceToCheckIn(full, "walk-in")).toBe(false);
  });

  it("from the start, can while a space is free, whoever they are, and not once the room is full", () => {
    const open = tonightWith([person("a", true, true), person("late", true)], { taken: 1, released: true, waiting: waiting("me") });
    expect(spaceToCheckIn(open, "me")).toBe(true);
    expect(spaceToCheckIn(open, "late")).toBe(true);
    const full = tonightWith([person("a", true, true), person("b", true, true), person("late", true)], {
      taken: 2,
      released: true,
      waiting: waiting("me"),
    });
    expect(spaceToCheckIn(full, "late")).toBe(false);
    expect(spaceToCheckIn(full, "me")).toBe(false);
  });
});
