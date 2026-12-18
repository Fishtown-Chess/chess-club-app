import { describe, expect, it } from "vitest";
import { TIME_ODDS_BELOW, TIME_ODDS_GAP, timeOddsFor, type TimeOddsPlayer } from "./time-odds.ts";

const settled = (rating: number | null): TimeOddsPlayer => ({ rating, provisional: false });
const TEN = { minutes: 10, increment: 0 };

describe("timeOddsFor", () => {
  it("suggests odds when the ratings are more than 400 apart and the lower is under 800", () => {
    expect(TIME_ODDS_GAP).toBe(400);
    expect(TIME_ODDS_BELOW).toBe(800);
    // Lower-rated White keeps the full time; Black has half.
    expect(timeOddsFor(settled(600), settled(1100), TEN)).toEqual({
      suggest: true,
      lower: "white",
      white: { minutes: 10, increment: 0 },
      black: { minutes: 5, increment: 0 },
    });
    // The same with the colours the other way round.
    expect(timeOddsFor(settled(1100), settled(600), TEN)).toEqual({
      suggest: true,
      lower: "black",
      white: { minutes: 5, increment: 0 },
      black: { minutes: 10, increment: 0 },
    });
  });

  it("starts one point past each threshold", () => {
    // A gap of 401, the lower at 799.
    expect(timeOddsFor(settled(799), settled(1200), TEN).suggest).toBe(true);
    expect(timeOddsFor(settled(399), settled(800), TEN).suggest).toBe(true);
  });

  it("suggests nothing for a gap of 400 or less", () => {
    expect(timeOddsFor(settled(400), settled(800), TEN)).toEqual({ suggest: false });
    expect(timeOddsFor(settled(500), settled(700), TEN)).toEqual({ suggest: false });
    expect(timeOddsFor(settled(600), settled(600), TEN)).toEqual({ suggest: false });
  });

  it("suggests nothing when the lower rating is 800 or more", () => {
    expect(timeOddsFor(settled(800), settled(1500), TEN)).toEqual({ suggest: false });
    expect(timeOddsFor(settled(2000), settled(900), TEN)).toEqual({ suggest: false });
  });

  it("suggests nothing while either rating is provisional", () => {
    expect(timeOddsFor({ rating: 500, provisional: true }, settled(1200), TEN)).toEqual({ suggest: false });
    expect(timeOddsFor(settled(500), { rating: 1200, provisional: true }, TEN)).toEqual({ suggest: false });
  });

  it("suggests nothing when either rating is hidden, or there is none to show", () => {
    expect(timeOddsFor(settled(null), settled(1200), TEN)).toEqual({ suggest: false });
    expect(timeOddsFor(settled(500), settled(null), TEN)).toEqual({ suggest: false });
  });

  it("halves the higher-rated player's minutes, rounded down, and keeps the increment", () => {
    const clocks = (minutes: number, increment: number) => {
      const odds = timeOddsFor(settled(500), settled(1200), { minutes, increment });
      return odds.suggest ? [odds.white, odds.black] : null;
    };
    expect(clocks(10, 0)).toEqual([
      { minutes: 10, increment: 0 },
      { minutes: 5, increment: 0 },
    ]);
    expect(clocks(15, 10)).toEqual([
      { minutes: 15, increment: 10 },
      { minutes: 7, increment: 10 },
    ]);
    expect(clocks(30, 0)).toEqual([
      { minutes: 30, increment: 0 },
      { minutes: 15, increment: 0 },
    ]);
    // Two minutes give one; one minute has no half to give.
    expect(clocks(2, 0)).toEqual([
      { minutes: 2, increment: 0 },
      { minutes: 1, increment: 0 },
    ]);
    expect(clocks(1, 2)).toBeNull();
  });
});
