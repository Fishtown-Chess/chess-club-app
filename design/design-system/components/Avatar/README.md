A person's initials in a circle, at the start of their row: the same letters as the header's circle (see Initials), smaller.

**Markup:** `<span class="avatar" aria-hidden="true" data-initials="EP">`. The stylesheet draws the letters from `data-initials`, so they are not in the row's text. Several in a row before a count: `<span class="avatar-stack" aria-hidden="true">` holding up to three.

**You provide:** the person's name. `initialsOf()` in `apps/web/src/lib/initials.ts` makes the initials.

- 36px, in `ground-overlay` with an `edge` ring, the letters in IBM Plex Mono 500 at 12px in `text-muted`. `avatar-large` is 56px, for the top of a person's own page.
- Only the eye reads it. The name beside it is what a screen reader hears, and what a copied row says.
- Not a photo: the app has none.
- In a stack the circles overlap, the first in front, each ringed in the surface under it.

Static rendition of the markup in `apps/web/src/lib/Avatar.tsx`.
