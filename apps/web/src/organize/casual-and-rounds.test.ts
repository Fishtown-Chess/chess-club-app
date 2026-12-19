// The night form's kind of night, its auto-rounds setting and accelerated pairings.
import { describe, expect, it } from "vitest";
import { describeNight, nextRoundLine, type Board, type Night, type Round } from "../events/events";
import { acceleratedHint, acceleratedLine, checkNight, draftOfNight, newNightDraft, type NightDraft, type OrganizerNight } from "./organize";

const draft = (part: Partial<NightDraft> = {}): NightDraft => ({
  name: "Casual Thursday",
  format: "casual",
  autoRounds: true,
  accelerated: false,
  seasonId: "s1",
  leagueId: "",
  location: "",
  address: "",
  date: "2026-11-26",
  start: "19:00",
  checkinOpens: "18:00",
  checkinCloses: "19:00",
  rounds: "",
  minutes: "10",
  increment: "0",
  spaces: "",
  spacesGrace: "5",
  boards: "",
  ...part,
});

const night: OrganizerNight = {
  id: "e1",
  name: "Casual Thursday",
  status: "draft",
  format: "casual",
  startsAt: "2026-11-27T00:00:00+00:00",
  checkinOpensAt: "2026-11-26T23:00:00+00:00",
  checkinClosesAt: "2026-11-27T00:00:00+00:00",
  location: null,
  rounds: null,
  timeControl: { minutes: 10, increment: 0 },
  seasonId: null,
};

describe("the night form's kind and setting", () => {
  it("starts a new night as Swiss, starting its rounds by itself", () => {
    const fresh = newNightDraft(new Date("2026-11-20T03:00:00Z"), null);
    expect([fresh.format, fresh.autoRounds]).toEqual(["swiss", true]);
  });

  it("starts a saved night's form from its kind and setting", () => {
    expect([draftOfNight(night).format, draftOfNight(night).autoRounds]).toEqual(["casual", true]);
    expect(draftOfNight({ ...night, format: "swiss", autoRounds: false }).autoRounds).toBe(false);
    // The Ladder has no form of its own yet: it opens as Swiss.
    expect(draftOfNight({ ...night, format: "ladder" }).format).toBe("swiss");
  });

  it("asks a casual night for no rounds, and saves it in no season", () => {
    const checked = checkNight(draft(), 0, { seasons: [{ id: "s1", startsOn: "2027-01-01", endsOn: "2027-02-01" }] });
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.fields).toMatchObject({ format: "casual", autoRounds: true, seasonId: null });
  });

  it("still asks a Swiss night for its rounds", () => {
    const checked = checkNight(draft({ format: "swiss" }));
    expect(checked).toEqual({ ok: false, problems: { rounds: "rounds" } });
  });

  it("saves a Swiss night set to start its rounds by hand", () => {
    const checked = checkNight(draft({ format: "swiss", rounds: "4", autoRounds: false, seasonId: "" }));
    expect(checked.ok && checked.fields).toMatchObject({ format: "swiss", autoRounds: false, rounds: 4 });
  });
});

describe("accelerated pairings on the night form", () => {
  it("starts a new night without them, and a saved one from its setting", () => {
    expect(newNightDraft(new Date("2026-11-20T03:00:00Z"), null).accelerated).toBe(false);
    expect(draftOfNight({ ...night, format: "swiss" }).accelerated).toBe(false);
    expect(draftOfNight({ ...night, format: "swiss", accelerated: true }).accelerated).toBe(true);
  });

  it("saves them for a Swiss night, and never for a casual one", () => {
    const swiss = checkNight(draft({ format: "swiss", rounds: "4", accelerated: true }));
    expect(swiss.ok && swiss.fields).toMatchObject({ format: "swiss", rounds: 4, accelerated: true });
    const off = checkNight(draft({ format: "swiss", rounds: "4" }));
    expect(off.ok && off.fields.accelerated).toBe(false);
    const casual = checkNight(draft({ accelerated: true }));
    expect(casual.ok && casual.fields).toMatchObject({ format: "casual", accelerated: false });
  });

  it("says what they do under the box, and that it is fixed once round 1 is paired", () => {
    expect(acceleratedHint(0)).toBe("Rounds 1 and 2 pair the top half by rating as a point ahead, so the strongest meet sooner. Nobody's score changes.");
    expect(acceleratedHint(1)).toBe("Fixed once round 1 is paired: the top half is round 1's.");
  });

  it("says on the night's page that the night is accelerated, while it lasts and after", () => {
    const swiss: Pick<Night, "format" | "accelerated"> = { format: "swiss", accelerated: true };
    const during = "Accelerated pairings: in rounds 1 and 2 the top half by rating is paired as a point ahead. Scores are as played.";
    expect(acceleratedLine(swiss, 0)).toBe(during);
    expect(acceleratedLine(swiss, 1)).toBe(during);
    expect(acceleratedLine(swiss, 2)).toBe("Accelerated pairings were for rounds 1 and 2. From round 3, pairing goes by the scores as played.");
    expect(acceleratedLine({ format: "swiss" }, 0)).toBeNull();
    expect(acceleratedLine({ format: "swiss", accelerated: false }, 0)).toBeNull();
    expect(acceleratedLine({ format: "casual", accelerated: true }, 0)).toBeNull();
  });
});

describe("describeNight for a casual night", () => {
  it("says it is casual and unrated, and never names a time control", () => {
    expect(describeNight(night)).toBe("Casual meetup, unrated");
    expect(describeNight({ ...night, timeControl: { minutes: 15, increment: 5 } })).toBe("Casual meetup, unrated");
  });
});

describe("nextRoundLine", () => {
  const board = (status: Board["status"], claim = false): Board => ({
    board: 1,
    gameId: "g",
    white: { userId: "w", displayName: "W", rating: null },
    black: { userId: "b", displayName: "B", rating: null },
    result: status === "pending" ? null : "1-0",
    status,
    reportedBy: null,
    noShowClaim: claim ? { id: "c", claimedBy: "w", absentUserId: "b" } : null,
    disputedAs: null,
    ratingChange: null,
  });
  const round = (number: number, ...boards: Board[]): Round => ({ number, boards });

  it("says nothing before round 1, or while a round is being played or a claim waits", () => {
    expect(nextRoundLine([], 5)).toBeNull();
    expect(nextRoundLine([round(1, board("final"), board("pending"))], 5)).toBeNull();
    expect(nextRoundLine([round(1, board("pending", true))], 5)).toBeNull();
  });

  it("says the next round waits for an organizer once a round is over and it isn't paired", () => {
    expect(nextRoundLine([round(1, board("final")), round(2, board("final"), board("submitted"))], 5)).toBe(
      "Round 3 waits for an organizer to pair it.",
    );
    expect(nextRoundLine([round(1, board("final"))], null)).toBe("Round 2 waits for an organizer to pair it.");
  });

  it("says nothing after the last planned round: the night waits to be closed", () => {
    expect(nextRoundLine([round(1, board("final")), round(2, board("final"))], 2)).toBeNull();
  });
});
