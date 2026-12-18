Two or three views of one screen, one shown at a time, where the screen used to stack them all. Also a choice between two or three settings.

**Markup, for views:** `<div class="segmented" role="tablist" aria-label="...">` holding a `<button role="tab" aria-selected aria-controls>` each, with an optional `<span class="segmented-count">`; what the part shows is in `<div role="tabpanel" aria-labelledby>`. **For a choice in a form:** the same track around radios, as the night form's "Kind of night" is (`.choices` holding `label.choice` with the radio inside). **For a setting of a list:** `role="group"` holding buttons with `aria-pressed`.

**You provide:** what the parts are views of, for a screen reader, and a word for each part.

- The part that is on is filled in `text`. The others are `text-muted` on the track.
- Each part is 40px to the eye and a 48px target (rule 6).
- As tabs, the arrows move between the parts and show them; Home and End go to the ends; Tab stops on the part that is on.
- One word a part, two at most. Three parts at most on a phone.

Static rendition of the markup in `apps/web/src/lib/Segmented.tsx, apps/web/src/routes/organize/NightForm.tsx (.choice)`.
