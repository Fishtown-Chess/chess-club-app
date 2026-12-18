import { describe, expect, it } from "vitest";
import { byeCanBeWithdrawn, byeRefusal, byeRoundsOpen, sittingOut, type ByeAskInput } from "./byes.ts";

/** A five-round night before round 1, with the player checked in and no bye yet. */
const before: ByeAskInput = { status: "open", format: "swiss", totalRounds: 5, roundsPaired: 0, checkedIn: true, had: [] };

describe("byeRefusal (a zero-point bye, no limits)", () => {
  it("lets a checked-in player ask for any round not yet paired, the last included", () => {
    for (const round of [1, 2, 3, 4, 5]) expect(byeRefusal(before, round)).toBeNull();
    // Late in the night too: there is no first-half line any more.
    expect(byeRefusal({ ...before, roundsPaired: 4 }, 5)).toBeNull();
    // A night of one round: its one round.
    expect(byeRefusal({ ...before, totalRounds: 1 }, 1)).toBeNull();
  });

  it("refuses a round the night does not have", () => {
    expect(byeRefusal(before, 6)).toBe("not-a-bye-round");
    expect(byeRefusal(before, 0)).toBe("not-a-bye-round");
    expect(byeRefusal(before, 2.5)).toBe("not-a-bye-round");
  });

  it("is too late once the round is paired", () => {
    expect(byeRefusal({ ...before, roundsPaired: 2 }, 2)).toBe("round-paired");
    expect(byeRefusal({ ...before, roundsPaired: 2 }, 1)).toBe("round-paired");
  });

  it("is for a player who is checked in, on an open Swiss night", () => {
    expect(byeRefusal({ ...before, checkedIn: false }, 2)).toBe("not-checked-in");
    for (const status of ["draft", "closed", "cancelled"] as const) expect(byeRefusal({ ...before, status }, 2)).toBe("not-open");
    expect(byeRefusal({ ...before, format: "ladder" }, 2)).toBe("not-open");
  });

  it("allows as many as the player likes, and takes asking again for a round they have as no refusal", () => {
    expect(byeRefusal({ ...before, had: [3] }, 2)).toBeNull();
    expect(byeRefusal({ ...before, roundsPaired: 2, had: [1, 3] }, 4)).toBeNull();
    expect(byeRefusal({ ...before, had: [3] }, 3)).toBeNull();
  });
});

describe("byeRoundsOpen", () => {
  it("lists every round not yet paired that the player has not asked for", () => {
    expect(byeRoundsOpen(before)).toEqual([1, 2, 3, 4, 5]);
    expect(byeRoundsOpen({ ...before, roundsPaired: 3 })).toEqual([4, 5]);
    expect(byeRoundsOpen({ ...before, had: [2, 4] })).toEqual([1, 3, 5]);
    expect(byeRoundsOpen({ ...before, totalRounds: 9, roundsPaired: 6 })).toEqual([7, 8, 9]);
  });

  it("lists none once every round is paired, or when the player cannot ask at all", () => {
    expect(byeRoundsOpen({ ...before, roundsPaired: 5 })).toEqual([]);
    expect(byeRoundsOpen({ ...before, checkedIn: false })).toEqual([]);
    expect(byeRoundsOpen({ ...before, status: "closed" })).toEqual([]);
  });
});

describe("byeCanBeWithdrawn", () => {
  it("allows taking a bye back until its round is paired", () => {
    expect(byeCanBeWithdrawn({ round: 3 }, 2)).toBe(true);
    expect(byeCanBeWithdrawn({ round: 3 }, 3)).toBe(false);
    expect(byeCanBeWithdrawn({ round: 1 }, 0)).toBe(true);
  });
});

describe("sittingOut", () => {
  it("names who asked to sit a round out, among those in the room, in the room's order", () => {
    const requests = [
      { player: "C", round: 2 },
      { player: "A", round: 2 },
      { player: "B", round: 3 },
      { player: "gone", round: 2 },
    ];
    expect(sittingOut(requests, 2, ["A", "B", "C"])).toEqual(["A", "C"]);
    expect(sittingOut(requests, 3, ["A", "B", "C"])).toEqual(["B"]);
    expect(sittingOut(requests, 4, ["A", "B", "C"])).toEqual([]);
    expect(sittingOut([], 1, ["A"])).toEqual([]);
  });
});
