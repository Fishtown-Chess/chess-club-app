import { REFRESH_MS } from "./usePolledLoad";
import { ago, JUST_NOW_MS } from "./ago";

const S = 1000;
const MIN = 60 * S;
const HOUR = 60 * MIN;

describe("how long ago, in words", () => {
  it.each([
    [0, "just now"],
    [900, "just now"],
    // One look of twenty seconds, and the time it takes to answer: still keeping up.
    [20 * S, "just now"],
    [29_999, "just now"],
    // A look has been missed.
    [30 * S, "30 seconds ago"],
    [40 * S, "40 seconds ago"],
    [47 * S, "40 seconds ago"],
    [59_999, "50 seconds ago"],
    [MIN, "1 minute ago"],
    [MIN + 59 * S, "1 minute ago"],
    [2 * MIN, "2 minutes ago"],
    [59 * MIN + 59 * S, "59 minutes ago"],
    [HOUR, "1 hour ago"],
    [HOUR + 59 * MIN, "1 hour ago"],
    [3 * HOUR, "3 hours ago"],
    [30 * HOUR, "30 hours ago"],
  ])("%d ms is %s", (ms, words) => {
    expect(ago(ms)).toBe(words);
  });

  it("keeps just now for longer than one look takes, so a screen that is keeping up never counts", () => {
    expect(JUST_NOW_MS).toBeGreaterThan(REFRESH_MS);
    expect(ago(REFRESH_MS + 2 * S)).toBe("just now");
  });

  it.each([
    [5 * S, "just now"],
    [9_999, "just now"],
    [12 * S, "10 seconds ago"],
    [20 * S, "20 seconds ago"],
    [40 * S, "40 seconds ago"],
    [2 * MIN, "2 minutes ago"],
  ])("gives the age as it is when asked to: %d ms is %s", (ms, words) => {
    expect(ago(ms, 0)).toBe(words);
  });

  it("calls a moment that looks like the future, after the clock was put back, just now", () => {
    expect(ago(-5 * S)).toBe("just now");
    expect(ago(-5 * S, 0)).toBe("just now");
  });
});
