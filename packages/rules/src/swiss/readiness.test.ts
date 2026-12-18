import { describe, expect, it } from "vitest";
import { pairSwissRound, type SwissRound } from "./pairing.ts";
import {
  closingReadiness,
  pairingReadiness,
  plannedRounds,
  unfinishedGames,
  type NightGameStatus,
  type ReadinessInput,
  type ReportStatus,
} from "./readiness.ts";

const open: ReadinessInput = {
  status: "open",
  format: "swiss",
  settings: { rounds: 5 },
  roundsPaired: 0,
  games: [],
  checkedIn: 9,
};
const at = (round: number, board: number, status: ReportStatus, claimed = false): NightGameStatus => ({
  round,
  board,
  status,
  claimed,
});

describe("pairingReadiness", () => {
  it("lets round 1 be paired once two players are checked in", () => {
    expect(pairingReadiness(open)).toEqual({ rounds: 5, roundsPaired: 0, nextRound: 1, canPair: true, blockers: [] });
    expect(pairingReadiness({ ...open, checkedIn: 2 }).canPair).toBe(true);
  });

  it("holds round 1 with fewer than two players", () => {
    for (const checkedIn of [0, 1]) {
      const readiness = pairingReadiness({ ...open, checkedIn });
      expect(readiness.canPair).toBe(false);
      expect(readiness.blockers).toEqual([{ kind: "too-few-players", checkedIn }]);
    }
  });

  it("counts only those playing: a player who asked to sit the round out is checked in and not playing", () => {
    expect(pairingReadiness({ ...open, checkedIn: 4, sittingOut: 2 }).canPair).toBe(true);
    expect(pairingReadiness({ ...open, checkedIn: 3, sittingOut: 2 }).blockers).toEqual([
      { kind: "too-few-players", checkedIn: 3, sittingOut: 2 },
    ]);
    expect(pairingReadiness({ ...open, checkedIn: 2, sittingOut: 2 }).canPair).toBe(false);
    // Nobody sitting out says nothing about it, as before.
    expect(pairingReadiness({ ...open, checkedIn: 1, sittingOut: 0 }).blockers).toEqual([{ kind: "too-few-players", checkedIn: 1 }]);
  });

  it("lets the next round be paired when every game is final or reported", () => {
    const readiness = pairingReadiness({
      ...open,
      roundsPaired: 2,
      games: [at(1, 1, "final"), at(1, 2, "final"), at(2, 1, "final"), at(2, 2, "submitted"), at(2, 3, "final")],
    });
    expect(readiness).toMatchObject({ roundsPaired: 2, nextRound: 3, canPair: true, blockers: [] });
  });

  it("names unreported, disputed and claimed games by board, in order", () => {
    const readiness = pairingReadiness({
      ...open,
      roundsPaired: 1,
      games: [
        at(1, 4, "pending"),
        at(1, 1, "flagged"),
        at(1, 2, "pending"),
        at(1, 3, "final"),
        at(1, 6, "pending", true),
        at(1, 5, "flagged"),
      ],
    });
    expect(readiness.canPair).toBe(false);
    expect(readiness.blockers).toEqual([
      { kind: "unreported", boards: [2, 4] },
      { kind: "disputed", boards: [1, 5] },
      { kind: "no-show-claim", boards: [6] },
    ]);
  });

  it("has no next round once every planned round is paired", () => {
    const readiness = pairingReadiness({
      ...open,
      settings: { rounds: 3 },
      roundsPaired: 3,
      games: [at(3, 1, "final")],
    });
    expect(readiness).toMatchObject({ rounds: 3, nextRound: null, blockers: [{ kind: "all-rounds-paired", rounds: 3 }] });
  });

  // An organizer can send an earlier round's game back to no result while a later round is being
  // played. The pairing is worked out from every round, so that game holds the next round up too.
  it("holds the next round up for an earlier round's game with no result, and names the round", () => {
    const readiness = pairingReadiness({
      ...open,
      roundsPaired: 2,
      games: [at(1, 1, "final"), at(1, 2, "final"), at(1, 3, "pending"), at(2, 1, "final"), at(2, 2, "submitted"), at(2, 3, "final")],
    });
    expect(readiness.canPair).toBe(false);
    expect(readiness.nextRound).toBe(3);
    expect(readiness.blockers).toEqual([{ kind: "unreported", round: 1, boards: [3] }]);
  });

  it("names the latest round by board alone, as before, then each earlier round with its number", () => {
    const readiness = pairingReadiness({
      ...open,
      roundsPaired: 3,
      games: [
        at(2, 2, "pending", true),
        at(3, 2, "pending"),
        at(1, 4, "pending"),
        at(2, 1, "flagged"),
        at(3, 1, "flagged"),
        at(1, 2, "pending"),
        at(3, 3, "pending", true),
        at(1, 1, "final"),
        at(2, 3, "submitted"),
      ],
    });
    expect(readiness.canPair).toBe(false);
    expect(readiness.blockers).toEqual([
      { kind: "unreported", boards: [2] },
      { kind: "disputed", boards: [1] },
      { kind: "no-show-claim", boards: [3] },
      { kind: "unreported", round: 1, boards: [2, 4] },
      { kind: "disputed", round: 2, boards: [1] },
      { kind: "no-show-claim", round: 2, boards: [2] },
    ]);
    // Only an earlier round is named: the latest is the one on the organizer's screen.
    expect(readiness.blockers.map((blocker) => ("round" in blocker ? blocker.round : null))).toEqual([null, null, null, 1, 2, 2]);
  });

  it("says no exactly where the pairing would refuse: two players, round 1's game sent back after round 2", () => {
    const players = [
      { id: "a", rating: 1500 },
      { id: "b", rating: 1400 },
    ];
    const history: SwissRound[] = [
      { games: [{ white: "a", black: "b", result: null }], byes: [] },
      { games: [{ white: "b", black: "a", result: "1-0" }], byes: [] },
    ];
    expect(() => pairSwissRound(players, history, { totalRounds: 5 })).toThrow(/Round 1 has a game with no result/);
    const readiness = pairingReadiness({ ...open, checkedIn: 2, roundsPaired: 2, games: [at(1, 1, "pending"), at(2, 1, "final")] });
    expect(readiness.canPair).toBe(false);
    expect(readiness.blockers).toEqual([{ kind: "unreported", round: 1, boards: [1] }]);
  });

  it("is not held up by an earlier round's result that was reported again and not disputed", () => {
    const readiness = pairingReadiness({
      ...open,
      roundsPaired: 2,
      games: [at(1, 1, "submitted"), at(2, 1, "final")],
    });
    expect(readiness).toMatchObject({ canPair: true, blockers: [] });
  });

  it("still names an earlier round's unsettled game once every planned round is paired", () => {
    const readiness = pairingReadiness({
      ...open,
      settings: { rounds: 2 },
      roundsPaired: 2,
      games: [at(1, 1, "pending"), at(2, 1, "final")],
    });
    expect(readiness.blockers).toEqual([
      { kind: "all-rounds-paired", rounds: 2 },
      { kind: "unreported", round: 1, boards: [1] },
    ]);
  });

  it("does not pair a night that is not open, or not Swiss", () => {
    for (const status of ["draft", "closed", "cancelled"] as const) {
      expect(pairingReadiness({ ...open, status }).blockers).toEqual([{ kind: "not-open", status }]);
    }
    const ladder = pairingReadiness({ ...open, format: "ladder" });
    expect(ladder).toMatchObject({ rounds: null, nextRound: 1, blockers: [{ kind: "not-swiss", format: "ladder" }] });
  });
});

