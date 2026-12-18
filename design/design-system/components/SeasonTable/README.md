The season's table: the standings table with each name a button that opens that player's nights. On a phone the record is a line under each name; on a laptop it has columns of its own.

**Markup:** the `.standings` table, marked `.season-table`, in a `.tonight.wide` screen inside `.shell`. Each name is a `<button class="row-toggle">` around `.standing-name`, with a `.season-line` under it, and an opened `<tr class="player-row">` holds `<ul class="player-nights">`. The wide columns are cells marked `.wide-only`, with `.season-nights`, `.season-wdl` or `.season-rating` for their widths.

**You provide:** the rows, each player's season line, their record and club rating, and their nights.

- A name that opens is underlined in `hairline`, not red: red underlines are links that leave the page.
- Tell people it opens: "Tap a name to see that player's nights." Under that, the key: "W won, D drew, L lost." In the app the key is folded behind "How this table works" with how points are earned, as a night's table folds its own.
- The season line is the night table's shorthand, so it fits one row of a 320px phone: "3 nights · 8W 5D 2L". The letters are `aria-hidden`; a `visually-hidden` span says the words: "8 won, 5 drawn, 2 lost". It is the label style a size up, 13px, since it carries meaning (rule 6). The same line sits at the right of the season row on the player's profile (`SeasonLine` in `apps/web/src/routes/SeasonLine.tsx`).
- **On a wide screen** (`@container shell (min-width: 900px)`, a window about 948px wide or more), the table takes the shell's whole width and has the columns `#`, Player, Nights, W, D, L, Club rating, Pts. The figures are mono with tabular figures, right-aligned (rule 4); the points keep their weight, the rest are at the text's. The headers W, D and L are `aria-hidden` letters with the words, Won, Drawn and Lost, for a screen reader. The season line goes. The player's place above the table, and the lines under it, keep the phone's 400px column.
- **One markup for both.** The row carries both the season line and the wide cells, and the stylesheet shows one: the `.wide-only` cells are `display: none` until the shell has room, and the season line is `display: none` once it has. So a screen reader hears each number once, and below 900px the table is exactly the phone's.
- **A hidden rating** leaves its cell empty: no dash, no "hidden", the same as a player with no rating yet. That holds for the player's own row too.
- **An opened row** spans the name and the points on a phone (`colspan="2"`), and on a wide screen the name and the nights, with an empty `.wide-only` cell (`colspan="5"`) for the rest. One cell spanning every column would add columns to the phone's table: a hidden cell leaves the table, but a span does not shrink with it.

Static rendition of the markup in `apps/web/src/routes/Season.tsx`, at a phone's width and at a laptop's.
