How a result that can still change looks, wherever it is shown (rule 3, "Unsettled looks unsettled"): dimmed, in a dashed box, with a word that says why. A result reported by one player stands after the night's window unless the other says it's wrong, so for a few minutes every screen shows it as not yet final.

**Markup:** the mark lives in three places, each in its own list:

- The boards list (see Boards): `<span class="board-result">` with the score, then `<span class="board-result-note"><span class="visually-hidden">, </span>waiting</span>`, a dashed tag under the score. Under the list, one `p.board-key` line: "1-0 final · ½-½ dimmed, still inside its window".
- The night's table (see StandingsTable): the round's letter as `<span class="waiting">` inside `.marks`, which draws the same dashed box round it, and the points that count it as `<td class="number waiting">`, dimmed. Above the table, one `small muted` line: "Results waiting: a dashed mark and dimmed points can still change."
- The organizer's results board (see GameRow): `<p class="game-mark" aria-hidden="true">` with `.game-mark-score` and `.game-mark-tag`, "waiting" or "disputed".

**You provide:** the score and the word. "waiting" while the result is inside its window, "disputed" once the other player says it's wrong. A game with no result yet, a final one and a no-show claim have no mark: they say where they stand in their own words.

- The box is 1px dashed `text-muted`, the score and the word `text-muted`. A final result is plain `text`.
- On the player's own board the tag is `red-text`, the one red word on the list: it is about them, and they can still say it's wrong (rule 2). Everywhere else it stays paper on black.
- Never by look alone: a screen reader hears "0-1, waiting" on the boards and "Round 2: drew, still waiting." in the table, and the organizer's row says it in a sentence ("It stands in 3 minutes unless Tobias Reyes says it's wrong."), so its mark is `aria-hidden`.
- The words under the boards and above the table say what the mark means once, wherever it is on the screen.
- The dashed `text-muted` box is this mark's alone: do not use it for anything else. The app's other dashed lines are red and mean something else: the rating's trend line (see YourRating), and the demo strip's top edge, which marks tooling.

Static rendition of the markup in `apps/web/src/routes/NightTables.tsx (Boards, StandingsTable)` and `apps/web/src/routes/organize/GameRow.tsx`.
