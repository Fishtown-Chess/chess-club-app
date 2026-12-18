import { reloadOnStaleBuild } from "./stale-build";

function tab(storage: Storage | null = window.sessionStorage) {
  const target = new EventTarget();
  const reload = vi.fn();
  const win = {
    addEventListener: target.addEventListener.bind(target),
    get sessionStorage(): Storage {
      if (!storage) throw new Error("storage refused");
      return storage;
    },
    location: { reload },
  };
  const fail = () => {
    const event = new Event("vite:preloadError", { cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  return { win: win as unknown as Parameters<typeof reloadOnStaleBuild>[0], reload, fail };
}

beforeEach(() => window.sessionStorage.clear());

describe("a lazy screen whose code is gone after a deploy", () => {
  it("reloads the page once, and keeps Vite from throwing", () => {
    const { win, reload, fail } = tab();
    reloadOnStaleBuild(win, () => 1_000_000);
    expect(fail().defaultPrevented).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("doesn't reload again straight after, so a missing file can't loop", () => {
    const { win, reload, fail } = tab();
    let now = 1_000_000;
    reloadOnStaleBuild(win, () => now);
    fail();
    now += 5_000;
    expect(fail().defaultPrevented).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    // A later deploy, in the same tab, reloads again.
    now += 60_000;
    fail();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("leaves the error alone where the tab has no storage to remember the reload", () => {
    const { win, reload, fail } = tab(null);
    reloadOnStaleBuild(win);
    expect(fail().defaultPrevented).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
