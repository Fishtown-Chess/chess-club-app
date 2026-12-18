// Each rating section moving on its own, as the screens
// read it: a section's own latest round and clock, a player's part of the night, requested byes
// against their own section, and the organizer's page's phase, latest rounds and earlier rounds.
import { describe, expect, it } from "vitest";
import {
  byeChoices,
  nightInSection,
  pairsBySection,
  roundsPairedFor,
  sectionOfOrFor,
  waitingByes,
  yourEarlierGames,
  yourPart,
  yourRound,
  type Board,
  type Night,
  type Tonight,
} from "./events";
import { describeHold, earlierDisputes, earlierRounds, latestRounds, phaseOf, sectionsClosingQuestion } from "../routes/organize/organize-night";
import { describeBlocker } from "../functions/functions";
import { roundTakenBack, takenBackShows } from "../routes/your-game";
import type { OrganizerNight } from "../organize/organize";

const night: Night = {
  id: "n1",
  name: "Big night",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-21T00:00:00Z",
  checkinOpensAt: "2026-11-20T23:00:00Z",
  checkinClosesAt: "2026-11-21T00:00:00Z",
  location: null,
  rounds: 3,
  timeControl: { minutes: 10, increment: 0 },
  splitRating: 1000,
  nextRoundHeld: false,
};

