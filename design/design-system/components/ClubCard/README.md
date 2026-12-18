Something the club asks the player, above the night on the home screen: the question about the last night ("How was the meetup?"). The player may answer or skip it, and need not. The club's note back, "You said, we did", was this kind of card too until it was removed.

**Markup:** `<div class="home-cards">` holding one `<section class="club-card">` each. The question is `<p class="card-question">`, then `.choices` with the three answers and a `button button-quiet` that says "Skip".

**You provide:** the question.

- Raised, with a radius and no red edge: the red edge is for what needs the player, and this does not.
- One tap answers and one tap skips, with no second question: unlike Confirm, nothing here needs undoing.
- No primary button. The night below keeps the screen's one.
- Say who reads it, in small muted words under the buttons: "Organizers see the answers, not who gave them."
- It goes for good once answered or skipped. It ends on one line: "Thanks. See you at the board."
- For its first moment on the screen its buttons take no tap (`.arriving`), and look no different: it arrives after the night does and moves it down the page.
- The offer to put the app on the home screen is the same kind of card with the same look, in the night's own column under the check-in: `<section class="install-offer">`, in `apps/web/src/install/InstallOffer.tsx`. It moves nothing above it, so the cards here and the offer can be on the screen together, each answered on its own.

Static rendition of the markup in `apps/web/src/routes/HomeCards.tsx`.
