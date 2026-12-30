# The design system

How the app looks and speaks: the voice of its copy, the six rules every screen follows, the tokens, and a guideline and preview per UI pattern in `components/`. The palette in `tokens.json` is the core's plain one. A club's colours, mark and icons come from its own `club/theme/` folder (`apps/web/scripts/theme.ts`), and every contrast figure here holds for a palette of the same lightness, colour for colour.

The voice is a regular explaining the meetup to a friend: plain, specific, a little dry, never selling.

## Voice

### Rules for all copy

- Say what happens. Concrete beats inspiring: who is there, what you do when you walk in, what happens if you lose.
- Dry humor, aimed at ourselves or the game, never at a person.
- Plain words. No slogans.
- No emojis. No em dashes. Few exclamation marks.
- Real numbers only. Never name a real person without their permission.
- Sentence case everywhere. Capitals only in the mono `label` style.

### Rules for the app

The app is read on a phone, in a noisy room, between games.

- What the club holds is a "meetup", and the day of it is "today": "Past meetups", "Close the meetup", "Your games today". Not every one is in the evening, so the app never says "night" or "tonight" of one. A name an organizer typed, "Swiss night 4", is theirs and stays as typed.
- The two kinds of meetup are a "social meetup" and a "league meetup": "League or social, step by step.", "A social meetup sets no time control." New copy does not say "casual" or "competitive" of one. The one exception is the format line under a meetup's own name, which keeps "Competitive. 5 rounds of Swiss, 10+0" and "Casual meetup, unrated", since the name an organizer typed above it already says which kind it is. Names in the code and the database keep "casual".
- Address the player as "you". The club is "we". "No password to remember. We'll email you a link."
- Say where things stand, then what to do. "Check-in is open until 7:15. Tap when you're in the room."
- A button names what it does in the player's words: "Count me in", "Can't make it", "Check in", "My opponent isn't here". The confirming button starts with "Yes": "Yes, I'm leaving". The way out is always "Go back". A big confirmation, which asks in a sheet from the bottom of the screen (changing someone's role, closing a night, a ban, moving someone up the waitlist out of turn, changing a player's name), names its action instead, "Make organizer", and its way out is "Not now".
- While a write is in flight the button says so in one word, with no ellipsis: "Sending", "Saving", "Checking you in".
- Errors say what happened and what to do next, and never blame: "That doesn't look like an email address." "We couldn't fetch that. Check your connection and reload."
- Loading is one line that says what is loading, beside the ticking clock: "Loading the meetup…", "Loading the season…", "Loading your games…". It shows after 300ms, so a quick screen never flashes it, and after 8 seconds adds "This is taking a while. Check your connection."
- Empty states say what will turn up and when: "Nobody yet." "When an organizer opens the next one, it shows up here."
- Explain a rule where it bites, in one line: "There's an odd number in the room, so each round one person sits out. Your first bye of the meetup counts as a win." Anything longer goes behind a tap: an info button, a "How this works" row, a tray.
- A person's own row carries "(you)" in `text-muted`. A rating follows a name in brackets: "Iris Bellamy (1490)".
- Results are written as scores, "1-0", "½-½", "0-1"; round marks are single characters, W D L B, ½ for a bye the player asked for, + −, always with a key under the table.

## App screens

Six rules for every screen in the app. Check a change against them before it ships. The aim is a quiet app: no decoration, and nothing to hunt for at a noisy table.

1. **Your next move first.** Each screen opens on the one thing you have to do now: your board during a round, the check-in list before round 1, the close step once the last round is settled.
2. **Red means live or waiting on you.** Red marks what is waiting on the person looking and what is live tonight. Labels and decoration stay in the text colour on the ground.
3. **Unsettled looks unsettled.** A result that can still change never looks like a final one. It is dimmed, and a word says why.
4. **Numbers that line up.** Ratings and scores are set in mono with tabular figures, right-aligned. One club rating leads.
5. **Nothing big on one tap.** Changing someone's role and closing a night ask first, in a sheet from the bottom of the screen. Small actions that can be taken back offer Undo instead.
6. **Built for a noisy table.** Every target is 48px. Body text is 16px. Nothing that carries meaning is under 13px.

Where the rules stand:

- **1, your next move first:** kept. The player's board leads during a round, and before check-in, whether they are on the list (see ListCard).
- **2, red means live or waiting on you:** kept. The organizer's "Award the trophies" is a notice with the red edge while a season that is over waits on them. A closed night no longer carries red. The newest red is all about a player not on the list yet: the card's edge and label, the strip under the header, and Tonight's dot.
- **3, unsettled looks unsettled:** kept, on every screen that shows a result: the boards list, the night's table, the big screen and the organizer's results board all draw a result inside its window dimmed with a dashed "waiting" (or "disputed") tag (see WaitingMark).
- **4, numbers that line up:** kept.
- **5, nothing big on one tap:** kept. A role, closing a night, a ban, moving someone up the waitlist out of turn and a player's name ask in the shared sheet (`apps/web/src/lib/Sheet.tsx`, see Sheet). The organizer's one-tap actions (a result, a check-in, marking someone as left, a bye) offer Undo for about ten seconds instead.
- **6, built for a noisy table:** kept for targets and body text. The header's links were the one exception, at 44px; they are 48px too now, and there is no exception left. The demo strip's 40px controls are tooling, not the app. Not settled for small text, below.

