// The clock a countdown line is drawn by: again as each whole minute passes, and no more.
import { Profiler } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { useEachMinuteUntil } from "./useEachMinuteUntil";

function Counter({ until }: { until: number | null }) {
  useEachMinuteUntil(until);
  return null;
}

/** Draws the component, and counts each time React draws it. */
function drawn(until: number | null) {
  const onRender = vi.fn();
  const view = render(
    <Profiler id="counter" onRender={onRender}>
      <Counter until={until} />
    </Profiler>,
  );
  return { draws: () => onRender.mock.calls.length, unmount: view.unmount };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-20T00:30:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOW = Date.parse("2026-11-20T00:30:00Z");
function pass(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("useEachMinuteUntil", () => {
  it("draws again as each whole minute passes, and once more as the moment does", () => {
    // Two and a half minutes to go.
    const { draws } = drawn(NOW + 150_000);
    expect(draws()).toBe(1);
    pass(29_000);
    expect(draws()).toBe(1);
    // Half a minute in, two whole minutes are left: the count has changed.
    pass(1_100);
    expect(draws()).toBe(2);
    pass(60_000);
    expect(draws()).toBe(3);
    pass(60_000);
    expect(draws()).toBe(4);
    // Past the moment there is nothing left to count.
    pass(10 * 60_000);
    expect(draws()).toBe(4);
  });

  it("sets nothing going with no moment, or one that has passed", () => {
    const none = drawn(null);
    const past = drawn(NOW - 1_000);
    pass(5 * 60_000);
    expect(none.draws()).toBe(1);
    expect(past.draws()).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops when the component goes", () => {
    const { unmount } = drawn(NOW + 150_000);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
