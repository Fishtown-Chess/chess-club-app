One search field with its button beside it, for finding a member by name.

**Markup:** `<form class="member-search" role="search">` with a `<label>`, an `<input type="search">` and a `<button class="button">`. Results go in a `.roster` list below.

**You provide:** the label, which says what the search is for ("Check in someone else"), and the button's verb ("Find", then "Looking").

- The button stays disabled until two characters are typed.
- No results is a row in the list: "Nobody by that name has an account."

Static rendition of the markup in `apps/web/src/routes/organize/CheckIn.tsx (.member-search)`.
