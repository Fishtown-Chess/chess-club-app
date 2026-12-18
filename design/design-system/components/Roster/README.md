A list of people with one action each, for the organizer walking the room: check someone in, take it back, mark someone as left, move someone up the waitlist.

**Markup:** `<ul class="roster">` of `<li>` holding the person and a `button`. The person is a `<span>` with the name as `<button class="person-name">`, then any detail in `small` (`muted`, but for "· first night", which an organizer looks for). The waitlist is `<ol class="roster waitlist">`, each row starting with its place in `.waitlist-place` ("1st", in mono).

**You provide:** the people, a detail after the name where it matters ("· no rating given", "· hidden from players", "· left after round 2", "· first night", "· banned"), and the one action for each row.

- Rows are 56px with a hairline between them; the button is auto width on the right.
- The forward action is a default button ("Check in", "Move up", "Back in"); taking it back is quiet ("Undo" before round 1 is paired, "Mark as left" after).
- A row's button says what the tap does, never what has happened ("Has left" read as news), and is read out starting with the words it shows, then for whom: "Undo: Bo Li's check-in", "Mark as left: Bo Li", "Move up: Bo Li". Voice control finds it by the words shown.
- Each name is a button too: it opens a sheet to change the name (read out "Bo Li (1210), change the name"). A line under the list says so once: "Tap a name to change it."
- The waitlist is in the order people joined, said under its heading: "In the order they joined. A space that opens up goes to the first by itself." Moving someone up out of that order asks first, in a Sheet (rule 5).
- A change that is hard to take back, like someone's role, is not a roster: see PersonRow.
- A row with nothing to do shows a word in `muted` instead of a button: "Here".
- Explain the quiet action once under the list in `small muted`: "Undo takes a check-in back.", or once a round is paired, "\"Mark as left\" for anyone who has gone: they aren't paired again, and their games stand."
- Once round 1 is paired, those who said they're coming and aren't here fold under "Said they're coming, not here · 17" (see Earlier), so the results and closing the night are not a long scroll apart.

Static rendition of the markup in `apps/web/src/routes/organize/CheckIn.tsx (.roster)`.
