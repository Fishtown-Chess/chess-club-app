The player's own game this round, big enough to read from across the table: the board, the colour, the opponent, where the result stands and what to do about it.

**Markup:** `<div class="your-game">` holding `.your-board-line` (a `label`, "Your board", and `.your-board`, the number, large at the right), `<ul class="your-players">` (one row per player, White first: `.colour-mark`, the name, `.your-player-rating`), sentences, then `.game-actions` with the buttons.

**You provide:** the board, both players with their ratings, the colour, the night's time control, and the step the result is at.

- It is the only card with a 4px `red` edge. The club's cards (see ClubCard) share its radius, have no edge, and come after it on the home screen.
- Each player's colour is a square, filled for White and outlined for Black, and said in words to a screen reader. Ratings are mono with tabular figures, at the right.
- One plain sentence under the players: "You have White. Ten minutes each."
- From the moment a round is paired until a no-show can be claimed, five minutes, a line under that sentence says how long the player has to get to their board: `<p class="time-to-board">4 minutes to get to your board.</p>`, in whole minutes, the same for both players. It is outside the card's `role="status"`, so a screen reader is not read a clock every minute, and it is plain text, not `red`: nothing is late. It goes when the minutes are over, and once the game has a result.
- "When it ends" names the three results, side by side in `.choices`, all the same weight, in the player's words: "I won", "Draw", "I lost". Reporting asks again first (see Confirm).
- When the opponent has reported, the card says what they reported as the board has it and what it means for the player, "Ada Moss says 0-1, a loss for you.", and counts down to it standing, "It stands in 2 minutes.", with one button: "That's wrong". There is no confirm button.
- A bye says why: "There's an odd number in the room, so each round one person sits out. Your first bye of the night counts as a win." A second bye on the same night says "This round it's you again. A second bye on the same night scores nothing.". A bye the player asked for says "You asked to sit this round out, so it's half a point." The way to ask, and to take it back, sits under the card in paper on black (`.bye-request`): it is not live until the round is paired.

- While a round is in play the night's heading folds to one small line above the card, `.tonight-line`: the place and "Tonight" on the left, the round on the right in `red-text`, as what is live tonight (rule 2). The night's name stays the page's `h1`, out of sight.
- Once a result is reported the card says where it stands, and the result on the player's board in the list below carries the waiting mark (see WaitingMark).

Static rendition of the markup in `apps/web/src/routes/YourGame.tsx` and `apps/web/src/routes/Tonight.tsx`.
