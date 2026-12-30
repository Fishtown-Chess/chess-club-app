# @fscc/web

The club's web app: React, Vite and TypeScript, built to static files for Cloudflare Pages. The look and the six rules every screen follows are in [design/design-system/README.md](../../design/design-system/README.md). This file is how to work on it.

```bash
pnpm --filter @fscc/web dev          # http://localhost:5173
pnpm --filter @fscc/web test         # Vitest; add a path to run one file
pnpm --filter @fscc/web typecheck
pnpm --filter @fscc/web build        # apps/web/dist
pnpm --filter @fscc/web e2e          # Playwright, see below
pnpm --filter @fscc/web design-bundle  # after a stylesheet change; commit both files
```

## Running against the local database

1. `supabase start` from the repo root, then `supabase status`.
2. Copy `.env.example` to `.env.local` here and fill in the API URL and anon key.
3. `pnpm dev` and open http://localhost:5173. Use `localhost`, not `127.0.0.1`: the sign-in link comes back to the origin you asked from, and the session is stored per origin.
4. Ask for a sign-in email as a seeded player (`marcus.bell@example.com` admin, `priya.raman@example.com` organizer, `ellie.park@example.com` player; any other address makes a new player), then open the link from http://127.0.0.1:54324 or type the six-digit code.

Without `.env.local` the app loads signed out and says sign-in opens soon. Google sign-in shows only when the Auth server says it is switched on (see `supabase/README.md`).

## How the code is laid out

Every feature folder under `src/` follows one pattern, so a screen can be tested and demoed without a database:

- **`<feature>.ts`**: types, rules and wording, with no React and no Supabase. Test these first.
- **`supabase-<feature>.ts`**: the store interface's real implementation.
- **`src/demo/<feature>.ts`**: the same interface in the browser, for demo builds.
- **Screens** in `src/routes/` (players), `src/routes/organize/` (organizers), `src/routes/admin/` (admins), taking the store as a prop so tests pass fakes.

`src/backend.ts` picks Supabase, the demo or nothing when the page loads. The app never decides who plays whom, who won, or a rating: those come from the database or the edge functions (`src/functions/`, typed by `packages/rules/src/functions.ts`).

