Everyone in the club on one screen, by name, each name opening that player's card. Not the organizer's Roster, which is a list of people with one action each.

**Markup:** the order (`.roster-order`, below), then `<ul class="club-roster">` of `<li>` holding `<span class="club-roster-name">`, with the name as `<a class="player-link">`, then `<span class="club-roster-rating">`.

**You provide:** the members, which one is the viewer, and each one's club rating or that it is hidden.

- Rows are 56px with a hairline between them. The name is on the left and the rating at the right edge, in mono with tabular figures, so the numbers line up down the list (rule 4).
- A line above says how many and what a tap does: "40 members. Tap a name for that player's card."
- Then the order: `<div class="roster-order" role="group">` with "Order by" in `label` and two links, Name and Rating, each a 48px target. The one showing is underlined in `red` and has `aria-current="true"`. The order is in the address, so it is still there on the way back from a card.
- It opens by name, A to Z, whatever the capitals and accents: a list of people first. By rating is the highest first, and anyone with no rating showing comes after the numbers, by name, with a line under the list in `small muted` that says so.
- The viewer's own row carries "(you)" in `muted`, outside the link.
- A rating its player hid is "Hidden" in `muted`, in the body's face, for every viewer, the player and staff included. A member with no rating yet has nothing there.
- A screen reader hears "rated 1490" or "rating hidden" after the name: the figure alone has no column heading to go by.
- Empty, it says who will turn up: "Nobody yet. When someone signs in and saves their name, they show up here."

Static rendition of the markup in `apps/web/src/routes/Roster.tsx (.club-roster)`.
