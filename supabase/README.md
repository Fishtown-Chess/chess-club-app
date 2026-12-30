# supabase/

The club's database and server code: migrations, seed data, pgTAP tests and the Deno edge functions. Everything here runs locally through the Supabase CLI and Docker. Admin jobs on the hosted project (removing a player, bans, backups, restores) are in [docs/runbook.md](../docs/runbook.md).

| Path | What |
| --- | --- |
| `migrations/` | Timestamped SQL files that build the schema from empty. Columns are documented with `comment on`. |
| `seed.sql`, `seeds/` | 24 fake players, one closed night with results, one open night for tonight. `seeds/90_night_results.sql` is generated (see [Seeded results](#seeded-results)). |
| `tests/` | pgTAP, one transaction per file, rolled back. Each file's header says what it covers. |
| `functions/` | Edge functions: pairing, closing, the night's status, the writes that can finish a round or queue an email, and the calendar emails and feed. See [Edge functions](#edge-functions). |
| `races/` | Shell scripts that hold two connections at once, for races a one-session pgTAP test can't show. Each says what it checks at its top. Run from the repo root against the local stack. |
| `backup/` | `dump.sh`, `restore.sh`, `check.sql`. See the [runbook](../docs/runbook.md#backups). |
| `templates/` | The sign-in emails (code and link), with a plain name; a club's own of the same names in `club/theme/emails/` are sent instead when the checkout has them. The Deploy workflow sends them, and their subjects in `config.toml`, to the hosted project (`scripts/sign-in-emails.mjs`); doing it by hand is in [the runbook](../docs/runbook.md#the-sign-in-emails-on-the-hosted-project). |
| `docs/schema.mmd` | Mermaid diagram of the tables. |
| `config.toml` | Local stack settings. |

## Running it

You need Docker and the Supabase CLI (see [CONTRIBUTING.md](../CONTRIBUTING.md)). From the repo root:

```bash
supabase start          # first run pulls images; applies migrations and the seed
supabase db reset       # replay every migration and the seed from empty
pnpm db:test            # the pgTAP suite (supabase test db)
supabase stop           # add --no-backup to throw the data away
```

Local addresses: API `http://127.0.0.1:54321`, Postgres `127.0.0.1:54322` (user and password `postgres`), Studio `http://127.0.0.1:54323`, the inbox that catches sign-in emails `http://127.0.0.1:54324`.

**Signing in locally.** Seeded players have addresses like `marcus.bell@example.com` (admin), `priya.raman@example.com` and `jamal.carter@example.com` (organizers), `ellie.park@example.com` (player). Ask for a sign-in email in the app and open it from the local inbox, or type its code. `ben.castellano@example.com` has not agreed to the rules and terms, so he sees that screen. Google sign-in is off until you put `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` in `supabase/.env.local` and set `enabled = true` in `config.toml`.

## Changing the schema

1. `supabase migration new short_description`. The timestamp must sort after every migration on `main`, or the deploy's `supabase db push` refuses it and nothing after it deploys. CI fails a PR that gets this wrong; if it does, `git mv` the file to a later timestamp. Use real UTC times.
2. Write the change. A new table gets RLS, its policies, and grants to `authenticated` only (never `anon`). A new table or sequence starts with no grant to either API role, so write out each one the app needs, or the API answers "permission denied"; a new function still starts open to everyone, so revoke its execute first. `tests/01_schema_and_defaults.sql` fails if a table or function is left open, and counts the tables listed under [Tables](#tables).
3. Add or extend a pgTAP file in `tests/` for every new policy, trigger or function. Copy the header style: say what it covers.
4. `supabase db reset`, `pnpm db:test`, then `pnpm db:types` and commit the regenerated `apps/web/src/lib/database.types.ts`. CI fails when it is out of date.

### Rules every function and trigger keeps

These are the ones that have bitten. Tests enforce the first three.

- **Every UPDATE and DELETE names its rows.** Requests through the API run with `safeupdate`, which refuses a bare UPDATE or DELETE even inside a trigger or definer function. Write `where true` when you mean every row (`tests/14_writes_name_their_rows.sql`).
- **Every security definer function sets `search_path`** and checks the caller's role itself (`tests/23_security_definers_set_search_path.sql`). Trigger-only and internal functions have execute revoked from every API role.
- **Nothing is granted to `anon`** except `keepalive()`, `upcoming_nights()`, the homepage's next nights, and `club_identity()`, the club's name, contact address, clock and site, which every page shows before anyone signs in. No table is; a new function for `anon` is a new decision, and `tests/01_schema_and_defaults.sql` lists them by name.
- **One lock order:** the night, then game rows, then a season's ladder lock (`hold_the_ladder()`, Ladder nights only), then the ratings lock (`pg_advisory_xact_lock(1718838115, 1)`), then rating rows. A player's own delete takes their row and then the night, so organizer-side functions that take the night first skip rows another transaction holds rather than wait on them. Breaking the order is a deadlock waiting to happen; the scripts in `races/` exist to catch it.
- **Change many final games in one statement.** Ratings replay once per statement that touches a final game, from the first game it could have moved. One statement per game is one replay per game.
- **The rating formula lives in two places**, SQL and `packages/rules/src/glicko2.ts`, tested against the same 144 cases. Change both in one PR, end the migration with `recompute_ratings()`, and regenerate the cases with `pnpm --filter rules rating-cases`.
- **Some columns can't be read through the API at all** (`profiles.external_rating`, `terms_version`, the exact rating doubles), so `select=*` on `profiles`, `ratings` or `rating_history` is refused (`42501`). Name the columns you need, or use the function that exposes them (`outside_rating()`, `my_terms_agreement()`, `exact_rating()`).
- **Error codes.** Our own refusals use `FS` codes, grouped by letter: `FSC` the night or round changed or isn't in a state for this, `FSB` bans, `FSP` spaces, `FSN` nights and seasons (`FSN11` to `FSN15` are `award_season()`'s), `FSR` results, `FST` terms, `FSK` casual nights. The ones the edge functions react to are named in `functions/_shared/retry.ts`. Grep the migrations for a code to find what raises it.

## Tables

Thirty-eight, all in `public`. Column details are in the migrations' `comment on` lines and the diagram.

| Group | Tables |
| --- | --- |
| People | `profiles` (one per auth user; no email), `roles`, `player_bans`, `player_concerns`, `how_they_heard`, `calendar_tokens`, `first_checkins` (when an account first checked in; no API role reads it) |
| Nights | `leagues`, `league_organizers`, `seasons`, `season_signups`, `events` (`format` is `swiss`, `casual` or `ladder`), `event_signups`, `event_checkins`, `event_declines`, `bye_requests`, `event_sections`, `event_section_members` |
| Play | `rounds`, `games`, `result_submissions`, `result_confirmations` (no longer written), `result_flags` (disputes), `no_show_claims` |
| Derived | `ratings`, `rating_history`, `event_results`, `season_standings`, `ladder_positions` (the Ladder's) |
| Awarded | `season_trophies` (a season's top three), `season_awards` (its four awards), both written once by `award_season()` |
| What players say | `night_feedback` (no player column), `night_feedback_done`, `club_notes`, `club_note_dismissals` |
| Audit | `audit_log` |
| Sending | `email_outbox` (no API role reads it) |
| Settings | `club_settings` (one row; no API role reads it): the first-check-in gate, and who the club is. `club_identity()` hands the browser the public part; `club_time_zone()` is the zone `club_day()` and the rating's idle weeks read; the edge functions read the row with the service role (`_shared/club.ts`) |

Derived tables are written only by triggers and the service role. Emails live only in `auth.users`, which no API role can read.

## Who can do what

Two layers. Table grants are the ceiling: `anon` has nothing, `authenticated` has only the verbs below, and `TRUNCATE`, `REFERENCES` and `TRIGGER` are revoked everywhere. Within the grants, row-level security picks the rows; every table has RLS on, and no policy means no access. The service role and the database owner bypass RLS.

"Staff" is organizers and admins; an admin can do everything an organizer can. What the Organizer column says an organizer writes in a season or a night, and everything in one (sign-ups, check-ins, byes, rounds, games, claims and the edge functions' writes), is only for the leagues they are listed for in `league_organizers`; an admin's is every league's (`runs_league()`, `runs_night()`). Reads are every league's.

**Who reads members' data**. Where the Player column says a player reads a table about people (profiles, ratings and their history, sign-ups, check-ins, byes, games, results, tables, the ladder, season sign-ups, a league's organizers), that is their own rows always, and everyone else's only when `sees_members()` says so: not while a ban is in force, and otherwise an organizer or admin, or an account that has checked in to a night at least once (`first_checkins`). The first check-in is asked for only while `club_settings.first_checkin_gate` is on: it is off in production until an admin turns it on (runbook), and on in the seed. A new account and a banned one still read nights, seasons, leagues, sections and rounds, and a night's numbers through `night_counts()` and `night_spaces()`.

| Table | Player | Organizer | Admin | Audited |
| --- | --- | --- | --- | --- |
| `profiles` | read all but the outside rating; update own (not the outside rating after their first rated game; a name that shows something and isn't another member's) | update anyone's on the same terms, but not their `rating_hidden` or `end_of_night_card`; somebody else's name through `check-in` only | as organizer | yes |
| `roles` | read own | read all | change player and organizer rows, never an admin's (through `people` only) | yes |
| `audit_log` | read rows about them | read | read | n/a |
| `leagues` | A season made or changed, and a league made or changed with its list of organizers in one write, each written as the organizer or admin who asks. The browser's own write to `seasons`, `leagues` or `league_organizers` is refused. |
| `league_organizers` | read | for the leagues they run: list an organizer or admin, take one off, with the league and in the same write, through `leagues` only; a player made a player again comes off every list | as organizer, for any league | yes |
| `seasons` | read | insert, update, through `leagues` only; a season with nights keeps its league and its format (`seasons_keep_their_format()`) | as organizer; delete in the SQL editor | yes |
| `events` | read all but drafts | read drafts; insert; update, but never a closed night, back to draft once paired, or a seated Ladder night out of its season; delete drafts with no round. A new night, a change to its status, start or place and a draft's deletion through `save-night` only; a hold on the next round (`next_round_held`, `held_sections`) through `round-taps` only | as organizer, move a rated night's start, and delete a night that is not a draft | yes |
| `event_signups` | insert (through `sign-up` only) and delete own while open; the database assigns a space or waitlist place | anyone's; `move_up()`, through `check-in` only | as organizer | only `move_up()` |
| `event_checkins` | insert own in the window (with a space if the night has a limit), or after it to come back to a night they played and left, or into a space of their own from the start until the night's grace ends, or from then on off the waitlist while a space is free; delete own while open | anyone's, any time, over the limit; somebody else's through `check-in` only | as organizer | only over the limit |
| `event_declines` | own, while open and not checked in | read all; `night_unanswered()` | as organizer | no |
| `season_signups` | read all; insert (through `sign-up` only) and delete own while the season is not over, which signs them up for or off its nights | read all | as organizer | no |
| `calendar_tokens` | read own; a new feed token through `rotate_calendar_feed()` | own only | own only | no |
| `email_outbox`, `first_checkins`, `club_settings` | nothing | nothing | nothing | n/a |
| `bye_requests` | read all; own through `request_bye()` / `withdraw_bye()` | anyone checked in, by the same two functions, through `round-taps` only | as organizer | yes |
| `event_sections`, `event_section_members` | read | read; written only by the functions that seat, pair and take back | as organizer | yes |
| `rounds`, `games` | read | write, but in a closed night only correct a final result; never forge a report or dispute; swap two players' seats before they play through `swap_players()`, which `round-taps` alone calls; on a night in rating sections every round is one section's. A game of a night that is not closed is written through `settle-result` only | as organizer, and anything in a closed night | yes |
| `result_submissions`, `result_flags`, `no_show_claims` | read own games'; insert for own game while the night is open: a report through `report-result` only, a no-show claim five minutes after the round is paired | read all; settle claims, through `settle-result` only | as organizer | yes |
| `ratings`, `rating_history` | read all but another's hidden rows; never the exact doubles (own through `exact_rating*()`) | read all; exact through the functions | as organizer | n/a |
| `event_results`, `season_standings`, `ladder_positions` | read | read | read | n/a |
| `season_trophies`, `season_awards` | read; a rating gain only while its winner shows their rating | read; for the leagues they run, award a Swiss season once it is over and every meetup of it is closed, through `award_season()`, once | as organizer, for any league; put a mistake right in the SQL editor (runbook) | one row for each award of a season |
| `night_feedback` | answer once per closed night played, through functions | read night, choice and line; never who | as organizer | no, on purpose |
| `club_notes` | read the current note | post and take down through functions | as organizer | yes |
| `club_note_dismissals`, `night_feedback_done`, `how_they_heard` | own rows | own; read all `how_they_heard` | as organizer | no |
| `player_bans` | own through `my_ban()` | which people are banned, through `banned_among()` | read; set and lift through `people` only | admins only |
| `player_concerns` | nothing | insert (through `people` only) | read; insert through `people` only | admins only |

The audit trigger writes a row only when the actor is staff; a player's own writes aren't audited, and service-role writes are audited by the SQL function that makes them, naming `p_actor`.

**Writes the functions make as the person**. A report, a sign-up, an organizer's result or settlement, a change to a night, a role or ban, a season or league, an organizer's tap during a round and their check-in for a player are made by an edge function, through a service-role SQL function (`report_result_as()`, `set_result_as()`, `sign_up_as()`, `update_night_as()` and the others) that signs the transaction in as them with `speak_for()` and switches to `authenticated` for the write itself. So the table above, its policies and triggers, and the audit log apply to those writes exactly as they did to the browser's. The browser's own versions are refused (42501): `fscc.through_the_functions`, which only `speak_for()` sets, is what tells them apart. Where a player and an organizer write the same table or call the same database function (a check-in, a name, a bye), the player's own row is still the browser's write, and only a write for somebody else is refused. In pgTAP, `tests.login_as()` writes as the functions do, and `tests.login_as_browser()` is the browser's own request. A player can read audit rows about themselves (`audit_row_is_mine()`); rows about bans and concerns are admins' only.

## Edge functions

Anything that decides who plays whom or what the table is runs on the server, as Deno functions in `functions/`. They check the caller themselves and import the rules directly. Each function's `index.ts` header gives its request, who may call it and its refusals; the answer shapes are typed once in `packages/rules/src/functions.ts`, which the web app reads too.

| Function | Does |
| --- | --- |
| `night-status` | Whether the next round can be paired and what's in the way; who would get the bye; round robin status; on a night in rating sections, who is in each, each one's bye, and from round 2 each one's own next round and what holds it up; for a Ladder night, seating, its quads' tables and closing. Reads only. |
| `pair-round` | Pairs the next round (Swiss, from a round robin schedule, or each rating section on its own), settling the round before. On a night in rating sections round 1 is both sections', and from round 2 `section` names whose next round it is. Its code also pairs the round a write finishes. |
| `report-result` | Any signed-in member: a player's report of their own game, written as them. When it was the last result of its round to count, pairs the next round in the same request, as the night's organizer. |
| `settle-result` | An organizer's result, sending a game back, Undo, "It stands" and settling a no-show claim, written as the organizer, pairing the next round when the write finishes one. |
| `save-night` | A night made, its form saved, opened or cancelled, or deleted while it is a draft, written as the organizer; then sends the calendar emails that queued. The browser's own deletion of a draft is refused. |
| `sign-up` | Any signed-in member: a sign-up for a night or a season, written as them; then sends the calendar email it queued. |
| `unpair-round` | Takes back the latest round while nobody has played on it: on a night in rating sections from round 2, `section`'s; round 1 only while neither section has paired round 2. |
| `seat-quads` | Seats a Ladder night's quads with every game of the night, or (`undo`) takes the seating back while nobody has played. |
| `close-night` | Closes a Swiss night, or a Ladder night by its quads (moving the ladder), and writes its table and the season's. |
| `recompute-standings` | Re-ranks a closed night after a correction. |
| `calendar` | Public `GET`: a player's calendar feed, or one night's `.ics`, by the secret token in the address. |
| `unsubscribe` | Public: `POST` turns calendar emails off, for the mail app's one-click unsubscribe and the web app's `/unsubscribe` page; `GET` shows a fallback page with a button. |
| `casual-night` | An organizer who runs the night pairs a casual night's one round, or closes it, written as them. The browser's own call to `pair_casual_night()` or `close_casual_night()` is refused. |
| `people` | A role, a ban, lifting one and a concern, written as the admin or organizer who asks; a ban then sends the "You're in" emails it queued. The browser's own write to `roles`, `player_bans` or `player_concerns` is refused. |
| `leagues` | A season made or changed, and a league made or changed with its list of organizers in one write, each written as the organizer or admin who asks. The browser's own write to `seasons`, `leagues` or `league_organizers` is refused. |
| `round-taps` | An organizer's taps during a round: a bye given to a player or taken back, the next round held or let go, two players' boards swapped, each written as the organizer or admin who asks. The browser's own version of each is refused; a player's own bye is still the browser's call to `request_bye()` and `withdraw_bye()`. |
| `check-in` | An organizer's writes at the door: a player checked in or out, a waiting player moved up, a player's name fixed, each written as the organizer or admin who asks; a move up then sends the "You're in" email it queued. The browser's own version of each is refused; a player's own check-in and name are still the browser's writes. |
| `emails-due` | Any signed-in member: sends the calendar emails that are due, in the background, and answers `{}`. The web app calls it after a write of the browser's own that can move a waitlist (a sign-up taken back, "Can't make it", leaving a season), so the "You're in" email it queued goes at once. For a club with reminders on, the database's `meetup-reminders` job asks it too, with a key of its own in place of a sign-in. |
| `send-emails` | An organizer's "Send now": sends every calendar email that is due through Resend, twenty at a time until none is left, as `save-night` and `sign-up` do after their writes. Sends nothing, and leaves them queued, without the `RESEND_API_KEY` secret. |

Shared code is in `functions/_shared/`: `http.ts` (request handling), `auth.ts` (`requireStaff()`, `requireSignedIn()`, `scheduleActor()`), `writes.ts` (a write as the person, and pairing the round it finished), `emails.ts` (sending after a write), `night-state.ts` (one read of a night for every function), `ladder.ts` (a Ladder night's quads and the season's ladder), `retry.ts` (retry when the night moved underneath), `swiss.ts`, `results.ts`, `night.ts`, `calendar.ts` (a night for the calendar functions, and their public addresses).

`report-result`, `sign-up` and `emails-due` are for any signed-in member (`requireSignedIn()`); the database's policies decide what they may write. The calendar functions answer the public, so they skip `requireStaff()`: the secret token in the address is the check, and they answer plain text, `text/calendar` or a small HTML page rather than JSON. The `.ics` and the email words are built by `packages/rules` (`calendar.ts`, `calendar-email.ts`), the same code as the web's "Add to calendar". The functions that send and the feed read `SUPABASE_URL` for the links they write, and optionally `APP_URL` (the web app, default the club's `site_url` in `club_settings`) and `PUBLIC_FUNCTIONS_URL` (the functions' outside address, for a local stack whose `SUPABASE_URL` is internal).

```bash
supabase start      # serves every function at /functions/v1/<name>
pnpm fn:check       # deno check, lint, fmt --check
pnpm fn:test        # unit tests, then HTTP tests against the running stack
```

`supabase functions serve` runs them on their own with logs, reloading on save. **The functions keep the `packages/rules/src` they started with:** after changing the rules, `supabase stop && supabase start` before `pnpm fn:test`.

Functions import the rules by relative path (`../../../packages/rules/src/index.ts`). The import map in `functions/deno.json` pins `@echecs/swiss` to the same exact version as `packages/rules/package.json`; change both together. No `pnpm install` is needed.

### Adding a function

1. `functions/<name>/index.ts`: `Deno.serve(serve(async (request) => { … }))` with `requireStaff()` first, a header comment in the style of the others, and the work in a module beside it so tests can reach it.
2. A `[functions.<name>]` block in `config.toml`, copied from `night-status`, with `verify_jwt = false`.
3. Its writes in one SQL function, service role only, taking the organizer as `p_actor` and writing its own audit rows (see `write_paired_round()`).
4. Unit tests beside the code, and HTTP tests in `functions/tests/` showing a player gets 403 and no token gets 401.
5. A method on `ClubFunctions` in `apps/web/src/functions/`, in the Supabase version and the demo's, and the answer type in `packages/rules/src/functions.ts`.

A merge to `main` deploys every function after the migrations (`deploy.yml`).

### Seeded results

The seed is SQL and can't run the rules, so the seeded closed night's table is generated: after changing a closed night in `seed.sql`, run `supabase db reset`, then `deno task seed-results` from `supabase/functions`, and commit `seeds/90_night_results.sql`. `functions/tests/seed-results.test.ts` fails, saying what to run, when they differ.