describe("plannedRounds", () => {
  it("reads a Swiss night's rounds, or falls back to five", () => {
    expect(plannedRounds("swiss", { rounds: 7 })).toBe(7);
    for (const settings of [{}, null, [3], { rounds: "3" }, { rounds: 0 }, { rounds: 2.5 }]) {
      expect(plannedRounds("swiss", settings)).toBe(5);
    }
    expect(plannedRounds("ladder", { rounds: 7 })).toBeNull();
  });
});

describe("closingReadiness", () => {
  const finished = [at(1, 1, "final"), at(1, 2, "submitted"), at(2, 1, "final"), at(2, 2, "final")];

  it("lets an open Swiss night close once every game is settled, before its last planned round too", () => {
    expect(closingReadiness({ status: "open", format: "swiss", games: finished, roundsPaired: 2 })).toEqual({
      canClose: true,
      blockers: [],
    });
  });

  it("does not close a night that is not open, not Swiss, or never paired a round", () => {
    expect(closingReadiness({ status: "closed", format: "swiss", games: finished, roundsPaired: 2 }).blockers).toEqual([
      { kind: "not-open", status: "closed" },
    ]);
    expect(closingReadiness({ status: "open", format: "ladder", games: finished, roundsPaired: 2 }).blockers).toEqual([
      { kind: "not-swiss", format: "ladder" },
    ]);
    expect(closingReadiness({ status: "open", format: "swiss", games: [], roundsPaired: 0 })).toEqual({
      canClose: false,
      blockers: [{ kind: "no-rounds" }],
    });
  });

  it("names every unsettled game, by round and board, in any round", () => {
    const games = [
      at(3, 5, "submitted"),
      at(3, 4, "pending", true),
      at(1, 2, "pending"),
      at(3, 1, "flagged"),
      at(1, 1, "final"),
      at(1, 3, "pending"),
    ];
    const readiness = closingReadiness({ status: "open", format: "swiss", games, roundsPaired: 3 });
    expect(readiness.canClose).toBe(false);
    expect(readiness.blockers).toEqual([
      { kind: "unreported", round: 1, boards: [2, 3] },
      { kind: "disputed", round: 3, boards: [1] },
      { kind: "no-show-claim", round: 3, boards: [4] },
    ]);
  });
});

