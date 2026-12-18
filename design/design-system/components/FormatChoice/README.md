A short set of radio choices inside a `.panel` form, used for a season's format.

**Markup:** `<fieldset class="format-choice">` with a `<legend>` and one `<label><input type="radio"> Text</label>` per choice.

**You provide:** the legend and the choices. Each row is a 48px target.

- A choice that does not exist yet is shown and `disabled`, with the reason in its label, so people can see what is coming.
- The radio takes `text` as its accent color, never red.

Static rendition of the markup in `apps/web/src/routes/organize/SeasonForm.tsx (.format-choice)`.
