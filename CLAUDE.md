# CLAUDE.md

Guidance for agents (and a quick start for people) working in this repository. The full process is in [CONTRIBUTING.md](CONTRIBUTING.md); this is what to know first.

## What this is

The app that runs a chess club's weekly night: accounts, check-in, Swiss pairings, results, standings and a Glicko-2 club rating. A pnpm monorepo:

- `apps/web`: React + Vite + TypeScript, static on Cloudflare Pages. [README](apps/web/README.md)
- `apps/room`: an optional Cloudflare Worker, one Durable Object for each social meetup's line. [README](apps/room/README.md)
- `packages/rules`: pure TypeScript rules, shared by the browser and the edge functions. [README](packages/rules/README.md)
- `supabase/`: Postgres migrations with RLS, pgTAP tests, Deno edge functions. [README](supabase/README.md)
- `docs/runbook.md`: admin jobs on the hosted project.
- `design/design-system/`: tokens, components and the six rules every screen follows.

## Commands

```bash
pnpm install
pnpm check                                    # lint, docs links, typecheck, test, build: what CI requires
pnpm --filter @fscc/web test src/routes/Me.test.tsx   # one web test file
pnpm --filter rules test                      # rules, with the 100% coverage gate
pnpm fn:check                                 # edge functions: deno check, lint, fmt
pnpm docs:check                               # relative links in the Markdown
```

`pnpm check` takes a few minutes; while iterating, run the one package or file you're changing, then `pnpm check` before you push.

### The stack in a cloud session

In the Claude cloud environment as set up in November 2026, Docker is installed but not running, and the image registries rate-limit and are partly blocked. The whole stack still comes up, so every suite can run here. Two things need a hand.

The database alone is enough for the pgTAP suite and type generation:

```bash
(dockerd > /tmp/dockerd.log 2>&1 &) ; sleep 8
supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
pnpm db:test        # about a minute; all of supabase/tests
pnpm db:types       # then commit apps/web/src/lib/database.types.ts if it changed
supabase db reset   # after editing a migration
```

For `pnpm fn:test` and the Playwright tests, start what CI starts. A pull that fails is a rate limit: run the same command again, and the images already pulled are kept. The edge runtime's container doesn't trust the session's network proxy, so it can't fetch its packages; give it the ones Deno already fetched on this machine:

```bash
supabase stop
supabase start -x studio,imgproxy,vector,logflare,storage-api,supavisor,postgres-meta
(cd supabase/functions && deno task test:unit)    # fills ~/.cache/deno/npm through the proxy
edge=$(docker ps --format '{{.Names}}' | grep edge_runtime)
docker cp ~/.cache/deno/npm/. "$edge":/root/.cache/deno/npm/ && docker restart "$edge"
pnpm fn:test
```

Playwright wants the Chromium revision its pinned version names, and the session has another one installed. Link it rather than running `playwright install`, and reset the database before each run, since the tests expect the seed alone:

```bash
ls /opt/pw-browsers            # chromium-NNNN is what is installed; a failed run names the one it wants
ln -s /opt/pw-browsers/chromium-NNNN /opt/pw-browsers/chromium-WANTED
ln -s /opt/pw-browsers/chromium_headless_shell-NNNN /opt/pw-browsers/chromium_headless_shell-WANTED
supabase db reset
eval "$(supabase status -o env --override-name api.url=VITE_SUPABASE_URL --override-name auth.anon_key=VITE_SUPABASE_ANON_KEY --override-name auth.service_role_key=SUPABASE_SERVICE_ROLE_KEY | grep -E '^(VITE_|SUPABASE_SERVICE_ROLE_KEY)' | sed 's/^/export /')"
pnpm --filter @fscc/web e2e --trace off
```

The service role key in that line is for the social meetup's test: with it Playwright starts the meetup rooms' Worker (`apps/room`) under `wrangler dev`, and without it that test skips. `wrangler dev` asks Cloudflare for two things the session's network refuses and carries on without them.

`supabase start` brings back the database it had last time, so run `supabase db reset` after pulling new migrations, or the suites fail against the old schema. A reset restarts the functions; give them a few seconds before the first test. A new edge function answers "Function not found" until the stack is stopped and started again (`supabase stop`, then the `supabase start` above and the `docker cp`).