const player = (id: string) => ({ userId: id, displayName: id.toUpperCase(), rating: null });
const board = (n: number, white: string, black: string | null, section: number, result: Board["result"] = null, round = 1): Board => ({
  board: n,
  gameId: `g${round}-${section}-${n}`,
  white: player(white),
  black: black === null ? null : player(black),
  result: black === null ? "+/-" : result,
  status: black === null || result !== null ? "final" : "pending",
  section,
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
/** A board of a night of one section: no section at all. */
const plainBoard = (n: number, white: string, black: string | null): Board => {
  const { section: _none, ...rest } = board(n, white, black, 1);
  void _none;
  return rest;
};
const attendee = (id: string, rating: number | null = null) => ({ userId: id, displayName: id.toUpperCase(), rating, signedUp: true, checkedIn: true });

// Open (a, b, c, d) has played round 1 and is on round 2; Under 1000 (e, f) is still on round 1.
const tonight: Tonight = {
  night,
  attendees: [...["a", "b", "c", "d", "e", "f"].map((id) => attendee(id)), attendee("late", 700)],
  rounds: [
    { number: 1, pairing: "swiss", boards: [board(1, "a", "b", 1, "1-0"), board(2, "c", "d", 1, "0-1"), board(1, "e", "f", 2)] },
    { number: 2, pairing: "swiss", boards: [board(1, "d", "a", 1, null, 2), board(2, "b", "c", 1, null, 2)] },
  ],
  final: null,
  sections: [
    { number: 1, label: "Open", nextRoundHeld: false },
    { number: 2, label: "Under 1000", nextRoundHeld: true },
  ],
  byeRequests: [
    { userId: "e", round: 2 },
    { userId: "a", round: 2 },
    { userId: "late", round: 2 },
  ],
};

describe("a night whose sections pair their own rounds", () => {
  it("is a night in sections once round 1 is paired, and no other night", () => {
    expect(pairsBySection(tonight)).toBe(true);
    expect(pairsBySection({ night, rounds: [] })).toBe(false);
    expect(pairsBySection({ night: { ...night, format: "ladder" }, rounds: tonight.rounds })).toBe(false);
    const plain = Object.fromEntries(Object.entries(night).filter(([key]) => key !== "splitRating")) as Night;
    expect(pairsBySection({ night: plain, rounds: [{ number: 1, boards: [plainBoard(1, "a", "b")] }] })).toBe(false);
  });

  it("reads one section's own rounds, with its own hold", () => {
    const under = nightInSection(tonight, 2);
    expect(under.rounds.map((round) => round.number)).toEqual([1]);
    expect(under.night.nextRoundHeld).toBe(true);
    expect(nightInSection(tonight, 1).night.nextRoundHeld).toBe(false);
    // The late arrival, not paired yet, is Under 1000's by rating, so their request is its.
    expect(under.byeRequests?.map((request) => request.userId)).toEqual(["e", "late"]);
    expect(nightInSection(tonight, 1).rounds.map((round) => round.number)).toEqual([1, 2]);
    // A night whose store read no holds keeps the night's.
    const unread = { ...tonight, sections: [{ number: 1, label: "Open" }, { number: 2, label: "Under 1000" }] };
    expect(nightInSection(unread, 2).night).toBe(night);
  });

  it("places a player by their boards, or someone not paired yet by their rating", () => {
    expect(sectionOfOrFor(tonight, "e")).toBe(2);
    expect(sectionOfOrFor(tonight, "late")).toBe(2);
    expect(sectionOfOrFor({ ...tonight, attendees: [{ ...attendee("x"), rating: null, hiddenRating: null }] }, "x")).toBeNull();
    expect(sectionOfOrFor(tonight, "nobody")).toBeNull();
    expect(sectionOfOrFor({ ...tonight, attendees: [attendee("x")] }, "x")).toBe(2);
  });

  it("gives each player their own section's latest round, and the rounds before it", () => {
    expect(yourPart(tonight, "e").rounds).toHaveLength(1);
    expect(yourPart(tonight, "nobody")).toBe(tonight);
    expect(yourRound(tonight, "e")).toMatchObject({ kind: "playing", round: 1, board: 1 });
    expect(yourRound(tonight, "a")).toMatchObject({ kind: "playing", round: 2 });
    expect(yourEarlierGames(tonight, "a").map((game) => game.round)).toEqual([1]);
    expect(yourEarlierGames(tonight, "e")).toEqual([]);
    expect(roundsPairedFor(tonight, "e")).toBe(1);
    expect(roundsPairedFor(tonight, "a")).toBe(2);
  });

  it("asks a requested bye of the player's own section", () => {
    expect(waitingByes(tonight).map((request) => request.userId)).toEqual(["e", "late"]);
    expect(byeChoices(tonight, "e").waiting).toEqual([{ userId: "e", round: 2 }]);
    expect(byeChoices(tonight, "f").open).toEqual([2, 3]);
    expect(byeChoices(tonight, "a").open).toEqual([3]);
  });

  it("says a round taken back of the player's own section", () => {
    const game = yourRound(tonight, "e");
    if (game?.kind !== "playing") throw new Error("e is playing");
    const without = { ...tonight, rounds: [{ ...tonight.rounds[0]!, boards: tonight.rounds[0]!.boards.filter((b) => b.section === 1) }, tonight.rounds[1]!] };
    const taken = roundTakenBack(game, "n1", without);
    expect(taken).toEqual({ nightId: "n1", round: 1, pairedAgain: false, userId: "e" });
    expect(takenBackShows(taken!, without)).toBe(true);
    expect(takenBackShows({ nightId: "n1", round: 2, pairedAgain: true }, tonight)).toBe(true);
  });
});

describe("the organizer's page on a night whose sections pair their own rounds", () => {
  const organizerNight = { ...night, seasonId: null, leagueId: null } as unknown as OrganizerNight;

  it("has each section's latest round, and the rounds before them", () => {
    expect(latestRounds(tonight).map(({ section, label, round }) => [section, label, round.number])).toEqual([
      [1, "Open", 2],
      [2, "Under 1000", 1],
    ]);
    expect(earlierRounds(tonight).map((round) => [round.number, round.boards.map((b) => b.section)])).toEqual([[1, [1, 1]]]);
    const disputed = { ...tonight, rounds: [{ ...tonight.rounds[0]!, boards: tonight.rounds[0]!.boards.map((b) => ({ ...b, disputedBy: "a", status: "final" as const })) }, tonight.rounds[1]!] };
    // Open's round 1 is before its latest; Under 1000's round 1 is its latest, and is not.
    expect(earlierDisputes(earlierRounds(disputed))).toBe(2);
    const one = { ...tonight, night: { ...night, splitRating: undefined }, rounds: [{ number: 1, boards: [plainBoard(1, "a", "b")] }] } as unknown as Tonight;
    expect(latestRounds(one).map(({ section }) => section)).toEqual([null]);
    expect(latestRounds({ ...one, rounds: [] })).toEqual([]);
    expect(earlierRounds(one)).toEqual([]);
  });

  it("is in play while either section's round is, and settled once both have played every round", () => {
    expect(phaseOf(organizerNight, tonight, false)).toBe("round-in-play");
    const settled = (round: Tonight["rounds"][number]) => ({ ...round, boards: round.boards.map((b) => ({ ...b, result: b.result ?? ("1-0" as const), status: "final" as const })) });
    const over = { ...tonight, rounds: tonight.rounds.map(settled) };
    expect(phaseOf(organizerNight, over, true)).toBe("between-rounds");
    expect(phaseOf({ ...organizerNight, rounds: 1 }, over, true)).toBe("last-round-settled");
  });

  it("asks before closing how far each section got", () => {
    expect(sectionsClosingQuestion("Big night", tonight, 2)).toBe(
      "Close Big night? Open has played all 2 rounds; Under 1000 has played 1 of 2, and won't play the rest. A closed meetup can't be reopened in the app.",
    );
    expect(sectionsClosingQuestion("Big night", tonight, 3)).toContain("Open has played 2 of 3");
    expect(sectionsClosingQuestion("Big night", { ...tonight, rounds: [tonight.rounds[0]!] }, 3)).toBe(
      "Close Big night after round 1 of 3? Rounds 2 and 3 haven't been played, and won't be. A closed meetup can't be reopened in the app.",
    );
  });

  it("names a section's round and boards in what holds closing up", () => {
    expect(describeHold({ kind: "unreported", round: 1, boards: [1], section: 2 }, false, tonight.sections)).toBe("Under 1000, round 1: board 1 has no result yet.");
    expect(describeHold({ kind: "unreported", round: 1, boards: [1], section: 3 }, false, tonight.sections)).toBe("Section 3, round 1: board 1 has no result yet.");
    expect(describeBlocker({ kind: "paired-by-section" })).toBe("Each section pairs its own next round, as soon as its games are in.");
  });
});
