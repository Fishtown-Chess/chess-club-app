The player's initials in a circle, at the end of the header: the link to their own profile. It stands for the player's name, so it is the same size whatever the name, and an admin's four links and the circle still fit one row at 320px.

**Markup:** inside the header's `.nav`, last: `<a class="who">` holding `<span class="who-circle" aria-hidden="true">` with the initials and `<span class="visually-hidden">` with the whole name.

**You provide:** the player's name. `initialsOf()` in `apps/web/src/lib/initials.ts` makes the initials; do not write them by hand.

- One or two characters: the first letter or digit of the first word and of the last. "Ellie Park" is "EP", "Marcus de la Bell" is "MB", "Ellie" is "E", "2Pac Shakur" is "2S". A word with no letter in it, an emoji say, is passed over.
- Before the profile is read the header has the email address, which is read from before the @: "marcus.bell@example.com" is "MB", "sam@example.com" is "S".
- Letters that join the next one (Arabic, for one) are kept apart, as initials are written.
- A 40px circle in `ground-raised` with a `hairline` ring, the initials in IBM Plex Mono 500 at 15px, tracked 0.08em, in `text`. The link around it is the 48px target (rule 6).
- On the profile it is the current page: the ring is 2px `text`, not the tabs' red underline. Red stays for what is live or waiting on the player (rule 2). The last circle in the preview is that one.
- Only the eye reads the initials. A screen reader, and voice control, have the whole name, which is the link's name and nothing else.
- No photos and no avatars: the app uses words, and the circle is the player's own letters.

Static rendition of the markup in `apps/web/src/App.tsx (Who)` and `apps/web/src/lib/initials.ts`.
