Every board of a round, from the top: the board number, White's name on the left, the result in the middle, Black's name on the right.

**Markup:** `<section class="boards"><ol>` of `<li class="board">` with `.board-number`, then `.board-side.board-white`, `.board-result` and `.board-side.board-black`; each side holds the name in `<bdi>` and the rating in `.board-rating`. Under the list, `.board-key` while a result is waiting.

**You provide:** the pairings, each player's rating, and which board is the viewer's (`class="board mine"`).

- The viewer's own board carries the red edge and "(you)".
- The rating sits under the name in mono, 13px, with tabular figures.
- A final result is plain (`.board-result.settled`). One reported and still inside its window is dimmed, with a dashed `.board-result-note` reading "waiting" under it; on the viewer's own board that tag is `red-text`, the only red word on the list. A screen reader hears "0-1, waiting".
- While a result is waiting, one line under the list: "1-0 final · ½-½ dimmed, still inside its window".
- The result column is a 13px label: "1-0", "½-½", "0-1", "Disputed", "Bye", "½ bye", "Playing". A bye is the last board and leaves Black's side empty. A bye the player asked for comes after it, with the result "½ bye" and "Asked to sit this round out", muted, on Black's side.
- While the player's own game is still to play or report, or their bye is on, their card leads the screen and this list is folded under it, in `<details class="earlier all-boards">` with the summary "All 5 boards". Once every board of the round has a result, and for someone with no board, it is open, under a `label` heading: "Round 2, all boards".
- A player whose own game has a result is waiting on the rest of the room. The list is then open and sits straight under their card, before anything else, under a line in `<p class="notice next-round" role="status">` that says which boards the round is waiting on: "Round 2 is waiting on 3 boards: 2, 5 and 9.", or "Round 2 is waiting on board 5." A board held by a no-show claim the viewer can see adds "Board 5 has a no-show claim for an organizer to settle." Nobody else sees the line: someone with no board in the round is not waiting on it.
- A name breaks between its words. A word too wide for its side is set smaller, down to 13px, and only then takes three fifths of the row (`board white-wide` or `black-wide`, added by the app as it measures).
- The dashed tag is the waiting mark, the same on every screen (see WaitingMark).
- **A past night's pairings.** On a phone each round's list is folded under "Pairings", in `<details class="earlier">` with the summary "Round 1". On a laptop (`@container shell (min-width: 900px)`, in a `.tonight.wide` screen) every round is open, three across: `.all-rounds > .rounds-across`, a grid of `.round-across`, each a `label` heading, "Round 1", over the list. Both are in the page and the one not shown is `display: none`, so a screen reader hears each board once. At three across a round is about as wide as a 320px phone's list, so a name keeps the room it has there.

Static rendition of the markup in `apps/web/src/routes/NightTables.tsx (Boards)`, and of a past night's rounds three across on a laptop (`ClosedNight`).
