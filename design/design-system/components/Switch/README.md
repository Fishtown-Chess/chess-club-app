A setting that is on or off: its name, at most a line under it, and a switch at the end of the line.

**Markup:** in a form that has a Save button, a checkbox drawn as a switch: `<label class="switch">` (the profile) or `<label class="check-line">` (the night form) holding `<input type="checkbox">` and the words, then one `<p class="small muted">` of help. Where the setting takes effect at once: `<label class="row switch-row">` holding `.row-main` and `<input type="checkbox" role="switch" class="switch">`.

**You provide:** the setting's name, in the player's words, and at most one line of what it does and does not do.

- Off: an `edge` outline with its knob at the left. On: filled in `text` with the knob at the right.
- The whole line is the label, 48px, so a tap anywhere on it flips the switch.
- Label it positively: "Hide my rating from other players", not "Don't show".
- A switch with `role="switch"` takes effect when it is flipped: no Save button for it, and Undo if it matters.

Static rendition of the markup in `apps/web/src/routes/Me.tsx (.switch), apps/web/src/routes/organize/NightForm.tsx (.check-line), apps/web/src/lib/SwitchRow.tsx`.
