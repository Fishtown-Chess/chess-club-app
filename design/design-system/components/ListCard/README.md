The card before check-in opens that says whether the player is on the list for the night, in words first, under the night's name (and the waitlist). It is the player's next move on the Tonight screen (rule 1) until they have answered it.

**Markup:** `<div class="tonight-you list-card not-on-list">` while the player still has something to do, `on-list` once they have. Inside: `<p class="list-card-label">` (the state, in words), `<p role="status" class="list-card-line">` (one sentence in the display face), then the button and a line in `small muted`. In the app, `ListCard` in `apps/web/src/routes/ListCard.tsx` writes it, for a night with no limit and for one with a limit alike.

**You provide:** the state, its sentence and its one action.

- Four states, one at a time. Not on the list, with room: "Count me in", and when check-in opens, with the spaces left on a night with a limit ("6 of 20 spaces left."). Not on the list, night full: "Join the waitlist". On the list: a tick before the label and a quiet "Can't make it". On the waitlist: the player's place ("You're 2nd on the waitlist."), how they move up, and "Take me off the waitlist".
- Not on the list is the one red thing on the screen (rule 2): a 1px `red` border and the label in `red-text`. The go-ahead is the screen's one `button-primary`, 52px tall. Every other state is quiet: a `hairline` border, the label `text-muted`, and its button drawn as a quiet link, since there is nothing to do.
- Never by colour alone: the label says the state in words ("Not on the list yet", "On the list", "On the waitlist"), 13px because it carries meaning (rule 6). The tick is `aria-hidden`.
- The sentence is a status: a screen reader hears it when it changes, after a tap.
- While the player isn't on the list, every other page has a strip under the header that names the same ask, `<p class="list-strip">` (at the top of the preview, where it sits under the header, outside the page's column): a 48px link back to the card with "Not on the list" in 13px `red-text`, the night's name, and the action underlined in `red` at the right. The header's Tonight tab carries a dot at the same time (see Header). Both go as soon as the player is on the list.
- Straight after a first profile save, a line between the label and the sentence says the account is done: "Your account is set up. Now tell us if you're coming."
- The list of who is coming says it too, at its top, with a second way in (see People).
- Once check-in opens the card gives way to check-in itself; a player on the list who hasn't checked in sees "Check in" there.

Static rendition of the markup in `apps/web/src/routes/ListCard.tsx`, `apps/web/src/routes/YourCheckIn.tsx`, `apps/web/src/routes/YourSpace.tsx` and `apps/web/src/routes/NotOnList.tsx`.
