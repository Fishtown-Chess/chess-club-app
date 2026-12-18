// A tab left open across a deploy still runs the old build, and the old build's lazy screens
// (App.tsx) are files the site no longer serves. Opening one then fails, and with
// nothing to catch it the page would go blank. Vite says so with `vite:preloadError`; the page
// reloads into the new build, on the address it was going to.

/** Where the one reload is remembered, so a file that is really missing doesn't reload forever. */
const RELOADED_KEY = "fscc:reloaded-for-new-build";
/** A second failure this soon after a reload is not a new build: leave it alone. */
const RELOAD_AGAIN_AFTER_MS = 60_000;

type Target = Pick<Window, "addEventListener" | "sessionStorage"> & { location: Pick<Location, "reload"> };

/** Reload once when a lazy screen's code can't be fetched. */
export function reloadOnStaleBuild(target: Target, now: () => number = Date.now): void {
  target.addEventListener("vite:preloadError", (event) => {
    try {
      const last = Number(target.sessionStorage.getItem(RELOADED_KEY)) || 0;
      if (now() - last < RELOAD_AGAIN_AFTER_MS) return;
      target.sessionStorage.setItem(RELOADED_KEY, String(now()));
    } catch {
      // A browser that refuses the tab its storage can't remember the reload: let the error through.
      return;
    }
    // Vite would otherwise throw the import's error.
    event.preventDefault();
    target.location.reload();
  });
}
