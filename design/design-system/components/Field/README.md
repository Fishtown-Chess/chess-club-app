A labelled text field or select inside a `.panel` form, with its problem underneath when it has one.

**Markup:** inside `<section class="panel"><form>`: a `<label>`, then an `<input>` or `<select>`, then an optional `<p class="problem" role="alert">`. A hint for the whole form is `<p class="small muted">`.

**You provide:** the label (a noun, not a question), the control, and the problem text.

- Labels are the mono `label` style in capitals, set by the stylesheet: write them in sentence case.
- Fields are 48px tall with 16px text, so a phone does not zoom on focus.
- An invalid field gets `aria-invalid="true"`, which turns its border `red-text`, and its problem sits directly under it and says what to do: "A rating is a whole number from 100 to 3000."
- No placeholder text as a label. Optional fields say so in the label, or, where a short label shares a row, at the start of the line under it: "Optional. Only used to start your club rating."
- The one-time code field adds `class="code"`: mono, 1.5rem, tracked 0.3em.
- Short fields that belong together sit side by side in `<div class="field-row">`, two or three, each a `<div class="field">` with its own label and input: the night's place and season, its times two across (room for "4:00 PM" at 320px), its rounds and time control three across. Their labels are short ("Starts", "Closes", "+ sec"); where a short label would be unclear read out, a `visually-hidden` part completes it ("Check-in closes", "+ sec, added a move"). Their problems go under the row, one line each, still tied to their own field by `aria-describedby`, and say which field they mean: "Pick when check-in opens."
- Fields that make one thing are a group: `<fieldset class="field-group">` with a `legend` ("When", "Games"), a hairline above it, the legend in paper.
- A problem goes as soon as its field is changed, not at the next Save.
- A form that can be left without saving starts with `<div class="form-top">`: `<a class="form-cancel">` with a drawn chevron back and "Cancel" (read out "Cancel, back to Organize"), and the `h1` as a small centred label. Save sits in `<div class="form-foot">`, kept at the foot of the screen while a long form scrolls; a new night's says "Save as draft".

Static rendition of the markup in `apps/web/src/routes/Me.tsx, apps/web/src/routes/SignIn.tsx, apps/web/src/routes/organize/FormParts.tsx (.panel form)`.
