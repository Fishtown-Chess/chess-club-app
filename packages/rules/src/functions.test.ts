import { describe, expect, it } from "vitest";
import { FUNCTION_ERROR_CODES, pairingRefusedMessage } from "./functions.ts";
import { pairSwissRound, SwissPairingError } from "./swiss/pairing.ts";

describe("pairingRefusedMessage", () => {
  it("says which round was not paired and why, without naming anyone by id", () => {
    expect(pairingRefusedMessage(3, "round-unfinished")).toBe("Round 3 cannot be paired: an earlier round has a game with no result.");
    expect(pairingRefusedMessage(1, "too-few-players")).toBe("Round 1 cannot be paired: fewer than two players are checked in.");
    expect(pairingRefusedMessage(2, "player-twice-in-round")).toBe(
      "Round 2 cannot be paired: a player is on two boards in an earlier round.",
    );
    expect(pairingRefusedMessage(2, "duplicate-player")).toBe("Round 2 cannot be paired: a player is listed twice.");
    expect(pairingRefusedMessage(2, "unknown-player")).toBe(
      "Round 2 cannot be paired: an earlier round has a player who is not part of the meetup.",
    );
  });

  it("says why a round robin that was asked for was not paired", () => {
    expect(pairingRefusedMessage(1, "round-robin-does-not-fit")).toBe(
      "Round 1 cannot be paired: a round robin needs three or more players, and few enough that everyone can play everyone within the meetup's rounds.",
    );
    expect(pairingRefusedMessage(3, "round-robin-not-first-round")).toBe(
      "Round 3 cannot be paired: a round robin is chosen when round 1 is paired.",
    );
  });

  it("says why a round robin was not paired while someone has asked to sit a round out", () => {
    expect(pairingRefusedMessage(1, "round-robin-bye-requested")).toBe(
      "Round 1 cannot be paired: a round robin needs everyone every round, and someone here has asked to sit a round out. Take the bye back first.",
    );
  });

  it("has words for what the rules throw", () => {
    const a = { id: "a", rating: 1500 };
    const b = { id: "b", rating: 1400 };
    const sentBack = [{ games: [{ white: "a", black: "b", result: null }], byes: [] }];
    let thrown: unknown;
    try {
      pairSwissRound([a, b], sentBack);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(SwissPairingError);
    expect(pairingRefusedMessage(2, (thrown as SwissPairingError).problem)).toBe(
      "Round 2 cannot be paired: an earlier round has a game with no result.",
    );
  });
});

describe("FUNCTION_ERROR_CODES", () => {
  it("names each code once", () => {
    expect(new Set(FUNCTION_ERROR_CODES).size).toBe(FUNCTION_ERROR_CODES.length);
  });

  it("includes the catch-all the functions answer with when something unexpected goes wrong", () => {
    expect(FUNCTION_ERROR_CODES).toContain("server-error");
  });
});