**An open question.** The `label` style is 12px, and on every screen it carries meaning, not decoration: every form field's label ("Name at the board", "Spaces", "Check-in opens"), section headings with their counts ("Here · 8", "Waiting · 2", "Runs the night · 3"), the night's time ("Tonight, 7:00 PM"), the fold rows ("How ties are broken"), the profile's "Club rating" and the game history's nights and days. Rule 6 says nothing that carries meaning is under 13px. Where a label carries a state or a figure the app already sets it a size up, at 13px, by hand (the boards' results and ratings, the table's marks and headings, the season line, a list row's status, "Not on the list yet", "· Needs you"). The token itself is unchanged until that is decided: raise `label` to 13px everywhere (headings and field labels grow by a pixel and tracked capitals take more room on a 320px phone), or keep 12px for headings and field labels and say in rule 6 that they are its one exception.

## Visual foundations

### Color

The ground is the darkest colour. Set pages on `ground`, words in `text` and use `red` as the single accent. The Night theme is the default for everything; the Paper theme exists for light print jobs and is not offered in the app.

- Three colors at once at most: the ground, the text and the accent. The one exception is a season's trophies: `gold`, `silver` and `bronze` are tokens of their own, used on a trophy and nowhere else, each at least 3:1 against `ground` and `ground-raised` (see Trophies).
- `red` goes on the mark, the edges that mark what matters, and the dot on Tonight while the player isn't on the list. It carries text only at 24px and up.
- `red-text` is red that carries small words: problems and the focus ring.
- `text-muted` is for secondary words: dates, hints, labels, "(you)".
- `ground-raised` lifts a field, a button, a card or the player's own row off the ground. On a raised card, buttons drop back to `ground` so they still read as buttons.
- `ground-overlay` is the third surface, over the other two: a tray, and a person's initials.
- `hairline` draws every rule between rows and the edge of a card. Fields, default buttons, chips and a switch that is off are edged in `edge`, about 3.5:1 on `ground` and 3.1:1 on `ground-raised`, so they show in a dim room without the weight of `text-muted`, which used to edge them (`hairline` is about 1.5:1 on `ground`, below the 3:1 asked of a control's edge). `dot` is for texture in a club's printed materials, not the app.

### Type

Three families, each with one job.

- **Instrument Serif** (`display-xl`, `display-l`, `title`): headlines, page titles, and the big figures a player reads at arm's length: the board number, the rating, a place in the table.
- **Inter** (`body`, `small`, `heading`): everything read as a sentence. Buttons and email addresses take `body` at weight 600. Section headings and field labels are `heading`, 13px at weight 600, in sentence case.
- **IBM Plex Mono** (`label`): marks, always 500, tracked 0.08em and in capitals: chips, tags, table heads, the header's name. It echoes chess notation. It used to be every section heading and field label too.

One `h1` per screen in `display-l`. Numbers in tables use tabular figures.

### Space and layout

- Two widths. Forms, sign-in, notices and the night screens (Tonight, check-in, the organizer's night page) keep one column at every width: 400px, 560px for long reading. Screens that show history (the Season table, a past night, and the profile) are marked `.wide`, and use the whole shell once it has room: their tables take its width and gain real columns for what a phone folds onto a second line, while the rest of the screen keeps the 400px column. The organizer's history (past nights, the organizer's nights, who came back, what players said, People) stays lists of rows, each a link or a few buttons, and gains columns the same way: the part that goes wide is marked `.goes-wide`, `<div class="wide-head">` gives its headings for the eye, and what a phone shows in place of a column is `.phone-only`. The shell is as wide as the header, 960px, with `space-5` above and `space-4` at the sides, so on a wide screen the column starts under the clock, left aligned, and on a phone it is the screen's width.
- The layout follows the space, not the device. `.shell` is a container (`container-name: shell`), and the wide rules sit in `@container shell (min-width: 900px)`, as the big screen's sit in `big-screen`. Below that nothing changes. Every screen is designed at 320px first: the wide layout only adds columns, and puts panes side by side where a page is a summary plus a list. It never hides what the phone shows and never adds what only a laptop can do. One markup serves both widths; whichever copy is not shown is `display: none`, so a screen reader hears it once.
- Stack with `space-3` between blocks, `space-2` inside a group, `space-1` between lines that belong together.
- Left aligned, with a lot of empty space.
- Every control is a 48px target, the header's links and the player's circle included (56px rows). A small button in a row and a part of a segmented control are 40px to the eye, and their targets reach 4px past them above and below. Fields use 16px text so a phone does not zoom on focus.
- On a phone the bottom edge of the screen is the browser's, and so are the swipes: nothing new is pinned there. What must stay in view while a list scrolls is a strip that sticks under the top of the screen. A tray closes with the button at its top.
- From 900px the header is a sidebar down the left of the window, for a signed-in player: the mark, each destination as an icon and its word, and the player's own row at the foot.

### Borders, radii, elevation

- Borders, never shadows. One 1px `hairline` rule between rows and above sections. No gradients.
- `radius-none` for frames, panels and rows. `radius-md` (8px) for buttons, fields and a segmented control; `radius-lg` (12px) for cards, grouped rows, tiles and the top of a tray; `radius-pill` for chips, switches and a person's initials; `radius-sm` (4px) for small marks, a tag or a result's square. `radius-clock` belongs to the loading clock alone.
- The red edge marks what needs you: a 4px `red` left edge on your own game, your board and your row, and on a dispute or no-show claim the organizer must settle; a 2px `red` left edge on a notice and on a game with no result yet. Tonight's open night in the organizer's list is a raised card with a 1px `red` border and its "Open" filled in `red-text`, the one red thing on that list. Before check-in, the card that says the player is not on the list yet has a 1px `red` border, and the strip under the header that says the same on every other page a 1px `red` foot. Nothing else gets a colored edge.

### States

- Primary action: `text` fill with `ground` words. One per screen.
- Default action: `ground-raised` fill, `text-muted` border.
- Quiet action: no fill, no border, underlined `text-muted`. For the way out and the rarer choice.
- Disabled: 60% opacity, the label unchanged or replaced by the one-word working label.
- Field: `ground-raised` fill, `text-muted` border. Invalid: `red-text` border, with the problem in `red-text` directly under it.
- Current page in the nav: underlined in `red`, offset 6px. On the profile, the player's circle at the end of the header is ringed in `text` instead. Links in running text keep `text` and take a `red` underline.
- Focus: a solid 2px `red-text` outline, offset 2px, on everything focusable.
- A mouse gets an answer: a row lightens, a button's edge brightens, a name is underlined. These sit inside `@media (hover: hover) and (pointer: fine)`, so a phone never shows them. A press dims the button while it is held.

### Motion

The app moves in four places and no others: a sheet or tray rises as it opens and the page dims behind it, in 200ms; a colour or a switch's knob changes in 150ms; the loading clock runs; and a season's trophies are revealed, once, when a member first opens the season after they are awarded: bronze, then silver, then gold, each rising into place in 700ms, about six seconds in all, with "Skip" beside it and "Watch again" after (see Trophies). Nothing but the clock loops, and all of it is off under reduced motion, where the clock is shown still and the three trophies are shown standing. Beside the loading line the clock runs as a real chess clock does: one side's hand ticks 6° a second, and every 3.5 seconds the buttons swap and the other side runs. It is CSS only, and it means "loading", nothing else: it is not a decoration.

## Marks

The header shows the club's mark at 40 by 28 beside its name in `label`. The core's is a pawn; a club's own comes from `club/theme/`. The loading clock is the app's, 24px tall and 35 wide, and a theme does not change it (see Motion). The trophy is the app's too: one line drawing in three metals, whose colours a theme may change (see Trophies).

## Iconography

The app has about two dozen line icons, from Lucide, named in `apps/web/src/lib/Icon.tsx` for what each stands for (until then the app had none). An icon is 20px, in the colour of the words beside it, hidden from a screen reader, and never alone: the words beside it say the same, and in navigation it always has its label. The one exception is "Look again" on the freshness line, a refresh icon with its words kept for a screen reader and on hover: the picture is one people know, and the screen looks again by itself anyway. Do not add a second exception without asking. Add one by adding a line to that file, not by importing Lucide in a screen. No emoji and no glyph icons. Round outcomes are still letters and signs (W D L B ½ + −) and the place column is headed "#". The one glyph in the app is the tick before "On the list" on the list card, beside the words and hidden from a screen reader; the words say it without it. The chevrons on list rows and "Cancel" are drawn borders, not glyphs.

## Building with the components

The components are the app's own stylesheet, `components/bundle.css`, applied to plain HTML: there is no script bundle. The file is `apps/web/src/styles.css` whole, written by `pnpm --filter @fscc/web design-bundle`, and `pnpm check` fails while it is behind the app's, so do not edit it by hand: change the app's stylesheet and run that. Each card shows the markup to copy. Wrap a screen in `.shell`, then one of the column wrappers `.panel` (forms), `.tonight` (night and list screens) or `.privacy` (reading), which set the gap between blocks and zero the margins inside. A screen that shows history adds `.wide` (`.tonight.wide`), so its tables take the shell's width on a laptop.

## Not synced

- The Ladder prototype has its own look and is not part of this system.
- Component previews are static renditions of the app's markup. The React components themselves were not built.
- `hairline` sits at about 1.5:1 against `ground`. The app no longer edges fields and default buttons with it (they take `text-muted`, see States); the token's value is the source's and is kept exact.
