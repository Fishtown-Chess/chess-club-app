A short list or one small task that belongs to the screen under it, brought up from the bottom of the screen and put away again: who is coming, the ways to add a night to a calendar.

**Markup:** the Sheet's layer (see Sheet), with `<div class="sheet tray" role="dialog" aria-modal="true" aria-labelledby>` holding `<div class="tray-head">` (an `h2.tray-title`, an optional `p.small.muted`, and a `button button-small` that says "Close") and `<div class="tray-body">`.

**You provide:** the tray's name and what it holds.

- "Close" is at the top of the tray, not its foot: in a browser the bottom edge of a phone is the browser's, and a tap there can go to its toolbar.
- It closes with that button, a tap on the dimmed page, Escape, or the browser's Back. Never a swipe: the swipes are the browser's too.
- One tray at a time. Nothing in a tray opens another.
- A tray is for a look or one tap. Anything long, or with steps, is a page.
- On the third surface, `ground-overlay`, with 12px top corners. It rises in 200ms, and not at all under reduced motion.
- On a laptop it is a panel down the right of the window. Where a screen has room, what would be in the tray is open beside it instead, as Meetup's lists are.

Static rendition of the markup in `apps/web/src/lib/Tray.tsx`.
