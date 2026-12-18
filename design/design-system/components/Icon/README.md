The app's icons: about two dozen line icons from Lucide, each named in `apps/web/src/lib/Icon.tsx` for what it stands for.

**Markup:** an inline `<svg class="icon" aria-hidden="true">`, drawn by `<Icon name="venue" />`.

**You provide:** the name of what it stands for: `date`, `time`, `venue`, `meetup`, `season`, `roster`, `history`, `organize`, `people`, `search`, `more`.

- 20px, in the colour of the words beside it, with a 1.75 stroke so it sits with Inter at 400.
- Hidden from a screen reader, and never alone: the words beside it say the same. In navigation it always has its label.
- A night's facts are an icon each: a calendar for the date, a clock for the time, a pin for the venue, a board for what is played. A screen reader still hears "Date:", "Time:", "Venue:" and "Format:".
- Add one by adding a line to `Icon.tsx`, not by importing Lucide in a screen. No emoji and no glyphs.

Static rendition of the markup in `apps/web/src/lib/Icon.tsx, apps/web/src/routes/NightFacts.tsx`.
