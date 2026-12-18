The player's club rating, first on their profile, under their name.

**Markup:** `<section class="your-rating">` with a `label` heading, "Club rating", then `<p class="rating-line">` holding `<span class="rating-number">` and, when tonight moved it, `<span class="rating-tonight">`; a note in `muted` and a link down to the player's games (the GameHistory card).

**You provide:** the rating (or "None yet"), what tonight did to it ("+38 tonight") if anything, and a one-line note on how settled it is.

- A raised card, as the club's cards on the home screen are: `ground-raised`, a `hairline` border, `radius-sm`, no red edge (nothing on it waits on the player).
- The rating is in `display-l`. It is the only big number on the profile, and it sits directly under the page's heading.
- "+38 tonight" is mono with tabular figures, at the right of the number (rule 4).
- Under the number, from three rated games, `<svg class="rating-trend" role="img" aria-label="Rating over your last 16 games, from 540 to 612.">`: the move line, 2px dashed `red` with a 12px `red` dot at each end, oldest to newest, no axes or labels. It is the only dashed red line on the screen.
- The note says how many rated games the number rests on, or "Still settling after 5 rated games, so each game moves it further for now." while it is still finding the player's level. It promises no count of games: Glicko-2 settles a rating by how sure it is.

On a laptop the card stays in the profile's 400px column, at the top of the left pane, with the games beside it (the GameHistory card).

Under the card, a season row: `<a class="season-row">` with the season's name, its `.season-line` ("3 nights · 8W 5D 2L", or "No nights yet") and a chevron, the whole row a link to the season's table.

Static rendition of the markup in `apps/web/src/routes/Me.tsx (YourRating, YourSeason)`.
