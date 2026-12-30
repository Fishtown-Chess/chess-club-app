The one button, in three weights: primary for the screen's main action, default for the others, quiet for the way out and the rarer choice.

**Markup:** `<button class="button">`, plus `button-primary` or `button-quiet`. A link that does what a button does is `<a class="button">`.

**You provide:** the label, in the player's words ("Count me in", "Can't make it"), and a column to sit in: a button is full width and 48px tall.

- One `button-primary` per screen. It is `text` on the page and `ground` words.
- While its write is in flight, set `disabled` and swap the label for one word: "Sending", "Saving". No spinner, no ellipsis.
- On a `.your-game` card a default button takes `ground` so it still reads as a button.
- In a `.roster` row a button is auto width, at least 7.5rem.
- Do not color a button red. Do not add icons.
- The one exception is `button-danger`, for "Delete my account" at the foot of the profile and nowhere else: `red-text` words and edge on the page, never filled. It opens a sheet that asks first; the sheet's own go-ahead is `button-primary`.

Static rendition of the markup in `apps/web/src/styles.css (.button)`.
