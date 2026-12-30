Where a phone's destinations are: a sheet from the bottom of the screen, opened by the Header's button, with a row a destination. On a laptop the Header has the same destinations as links in a row, and there is no menu.

**Markup:** the Sheet's layer, `<div class="sheet-layer">` with `<div class="sheet-dim">` and `<div class="sheet menu-sheet" role="dialog" aria-modal="true" aria-label="Menu">`: an `h2` in `visually-hidden` that says "Menu", a `<nav class="menu" aria-label="Main">`, and a `button button-quiet` that says "Close". In the nav, the player's row first (`<a class="link-row menu-row menu-who">` with their `who-circle`), then `<ul class="menu-rows">` of `<a class="link-row menu-row">`, each a `link-row-words` with the name in `menu-row-name` and a line in `small muted`, and a `chevron`.

**You provide:** the player's name, their role, the page they are on, and whether they still have to say they're coming.

- The player is the first row, by name, with their initials in the circle and "Your profile, rating and games" under it. Then Meetup, Season, Roster and Past meetups, and Blog when the club has written a post.
- An organizer or an admin has a second group under `<h3 class="label menu-label">Running the club</h3>`: Organize, and for an admin People and roles.
- Each row is the whole link, 64px tall with a hairline under it (56px, and no icon, below 360px, so an admin's eight rows stay in reach on the smallest phone). The line under the name says what is there, in a few words: "Everyone in the club".
- The row for the page the player is on has its name underlined in `red` and `aria-current="page"`. On the profile the circle is ringed in `text`.
- While the player isn't on the list for the next meetup, Meetup's row has a `red` dot after its name, `<span class="menu-dot" role="img" aria-label="Action needed">`, and its line says why: "You haven't said if you're coming".
- A tap on a row goes there and closes the sheet. "Close", Escape and a tap on the dimmed page close it, and the keyboard goes back to the button. The page behind is dimmed and out of reach, and Tab goes round the sheet's own controls, as in any Sheet.
- Sign out is not here: it is at the foot of the profile.
- A new top-level screen is a row here. Keep the names to a word or two, and say the rest in the line under.

Static rendition of the markup in `apps/web/src/menu/MenuSheet.tsx`.
