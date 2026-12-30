# Contributing

This is the app that runs a chess club's weekly night. It is small and volunteer-run, so the process is light: an issue, a branch, a PR, green checks, squash merge. [CLAUDE.md](CLAUDE.md) is the one-page version, for people and for coding agents.

**The club this app was built for keeps a private repository beside this one**: this code, and a `club/` folder with its own words, its look and the names of its deployment. Issues and pull requests are welcome here, and the steps below hold. You need no secrets and no hosted project to run the app and its tests on your machine; `docs/runbook.md` is for whoever runs a hosted project, you included.

## Layout

| Path | What | Checks |
| --- | --- | --- |
| `apps/web` | React + Vite + TypeScript. Builds to static files for Cloudflare Pages. | ESLint, tsc, Vitest, Playwright per feature |
| `apps/room` | An optional Cloudflare Worker with one Durable Object a social meetup: who is looking for a game, until the meetup closes. Games stay in Postgres. | ESLint, tsc, Vitest |
| `packages/rules` | Pure TypeScript: pairings, standings, tiebreaks, ratings, and the Ladder for later. No framework or Supabase imports. | ESLint, tsc, Vitest (required for any change) |
| `supabase/` | Migrations, edge functions, seed data, pgTAP tests. | pgTAP against local Supabase; `deno check`, `deno lint` and Deno tests for the functions |
| `site/`, `docs/` | The static pages and writing. Nothing here deploys `site/`. | none |
| `design/` | The design system. A club's own marks and brand files are in its `club/theme/`. `design/design-system/tokens.json` is a build input: the web app's build turns it into `apps/web/src/tokens.css`. `design/design-system/components/` has a guideline and a static preview for each UI pattern; read the one you are changing. Its `bundle.css` is `apps/web/src/styles.css` for those previews, written by `pnpm --filter @fscc/web design-bundle`: run it after a stylesheet change and commit both. | Vitest, through `apps/web/scripts/tokens.test.ts`, which reads the real tokens file, and `apps/web/scripts/design-bundle.test.ts`, which fails while `bundle.css` is behind the stylesheet |

## Local setup

You need:

- **Node 22.23.4** (`.nvmrc`), the version CI runs. `nvm use` and `fnm use` read the file; otherwise install it from nodejs.org. Any Node from 22.22.2 on, or 24.15.0 on, also works. Older patch releases of 22 and 24 are refused at `pnpm install`, because jsdom needs them and `.npmrc` turns on `engine-strict`.
- **pnpm 10**. `npm install -g pnpm@10`, or `corepack enable` (ships with Node 22 and 24). Any pnpm 10 release works: `.npmrc` tells pnpm to use the one you have instead of downloading the exact version in `package.json`. CI uses that exact version, 10.28.0.
- **Docker Desktop** (or any Docker engine). The Supabase CLI runs Postgres, Auth and the API locally in containers.
- **Supabase CLI**. `brew install supabase/tap/supabase` on macOS, or see https://supabase.com/docs/guides/cli for Linux and Windows. Do not install it with `npm -g`.
- **Deno 2**, only for working on the edge functions in `supabase/functions`. See https://docs.deno.com/runtime/getting_started/installation/.

Then:

```bash
git clone <this repository's address>
cd <the folder it made>
pnpm install
pnpm check          # lint, typecheck, test, build; the same as CI
pnpm dev            # web app on http://localhost:5173
```

### On Windows

The steps above work in PowerShell, with four things to know. They were run on Windows 11.

- Use Node 22.23.4, or at least 22.22.2. Installers from nodejs.org and `nvm-windows` both take an exact version: `nvm install 22.23.4` then `nvm use 22.23.4`.
- If pnpm says `Failed to switch pnpm to v10.28.0`, it is trying to download the exact version in `package.json`, which fails on some Windows machines. Check that `.npmrc` in your checkout has `manage-package-manager-versions=false`, and pull `main` if it does not. With Corepack, pnpm comes from Corepack's own download instead; if that fails too, run `corepack disable` and `npm install -g pnpm@10`.
- If PowerShell refuses to run `npm` or `pnpm` ("running scripts is disabled on this system"), allow scripts for your own user, once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- Files are checked out with LF line endings (`.gitattributes`). An older clone may hold them with CRLF, and then five tests in `pnpm check` fail on line endings alone. Clone again, or, with nothing uncommitted, run `git rm --cached -r -q .` and then `git reset --hard`.

### Running the database locally

The database lives in `supabase/`: migrations, seed data and pgTAP tests. [supabase/README.md](supabase/README.md) covers the schema, permissions and edge functions; [docs/runbook.md](docs/runbook.md) has the admin jobs. The short version, from the repo root:

```bash
supabase start      # first run pulls images; takes a few minutes
supabase status     # prints the local API URL and anon key
pnpm db:test        # the pgTAP suite, against the running database
```

