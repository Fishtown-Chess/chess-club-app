The strip of controls at the bottom of a demo build, styled to look like tooling and not like part of the club's app.

**Markup:** `<aside class="demo-bar">` holding a sentence and `.demo-row` groups of a `<label>`, a `<select>` and buttons.

**You provide:** the controls. The first line always says what this is: "Demo. Made-up people. Nothing is sent or saved."

- The dashed `red` top border is what marks it as not the app. Do not use a dashed red border anywhere else in the product. The app's one dashed box is the waiting mark's, in `text-muted` (see WaitingMark).
- Controls are 40px and `small`, deliberately smaller than the app's 48px.
- A switch that is on (`aria-pressed="true"`) inverts to `text` with a `red` border.
- It is fixed to the bottom; the page pads itself so the strip never covers the last thing on it.

Static rendition of the markup in `apps/web/src/demo/DemoBar.tsx`.
