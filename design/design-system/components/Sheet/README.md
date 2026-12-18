The question before something big, from the bottom of the screen (rule 5): changing someone's role, closing a night. Smaller things that can be taken back ask in place with a Confirm, or offer Undo.

**Markup:** `<div class="sheet-layer">` at the end of `body`, holding `<div class="sheet-dim">` (the page, dimmed) and `<div class="sheet" role="alertdialog" aria-modal="true" aria-labelledby aria-describedby>`: an `h2.sheet-question`, a `div.sheet-says` with a paragraph or two, a `button button-primary` and a `button button-quiet` that says "Not now".

**You provide:** the question, what going ahead does (and whether it can be taken back), the go-ahead label and its one-word working label.

- The question is the sheet's name and heading, in `title`: "Make Jo Kim an organizer?"
- The go-ahead names the action in its own words: "Make organizer", "Close the night". The way out is "Not now".
- Say what it does and whether it can be undone: "You can take it back here at any time.", "A closed night can't be reopened in the app."
- The page behind is dimmed and out of reach (`inert`). Tab goes round the sheet's controls only. Escape, "Not now" and a tap on the dimmed page close it, and the keyboard goes back to what opened it.
- The question takes focus when the sheet opens, so a screen reader reads it first.
- While the write is in flight the go-ahead says so in one word ("Saving", "Closing") and neither button can be tapped.
- When the question needs something filled in first, as a ban's length and reason do, the fields go under what it says (`fields`, in a `div.sheet-fields`), inside the sheet's Tab loop and outside its description, so a screen reader opens on the question and what it means.
- It rises as it opens and the page dims behind it, in 200ms, and not at all under reduced motion. As wide as a form's column on a wide screen, the whole width on a phone.
- A tray is the same layer for a short list or one small task, with "Close" at its top (see Tray).

- The menu on a phone is built on the same layer (see Menu): `role="dialog"`, named "Menu", with rows in place of a question.

Static rendition of the markup in `apps/web/src/lib/Sheet.tsx`.
