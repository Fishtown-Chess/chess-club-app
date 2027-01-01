A player's own games on their profile, under the form: every game they have had, newest first, a page at a time, narrowed by a season and by days. On a laptop they are a table in a pane of their own, beside the rating and the form.

**Markup:** `<section class="game-history">` with a `label` heading. Then `<div class="history-filters" role="group">` (a season select, and two date fields side by side in `.history-days`), a line in `muted` that says which games these are, `<div class="history-list">` with one `<section class="history-night">` per night holding an `<ol>` of games, then `<table class="history-table">` with the same games, and `<nav class="history-pages">`. On the profile it sits in `<section class="panel profile wide">`.

**You provide:** the seasons, and each game's night, day, season, round, opponent, how it went and its rating change.

- Seven facts will not fit across a phone. The night's heading carries three: its name, a link (a 48px target, padding out and margin back), on one line, and its day and season under it. Each game is one line with the other four. Back from a night opened there puts its link where it was on the screen.
- A game is: round in `muted`, opponent, how it went, then the change right-aligned in mono with tabular figures (rule 4) and its sign. The change is never colored.
- A bye is the round and "Bye"; one the player asked for is "Bye, by request". A forfeit, and a game that was not rated, have no change: how it went takes that room, set to the right (`.history-unrated`). A line in `small` under the list says they move no rating.
- The filters take effect as they are chosen; there is no button to apply them. "Show all games" is a quiet button, there only while something is narrowed.
- "Newer games" and "Older games" are default buttons that keep their sides on every page. Under them: "Page 2 of 7", with quiet links to the newest and the oldest.
- While the next page is fetched the one on the screen stays, at 60% (`aria-busy`), so nothing jumps.
- Below 360px the two date fields go one above the other.

**On a laptop** (`@container shell (min-width: 900px)`; below it nothing changes):

- The profile is two panes. The left is the phone's 400px column as it was: the name, the YourRating card with its line, the season row, the form (the outside rating among it) and the foot of the page. The games fill the right, `space-4` from it, from the top, so at 1440 by 900 the rating and the whole first page are in the window. The page's order is the phone's: the keyboard and a screen reader go down the left column to the form, then through the games, then to the foot of the page, which sits at the bottom of the left column.
- The games are `.history-table`: Date, Night, Rd, Opponent, Colour, Result, Change. Each night is a `<tbody>`: its first row has the date ("Nov 9") and a `<th scope="rowgroup">` with the night's name, a link and a 48px target, and its season under it in `label` type, both spanning the night's rows. "Rd" and "Change" are shown; a screen reader hears "Round" and "Rating change".
- The round and the change are mono with tabular figures, right-aligned (rule 4). A bye has no opponent and no colour; a game that moved no rating has an empty Change. Nothing is a dash.
- The columns take the room their words need: the date, the round, the night's name, the colour and the change stay whole, and a long opponent or result wraps. A day of another year has its year under it, `<span class="history-year">`, not beside it: on one line "Dec 25, 2026" took the room the opponent's name needs, and every name wrapped. The date's cell spans its night's rows, so it has the height, and a screen reader hears "Dec 25, 2026".
- The season and the two days are one row over the table, each day as wide as the season. "Show all games" goes under them while something is narrowed, as on a phone.
- Only one of the list and the table is shown, by the room the shell has, and the other is `display: none`, so a screen reader hears each game once. Back from a night opened in the table puts the table's link where it was.

Static rendition of the markup in `apps/web/src/routes/GameHistory.tsx`.
