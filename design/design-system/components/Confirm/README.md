The second tap: a question, then "Yes, ..." to go ahead or "Go back" to leave it. Used before something that cannot be quietly undone but is the player's own or small: leaving the night, reporting a result, cancelling a draft night. Changing someone's role and closing a night are bigger, and ask in a Sheet instead (rule 5).

**Markup:** the question as a paragraph, a `button` (primary unless the screen already has one) and a `button button-quiet` that always says "Go back". There is no wrapper and no dialog: it replaces the button that asked, in place.

**You provide:** the question, the go-ahead label and its one-word working label.

- The go-ahead label starts with "Yes" or repeats the verb: "Yes, I'm leaving", "Report it".
- The question says what will happen after: "You won't be paired again, and your games count."
- Move focus to the question when it appears.

Static rendition of the markup in `apps/web/src/lib/Confirm.tsx`.
