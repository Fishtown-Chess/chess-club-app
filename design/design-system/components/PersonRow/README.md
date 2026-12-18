A list of people where changing one of them is too big for one tap: the admin's people, their roles, and bans.

**Markup:** a `<section class="organize-group people-group">` per group, its heading a `label` that counts it ("Runs the night · 3"), then `<ul class="people-list">` of `<li>` holding `<div class="person-row">`: `<span class="person">` (the name in a `bdi`, then, in the first group, the role as `<span class="label person-role">`) and `<span class="person-actions">` with the row's quiet buttons: `<button class="button button-quiet person-change">Change role <span class="visually-hidden">for Jo Kim</span></button>`, and on a player's row "Ban from the club" beside it.

**You provide:** the groups and their labels, the people, and for each row the question the sheet asks.

- Put the few people the screen is for first, under their own `label` with their count: "Runs the night · 2", then "Players · 40". A search counts what it found.
- Rows are plain and 56px, with a hairline between them. "Change role" is quiet, at the right, a 48px target; a screen reader hears whose role it is.
- "Change role" opens a Sheet. Nothing is written until its own button is tapped.
- A row with nothing to change has no button: an admin's.
- The role is a tag in the `label` style, a size up at 13px because it carries meaning (rule 6). In a group of one role there is no tag: the heading says it.
- A change that did not go through says so on the row, in `small problem`.
- A ban asks in the Sheet too, with how long, why and which rule as fields under its question. Organizers are made players before they can be banned, and the line under the first group says so.
- Banned players have a group of their own, "Banned · 1", between those who run the night and the players: the tag says how long ("Until 9 December", "Until lifted"), the one button is "Lift the ban", and under the row, in `div.ban-detail`, who banned them and when, the rule it named as a link to "How we play", and the reason, which only admins read.

- **On a wide screen** (`@container shell (min-width: 900px)`), the groups take the shell's whole width and each row is Name, Role, Ban, and the buttons at the right, under one `<div class="wide-head people-columns" aria-hidden="true">` before the first group. Mark the screen `.tonight.wide` and each group `.goes-wide`; the search, the concerns and the role changes keep the phone's 400px column, and the line under the first group stays at reading width. Each row carries two `<span class="wide-only person-cell">`: the role, on every row, and the ban, "Banned until 9 December" on a banned row, "Not banned" on a player's, and empty for those who run the night, who can't be banned. The tag that says the role or the ban on a phone is `.phone-only`, so a screen reader hears each once at either width. "Change role" still opens the Sheet: a laptop changes nothing about asking first.
- The screen reads names, roles and bans. A club rating, the nights someone played and when they last came are not read here, so they have no column; adding them would mean new queries.

Static rendition of the markup in `apps/web/src/routes/admin/People.tsx (.people-list)`, at a phone's width and at a laptop's.