| Folder | What |
| --- | --- |
| `auth/` | Sessions and sign-in by code, link or Google; remembers the pending email and the return path per tab. |
| `club/` | Who the club is: its name, contact address, time zone and site, read once from the database as the page starts and kept for the next visit. |
| `profile/` | `/me`: name, outside rating, hide my rating, game history and its URL filters. |
| `events/` | Nights, seasons, standings for display, the big screen's layout, a night as a calendar file and a Google Calendar link. |
| `leagues/` | Leagues: their pages, the organizer's league form, and which league a player sees first. |
| `calendar/` | The player's calendar feed address and "Make a new address", and the `/unsubscribe` page's button for the calendar emails. The season sign-up is in `events/`. |
| `organize/` | The organizer's night page, forms and their rules (club time zone, time controls). |
| `ladder/` | A Ladder night and season: the player's quad and game, each quad's table, the words for seating and closing, and the ladder page's moves. |
| `people/`, `bans/` | The admin's People screen, bans and concerns. |
| `blog/` | The blog: `blog.ts`, the one store over the files. The posts are the club's own, in `club/posts/` at the top of the repository, each a Markdown file that `scripts/posts.ts` turns into HTML when the site is built. A post that breaks a rule fails the build and `scripts/posts.test.ts` by name. With no post the app has no blog and shows no link to one. Publishing one is in [the runbook](../../docs/runbook.md#publish-a-post-on-the-blog). |
| `roster/` | The club's roster, everyone by name. |
| `trophies/` | A season's trophies and its four awards: who holds which, the words for each, when "Award the trophies" is offered, the reveal's steps, and which reveals this device has watched. |
| `menu/` | The menu on a phone: the header's button and the sheet of destinations. A new top-level screen is a row in `menuRows()` and a link in the header's row for laptops. |
| `feedback/`, `came-back/` | "How was the meetup?", who came back. |
| `terms/` | `/rules` and `/terms`: the tick box that agrees to them, the screen that asks again, and `TERMS_VERSION`. Their words are a piece of the wording. |
| `wording/` | The long wording a club writes for itself: the type of each piece (`types.ts`), the marks a text may hold and what draws them (`marks.ts`, `Words.tsx`), and the wording in force. |
| `theme/` | The look this build was made with: the club's name and the address its door code holds, from `theme.json`. The colours, the page's title and the mark are put in at build time by `scripts/theme.ts`. |
| `club-defaults/` | The core's neutral default for each file a club can supply. A file at the same path under `club/`, at the top of the repository, takes its place in the build. |
| `first-run/`, `install/`, `door/` | The welcome screen, add-to-home-screen offer, the printable door code. |
| `lib/` | Shared pieces: `usePolledLoad` (screens that stay up through a night), `useAnswer` (a side answer a screen never waits for), `useNightChannel`, `Sheet` and `Confirm` (asking first), `Tray` (a short list or small task from the bottom of the screen), `Row`, `Avatar`, `Chip`, `Tiles`, `Segmented`, `SwitchRow` and `Icon` (the shared pieces; add an icon in `Icon.tsx`, not in a screen), `OnThisPage` (a long page's sections), `Waiting` (the loading line), `usePage` (focus and title), the generated `database.types.ts` (never edit by hand). |
| `demo/` | The in-browser stand-in backend and the demo strip. |

Things to know before changing a screen:

- **Times are the club's**, whatever the phone says. The zone is the club's own, read with its name and contact address from the database when the page loads (`club/`). Use `clockTime()` and `clubDate()` in `events/events.ts` and the helpers beside them, or `clubTimeZone()` for a format of your own.
- **The club's name and address are not written into a screen.** A component reads them with `useClub()` or shows the address with `<ClubEmail />`; a helper asks `theClub()`. Tests run as the demo's club (`src/test-setup.ts`).
- **Prose about a club is not written into a screen either.** Its promise, its story, its rules and terms, what a meetup costs: those are pieces of the wording, read with `theWording()` and drawn with `<Words>`. A new one gets a field in `wording/types.ts` and a neutral default in `club-defaults/wording/`, which names no club, place or person. A label on a control, and anything that describes the app, stays in the screen.
- **Tests read the default wording**, whether or not a club's files are in the checkout (`src/test-setup.ts`). A test of other words sets them with `setWording()` and puts the defaults back.
- **The database decides what a tap may do.** Screens offer what the rules allow, but a refused write must show what the database says now, and free the button at once.
- **A write that can finish a round or queue a calendar email goes through an edge function, and so do an organizer's taps during a round and at the door**: a report, an organizer's result or settlement, a sign-up, a night saved, a tap during a round, a check-in at the door. Where a player and an organizer share a store method (`checkIn()`, `requestBye()`), the Supabase store sends the player's own write to the table as before and a write for somebody else to the function. The Supabase stores call them with `writeThrough()` (`functions/write-through.ts`), which throws the database's refusal with its code, as the table write did; the demo's stores pair the next round themselves.
- **After a tap, put the keyboard on what it made** (the result line, the new card, the error), not the top of the page. Tests check this.
- **Limits come from one place.** Use the constants in `packages/rules` and the feature module (`MAX_SPACES`, `RATING_MIN`, `DEFAULT_SWISS_ROUNDS`, …) rather than typing numbers into messages.
- **A phone's bottom edge is the browser's**: pin nothing new there, and close a tray with the button at its top. What must stay in view sticks under the top of the screen (`.sticky-strip`).
- **A screen has two forms and one markup.** What only a phone shows is `.phone-only`, what only a laptop shows `.laptop-only` (or `.wide-only` for a table's cell); jsdom reads no stylesheet, so a test sees both unless it calls `onAPhone()` or `onALaptop()` from `src/test-widths.ts`.
- **A new route goes in `src/addresses.ts` too.** The build tells Cloudflare Pages which addresses are real from that list (`scripts/site-files.ts` writes `_redirects`, `404.html`, `robots.txt` and the sitemap): an address on it answers 200, any other answers 404 with the app's "Not here" screen. A test fails while the list and the router differ. A page anyone can read signed out also goes in `LISTED`, the sitemap's pages, or in `OPEN_BUT_UNLISTED`. The blog's routes are apart, in `BLOG_ADDRESSES`, because the router has them only when `club/posts/` holds a post: the build then writes a rule and a sitemap line for `/blog` and for each post by its own address, so a post nobody wrote answers 404, and with no post it writes nothing about a blog.
- **Copy has no emojis or em dashes**; the voice is in the design system README.

## What the host answers

Neither `pnpm dev` nor `pnpm preview` reads `_headers` or `_redirects`, and both answer every address with a 200. To see the statuses and headers Cloudflare Pages would send, serve a build with wrangler, which the meetup rooms' Worker already depends on:

```bash
pnpm --filter @fscc/web build
pnpm --filter @fscc/room exec wrangler pages dev ../web/dist --port 8788
curl -sI http://localhost:8788/sign-in | head -1     # 200
curl -sI http://localhost:8788/nope | head -1        # 404
curl -s http://localhost:8788/robots.txt
```

## Browser tests

Playwright runs against a production build at `http://localhost:4173`. First time: `pnpm --filter @fscc/web exec playwright install chromium` (not needed in a Claude cloud session, which has Chromium already).

```bash
supabase db reset                        # from the repo root; the night tests want a fresh seed
pnpm --filter @fscc/web e2e              # everything
pnpm --filter @fscc/web e2e rehearsal    # one file
```

The signed-in tests need the local stack and `.env.local`, and skip without them. The social meetup that keeps finding games also needs the meetup rooms' Worker, which Playwright starts itself beside the app, with the local key whose hash the seed has. In CI the Playwright job starts its own stack and never blocks a merge.

| File | What |
| --- | --- |
| `sign-in.e2e.ts` | Sign-in by link and code, reload, sign-out, a link used twice, the header at 390 and 320px. |
| `rehearsal.e2e.ts` | A whole Swiss night, one phone-sized browser per person: reports, a dispute, a no-show, a late arrival, a leaver, closing, the season, history, feedback, the big screen; then a small room's round robin (`small-room.ts`), requested byes (`requested-byes.ts`), a night in two rating sections (`sections-night.ts`) and a social meetup that keeps finding games (`social-meetup.ts`). About five minutes; steps run in order and stop at the first failure. |
| `waitlist.e2e.ts` | A full night and its waitlist. Runs first and alone as its own Playwright project, because it needs its night to be the one the home screen shows; `--no-deps` skips it. |
| `ladder.e2e.ts` | One Ladder night: a Ladder season and night, eight players, seating, taking it back, every game reported, closing, the ladder. Runs last, as its own project after the rest, because its open night takes the home screen; `--no-deps` runs it alone. |
| `people.e2e.ts`, `terms.e2e.ts`, `door.e2e.ts` | Role changes, agreeing to the rules and terms, the door code. |
| `wide.e2e.ts`, `install.e2e.ts`, `smoke.e2e.ts` | Laptop layouts on the demo, installability, the app loading at all. |

`signing-in.ts` and `mailbox.ts` are the shared steps (they read the sign-in email from the local inbox); `global-setup.ts` waits for the Auth server to load the club's email templates.

## Demo mode

A build with `VITE_DEMO=true` and no Supabase settings runs on made-up people in the browser tab, saving nothing. Every PR preview is one, and `main` has one on the Pages project's `demo` branch, `https://demo.<your Pages project>.pages.dev`.

```bash
VITE_DEMO=true pnpm --filter @fscc/web build && pnpm --filter @fscc/web preview
```

Move `.env.local` aside first: real settings always win, and a build without the flag contains no demo code. The strip at the bottom switches who you are viewing as (signed out, new player, player, organizer, admin) and stands in for what a demo can't do: opening the sign-in email, playing the opponent's side of a report, pairing and closing the night, making tonight a seated Ladder night of the demo's Ladder season, and making it a casual meetup, starting it and having people arrive late, and giving a casual meetup a board count so it keeps finding games, with "Someone wants a game" and "A game ends" for the rest of the room. "Open last season" goes to the season that is over, where the organizer awards its trophies and everyone then watches the reveal. When you add a store method, add it to the demo's store too, or typecheck fails: the demo's stores are typed against the same interfaces.
