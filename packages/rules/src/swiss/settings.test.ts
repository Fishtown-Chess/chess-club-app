import { describe, expect, it } from "vitest";
import {
  DEFAULT_SWISS_ROUNDS,
  DEFAULT_TIME_CONTROL,
  isAccelerated,
  MAX_SWISS_ROUNDS,
  MAX_TIME_CONTROL_INCREMENT,
  MAX_TIME_CONTROL_MINUTES,
  RATED_MINUTES_MAX,
  RATED_MINUTES_MIN,
  timeControlFit,
  timeControlLength,
} from "./settings.ts";

describe("a standard Swiss night", () => {
  it("is five rounds at ten minutes each, with no increment", () => {
    expect(DEFAULT_SWISS_ROUNDS).toBe(5);
    expect(DEFAULT_TIME_CONTROL).toEqual({ minutes: 10, increment: 0 });
  });

  it("can have at most nine rounds, which is what the database allows", () => {
    expect(MAX_SWISS_ROUNDS).toBe(9);
  });

  it("can start with at most 240 minutes each and add at most 120 seconds a move, which is what the database allows", () => {
    expect(MAX_TIME_CONTROL_MINUTES).toBe(240);
    expect(MAX_TIME_CONTROL_INCREMENT).toBe(120);
  });

  it("is inside the range ratings are meant for", () => {
    expect(timeControlFit(DEFAULT_TIME_CONTROL)).toBe("recommended");
  });
});

describe("timeControlLength", () => {
  it("adds the increment in seconds to the minutes, as US Chess does", () => {
    expect(timeControlLength({ minutes: 10, increment: 0 })).toBe(10);
    expect(timeControlLength({ minutes: 5, increment: 5 })).toBe(10);
    expect(timeControlLength({ minutes: 25, increment: 10 })).toBe(35);
  });
});

describe("timeControlFit", () => {
  it("recommends 10 to 30 minutes, the organizer's range for ratings", () => {
    expect(RATED_MINUTES_MIN).toBe(10);
    expect(RATED_MINUTES_MAX).toBe(30);
    expect(timeControlFit({ minutes: 10, increment: 0 })).toBe("recommended");
    expect(timeControlFit({ minutes: 15, increment: 10 })).toBe("recommended");
    expect(timeControlFit({ minutes: 30, increment: 0 })).toBe("recommended");
  });

  it("calls anything under 10 faster: blitz and bullet", () => {
    expect(timeControlFit({ minutes: 5, increment: 0 })).toBe("faster");
    expect(timeControlFit({ minutes: 3, increment: 2 })).toBe("faster");
    expect(timeControlFit({ minutes: 9, increment: 0 })).toBe("faster");
    expect(timeControlFit({ minutes: 1, increment: 0 })).toBe("faster");
  });

  it("calls anything over 30 slower: classical", () => {
    expect(timeControlFit({ minutes: 31, increment: 0 })).toBe("slower");
    expect(timeControlFit({ minutes: 45, increment: 15 })).toBe("slower");
    expect(timeControlFit({ minutes: 30, increment: 1 })).toBe("slower");
  });

  it("counts the increment: 5+5 is as long as 10+0", () => {
    expect(timeControlFit({ minutes: 5, increment: 5 })).toBe("recommended");
    expect(timeControlFit({ minutes: 5, increment: 4 })).toBe("faster");
  });
});

describe("isAccelerated", () => {
  it("is on only when the settings say accelerated: true", () => {
    expect(isAccelerated({ rounds: 4, accelerated: true })).toBe(true);
  });

  it("is off by default, and for anything that is not exactly true", () => {
    expect(isAccelerated({ rounds: 5 })).toBe(false);
    expect(isAccelerated({ rounds: 5, accelerated: false })).toBe(false);
    for (const value of ["true", 1, null, {}]) expect(isAccelerated({ accelerated: value })).toBe(false);
  });

  it("is off for settings that are not an object", () => {
    for (const settings of [null, undefined, true, "accelerated", [true], 5]) expect(isAccelerated(settings)).toBe(false);
  });
});