`supabase start` applies every migration and loads the seed: 24 fake players and two nights. Copy `apps/web/.env.example` to `apps/web/.env.local` and paste the local URL and anon key in. `supabase stop` shuts it down. `supabase db reset` replays every migration and the seed from scratch, which is the fastest way to get a clean database.

### Scripts

All from the repo root.

| Command | Does |
| --- | --- |
| `pnpm lint` | ESLint over the whole repo; a warning fails it as an error does |
| `pnpm typecheck` | `tsc` in every package |
| `pnpm test` | Vitest in every package that has tests |
| `pnpm build` | Builds every package; the web app lands in `apps/web/dist` |
| `pnpm docs:check` | Every relative link in the Markdown resolves, anchors included |
| `pnpm check` | Lint, docs check, typecheck, test and build, in order: the same as CI |
| `pnpm dev` | Web dev server |
| `pnpm db:test` | pgTAP tests in `supabase/tests`, through `supabase test db`. Needs the local database running. Not part of `pnpm check`. |
| `pnpm db:types` | Regenerates `apps/web/src/lib/database.types.ts` from the local database. Needs the local database running. |
| `pnpm fn:check` | Type check, lint and format check for the edge functions (`deno task check` in `supabase/functions`). Needs Deno. |
| `pnpm fn:test` | The edge functions' tests: unit tests, then calls to the functions as a player, an organizer and an admin. Needs Deno and `supabase start`. |
| `pnpm --filter @fscc/web e2e` | Playwright browser tests against a fresh production build. First time only: `pnpm --filter @fscc/web exec playwright install chromium`. The HTML report lands in `apps/web/playwright-report`. The sign-in test and the rehearsal of a whole night also need `supabase start` and `apps/web/.env.local`, and skip without them; the rehearsal wants a reset database. See `apps/web/README.md`. |

## Workflow

1. **Issue first.** Every change starts as an issue, using the Feature, Bug or Decision template. Give it one `area:*`, one `kind:*` and one `priority:*` label and a milestone.
2. **Branch** from `main`. Name it after the work, for example `web/check-in-screen` or `rules/swiss-pairing`.
3. **Commit** in plain sentences. Say what changed and why, not how.
4. **Open a PR** into `main`. The template asks what, why and how to check it. Link the issue with `Closes #NNN`.
5. **CI must be green.** The required checks are `Lint, typecheck, test, build` from `ci.yml`, and `pgTAP`, `Generated types` and `Edge functions` from `database.yml`. Playwright runs but never blocks. The three database checks run on every PR, and skip themselves, as passed, when nothing they cover has changed.
6. **Squash merge.** `main` only takes PRs. There is no reviewer minimum yet; use judgement, and ask for a review on anything touching rules, ratings, permissions, the database or more than one part of the app. A small design or wording change needs none.

### Rules of the road

- Rules changes come with Vitest tests. No exceptions.
- Anything that decides who plays whom, who won, or what a rating is lives server side (edge functions, Postgres triggers), never in the browser.
- New database tables get Row Level Security and a pgTAP test for each policy. Nothing is granted to `anon`: players' data is for signed-in members, and a test fails if a new table or function is left open.
- Every UPDATE and DELETE inside a database function has a WHERE clause; write `where true` when it means every row. Requests through the API run with Supabase's `safeupdate`, which refuses them otherwise, and the pgTAP suite connects without it. `supabase/tests/14_writes_name_their_rows.sql` checks.
- After every migration, run `supabase db reset` and then `pnpm db:types`, and commit the regenerated `apps/web/src/lib/database.types.ts` with it. The web app's queries are typechecked against that file, and CI fails a database PR when it is out of date. Never edit it by hand. Use the Supabase CLI version pinned in `.github/actions/setup/action.yml`; other versions can format the file differently. That is the only place the version is written: every workflow that needs the CLI (the database checks, the Playwright job, the backup and the deploy) installs it through that action, so they always agree and a deploy never has to look up which release is newest.
- Node and pnpm versions live in three places. `.nvmrc` is the Node every workflow that needs one uses (CI, the database checks, previews and the deploy, so also what builds the site for Cloudflare Pages). `engines.node` in `package.json` is the oldest Node that installs, kept in line with the strictest dependency. `packageManager` in `package.json` is the pnpm every workflow installs. Change them in the same PR, and run `pnpm install` on the new Node before pushing.
- Write each thing once, where it changes with the code: what and why in a comment at the top of the file, how to run it in the package README, admin jobs in `docs/runbook.md`, follow-ups in an issue. READMEs don't narrate screens or behaviour; that goes stale. [CLAUDE.md](CLAUDE.md) has the table.
- No secrets in the repo. Public values (Supabase URL, anon key) go in `.env.local` locally and in GitHub secrets for CI.
- No emojis or em dashes in UI copy; the voice is in `design/design-system/README.md`.
- A change to a screen under `apps/web/src/routes` follows the six rules under "App screens" in `design/design-system/README.md`.

