import {
  ALL_NIGHTS,
  firstChoice,
  firstTimersOf,
  nightLine,
  nightsIn,
  outcomeLine,
  percent,
  rateLine,
  rateOf,
  seasonsOf,
  totals,
  type CameBackNight,
  type FirstTimer,
} from "./came-back";
import { NO_ANSWERS } from "./heard";

const NOW = new Date("2026-12-10T17:00:00Z");
const SPRING = { id: "s2", name: "Season 2" };
const WINTER = { id: "s1", name: "Season 1" };

function night(id: string, startsAt: string, knownBy: string, counts: Partial<CameBackNight> = {}): CameBackNight {
  return {
    id,
    name: id,
    startsAt,
    status: "closed",
    season: WINTER,
    atRoundOne: 12,
    came: 13,
    newPlayers: 0,
    cameBack: 0,
    notBack: 0,
    notKnown: 0,
    knownBy,
    heard: NO_ANSWERS,
    ...counts,
  };
}

// Newest first, as the database gives them.
const NIGHTS: CameBackNight[] = [
  // A week ago: one of three already back, two not known yet.
  night("n4", "2026-12-04T00:00:00Z", "2027-01-01T00:00:00Z", { season: SPRING, newPlayers: 3, cameBack: 1, notKnown: 2 }),
  // Four weeks up: 2 of 4 back.
  night("n2", "2026-11-06T00:00:00Z", "2026-12-04T00:00:00Z", { newPlayers: 4, cameBack: 2, notBack: 2 }),
  night("n1", "2026-10-30T00:00:00Z", "2026-11-27T00:00:00Z", { newPlayers: 2, cameBack: 0, notBack: 2, atRoundOne: null, came: 2 }),
];

describe("totals", () => {
  it("adds the nights up, and keeps the nights whose four weeks are up apart for the rate", () => {
    expect(totals(NIGHTS, NOW)).toEqual({ nights: 3, newPlayers: 9, cameBack: 3, notBack: 4, notKnown: 2, settled: 6, settledBack: 2 });
  });

  it("does not count an early yes in the rate, so it is not better than it is", () => {
    const sum = totals(NIGHTS, NOW);
    expect(rateOf(sum)).toBeCloseTo(2 / 6);
    expect(percent(rateOf(sum)!)).toBe("33%");
  });

  it("counts a night in the rate only once its four weeks are up, to the millisecond", () => {
    const edge = [night("n", "2026-11-12T00:00:00Z", "2026-12-10T00:00:00Z", { newPlayers: 2, cameBack: 1, notBack: 1 })];
    expect(totals(edge, new Date("2026-12-10T00:00:00Z")).settled).toBe(0);
    expect(totals(edge, new Date("2026-12-10T00:00:00.001Z")).settled).toBe(2);
  });
});

describe("rateLine", () => {
  it("says what the rate was worked out from, and that it meets the aim at a third", () => {
    // 2 of 6 is the aim exactly.
    expect(rateLine(totals(NIGHTS, NOW))).toBe("2 of 6 came back, counting meetups whose four weeks are up. That meets the club's aim of a third.");
  });

  it("says what the aim is when the rate is below it", () => {
    const below = [night("n", "2026-11-06T00:00:00Z", "2026-12-04T00:00:00Z", { newPlayers: 6, cameBack: 1, notBack: 5 })];
    expect(rateLine(totals(below, NOW))).toBe("1 of 6 came back, counting meetups whose four weeks are up. The club aims for a third.");
  });

  it("says it is too soon before any night has had its four weeks", () => {
    expect(rateOf(totals(NIGHTS.slice(0, 1), NOW))).toBeNull();
    expect(rateLine(totals(NIGHTS.slice(0, 1), NOW))).toBe("Too soon to say. No meetup here has had its four weeks yet.");
  });

  it("says nobody is new when nobody is", () => {
    expect(rateLine(totals([], NOW))).toBe("Nobody new yet.");
  });
});

describe("seasons", () => {
  it("lists each season once, newest first, and opens on the newest night's", () => {
    expect(seasonsOf(NIGHTS)).toEqual([SPRING, WINTER]);
    expect(firstChoice(NIGHTS)).toBe("s2");
    expect(nightsIn(NIGHTS, "s1").map((n) => n.id)).toEqual(["n2", "n1"]);
    expect(nightsIn(NIGHTS, ALL_NIGHTS)).toHaveLength(3);
  });

  it("opens on every night when the newest is in no season, or there are none", () => {
    expect(firstChoice([night("x", "2026-12-04T00:00:00Z", "2027-01-01T00:00:00Z", { season: null })])).toBe(ALL_NIGHTS);
    expect(firstChoice([])).toBe(ALL_NIGHTS);
  });
});

describe("words", () => {
  it("gives the headcount at round one, or who came before it is paired", () => {
    expect(nightLine(NIGHTS[1]!)).toBe("12 at round one. 4 on their first meetup.");
    expect(nightLine(NIGHTS[2]!)).toBe("2 came. 2 on their first meetup.");
    expect(nightLine(night("n0", "2026-10-23T00:00:00Z", "2026-11-20T00:00:00Z"))).toBe("12 at round one. Nobody new.");
  });

  const player = (outcome: FirstTimer["outcome"], backAt: string | null = null): FirstTimer => ({
    eventId: "n4",
    userId: "u",
    name: "Iris Bellamy",
    former: false,
    outcome,
    backAt,
    knownBy: "2027-01-01T00:00:00Z",
    heard: null,
  });

  it("says when a first-timer came back, that they did not, or when it will be known", () => {
    expect(outcomeLine(player("back", "2026-12-11T00:00:00Z"), NOW)).toBe("Came back Thursday, December 10");
    expect(outcomeLine(player("not-back"), NOW)).toBe("Not back within four weeks");
    expect(outcomeLine(player("not-known"), NOW)).toBe("Not back yet. Four weeks are up Thursday, December 31.");
  });

  it("lists a night's first-timers by name, former players last", () => {
    const board = {
      nights: NIGHTS,
      firstTimers: [
        { ...player("back"), userId: "c", name: "Former player 2", former: true },
        { ...player("back"), userId: "b", name: "Zoe Whitfield" },
        { ...player("not-known"), userId: "a", name: "Anika Brooks" },
        { ...player("back"), userId: "d", name: "Somebody else", eventId: "n2" },
      ],
    };
    expect(firstTimersOf(board, "n4").map((p) => p.name)).toEqual(["Anika Brooks", "Zoe Whitfield", "Former player 2"]);
  });
});
