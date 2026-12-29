import type { Night } from "../events/events";
import { HEADING, howItWorks, isFirstRun } from "./first-run";

// Thursday 19 November 2026, 7:00 PM in Rookwood.
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: "The back room",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
};
// 3:00 PM the same day in Rookwood, and the Tuesday before.
const SAME_DAY = new Date("2026-11-19T20:00:00Z");
const DAYS_BEFORE = new Date("2026-11-17T20:00:00Z");

describe("how the night works", () => {
  it("reads the rounds and the clock from the night", () => {
    expect(howItWorks(night, SAME_DAY)).toEqual([
      "Today is 5 rounds, 10+0. Win or lose, you're in every round.",
      "Check in when you're here. Each round, the Meetup screen shows your board number and who you're playing.",
      "After your game, one of you reports the result in the app.",
    ]);
  });

  it("says what happens at a social meetup: a first board, then whoever's free, nothing to report", () => {
    const social = { ...night, format: "casual" as const, rounds: null };
    const [first, ...rest] = howItWorks(social, DAYS_BEFORE);
    expect(first).toMatch(/^The next meetup is a \w+ meetup: one board to start, then play whoever's free\.$/);
    expect(rest).toEqual([
      "Check in when you're here. The Meetup screen shows your first board and who you're playing.",
      "Nothing is rated, and there's nothing to report.",
    ]);
    // Paired already: whoever checks in after the start still gets a board, so the lines are the same.
    expect(howItWorks(social, SAME_DAY, 1).slice(1)).toEqual(rest);
    expect(howItWorks(social, SAME_DAY, 1)[0]).toMatch(/^Today is a \w+ meetup: one board to start, then play whoever's free\.$/);
    // A limit on a social meetup is still said.
    expect(howItWorks({ ...social, spaces: 40 }, DAYS_BEFORE)).toHaveLength(4);
  });

  it("says a social meetup with boards in the room finds games all along", () => {
    const room = { ...night, format: "casual" as const, rounds: null, boards: 12 };
    expect(howItWorks(room, DAYS_BEFORE)[0]).toBe(
      "The next meetup is a social meetup: a board to start, then play whoever's free, or let the app find you someone.",
    );
    expect(howItWorks(room, SAME_DAY, 1)).toEqual([
      "Today is a social meetup: a board to start, then play whoever's free, or let the app find you someone.",
      "Check in when you're here. The Meetup screen shows your first board and who you're playing.",
      "Nothing is rated, and there's nothing to report.",
    ]);
  });

  it("follows the night when it changes", () => {
    const quick = { ...night, rounds: 1, timeControl: { minutes: 5, increment: 3 } };
    expect(howItWorks(quick, SAME_DAY)[0]).toBe("Today is 1 round, 5+3. Win or lose, you're in every round.");
    expect(howItWorks({ ...night, rounds: 4, timeControl: { minutes: 1, increment: 1 } }, SAME_DAY)[0]).toMatch(
      /^Today is 4 rounds, 1\+1\./,
    );
  });

  it("says the next night, not tonight, for a night on another day", () => {
    expect(howItWorks(night, DAYS_BEFORE)[0]).toMatch(/^The next meetup is 5 rounds, 10\+0\./);
  });

  it("names no numbers for a night that is over or cancelled, or for no night at all", () => {
    for (const shown of [null, { ...night, status: "closed" as const }, { ...night, status: "cancelled" as const }]) {
      const lines = howItWorks(shown, SAME_DAY);
      expect(lines[0]).toBe("A club meetup is a few rounds, one game each round. Win or lose, you're in every round.");
      expect(lines.join(" ")).not.toMatch(/\d/);
    }
  });

  it("does not make up a round count for a night that has none", () => {
    expect(howItWorks({ ...night, rounds: null }, SAME_DAY)[0]).toMatch(/^Today is a few rounds, 10\+0\./);
  });

  it("calls a casual meetup ahead a social meetup, with no rounds or clock to give", () => {
    const social = { ...night, format: "casual" as const, rounds: null };
    expect(howItWorks(social, DAYS_BEFORE)[0]).toMatch(/^The next meetup is a social meetup: one board to start, then play whoever's free\./);
    expect(howItWorks(social, SAME_DAY)[0]).toMatch(/^Today is a social meetup: /);
  });

  it("keeps to the app's voice: no exclamation marks, no em dashes", () => {
    for (const shown of [night, null]) expect([HEADING, ...howItWorks(shown, SAME_DAY)].join(" ")).not.toMatch(/[!—]/);
  });

  it("says what a full night means when the night has a limit, and only then", () => {
    expect(howItWorks(night, SAME_DAY)).toHaveLength(3);
    const limited = howItWorks({ ...night, spaces: 16 }, SAME_DAY);
    expect(limited).toHaveLength(4);
    expect(limited[3]).toBe(
      "Today has 16 spaces. Once they're taken, you can join the waitlist, and the first in line gets a space when someone can't make it.",
    );
    expect(howItWorks({ ...night, spaces: 16 }, DAYS_BEFORE)[3]).toMatch(/^The next meetup has 16 spaces\./);
    expect(limited.join(" ")).not.toMatch(/[!—]/);
  });
});

// A new account made while the night is under way is a late arrival. The next
// pairing takes everyone checked in by then, and the rounds already paired go on without them.
describe("how the night works for a late arrival", () => {
  // 8:00 PM the same night, in Rookwood, and half past midnight after it.
  const UNDER_WAY = new Date("2026-11-20T01:00:00Z");
  const AFTER_MIDNIGHT = new Date("2026-11-20T05:30:00Z");

  it("says every round before round 1 is paired", () => {
    expect(howItWorks(night, UNDER_WAY, 0)[0]).toBe("Today is 5 rounds, 10+0. Win or lose, you're in every round.");
  });

  it("says the round they play from once a round is paired", () => {
    expect(howItWorks(night, UNDER_WAY, 1)[0]).toBe(
      "Today is 5 rounds, 10+0. Round 1 has been paired, so once you check in you play from round 2. Win or lose, you're in every round after that.",
    );
    expect(howItWorks(night, UNDER_WAY, 3)[0]).toMatch(/Round 3 has been paired, so once you check in you play from round 4\./);
    // A night that does not say how many rounds it has.
    expect(howItWorks({ ...night, rounds: null }, UNDER_WAY, 2)[0]).toBe(
      "Today is a few rounds, 10+0. Round 2 has been paired, so once you check in you play from round 3. Win or lose, you're in every round after that.",
    );
  });

  it("says there is no game left once the last round is paired", () => {
    expect(howItWorks(night, UNDER_WAY, 5)[0]).toBe(
      "Today is 5 rounds, 10+0. The last round has been paired, so there's no game left for you today.",
    );
    // Checking in is for the next night, then.
    expect(howItWorks(night, UNDER_WAY, 5)[1]).toBe(
      "Next time, check in when you're here. Each round, the Meetup screen shows your board number and who you're playing.",
    );
    expect(howItWorks(night, UNDER_WAY, 4)[1]).toMatch(/^Check in when you're here\./);
  });

  it("calls a night under way tonight's after midnight too", () => {
    expect(howItWorks(night, AFTER_MIDNIGHT, 4)[0]).toMatch(/^Today is 5 rounds/);
    // A night not yet started on another day is still the next night.
    expect(howItWorks(night, AFTER_MIDNIGHT, 0)[0]).toMatch(/^The next meetup is 5 rounds/);
  });

  it("names no rounds for a night that is over or cancelled", () => {
    for (const shown of [null, { ...night, status: "closed" as const }, { ...night, status: "cancelled" as const }]) {
      expect(howItWorks(shown, UNDER_WAY, 5)[0]).toBe("A club meetup is a few rounds, one game each round. Win or lose, you're in every round.");
    }
  });

  it("keeps to the app's voice", () => {
    for (const paired of [1, 4, 5]) expect(howItWorks(night, UNDER_WAY, paired).join(" ")).not.toMatch(/[!—]/);
  });
});

describe("the note the profile screen hands on", () => {
  it("is recognised only in the shape the profile screen gives it", () => {
    expect(isFirstRun({ firstRun: true })).toBe(true);
    for (const other of [null, undefined, "firstRun", { firstRun: "true" }, { from: "/" }, {}]) expect(isFirstRun(other)).toBe(false);
  });
});
