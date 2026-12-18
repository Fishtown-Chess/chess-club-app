A person's two or three numbers, side by side: a small word over a figure in the serif, in place of a sentence that had to be read to find them.

**Markup:** `<dl class="tiles">` holding a `<div class="tile">` each, with a `<dt>` (the word) and a `<dd>`: `<span aria-hidden="true">` with `<span class="tile-figure">` and an optional `<span class="tile-of">`, then `<span class="visually-hidden">` with the whole of it in words.

**You provide:** the word, the figure, and what a screen reader says: "14th of 15 players", "4 won, 2 drawn, 4 lost".

- Two or three tiles in a row. Four are two by two on a phone.
- The figure is Instrument Serif at 32px with tabular figures: the numbers read at arm's length (rule 4).
- What follows the figure ("of 40", "15 games") sits under it in mono, so tiles side by side line up.
- A season's tiles lead with the player's own nights and games, then the place and the points. A night's lead with the place.

Static rendition of the markup in `apps/web/src/lib/Tiles.tsx`.
