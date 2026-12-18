The line a screen shows while it loads, or when it could not.

**Markup:** loading is `<div class="setting-up muted" role="status">`, empty for the first 300ms, then `<p class="setting-up-line">` with the clock (`<svg class="loading-clock" aria-hidden="true">`) and the words, "Loading tonight…". After 8 seconds a second `<p>` follows: "This is taking a while. Check your connection." Failure is `<p class="problem" role="alert">`.

**You provide:** what is loading, in a few plain words, as `what`: "tonight", "the season", "your games", "people". Without it the line is "Loading…". On failure, the default line or one specific to what could not be fetched.

- One line, under the screen's `h1`. No spinner and no skeleton: the clock is the one moving thing.
- The clock is the club's red chess clock at 24px tall, running as a real one does: one side's hand ticks 6° a second, and every 3.5 seconds the buttons swap and the other side runs. CSS only. Under reduced motion it is shown still, with the left side running.
- Nothing shows for 300ms, so a quick screen goes straight to its content. The status region is in the page from the start, so a screen reader hears the words once, when they arrive, and never the ticks.
- The slow line is not the error. `LOAD_FAILED` ("We couldn't fetch that. Check your connection and reload.") still shows when the load fails.
- The loading clock means "loading", nothing else. It is not a decoration.
- `.problem` is the only error treatment in the app: `red-text` words, in place, saying what to do next.

Static rendition of the markup in `apps/web/src/lib/Waiting.tsx`.
