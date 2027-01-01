A season's trophies: a gold, a silver and a bronze for its top three, standing together on the season's page, and each one on its player's card for good. The one place the app shows a colour beyond the ground, the text and the accent, and one of the two places it animates.

**Markup:** `ol.podium` on a raised card, one `li.podium-place` a trophy, in the order silver, gold, bronze, each with `podium-gold`, `podium-silver` or `podium-bronze`, holding the drawing (`svg.trophy.trophy-gold`), `span.podium-name` and `span.podium-points`. Under it one `p.visually-hidden` with the result in words, and `p.reveal-actions` with the one quiet button. On a player's card, `a.season-row.trophy-row` in a `section.card-seasons.card-trophies`: the drawing, then `span.trophy-row-words` with the metal and season over the season's dates.

**You provide:** who holds which place, with the points it was won with. The database decides that, once, when an organizer awards the season.

- One drawing, in the app's line style: a 2.5px stroke in `currentColor`, no fill, as the icons are drawn. Its colour is its metal's token, `gold`, `silver` or `bronze`, and those three are used on a trophy and nowhere else. Each is at least 3:1 against `ground` and `ground-raised` in both themes; a club's theme may give its own.
- Gold stands in the middle and a step higher (`space-4` under it) and is drawn larger, 72px to the others' 56px. A place two players share stands side by side; the place after it is left empty.
- Names in `body` at weight 600; points in mono with tabular figures, 13px, `text-muted` (rule 4).
- The reveal: bronze, then silver, then gold, each rising 24px into place over 700ms as its turn comes, then the three stand. About six seconds, once. `li.waiting` holds a trophy's room before its turn, so nothing moves sideways; `li.rising` is the one coming in. Nothing loops and nothing flashes.
- It plays the first time a member opens the season's page after the award. A tap on the card, or "Skip", goes to the end; "Watch again" plays it any time after. The two are one button whose words change, so the keyboard stays on it.
- Under reduced motion nothing moves and there is no button: the three are shown standing, with the same words.
- The drawing is hidden from a screen reader on the podium, which reads one sentence instead, once: "First: Mei Tanaka, 336 points. Second: Owen Fitzgerald, 328 points. Third: Sofia Marchetti, 296 points." On a card, the words beside the drawing say "Gold trophy".
- The organizer's "Award the trophies" is a notice with a default button, and asks in the sheet (rule 5, see Sheet), listing who gets which with a 28px trophy beside each line, then the four awards in the words the season's page uses, as `dl.award-list`. An award nobody qualifies for keeps its name over "Nobody qualifies this season."

Static rendition of the markup in `apps/web/src/routes/TrophyReveal.tsx`, `apps/web/src/routes/SeasonHonours.tsx` and `apps/web/src/routes/TrophiesRow.tsx`.
