import { describe, expect, it } from "vitest";
import {
  DEFAULT_PER_GAME_POINTS,
  emptyRecord,
  ladderSeasonScoring,
  perGamePointsFor,
  perGameScoring,
  seasonStandings,
  type PlayerNightSummary,
} from "./season.ts";

const night = (place: number, groupIndex: number, results: PlayerNightSummary["results"] = []): PlayerNightSummary => ({
  playerId: "p",
  groupIndex,
  place,
  results,
});

describe("ladderSeasonScoring", () => {
  it("scores every game played: 10 for a win, 6 for a draw, 2 for a loss (the-ladder.md: the season)", () => {
    expect(ladderSeasonScoring.pointsForNight(night(0, 0, [1, 1, 1]))).toBe(30); // won the quad with three wins
    expect(ladderSeasonScoring.pointsForNight(night(3, 2, [0, 0, 0]))).toBe(6); // showed up and lost them all
    expect(ladderSeasonScoring.pointsForNight(night(1, 1, [1, 0.5, 0]))).toBe(18);
    expect(ladderSeasonScoring.pointsForNight(night(0, 0, [1, 1, 1, 1]))).toBe(40); // four games in a group of five
  });

  it("adds up one player's eight-week season (the-ladder.md: one player's season)", () => {
    // Three games a week; a loss still earns something, so turning up every week counts.
    const weeks: PlayerNightSummary["results"][] = [
      [1, 1, 0], [1, 1, 1], [0, 0.5, 1], [1, 0.5, 1], [1, 1, 1], [0, 0, 0.5], [1, 1, 1], [1, 0.5, 1],
    ];
    const total = weeks.reduce((sum, results) => sum + ladderSeasonScoring.pointsForNight(night(0, 0, results)), 0);
    expect(total).toBe(22 + 30 + 18 + 26 + 30 + 10 + 30 + 26);
  });

  it("does not care where you finished or which quad you were in", () => {
    expect(ladderSeasonScoring.pointsForNight(night(0, 0, [0.5, 0.5, 0.5]))).toBe(
      ladderSeasonScoring.pointsForNight(night(3, 3, [0.5, 0.5, 0.5])),
    );
  });

  it("has a stable id and a description", () => {
    expect(ladderSeasonScoring.id).toBe("per-game");
    expect(ladderSeasonScoring.description).toBe("10 for a win, 6 for a draw, 2 for a loss, every game.");
  });
});

describe("perGameScoring", () => {
  it("defaults to the Ladder's 10 for a win, 6 for a draw and 2 for a loss", () => {
    expect(DEFAULT_PER_GAME_POINTS).toEqual({ win: 10, draw: 6, loss: 2 });
    const rule = perGameScoring();
    expect(rule.id).toBe("per-game");
    expect(rule.pointsForNight(night(0, 0, [1, 1, 1]))).toBe(30);
    expect(rule.pointsForNight(night(3, 2, [0, 0.5, 1]))).toBe(18);
    expect(rule.pointsForNight(night(3, 2, []))).toBe(0);
  });

  it("ignores place and group entirely", () => {
    const rule = perGameScoring();
    expect(rule.pointsForNight(night(0, 0, [0, 0]))).toBe(rule.pointsForNight(night(3, 3, [0, 0])));
  });

  it("accepts partial overrides and whole schemes, such as 100 / 50 / 10", () => {
    const rule = perGameScoring({ loss: 0 });
    expect(rule.pointsForNight(night(0, 0, [1, 0.5, 0]))).toBe(16);
    expect(rule.description).toBe("10 for a win, 6 for a draw, 0 for a loss, every game.");
    expect(perGameScoring({ win: 100, draw: 50, loss: 10 }).pointsForNight(night(0, 0, [1, 1, 0.5]))).toBe(250);
  });
});

describe("seasonStandings", () => {
  it("lists players who have played, most points first, then most nights, then by name", () => {
    const records = {
      a: { ...emptyRecord(), pts: 5, nights: 2 },
      b: { ...emptyRecord(), pts: 5, nights: 3 },
      c: { ...emptyRecord(), pts: 7, nights: 2 },
      d: { ...emptyRecord(), pts: 5, nights: 2 },
      e: emptyRecord(),
    };
    const names: Record<string, string> = { a: "Zed", b: "Bo", c: "Cy", d: "Al", e: "Eve" };
    expect(seasonStandings(records, (id) => names[id]!).map((s) => s.id)).toEqual(["c", "b", "d", "a"]);
    expect(seasonStandings(records, (id) => names[id]!)[0]).toMatchObject({ id: "c", name: "Cy", pts: 7, nights: 2 });
  });

  it("is empty before anyone has played", () => {
    expect(seasonStandings({ a: emptyRecord() }, () => "A")).toEqual([]);
  });
});

describe("emptyRecord", () => {
  it("starts every counter at zero and returns a fresh object each time", () => {
    const r = emptyRecord();
    expect(r).toEqual({ pts: 0, nights: 0, w: 0, d: 0, l: 0, quadWins: 0, q1: 0, miss: 0 });
    expect(emptyRecord()).not.toBe(r);
  });
});

describe("perGamePointsFor", () => {
  it("knows per_game, and nothing else yet", () => {
    expect(perGamePointsFor("per_game")).toEqual({ win: 10, draw: 6, loss: 2 });
    expect(perGamePointsFor("ladder_v1")).toBeNull();
    expect(perGamePointsFor("")).toBeNull();
  });
});
