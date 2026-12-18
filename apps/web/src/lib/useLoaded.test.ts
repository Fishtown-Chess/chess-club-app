import { act, renderHook } from "@testing-library/react";
import type { NightWatch, NightWatcher } from "./useNightChannel";
import { SETTLE_MS, SPREAD_MS } from "./useNightChannel";
import { useLoaded } from "./useLoaded";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useLoaded", () => {
  it("says loading, then what came back", async () => {
    const first = deferred<string>();
    const load = () => first.promise;
    const { result } = renderHook(() => useLoaded(load, "a thing"));
    expect(result.current).toEqual({ name: "loading" });
    await act(() => Promise.resolve().then(() => first.resolve("meetup one")));
    expect(result.current).toEqual({ name: "ready", value: "meetup one" });
  });

  it("goes back to loading when what it loads changes, never showing the last answer", async () => {
    const one = deferred<string>();
    const two = deferred<string>();
    const loadOne = () => one.promise;
    const loadTwo = () => two.promise;
    const { result, rerender } = renderHook(({ load }) => useLoaded(load, "a meetup"), { initialProps: { load: loadOne } });
    await act(() => Promise.resolve().then(() => one.resolve("meetup one")));
    expect(result.current).toEqual({ name: "ready", value: "meetup one" });

    rerender({ load: loadTwo });
    expect(result.current).toEqual({ name: "loading" });
    await act(() => Promise.resolve().then(() => two.resolve("meetup two")));
    expect(result.current).toEqual({ name: "ready", value: "meetup two" });
  });

  it("drops the answer to a load it has moved on from", async () => {
    const one = deferred<string>();
    const two = deferred<string>();
    const loadOne = () => one.promise;
    const loadTwo = () => two.promise;
    const { result, rerender } = renderHook(({ load }) => useLoaded(load, "a meetup"), { initialProps: { load: loadOne } });
    rerender({ load: loadTwo });
    await act(() => Promise.resolve().then(() => one.resolve("meetup one")));
    expect(result.current).toEqual({ name: "loading" });
    await act(() => Promise.resolve().then(() => two.resolve("meetup two")));
    expect(result.current).toEqual({ name: "ready", value: "meetup two" });
  });

  it("says when it failed", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const load = () => Promise.reject(new Error("offline"));
    const { result } = renderHook(() => useLoaded(load, "a thing"));
    await act(() => Promise.resolve());
    expect(result.current).toEqual({ name: "failed" });
    error.mockRestore();
  });

  // The night's channel: a nudge reads again without going back to loading.
  describe("with the night's channel", () => {
    function channel() {
      const seen: { watch: NightWatch | null; night: string | null } = { watch: null, night: null };
      const watcher: NightWatcher = {
        watchNight(eventId, watch) {
          seen.night = eventId;
          seen.watch = watch;
          return () => {
            seen.watch = null;
          };
        },
      };
      return { watcher, seen };
    }
    afterEach(() => {
      vi.useRealTimers();
    });

    it("watches the night what came back is about, and reads again quietly after a nudge", async () => {
      vi.useFakeTimers();
      const answers = [deferred<string>(), deferred<string>()];
      let n = 0;
      const load = vi.fn(() => answers[n++]!.promise);
      const { watcher, seen } = channel();
      const { result } = renderHook(() => useLoaded(load, "a meetup", { watcher, eventOf: (value) => `night-of-${value}` }));
      expect(seen.watch).toBeNull();
      await act(() => Promise.resolve().then(() => answers[0]!.resolve("first")));
      expect(seen.night).toBe("night-of-first");

      act(() => {
        seen.watch!.changed();
      });
      await act(() => vi.advanceTimersByTimeAsync(SETTLE_MS + SPREAD_MS));
      expect(load).toHaveBeenCalledTimes(2);
      // While it reads, what was shown stays.
      expect(result.current).toEqual({ name: "ready", value: "first" });
      await act(() => Promise.resolve().then(() => answers[1]!.resolve("first, closed")));
      expect(result.current).toEqual({ name: "ready", value: "first, closed" });
    });

    it("keeps what it had when a quiet read fails", async () => {
      vi.useFakeTimers();
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const answers = [deferred<string>(), deferred<string>()];
      let n = 0;
      const load = () => answers[n++]!.promise;
      const { watcher, seen } = channel();
      const { result } = renderHook(() => useLoaded(load, "a meetup", { watcher, eventOf: () => "night-1" }));
      await act(() => Promise.resolve().then(() => answers[0]!.resolve("first")));
      act(() => {
        seen.watch!.changed();
      });
      await act(() => vi.advanceTimersByTimeAsync(SETTLE_MS + SPREAD_MS));
      await act(() => Promise.resolve().then(() => answers[1]!.reject(new Error("offline"))));
      expect(result.current).toEqual({ name: "ready", value: "first" });
      error.mockRestore();
    });
  });
});
