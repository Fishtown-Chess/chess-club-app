// A night in rating sections as the screens read it: its sections, each player's,
// one section's night, its tables, and the lines the organizer's page and Tonight say.
import { describe, expect, it } from "vitest";
import {
  nightInSection,
  nightStandings,
  roundInSection,
  roundParts,
  sectionOfPlayer,
  sectionStandings,
  sectionsLine,
  sectionsOf,
  yourSectionLine,
  type Board,
  type Night,
  type Tonight,
} from "./events";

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
};

/** The same night with one section: no split. */
const oneSection = Object.fromEntries(Object.entries(night).filter(([key]) => key !== "splitRating")) as Night;

const player = (id: string) => ({ userId: id, displayName: id.toUpperCase(), rating: null });
const board = (n: number, white: string, black: string | null, section: number, result: Board["result"] = null): Board => ({
  board: n,
  gameId: `g${n}`,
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
const attendee = (id: string) => ({ userId: id, displayName: id.toUpperCase(), rating: null, signedUp: true, checkedIn: true });

const sections = [
  { number: 1, label: "Open" },
  { number: 2, label: "Under 1000" },
];
const tonight: Tonight = {
  night,
  attendees: ["a", "b", "c", "d", "e", "late"].map(attendee),
  rounds: [{ number: 1, pairing: "swiss", boards: [board(1, "a", "b", 1, "1-0"), board(2, "c", "d", 2, "0-1"), board(3, "e", null, 2)] }],
  final: null,
  sections,
};

describe("a night in sections, as the screens read it", () => {
  it("has the sections round 1 wrote, or before round 1 the two its split makes, and none for one section", () => {
    expect(sectionsOf(tonight)).toEqual(sections);
    expect(sectionsOf({ night, sections: [] })).toEqual(sections);
    expect(sectionsOf({ night: { ...night, splitRating: 1450 } })?.map((section) => section.label)).toEqual(["Open", "Under 1450"]);
    const one = oneSection;
    expect(sectionsOf({ night: one })).toBeNull();
  });

  it("puts each player in the section of their boards, or of their row once closed, and nobody not yet paired", () => {
    expect(sectionOfPlayer(tonight, "a")).toBe(1);
    expect(sectionOfPlayer(tonight, "d")).toBe(2);
    expect(sectionOfPlayer(tonight, "e")).toBe(2);
    expect(sectionOfPlayer(tonight, "late")).toBeNull();
    expect(sectionOfPlayer({ rounds: [], final: [{ userId: "a", place: 1, section: 1, gamePoints: 1, seasonPoints: 10 }] }, "a")).toBe(1);
    expect(sectionOfPlayer({ rounds: [], final: null }, "a")).toBeNull();
  });

  it("reads one section's night: its boards, its players and its rows of the final table", () => {
    expect(roundInSection(tonight.rounds[0]!, 2).boards.map((b) => b.board)).toEqual([2, 3]);
    const under = nightInSection({ ...tonight, byeRequests: [{ userId: "d", round: 2 }, { userId: "a", round: 3 }] }, 2);
    expect(under.attendees.map((person) => person.userId)).toEqual(["c", "d", "e"]);
    expect(under.byeRequests).toEqual([{ userId: "d", round: 2 }]);
    expect(under.final).toBeNull();
    const closed = nightInSection(
      {
        ...tonight,
        final: [
          { userId: "a", place: 1, section: 1, gamePoints: 1, seasonPoints: 10 },
          { userId: "d", place: 1, section: 2, gamePoints: 1, seasonPoints: 10 },
        ],
      },
      1,
    );
    expect(closed.final).toEqual([{ userId: "a", place: 1, section: 1, gamePoints: 1, seasonPoints: 10 }]);
  });

  it("splits a round into each section's part, top first, and leaves a round of one section whole", () => {
    const round = tonight.rounds[0]!;
    expect(roundParts(tonight, round).map((part) => [part.section?.label, part.round.boards.map((b) => b.board)])).toEqual([
      ["Open", [1]],
      ["Under 1000", [2, 3]],
    ]);
    // A section with no boards in the round has no part.
    expect(roundParts(tonight, roundInSection(round, 2)).map((part) => part.section?.label)).toEqual(["Under 1000"]);
    expect(roundParts({ ...tonight, night: oneSection, sections: [] }, round)).toEqual([{ section: null, round }]);
    const unsectioned = { ...round, boards: round.boards.map((each) => Object.fromEntries(Object.entries(each).filter(([key]) => key !== "section")) as Board) };
    expect(roundParts(tonight, unsectioned)).toEqual([{ section: null, round: unsectioned }]);
  });

  it("tables each section on its own, from 1, and has no tables for one section or before round 1", () => {
    const tables = sectionStandings(tonight)!;
    expect(tables.map((table) => [table.section.label, table.rows.map((row) => [row.userId, row.place])])).toEqual([
      ["Open", [["a", 1], ["b", 2]]],
      ["Under 1000", [["d", 1], ["e", 2], ["c", 3]]],
    ]);
    // The whole night's table would have mixed them, with four on a point.
    expect(nightStandings(tonight).filter((row) => row.points === 1)).toHaveLength(3);
    expect(sectionStandings({ ...tonight, rounds: [] })).toBeNull();
    const one = oneSection;
    expect(sectionStandings({ ...tonight, night: one, sections: [] })).toBeNull();
  });

  it("says the split under the night, and where the player stands with it", () => {
    expect(sectionsLine(night)).toBe(
      "Two sections today, by club rating: Open for 1000 and up, Under 1000 for everyone else. Each is paired and tabled on its own.",
    );
    expect(sectionsLine({ format: "casual" })).toBeNull();
    expect(sectionsLine({ format: "swiss" })).toBeNull();
    expect(yourSectionLine(tonight, "d")).toBe("You're playing in Under 1000 today.");
    expect(yourSectionLine(tonight, "late")).toBe("You're placed in a section by your club rating when you're first paired.");
    const one = oneSection;
    expect(yourSectionLine({ ...tonight, night: one, sections: [] }, "a")).toBeNull();
  });
});
