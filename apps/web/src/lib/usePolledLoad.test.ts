import { act, renderHook } from "@testing-library/react";
import { SETTLE_MS, SPREAD_MS, type NightWatch, type NightWatcher } from "./useNightChannel";
import { LIVE_REFRESH_MS, REFRESH_MS, usePolledLoad } from "./usePolledLoad";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A read whose answers the test hands out one by one, in whatever order it likes. */
function reads() {
  const waiting: ReturnType<typeof deferred<string>>[] = [];
  const read = vi.fn(() => {
    const next = deferred<string>();
    waiting.push(next);
    return next.promise;
  });
  return { read, waiting };
}

const flush = () => act(() => Promise.resolve());

afterEach(() => {
  vi.useRealTimers();
});

describe("usePolledLoad", () => {
  it("looks again on the timer while the page is visible", async () => {
    vi.useFakeTimers();
    const { read, waiting } = reads();
    const { result } = renderHook(() => usePolledLoad(read, "the meetup"));
    expect(result.current.loaded).toEqual({ name: "loading" });
    await act(() => Promise.resolve().then(() => waiting[0]!.resolve("first")));
    expect(result.current.loaded).toEqual({ name: "ready", value: "first", stale: false });
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    expect(read).toHaveBeenCalledTimes(2);
    await act(() => Promise.resolve().then(() => waiting[1]!.resolve("second")));
    expect(result.current.loaded).toEqual({ name: "ready", value: "second", stale: false });
  });

  it("never lets a slow look from before a write put back what the write changed", async () => {
    vi.useFakeTimers();
    const { read, waiting } = reads();
    const { result } = renderHook(() => usePolledLoad(read, "the meetup"));
    await act(() => Promise.resolve().then(() => waiting[0]!.resolve("before")));

    // The timer looks again, and its answer is slow to come back.
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    expect(read).toHaveBeenCalledTimes(2);
    // Meanwhile a write lands and the screen looks again straight after it.
    let afterWrite: Promise<string | undefined> | undefined;
    act(() => {
      afterWrite = result.current.reload();
    });
    waiting[2]!.resolve("after the write");
    await act(async () => {
      await afterWrite;
    });
    expect(result.current.loaded).toEqual({ name: "ready", value: "after the write", stale: false });

    // The slow look answers last, with the night as it was before the write: it is dropped.
    await act(() => Promise.resolve().then(() => waiting[1]!.resolve("before the write")));
    await flush();
    expect(result.current.loaded).toEqual({ name: "ready", value: "after the write", stale: false });
  });

  it("gives back what the look read, and keeps what it had, marked stale, when a look fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { read, waiting } = reads();
    const { result } = renderHook(() => usePolledLoad(read, "the meetup"));
    await act(() => Promise.resolve().then(() => waiting[0]!.resolve("first")));

    let again: Promise<string | undefined> | undefined;
    act(() => {
      again = result.current.reload();
    });
    waiting[1]!.reject(new Error("offline"));
    let gave: string | undefined = "unset";
    await act(async () => {
      gave = await again;
    });
    expect(gave).toBeUndefined();
    expect(result.current.loaded).toEqual({ name: "ready", value: "first", stale: true });
    error.mockRestore();
  });

  it("says it failed when the first look fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { read, waiting } = reads();
    const { result } = renderHook(() => usePolledLoad(read, "the meetup"));
    await act(() => Promise.resolve().then(() => waiting[0]!.reject(new Error("offline"))));
    await flush();
    expect(result.current.loaded).toEqual({ name: "failed" });
    error.mockRestore();
  });

  it("stops looking once the screen is gone", async () => {
    vi.useFakeTimers();
    const { read } = reads();
    const { unmount } = renderHook(() => usePolledLoad(read, "the meetup"));
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS * 3));
    expect(read).toHaveBeenCalledOnce();
  });

  describe("when it last succeeded", () => {
    it("is nothing until a look has worked, then the moment that look came back, by the caller's clock", async () => {
      const { read, waiting } = reads();
      let clock = 1_000;
      // A new function on every draw, as a careless caller would pass: it must not start the looking over.
      const { result } = renderHook(() => usePolledLoad(read, "the meetup", () => clock));
      expect(result.current.updatedAt).toBeNull();
      clock = 1_250;
      await act(() => Promise.resolve().then(() => waiting[0]!.resolve("first")));
      expect(result.current.updatedAt).toBe(1_250);
      expect(read).toHaveBeenCalledOnce();
    });

    it("moves on with each look that works, the timer's and one asked for", async () => {
      vi.useFakeTimers();
      const { read, waiting } = reads();
      let clock = 0;
      const { result } = renderHook(() => usePolledLoad(read, "the meetup", () => clock));
      await act(() => Promise.resolve().then(() => waiting[0]!.resolve("first")));
      expect(result.current.updatedAt).toBe(0);

      clock = REFRESH_MS;
      await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
      await act(() => Promise.resolve().then(() => waiting[1]!.resolve("second")));
      expect(result.current.updatedAt).toBe(REFRESH_MS);

      clock = REFRESH_MS + 7_000;
      let asked: Promise<string | undefined> | undefined;
      act(() => {
        asked = result.current.reload();
      });
      waiting[2]!.resolve("third");
      await act(async () => {
        await asked;
      });
      expect(result.current.updatedAt).toBe(REFRESH_MS + 7_000);
    });

    it("stays where it was when a look fails, so the screen can say how old what it shows is", async () => {
      vi.useFakeTimers();
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const { read, waiting } = reads();
      let clock = 5_000;
      const { result } = renderHook(() => usePolledLoad(read, "the meetup", () => clock));
      await act(() => Promise.resolve().then(() => waiting[0]!.resolve("first")));

      clock = 5_000 + REFRESH_MS;
      await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
      await act(() => Promise.resolve().then(() => waiting[1]!.reject(new Error("offline"))));
      await flush();
      expect(result.current.loaded).toEqual({ name: "ready", value: "first", stale: true });
      expect(result.current.updatedAt).toBe(5_000);
      error.mockRestore();
    });

    it("is not moved by a slow look whose answer is dropped", async () => {
      const { read, waiting } = reads();
      let clock = 0;
      const { result } = renderHook(() => usePolledLoad(read, "the meetup", () => clock));
      await act(() => Promise.resolve().then(() => waiting[0]!.resolve("first")));
      let slow: Promise<string | undefined> | undefined;
      let quick: Promise<string | undefined> | undefined;
      act(() => {
        slow = result.current.reload();
        quick = result.current.reload();
      });
      clock = 100;
      waiting[2]!.resolve("the newer look");
      await act(async () => {
        await quick;
      });
      clock = 900;
      waiting[1]!.resolve("the older look");
      await act(async () => {
        await slow;
      });
      expect(result.current.loaded).toEqual({ name: "ready", value: "the newer look", stale: false });
      expect(result.current.updatedAt).toBe(100);
    });

    it("uses the real clock when given none", async () => {
      const { read, waiting } = reads();
      const before = Date.now();
      const { result } = renderHook(() => usePolledLoad(read, "the meetup"));
      await act(() => Promise.resolve().then(() => waiting[0]!.resolve("first")));
      expect(result.current.updatedAt).toBeGreaterThanOrEqual(before);
      expect(result.current.updatedAt).toBeLessThanOrEqual(Date.now());
    });
  });

  it("looks again soon after a nudge, and less often on the timer while the night's channel is joined", async () => {
    vi.useFakeTimers();
    const { read, waiting } = reads();
    let watch: NightWatch | null = null;
    const watcher: NightWatcher = {
      watchNight(eventId, w) {
        expect(eventId).toBe("night-first");
        watch = w;
        return () => {
          watch = null;
        };
      },
    };
    const { result } = renderHook(() => usePolledLoad(read, "the meetup", Date.now, { watcher, eventOf: (value: string) => `night-${value}` }));
    // No night to watch until the first look says which.
    expect(watch).toBeNull();
    await act(() => Promise.resolve().then(() => waiting[0]!.resolve("first")));
    expect(watch).not.toBeNull();
    expect(result.current.live).toBe(false);

    act(() => {
      watch!.joined(true);
    });
    expect(result.current.live).toBe(true);
    // Joining is no reason to look, and the timer now waits a minute.
    await act(() => vi.advanceTimersByTimeAsync(LIVE_REFRESH_MS - REFRESH_MS));
    expect(read).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    expect(read).toHaveBeenCalledTimes(2);
    await act(() => Promise.resolve().then(() => waiting[1]!.resolve("first")));

    // A nudge: a look, soon.
    act(() => {
      watch!.changed();
    });
    await act(() => vi.advanceTimersByTimeAsync(SETTLE_MS + SPREAD_MS));
    expect(read).toHaveBeenCalledTimes(3);
    await act(() => Promise.resolve().then(() => waiting[2]!.resolve("first")));

    // The channel drops: back to every twenty seconds.
    act(() => {
      watch!.joined(false);
    });
    expect(result.current.live).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS));
    expect(read).toHaveBeenCalledTimes(4);
  });

  it("gives back a look a newer one overtook only once the newest is on the screen", async () => {
    const { read, waiting } = reads();
    const { result } = renderHook(() => usePolledLoad(read, "the meetup"));
    await act(() => Promise.resolve().then(() => waiting[0]!.resolve("open")));

    // After a write the screen looks again, and the night's nudge starts a newer look meanwhile.
    let afterWrite: Promise<string | undefined> | undefined;
    act(() => {
      afterWrite = result.current.reload();
    });
    act(() => {
      void result.current.reload();
    });
    let done = false;
    void afterWrite!.then(() => {
      done = true;
    });
    // The write's look comes back first: its answer is not shown, so the screen must not go on yet.
    await act(() => Promise.resolve().then(() => waiting[1]!.resolve("closed, from the write")));
    expect(done).toBe(false);
    expect(result.current.loaded).toEqual({ name: "ready", value: "open", stale: false });
    // The nudge's look comes back: now the screen shows the night as it is, and the write's look is done.
    await act(() => Promise.resolve().then(() => waiting[2]!.resolve("closed")));
    expect(result.current.loaded).toEqual({ name: "ready", value: "closed", stale: false });
    await act(() => afterWrite!);
    expect(done).toBe(true);
    expect(await afterWrite).toBe("closed, from the write");
  });
});
