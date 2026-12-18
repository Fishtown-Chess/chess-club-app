The app's row: something at the start, a name with at most one muted line under it, something at the end. Where it goes somewhere, the whole row is the link or the button.

**Markup:** `<a class="row">` (or `button.row`, or `div.row` for a row that does nothing) holding, in order: the start (`.avatar` or `.icon`), `<span class="row-main">` with `<span class="row-title">` and an optional `<span class="row-detail">`, the end (a `.row-figure`, a chip, a `.button-small`), and `<span class="chevron" aria-hidden="true">` on a row that goes somewhere. Rows that belong together sit in `<div class="row-group">`; a list of rows is `<ul class="rows">`.

**You provide:** the name, and where it goes or what a tap does. Everything else is optional.

- 56px tall, and the whole of it is the target (rule 6).
- No underline. An underline is for a link inside a sentence; a mouse lightens the row.
- One muted line under the name at most, in `small`. If it needs two, it is not a row.
- A figure at the end is mono with tabular figures, so a column of them lines up (rule 4).
- The chevron is for a row that leads to another screen or opens a tray. A row with a switch or a button at its end has none.

Static rendition of the markup in `apps/web/src/lib/Row.tsx`.
