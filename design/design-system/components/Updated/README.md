How fresh a screen is that keeps itself up to date: one small line, "Updated just now", or a red dot and "Live", with "Look again" drawn as a refresh icon. The Tonight screen and the organizer's night page hear the night's channel and look again as soon as something on the night changes. They also look by themselves every twenty seconds while the channel isn't joined (every minute while it is), and when the phone comes back to them, because other people's phones change the night.

**Markup:** `<div class="updated">` holding `<p class="small muted updated-line">` with the age in a `span` (`span.updated-live` while it says "Live", which draws the dot) and a `button button-quiet updated-again` holding the icon and its words in a `span.visually-hidden`, with the same words as its `title`. In the app, `Updated` in `apps/web/src/lib/Updated.tsx` writes it.

**You provide:** when what is shown was read, whether the last look failed, whether the night's channel is joined (`live`), and what "Look again" does (the same as the timer).

- While the night's channel is joined and the last look worked, the line says "Live" in place of the age. When the channel drops, or a look fails, it says the age again.
- The age is in words: "Updated just now", "Updated 40 seconds ago", "Updated 2 minutes ago" (the last three lines in the preview). After a failed look it is given as it is, never rounded to "just now".
- While a look is in flight the button's words are "Looking", it takes no tap, and its icon is dimmed. The icon does not turn: the loading clock is the app's one animation. The line stays where it is.
- "Live" keeps its word after the dot: a dot does not say what it is. The age has no icon.
- When a look fails, what is on the screen stays as it was and nothing is cleared, and the screen says so where it is seen without scrolling, in paper: "We couldn't fetch the night again, so this may be out of date. Check your connection." (`p.small` with `role="status"`). The Tonight screen says it at the top, above the player's own card; the organizer's night page says it in the strip fixed to the bottom of the screen. Both pass `saysStale={false}`, so the line itself never repeats it. A screen with no such place lets the line say it, above the age.
- The line changes as the clock does, so it is not a live region: a screen reader is not told every twenty seconds that the screen is still up to date. The failure sentence is one, read once when it appears.
- It sits at the foot of the player's screen, under the night, and near the top of the organizer's night page, under the heading.
- The button is a 48px square reaching above and below the line and 14px past its end, so the line stays as low as its words and the icon sits on the column's edge.
- It is left off a printed page.

Static rendition of the markup in `apps/web/src/lib/Updated.tsx`.
