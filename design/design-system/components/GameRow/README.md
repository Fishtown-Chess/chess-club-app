One game on the organizer's results board: where it stands, what each player said, and the organizer's hand on it.

**Markup:** `<li class="game-row game-STATUS">` inside `<section class="results-board"><ol>`, holding the board line, the waiting mark while the result can still change, the status line, and the actions. STATUS is `pending`, `submitted`, `flagged`, `claimed` or `final`.

**You provide:** the board, both names, the status line and the actions for that status.

- The board line names the colours as the boards list does: "Board 2 W Tobias Reyes v B Malik Osgood", its labels 13px (rule 6).
- Rows stay in board order. They never change places as results come in: a row that slid away under a tap had the next tap land on the wrong board. What needs the organizer is said once at the top, by board: "Needs you: 1 disputed (board 2), 1 with no result yet (board 4)." or "Every game has a result."
- Rows that need the organizer carry a `red` left edge: 4px on a dispute or a no-show claim, which also say "· Needs you" in `red-text` on the board line; 2px on a game with no result yet.
- A result that can still change is dimmed, in mono, with a dashed tag that says why, "waiting" or "disputed" (`.game-mark`, see WaitingMark). The line under it says the same in words, with the countdown: "Reported ½-½ by June Achterberg. It stands in 2 minutes unless Ellie Park says it's wrong."
- Setting a result is three buttons in board order, each naming who won by first name with the score under it: "Tobias won 1-0", "Draw ½-½", "Malik won 0-1" (`.choices-results`). Nobody has to remember which name is White. A forfeit is apart, behind the quiet "Someone didn't play", and written as a whole sentence.
- Setting a result asks nothing first: with fifteen boards a question on every tap is slow. Instead, for about ten seconds, the row says what was set with "Undo" (`.just-done`) where "Correct it" will be, at that button's height, so nothing on the page moves.
- A final game's line is `muted` and names who won, "Final: Iris Bellamy won (1-0).", with who set it and when in `small muted`. Its only action is the quiet "Correct it".
- A no-show claim says who claimed what, "Hugo Lindahl says Lena Hoffmann isn't here.", and its two buttons are "Uphold: Hugo Lindahl wins by forfeit" and "Reject the claim".
- Say who said what, by name: "Malik Osgood reported 0-1. Tobias Reyes says: that's wrong."

Static rendition of the markup in `apps/web/src/routes/organize/GameRow.tsx` and `apps/web/src/routes/organize/UndoLine.tsx`.
