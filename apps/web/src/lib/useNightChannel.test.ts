import { act, renderHook } from "@testing-library/react";
import { SETTLE_MS, SPREAD_MS, useNightChannel, type NightWatch, type NightWatcher } from "./useNightChannel";

/** A night's channel the test drives: it nudges, joins and drops when told. */
function channel() {
  const watching = new Map<string, NightWatch>();
  const stopped: string[] = [];
  const watcher: NightWatcher = {
    watchNight(eventId, watch) {
      watching.set(eventId, watch);
      return () => {
        watching.delete(eventId);
        stopped.push(eventId);
      };
    },
  };
  return { watcher, watching, stopped };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("useNightChannel", () => {
  it("looks again shortly after a nudge, not at once", () => {
    vi.useFakeTimers();
    const { watcher, watching } = channel();
    const reload = vi.fn();
    renderHook(() => useNightChannel(watcher, "night-1", reload, () => 0));
    act(() => {
      watching.get("night-1")!.changed();
    });
    expect(reload).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS);
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("looks once for a burst of nudges", () => {
    vi.useFakeTimers();
    const { watcher, watching } = channel();
    const reload = vi.fn();
    renderHook(() => useNightChannel(watcher, "night-1", reload, () => 0.5));
    act(() => {
      for (let i = 0; i < 5; i++) {
        watching.get("night-1")!.changed();
        vi.advanceTimersByTime(20);
      }
    });
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS + SPREAD_MS);
    });
    expect(reload).toHaveBeenCalledTimes(1);
    // A nudge after the look is a new change, and gets its own look.
    act(() => {
      watching.get("night-1")!.changed();
    });
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS + SPREAD_MS);
    });
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("spreads the looks out, up to SPREAD_MS more", () => {
    vi.useFakeTimers();
    const { watcher, watching } = channel();
    const reload = vi.fn();
    renderHook(() => useNightChannel(watcher, "night-1", reload, () => 0.99));
    act(() => {
      watching.get("night-1")!.changed();
    });
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS + 150);
    });
    expect(reload).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(SPREAD_MS);
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("says whether the channel is joined, and drops back when it isn't", () => {
    const { watcher, watching } = channel();
    const { result } = renderHook(() => useNightChannel(watcher, "night-1", vi.fn()));
    expect(result.current).toBe(false);
    act(() => {
      watching.get("night-1")!.joined(true);
    });
    expect(result.current).toBe(true);
    act(() => {
      watching.get("night-1")!.joined(false);
    });
    expect(result.current).toBe(false);
  });

  it("leaves the channel when the screen goes, or moves to another night, and doesn't look after", () => {
    vi.useFakeTimers();
    const { watcher, watching, stopped } = channel();
    const reload = vi.fn();
    const { rerender, unmount } = renderHook(({ id }) => useNightChannel(watcher, id, reload), { initialProps: { id: "night-1" } });
    rerender({ id: "night-2" });
    expect(stopped).toEqual(["night-1"]);
    expect([...watching.keys()]).toEqual(["night-2"]);
    act(() => {
      watching.get("night-2")!.changed();
    });
    unmount();
    act(() => {
      vi.advanceTimersByTime(SETTLE_MS + SPREAD_MS);
    });
    expect(stopped).toEqual(["night-1", "night-2"]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("doesn't rejoin when the screen draws again with a new reload", () => {
    const { watcher, stopped } = channel();
    const { rerender } = renderHook(() => useNightChannel(watcher, "night-1", () => undefined));
    rerender();
    rerender();
    expect(stopped).toEqual([]);
  });

  it("does nothing with no channel or no night", () => {
    const { result } = renderHook(() => useNightChannel({}, "night-1", vi.fn()));
    expect(result.current).toBe(false);
    const { watcher, watching } = channel();
    renderHook(() => useNightChannel(watcher, null, vi.fn()));
    expect(watching.size).toBe(0);
  });
});
