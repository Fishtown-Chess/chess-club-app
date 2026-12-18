A plain list of who is here, who is coming, and who is waiting for a space, with a count in its heading.

**Markup:** `<section class="people">` with `<h2 class="label">Title · count</h2>` and a `<ul>` of names.

**You provide:** the title, the people, and which one is the viewer.

- The count follows the title after a middle dot: "Here · 5".
- Empty, it says "Nobody yet." in `muted`.
- Names only, with ratings in brackets. No avatars. The viewer's own name carries "(you)" in `muted`.
- In the laptop's panel beside the meetup, a list longer than 6 shows its first 5 names and `<button class="button button-quiet people-more" aria-expanded="false">Show all 27</button>` under them; a tap opens the rest in place and it says "Show fewer". The rest are in the list all along as `<li hidden>`, so a printed sheet has them. The tray on a phone shows a whole list.
- Before check-in opens the night has "Coming" (and "Waiting" when a night with a limit has a waitlist); once it opens, "Here" first, then "Coming".
- While the viewer isn't on the list, "Coming" says so at its top, with a second way in: `<p class="coming-you">` with "You: not on the list yet" and a quiet button that names the card's ask, "Count me in" or "Join the waitlist". It is read out "Count me in from the list", so it is not mistaken for the card's own button (see ListCard).

Static rendition of the markup in `apps/web/src/routes/TonightParts.tsx (.people)`.
