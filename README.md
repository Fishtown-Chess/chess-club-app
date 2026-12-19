# Chess club app

The app that runs a chess club's weekly night: accounts, check-in, Swiss pairings, results, standings and a club rating. It was built by one neighborhood club for its own meetups and is free for any club to run for itself: [Set up your own instance](#set-up-your-own-instance) is the short version, and [docs/your-own-club.md](docs/your-own-club.md) every step.

See [CONTRIBUTING.md](CONTRIBUTING.md) to get set up for development (or [CLAUDE.md](CLAUDE.md) for the one-page version), and [docs/runbook.md](docs/runbook.md) for the jobs an admin does by hand on the hosted project.

## The app

| Path | What |
| --- | --- |
| `apps/web/` | React + Vite + TypeScript web app, built to static files for Cloudflare Pages |
| `apps/room/` | Optional Cloudflare Worker that holds the line at a social meetup while it is on |
| `packages/rules/` | Pure TypeScript rules: pairings, standings, tiebreaks, ratings, and the Ladder for later |
| `supabase/` | Database migrations, edge functions, seed data, pgTAP tests |
| `.github/` | CI, deploys, issue and PR templates, labels |
| `design/design-system/` | The design system: tokens with the core's plain palette, fonts, and a guideline and preview per UI pattern (`components/`). Its README has the voice of the copy and the six rules every screen follows |
| `docs/the-ladder.md` | The rules of the Ladder format |

```bash
pnpm install && pnpm check && pnpm dev
```

The tests, the seed and the demo are written against a made-up club, Rookwood Chess Club, at `rookwood.example.com`. It is nobody's club: it is there so a test of a name, an address or a clock has something to read.

## Set up your own instance

A club can run this for itself. It takes a GitHub account, a Supabase project, a Cloudflare account, a domain and a Resend account, and fits the free plan of each.

1. **Try it with no accounts.** `pnpm install`, then `VITE_DEMO=true pnpm --filter @fscc/web build && pnpm --filter @fscc/web preview`: the whole app on made-up people in one browser tab, saving nothing.
2. **Make it yours.** Everything about your club is in three places, and none of them is the app's code:
   - **The settings row.** Your club's name, contact address, time zone, site address and email sender are one row in the database, `public.club_settings`, set with one statement after the first deploy.
   - **`club/wording/`.** Your club's own words (the lines on the homepage, who you are, your rules, terms and questions) are [up to six files](docs/your-own-club.md#your-clubs-own-words). Leave one out and the app reads a neutral default. The defaults for the rules, terms and privacy lines are a starting point to read and make your own, not legal advice.
   - **`club/theme/`.** Your club's look (its colours, mark, icons, the name on the tab, the address on the door code and the sign-in emails) is [a folder beside them](docs/your-own-club.md#your-clubs-own-look). Without it the app is plain.
3. **Create the services.** A Supabase project, Resend on your domain for the sign-in and calendar emails, and a Cloudflare API token for Pages.
4. **Add the secrets and one variable to GitHub.** Seven repository secrets for Supabase and Cloudflare, and one repository variable, `CLOUDFLARE_PAGES_PROJECT`, which names your site on Cloudflare Pages; the deploy stops without it. [The list, and where each comes from](CONTRIBUTING.md#secrets-the-pipeline-needs).
5. **Deploy.** Push to `main`. The Deploy workflow builds the database from `supabase/migrations/`, deploys the edge functions, sends the sign-in email templates to your project and publishes the site.
6. **Say who the club is.** One statement in Supabase's SQL editor sets the club's row. A new database starts with placeholders ("Chess Club", `club@example.com`, UTC) and one league named "Chess Club", which you rename in the app.
7. **Make yourself the first admin.** Sign in once on the live site, then one more statement makes your account an admin. After that, roles are changed in the app.

Every step in full, what runs by itself afterwards and the free plans' limits are in [docs/your-own-club.md](docs/your-own-club.md#the-first-deploy).

## Licence

The code is under the MIT licence: see [LICENSE](LICENSE). The licence covers the code, not any club that runs it: a club's name, marks and logos are its own, and a club running its own copy uses its own. The fonts in `design/design-system/fonts/` keep their own licence, the SIL Open Font License: each family's copyright line and the licence text are in the `LICENSE-*.txt` files beside them.
