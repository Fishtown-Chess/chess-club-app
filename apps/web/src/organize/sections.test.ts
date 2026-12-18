// Rating sections on the night form and the organizer's page: the choice and its
// split, what is saved, the hint under it, a swap kept inside a section, and the words for a
// section that holds round 1 up.
import { describe, expect, it } from "vitest";
import { describeBlocker } from "../functions/functions";
import { sectionRoomLine } from "../routes/organize/organize-night";
import type { Tonight } from "../events/events";
import { checkNight, draftOfNight, newNightDraft, sameSection, sectionsHint, swapSeats, type NightDraft, type OrganizerNight } from "./organize";

const draft = (part: Partial<NightDraft>): NightDraft => ({ ...newNightDraft(new Date("2026-11-20T03:00:00Z"), null), name: "Big night", ...part });

const saved: OrganizerNight = {
  id: "n1",
  name: "Big night",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-21T00:00:00Z",
  checkinOpensAt: "2026-11-20T23:00:00Z",
  checkinClosesAt: "2026-11-21T00:00:00Z",
  location: null,
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
  seasonId: null,
};

describe("sections on the night form", () => {
  it("starts with one section, and saves none", () => {
    expect(newNightDraft(new Date(), null).sections).toBeUndefined();
    const one = checkNight(draft({}));
    expect(one.ok && one.fields.splitRating).toBeUndefined();
    expect(checkNight(draft({ sections: "one", splitRating: "1200" }))).toMatchObject({ ok: true });
    const kept = checkNight(draft({ sections: "one", splitRating: "1200" }));
    expect(kept.ok && "splitRating" in kept.fields).toBe(false);
  });

  it("saves two sections with their split, 1000 unless typed", () => {
    const two = checkNight(draft({ sections: "two", splitRating: "1200" }));
    expect(two.ok && two.fields.splitRating).toBe(1200);
    const unset = checkNight(draft({ sections: "two" }));
    expect(unset.ok && unset.fields.splitRating).toBe(1000);
  });

  it("refuses a split that is not a club rating from 100 to 3000", () => {
    for (const splitRating of ["", "99", "3001", "12.5", "abc"]) {
      expect(checkNight(draft({ sections: "two", splitRating }))).toEqual({ ok: false, problems: { splitRating: "split-rating" } });
    }
  });

  it("saves no split for a casual night", () => {
    const casual = checkNight(draft({ format: "casual", sections: "two", splitRating: "1200" }));
    expect(casual.ok && "splitRating" in casual.fields).toBe(false);
  });

  it("saves no split for a Ladder night, whose sections are its quads", () => {
    const seasons = [{ id: "s1", startsOn: "2026-01-01", endsOn: "2026-12-31", format: "ladder" as const }];
    const ladder = checkNight(draft({ seasonId: "s1", sections: "two", splitRating: "1200" }), 0, { seasons });
    expect(ladder.ok && ladder.fields.format).toBe("ladder");
    expect(ladder.ok && "splitRating" in ladder.fields).toBe(false);
  });

  it("starts a saved night's form from its split, or with one section", () => {
    expect(draftOfNight({ ...saved, splitRating: 1450 })).toMatchObject({ sections: "two", splitRating: "1450" });
    expect(draftOfNight(saved).sections).toBeUndefined();
  });

  it("says what two sections do, and that they are fixed once round 1 is paired", () => {
    expect(sectionsHint({}, 0)).toBe("Everyone is paired together. Two sections keep newcomers off the strongest players in round 1.");
    expect(sectionsHint({ sections: "two", splitRating: "1200" }, 0)).toBe(
      "Club rating 1200 and up play in Open, everyone else in Under 1200, placed when they're first paired. Each section is paired and tabled on its own.",
    );
    expect(sectionsHint({ sections: "two" }, 0)).toContain("Club rating 1000 and up");
    expect(sectionsHint({ sections: "two", splitRating: "9" }, 0)).toBe("A club rating from 100 to 3000. Each section is paired and tabled on its own.");
    expect(sectionsHint({ sections: "two", splitRating: "1200" }, 1)).toBe("Fixed once round 1 is paired: everyone was placed in a section by it.");
  });
});

describe("sections on the organizer's page", () => {
  const player = (id: string) => ({ userId: id, displayName: id.toUpperCase(), rating: null });
  const board = (n: number, white: string, black: string, section?: number) => ({
    board: n,
    gameId: `g${n}`,
    white: player(white),
    black: player(black),
    result: null,
    status: "pending" as const,
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
    ...(section === undefined ? {} : { section }),
  });

  it("keeps a swap inside one section", () => {
    const seats = swapSeats({ pairing: "swiss", boards: [board(1, "a", "b", 1), board(2, "c", "d", 2)] });
    expect(seats.map((seat) => seat.section)).toEqual([1, 1, 2, 2]);
    expect(sameSection(seats[0]!, seats[1]!)).toBe(true);
    expect(sameSection(seats[0]!, seats[2]!)).toBe(false);
    // A night of one section has none to keep to.
    const one = swapSeats({ pairing: "swiss", boards: [board(1, "a", "b"), board(2, "c", "d")] });
    expect(one.every((seat) => !("section" in seat))).toBe(true);
    expect(sameSection(one[0]!, one[3]!)).toBe(true);
  });

  it("says how many are in each section, and who would have its bye", () => {
    const own = { roundsPaired: 0, nextRound: 1, canPair: true, blockers: [] };
    const details = { attendees: [{ userId: "e", displayName: "Eve Ito", rating: null, signedUp: true, checkedIn: true }] } as unknown as Tonight;
    expect(sectionRoomLine({ number: 1, label: "Open", players: ["a", "b"], nextBye: null, ...own }, details)).toBe("Open: 2 checked in.");
    expect(sectionRoomLine({ number: 2, label: "Under 1000", players: ["c", "d", "e"], nextBye: "e", ...own }, details)).toBe(
      "Under 1000: 3 checked in. If paired now, Eve Ito sits out with its bye.",
    );
    expect(sectionRoomLine({ number: 2, label: "Under 1000", players: ["x"], nextBye: "x", ...own }, details)).toContain("one player sits out");
  });

  it("says why a section holds round 1 up", () => {
    expect(describeBlocker({ kind: "section-too-small", section: 2, label: "Under 1000", playing: 1 })).toBe(
      "Under 1000 has only 1 player to pair. Each section needs at least 2 for round 1. Move the split on the meetup's form, or make it one section.",
    );
    expect(describeBlocker({ kind: "section-too-small", section: 1, label: "Open", playing: 0 })).toContain("Open has nobody to pair.");
  });
});