describe("a dispute on a result that stands", () => {
  const disputed = (round: number, board: number): NightGameStatus => ({ ...at(round, board, "final"), disputed: true });

  it("does not hold up the next round: the result counts while an organizer looks", () => {
    const readiness = pairingReadiness({ ...open, roundsPaired: 2, games: [at(1, 1, "final"), disputed(1, 2), disputed(2, 1), at(2, 2, "final")] });
    expect(readiness).toMatchObject({ canPair: true, nextRound: 3, blockers: [] });
  });

  it("holds up closing the night, named by round and board, in any round", () => {
    const readiness = closingReadiness({
      status: "open",
      format: "swiss",
      games: [disputed(2, 3), at(1, 1, "final"), disputed(1, 2), at(2, 1, "final")],
      roundsPaired: 2,
    });
    expect(readiness).toEqual({
      canClose: false,
      blockers: [
        { kind: "disputed", round: 1, boards: [2] },
        { kind: "disputed", round: 2, boards: [3] },
      ],
    });
  });

  it("is named once, beside a report from before the change still held by its dispute", () => {
    const games = [{ ...at(1, 1, "flagged"), disputed: true }, disputed(1, 2)];
    expect(unfinishedGames(games, { disputes: true })).toEqual([{ kind: "disputed", round: 1, boards: [1, 2] }]);
    expect(unfinishedGames(games)).toEqual([{ kind: "disputed", round: 1, boards: [1] }]);
  });

  it("leaves a game with a no-show claim to the claim", () => {
    const games = [{ ...at(1, 1, "pending", true), disputed: true }];
    expect(unfinishedGames(games, { disputes: true })).toEqual([{ kind: "no-show-claim", round: 1, boards: [1] }]);
  });
});

describe("unfinishedGames", () => {
  it("names a night in sections' games section by section, each round its own", () => {
    expect(
      unfinishedGames([
        { round: 2, board: 1, status: "pending", claimed: false, section: 2 },
        { round: 3, board: 2, status: "pending", claimed: false, section: 1 },
        { round: 2, board: 1, status: "final", claimed: false, section: 1 },
        { round: 2, board: 2, status: "final", claimed: true, section: 2 },
      ]),
    ).toEqual([
      { kind: "unreported", round: 3, boards: [2], section: 1 },
      { kind: "unreported", round: 2, boards: [1], section: 2 },
      { kind: "no-show-claim", round: 2, boards: [2], section: 2 },
    ]);
  });

  it("is empty when every game is final or reported", () => {
    expect(unfinishedGames([at(1, 1, "final"), at(2, 1, "submitted")])).toEqual([]);
    expect(unfinishedGames([])).toEqual([]);
  });
});