If a suite could not be run, say so in the PR rather than claiming it passed.

## Rules that bite

- **The server decides.** Who plays whom, results, standings and ratings are decided in Postgres or the edge functions, never the browser. The browser may preview with the same `packages/rules` code.
- **Every database change**: a migration that sorts after everything on `main`, RLS and a pgTAP test for every policy, nothing granted to `anon`, `where true` on any intentionally unfiltered UPDATE/DELETE, `search_path` on security definers, then `pnpm db:types`. Details in [supabase/README.md](supabase/README.md#changing-the-schema).
- **A meetup's line is not in the database.** Who is looking for a game at a social meetup with a board count is held by the Worker in `apps/room` and forgotten when the meetup closes; the rule is in `packages/rules` only. Games are still rows. Nothing that has to outlive the meetup goes in the room.
- **Rules changes come with tests**; coverage in `packages/rules` stays at 100%.
- **Two copies on purpose**: the rating formula (SQL and `glicko2.ts`), casual pairing, and bye limits exist on both sides. Change both together.
- **Web features** follow the pattern in [apps/web/README.md](apps/web/README.md#how-the-code-is-laid-out): pure module, Supabase store, demo store, screen. A store method missing from the demo fails typecheck.
- **Words about a club are the club's.** Prose about a club rather than about the app (its story, rules, terms, what it costs) is a piece of the wording: typed in `apps/web/src/wording/types.ts`, with a neutral default in `apps/web/src/club-defaults/` that names no club, place or person, and a club's own file at the same path under `club/` at the top of the repository. Tests in `apps/web` read the defaults.
- **A club's look is the club's.** Its name before the app loads, its colours, its mark and icons, its door code and its sign-in emails are files in `club/theme/` at the top of the repository. The core has a plain default for each, which names no club: `apps/web/src/club-defaults/theme/`, `apps/web/public/`, the palette in `design/design-system/tokens.json` and `supabase/templates/`. Tests in `apps/web` pass with the folder and without it.
- **Nothing outside `club/` names a real club.** Tests, the seed and the demo are written against one made-up club, Rookwood Chess Club at `rookwood.example.com` on New York's clock (`apps/web/src/club-defaults/demo/club.ts`, `supabase/seed.sql`). A test that needs a club, a place or an address uses it, or another made-up one. The app's tests read it whether or not `club/` is in the checkout; a club pins its own values in tests under `club/`.
- **Copy** has no emojis or em dashes; voice and screen rules are in `design/design-system/README.md`.
- **No secrets** in the repo. Public Supabase values go in `apps/web/.env.local`.

## What gets built

- **A list of ideas is not a request.** A ticket that collects things "for later" or "if the club asks" is not a go-ahead for any of them, and neither is a broad "work on the extras". Before building a new format, feature or screen, there is a ticket for that one thing with a yes on it from a maintainer or the club's organizer, in their own words. An agent can open the ticket. It can't supply the yes.
- **A feature or a migration waits for a person.** Green checks are not a review. An agent merges its own PR only when a person has read it or has said in the session to merge it.
- **A small design or wording change doesn't wait.** When a PR only changes how one screen looks or what it says, an agent merges it once the checks are green and says so in the session. Anything that touches the database, or more than one part of the app, still waits for a person.

## Where knowledge goes

Write each thing once, in the place that changes with it:

| Kind | Where |
| --- | --- |
| What a function, table, test or module does, and why | A comment at its top: migrations use `comment on`, SQL tests and edge functions a header comment, TypeScript a doc comment. |
| How to set up, run and test a package | That package's README. Keep it to commands, layout and the gotchas; don't narrate screens or behaviour there, it goes stale. |
| A job an admin does by hand | `docs/runbook.md`. |
| Findings, follow-ups and reviews | GitHub issues, not files in `docs/`. |

## Workflow

Issue first, a branch, a PR using the template, green CI, squash merge. Commit messages are plain sentences saying what changed and why. Issue numbers go in commit messages and pull requests, not in comments or docs: a comment gives its reason in its own words.