## CI and deploys

Workflows live in `.github/workflows/`. The steps several of them share live in `.github/actions/`: `setup` (pnpm, Node from `.nvmrc`, `pnpm install`, and the Supabase CLI at its one pinned version, with the local stack's ports reserved so nothing else on the runner takes one), `start-stack` (the local stack with only the services the tests need, the one list of what is left out), `check-demo` (a demo build holds the demo and not the real project's address), `cloudflare-secrets` (whether the two Cloudflare secrets exist) and `pages-deploy` (wrangler, at its one pinned version, publishing to Cloudflare Pages). Actions from outside `actions/` are pinned by full commit SHA with the tag in a comment; Dependabot (`.github/dependabot.yml`) proposes action and npm updates weekly, grouped into a few pull requests.

| Workflow | When | What |
| --- | --- | --- |
| `ci.yml` | Every PR, pushes to `main` | Install, lint, typecheck, test, build. Required checks. |
| `ci.yml` (Playwright job) | Every PR, pushes to `main` | Starts a local stack with only Postgres, Auth, the API, the gateway, the inbox and the edge runtime, then runs the Playwright browser tests against a build pointed at it: sign-in by email, and a rehearsal of a whole Swiss night, which needs the edge runtime too. Report uploaded as an artifact. Never required. |
| `database.yml` | Every PR, pushes to `main` | A first job, `Decide what to run`, checks whether the change touches `supabase/`, `packages/rules/`, the generated types, the root `package.json` (which defines `db:test` and `db:types`) or the workflow itself. If it does, or the job cannot tell, three jobs run. `pgTAP` starts a local Postgres, applies every migration and the seed, and runs the pgTAP suite. `Generated types` regenerates the TypeScript types and fails if the committed file differs. `Edge functions` starts the stack with Auth and the edge runtime, then type checks, lints and tests the edge functions (`pnpm fn:check`, `pnpm fn:test`). If nothing they cover changed, the three are skipped, which counts as passed. Required checks. A fourth job under the same condition, `Backup and restore (not required)`, dumps the seeded database with `supabase/backup/dump.sh` and restores it with `restore.sh`. |
| `preview.yml` | Every PR | Builds the web app as a demo and deploys a Cloudflare Pages preview, then comments its address on the PR (one comment, edited on each push). When the PR closes, merged or not, it deletes that branch's preview deployments through the Cloudflare API; run by hand, it deletes the previews of every branch with no open PR. It never touches `main` or `demo`. A preview always runs on made-up people and never talks to the real project, whatever secrets exist. To try a real sign-in or real data, run the branch against local Supabase. |
| `deploy.yml` | Merge to `main` | A backup of the database (`backup.yml`; if it fails, nothing else runs), then migrations, then edge functions (every directory in `supabase/functions`, with the settings in `config.toml`), then the web app. Before pushing migrations it checks that none sorts before the newest one production already has, and names any that do. On a merge, a missing deploy secret fails the run before anything is deployed, and the failure is reported; a run started by hand skips each stage whose secrets are missing, with a notice. A last job publishes a demo copy of `main`, with made-up people, at the Pages project's `demo` branch, `https://demo.<CLOUDFLARE_PAGES_PROJECT>.pages.dev`; it cannot fail the deploy. |
| `backup.yml` | Mondays, before every deploy, and by hand | Dumps the hosted database, encrypts it to the keys in `BACKUP_AGE_RECIPIENT` and keeps it as an artifact for 35 days, then restores it into a database on the runner and checks it matches. Skips with a notice until that variable exists. Restoring one yourself: [docs/runbook.md](docs/runbook.md#backups). |
| `keepalive.yml` | Daily | Pings Supabase so the free project does not pause. |
| `labels.yml` | `.github/labels.yml` changes on `main` | Syncs GitHub labels from the file. |
| `report-failure.yml` | Called by `deploy.yml` (a merge to `main`), `backup.yml` (the weekly run) and `keepalive.yml` (the daily run) when a job fails | Opens an issue titled "<workflow> failed", labelled `ci-failure`, with the run's address and the jobs that failed, or comments on that issue if it is still open. Runs started by hand are not reported. Close the issue once the cause is fixed. |

### Secrets the pipeline needs

Set these under Settings > Secrets and variables > Actions: seven secrets, and one variable a deploy cannot do without. A job that needs one checks for it first and skips with a notice when it is missing, so removing one switches that stage off without failing the run, with one exception: a deploy of a merge to `main` fails when any of them is missing, so a production deploy is never switched off quietly.

| Secret | Used by | Where to get it |
| --- | --- | --- |
| `SUPABASE_ACCESS_TOKEN` | `deploy.yml`, `backup.yml` | Supabase dashboard > Account > Access Tokens |
| `SUPABASE_PROJECT_REF` | `deploy.yml`, `backup.yml` | Supabase project settings > General (the short id in the project URL) |
| `SUPABASE_DB_PASSWORD` | `deploy.yml`, `backup.yml` | Set when the project was created; resettable under Database settings |
| `SUPABASE_URL` | `deploy.yml`, `keepalive.yml`; `preview.yml` only to check a preview does not contain it | Project settings > API. Public value, baked into the live site's bundle |
| `SUPABASE_ANON_KEY` | `deploy.yml`, `keepalive.yml` | Project settings > API. Public value, safe in the browser |
| `CLOUDFLARE_API_TOKEN` | `deploy.yml`, `preview.yml` | Cloudflare dashboard > My Profile > API Tokens, with the "Cloudflare Pages: Edit" permission |
| `CLOUDFLARE_ACCOUNT_ID` | `deploy.yml`, `preview.yml` | Cloudflare dashboard, right sidebar of any zone or the Workers & Pages overview |

Repository **variable** `CLOUDFLARE_PAGES_PROJECT`: the name of the Cloudflare Pages project the site is published to, in lower-case letters, digits and hyphens. It is a variable, not a secret, because the name is in the site's `pages.dev` address. `deploy.yml` and `preview.yml` read it, and it has no default: a deploy that guessed a name would make a new, empty project and publish there while the address people open went on serving the old site. So a merge's deploy fails without it, before anything is deployed, and a preview is skipped with a notice. You do not need to create the project itself: the first preview or deploy run creates it under that name once the two Cloudflare secrets exist.

`SUPABASE_URL` and `SUPABASE_ANON_KEY` are what turn sign-in on for the public site: without them the build has no project to talk to. `SUPABASE_ANON_KEY` holds the project's publishable key.

Repository **variables** `TURNSTILE_SITE_KEY` and `GOATCOUNTER_URL`: both optional, both public, and both off while they do not exist. The first turns on the bot check on sign-in, the second page views; `deploy.yml` hands them to the web build. The runbook has the steps for each, in the order that locks nobody out.

Repository **variable** `UNLISTED`: optional. Set to `true`, the live site's `robots.txt` asks every search engine to stay out, and the build writes no sitemap; `deploy.yml` hands it to the web build. Without it a club can be found: [Search engines](docs/your-own-club.md#search-engines). Previews and the demo are never listed, whatever it says.

Repository **secret** `ROOM_KEY` and **variable** `ROOM_URL`: both optional, for the meetup rooms' Worker (`apps/room`). `ROOM_KEY` is the Worker's own key, a long random string. While it exists, `deploy.yml` publishes the Worker after the migrations, hands it the key with `SUPABASE_URL` and `SUPABASE_ANON_KEY`, and puts the key's hash in the project's Vault; the Cloudflare token also needs "Workers Scripts: Edit". `ROOM_URL` is the Worker's address, public, and while it exists the site is built to call it. The Worker never holds the service role key. [The runbook](docs/runbook.md#turn-on-the-board-count-at-social-meetups) has the steps.

Repository **variable** `BACKUP_AGE_RECIPIENT`: the age public keys (`age1...`) that database backups are encrypted to, separated by spaces, one per admin who may restore. It is a variable, not a secret, because a public key is safe to show; the private halves never go to GitHub. [docs/runbook.md](docs/runbook.md#set-up-your-key-once-per-admin) says how to make a key. Until it exists `backup.yml` skips, and so does the backup before each deploy.

Optional repository **variable**: `SUPABASE_KEEPALIVE_PATH`, to point the daily ping somewhere other than its default, `rest/v1/rpc/keepalive`. The default needs no variable: it runs a real query and answered 200 against the hosted project. The ping carries only the public key, and an anonymous caller can read no table, so a path to a table would be refused.

**Sign-in email (not a GitHub secret).** Supabase sends sign-in links through Resend's SMTP relay, from the club's own address. The SMTP password is a Resend API key with sending access to the club's domain only; it lives in the Supabase dashboard under Authentication > SMTP and nowhere else. The Resend DNS records (`resend._domainkey`, `send`) and `_dmarc` sit beside whatever mail records the domain already has, and all of them must stay.

The names of a club's own deployment (its Pages project, its Supabase project, its domain and where its DNS is kept) are not written in this repository's workflows or docs. A club keeps them with its own files, in `club/deployment.md`.

## Labels and milestones

Labels are defined in `.github/labels.yml`. Milestones: `0 Foundation`, `1 Accounts and roles`, `2 Events and check-in`, `3 First format end to end`, `4 Ratings and league`, `5 Launch`, `Later`. An issue without a milestone is unscheduled.
