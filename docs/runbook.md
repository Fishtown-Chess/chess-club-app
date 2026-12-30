# Runbook

Jobs an admin does by hand against the hosted project, mostly in the Supabase dashboard's SQL editor as the database owner. Each section gives the steps. To try any of this safely, run it against your local stack first (`supabase start`, Studio on http://127.0.0.1:54323).

Two things hold for every job here:

- **Name yourself.** Where a function or table asks for an admin's id (`banned_by`, `p_admin`, …), give your own, so the audit log says who did it.
- **`deadlock detected` means try again.** Removing a player, deleting a played night and correcting a result all replay ratings. If two land at once, Postgres ends one, and the one it ends has changed nothing.

## Make the first admin

In a fresh database nobody is an admin. Once, as the database owner:

```sql
update public.roles set role = 'admin' where user_id = '<auth user id>';
```

After that, admins change roles from People in the app. Locally the seed already makes Marcus Bell an admin and Priya Raman and Jamal Carter organizers.

A new organizer runs no league until they are listed for one: after making someone an organizer, tick them under "Who runs it" on each league's form (Organize, Leagues, the league, Change the league). An admin or one of the league's organizers can do it.

## Remove a player who asks

`remove_player()` moves everything the player took part in to a placeholder ("Former player 3"), deletes the account and email, and leaves everyone else's results, standings and ratings exactly as they were. Don't delete the user from the Auth dashboard: it fails for anyone who has played and would not tidy the audit log.

1. Make sure the request is from the player: an email from the address on the account, or in person at a club night.
2. Find them:

   ```sql
   select p.id, p.display_name, u.email
     from public.profiles p join auth.users u on u.id = p.id
    where u.email = '<their email>';
   ```

3. Remove them, with the name exactly as it reads there and your own id:

   ```sql
   select public.remove_player('<their id>', '<their name>', '<your id>');
   ```

   It answers with the placeholder and how many games moved. It refuses, changing nothing, for a wrong name (`22023`), a player in a night that is still open (`FSC05`: wait until it closes), or an admin (`FSC06`: make them a player first). It takes well under a second even for a long history.
4. Tell the player it is done, and that the weekly backups lose their account as they expire, within 35 days. If a backup from before the removal is ever restored, run the removal again.

What stays: their games under the placeholder, the nights' tables and the season, their disputes and no-show claims as the record of how each game was settled, their anonymous answers to "How was tonight?", and the audit log with the placeholder's id in place of theirs. What goes: their name, email, outside rating, role, the words of their disputes, claims and club notes, and the rows saying they answered, closed a note or can't make it.

### Blank a note someone else wrote about them

A player who asks can also have a note blanked that someone else wrote about one of their games, such as an opponent's dispute that names them. Find it from the words they give you, then, in one transaction (a dispute's reason is required, so it gets a fixed line):

```sql
select id, reason from public.result_flags where reason ilike '%<words>%';
select id, note from public.no_show_claims where note ilike '%<words>%';

begin;
update public.result_flags set reason = '(removed on request)' where id = '<flag id>';
update public.no_show_claims set note = null where id = '<claim id>';
update public.audit_log set old_value = old_value - 'reason', new_value = new_value - 'reason'
 where table_name = 'result_flags' and row_id = '<flag id>';
update public.audit_log set old_value = old_value - 'note', new_value = new_value - 'note'
 where table_name = 'no_show_claims' and row_id = '<claim id>';
commit;
```

Run the `audit_log` lines last: the two updates before them can write audit rows of their own.

## Delete a line someone wrote about a night

Answers to "How was tonight?" carry no player, so find a line by its words:

```sql
select f.id, e.name, f.choice, f.comment
  from public.night_feedback f join public.events e on e.id = f.event_id
 where f.comment ilike '%<some of its words>%';

update public.night_feedback set comment = null where id = '<its id>';  -- keep the answer
delete from public.night_feedback where id = '<its id>';               -- or remove it
```

## Ask everyone to agree to the rules and terms again

When `/rules` or `/terms` changes in a way that matters, in one pull request with the new words:

1. Raise `TERMS_VERSION` in `apps/web/src/terms/terms.ts`, and set `changed` to the day in the terms wording: `club/wording/terms.ts` if the club wrote its own, `apps/web/src/club-defaults/wording/terms.ts` if not.
2. Add a migration that replaces `public.terms_version()` with the new number: `create or replace function`, with the body the function has now and the number raised.
3. `pnpm test` fails until the two agree.

After it deploys, each player is asked once on their next visit. A typo fix changes the date and keeps the version.

## Ban a player

Normally from People in the app: "Ban from the club" asks how long, why, and which rule was broken. Only a player can be banned; make an organizer a player first. In the SQL editor (an admin, say), name yourself:

```sql
insert into public.player_bans (player_id, reason, rule, ends_at, banned_by)
values ('<their id>', '<why, in a sentence>', '<a rule id such as no-outside-help, or null>',
        '<YYYY-MM-DD>'::timestamp at time zone public.club_time_zone(), '<your id>');
-- null for ends_at: until lifted.

update public.player_bans set lifted_at = now(), lifted_by = '<your id>'
 where player_id = '<their id>' and lifted_at is null;
```

A ban answering `40001` collided with a pairing or close of one of the player's nights; nothing changed, so run it again. Ended bans, and concerns older than a year, are forgotten by the nightly `forget-old-bans-and-concerns` job.

## Remove a test night

A rehearsal on the hosted project leaves a night whose games move real ratings. In the app an organizer can delete only a draft; anything opened is removed here.

```sql
select id, name, status, starts_at from public.events order by starts_at desc limit 5;
select id, name from public.seasons order by starts_on desc limit 5;

-- Rounds, games and results go with it, and ratings replay once when the statement is done.
-- Several nights: name them all in one statement, so they replay once together.
delete from public.events where id in ('<night id>', '<another night id>');

-- The rehearsal's own season, if it had one:
delete from public.seasons where id = '<season id>';
-- Or, if the night was in a real season, bring its table back in line:
select public.rebuild_season_standings('<season id>');
```

Give a rehearsal a season of its own if you can, so its table goes with it.

## Take back a season's trophies and awards

"Award the trophies" on a season's page writes its top three and its four awards once, and nothing in the app changes them afterwards: a result corrected later moves the table and leaves the trophies where they were. When they were awarded too soon, or a correction should have counted, an admin takes them back here and an organizer awards them again from the season's page.

```sql
select id, name, ends_on from public.seasons order by starts_on desc limit 5;

-- Who holds what now.
select t.place, p.display_name, t.points, t.awarded_at
  from public.season_trophies t join public.profiles p on p.id = t.user_id
 where t.season_id = '<season id>' order by t.place, p.display_name;

-- Take them all back, trophies and awards together, so the season can be awarded again.
begin;
delete from public.season_awards where season_id = '<season id>';
delete from public.season_trophies where season_id = '<season id>';
commit;
```

Then "Award the trophies" is on the season's page again, and gives them by the table as it stands. Everyone who watched the first reveal has "Watch again" for the new one; the card on Home does not come back for them. To move one trophy by hand instead, update its `user_id` or `place` in `season_trophies`: a place is 1 for gold, 2 for silver, 3 for bronze.

## Rebuild every rating

```sql
select public.recompute_ratings();
```

Throws every rating and rating-history line away and replays every rated game from each player's frozen starting point. When ratings are right it changes nothing, so it is always safe; it takes a few seconds. Run it after writing to `ratings` or `rating_history` by hand, or whenever you are unsure. Moving a night's start, renumbering a round and correcting a game already replay by themselves.

## Clear out the old Vault secrets

Nothing reads `project_url` or `service_role_key` from Vault any more: a round is paired by the write that finishes the one before, and calendar emails go out from the write that queues them. If `project_url` or `service_role_key` were ever set in the hosted project's Vault for the old jobs, delete them in the dashboard's Vault, or in the SQL editor:

```sql
delete from vault.secrets where name in ('project_url', 'service_role_key');
```

The `casual-nights` job, which pairs and closes casual nights by the clock, needs no secret. Two secrets in Vault are in use, and stay: `meetup_room_key_hash`, which the Deploy workflow writes, and `email_timer_key`, which the database makes for itself once a club has [reminders on](#turn-on-the-reminder-before-a-meetup).

## Send calendar emails from the hosted project

The triggers queue calendar emails in `email_outbox`; the function whose write queued them (`sign-up`, `save-night`) sends what is due straight after, the web app asks `emails-due` to after a write of its own that moves a waitlist, and an organizer can send what is waiting with `send-emails` ("Send now"). Nothing sends on a timer unless the club has turned on [the reminder before a meetup](#turn-on-the-reminder-before-a-meetup). Until the functions have a Resend key they send nothing and leave every email queued.

1. In Resend, make an API key with **Sending access** to the club's domain only. Make a new one rather than reusing the SMTP key in Authentication > SMTP, so either can be rotated alone.
2. Give it to the functions, from a machine with the Supabase CLI and an access token:

   ```bash
   supabase secrets set RESEND_API_KEY=<the key> --project-ref <project-ref>
   ```

   or in the dashboard under Edge Functions > Secrets. It is never committed and never goes in GitHub.
3. The queue goes with the next write that sends: all of it, 20 at a time with half a second between two emails, up to 60 in any 24 hours, the rest of Resend's free 100 left for sign-in emails. What is past the 60 goes with the first send after the day rolls on. To send what is already waiting at once, ask `send-emails` as an organizer (below). Emails about nights that have since started are dropped rather than sent late. One that failed waits 5, 10, 20 then 40 minutes before it can go again, and goes with the first send after that.
4. Check it went:

   ```sql
   select kind, count(*) filter (where sent_at is not null) as sent,
          count(*) filter (where failed_at is not null) as given_up,
          count(*) filter (where skipped_at is not null) as skipped,
          count(*) filter (where sent_at is null and failed_at is null and skipped_at is null) as waiting
     from public.email_outbox group by kind;
   select id, kind, attempts, error from public.email_outbox where failed_at is not null order by id desc limit 20;
   ```

   The sending functions' logs are under Edge Functions; Resend's own log is in its dashboard.

To send what is waiting now, ask `send-emails` with an organizer's access token (the app has no button for it yet):

```bash
curl -i -X POST "$SUPABASE_URL/functions/v1/send-emails" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer <an organizer's access token>" \
  -H "Content-Type: application/json" -d '{}'
```

It answers `{ "sent": …, "failed": …, "noKey": … }`.

To stop sending at once, delete the secret (`supabase secrets unset RESEND_API_KEY`): emails stay queued. To drop everything queued, for example after a long outage, mark it skipped:

```sql
update public.email_outbox set skipped_at = now(), error = 'dropped by an admin'
 where sent_at is null and failed_at is null and skipped_at is null;
```

Optional function secrets: `APP_URL`, the web app's address for the links back to a night (default the club's `site_url`, see [Set who the club is](#set-who-the-club-is)), and `PUBLIC_FUNCTIONS_URL`, only for a local stack. To rotate the Resend key, set the new one with the same command, then delete the old one in Resend.

## The sign-in emails on the hosted project

The sign-in email's words and look are two files, `magic_link.html` and `confirmation.html`, and their subjects are in `supabase/config.toml`. The core's are in `supabase/templates/`, with a plain name; a club's own, with its name, are in `club/theme/emails/`, and the deploy sends those when they are there. A local stack reads the core's. The hosted project does not: it sends what is in its own Auth settings (the dashboard shows them under Authentication > Emails).

**The deploy sends them.** The Deploy workflow's job "2b. Sign-in emails" runs `scripts/sign-in-emails.mjs`, which reads the project's settings, sends the two subjects and two bodies when one differs, and reads them back. It changes no other Auth setting. Nobody pastes. If the job fails, the old email keeps going out and still signs people in; the site deploys all the same, and the failure opens an issue like any other.

After a deploy that changed either file, check once on a phone: sign out of the live app and ask for a sign-in email. The code should sign you in. Then tap the email's link once on that phone, to see that it signs in too.

To see what a deploy would change without changing it, or to send them without a deploy, from the repository's root with a Supabase access token:

```bash
SUPABASE_ACCESS_TOKEN=<token> SUPABASE_PROJECT_REF=<project-ref> node scripts/sign-in-emails.mjs --check
```

```bash
SUPABASE_ACCESS_TOKEN=<token> SUPABASE_PROJECT_REF=<project-ref> node scripts/sign-in-emails.mjs
```

With neither a deploy nor a token, paste: in the dashboard, Authentication > Emails > **Magic Link**, replace the whole message body with the whole of `magic_link.html`, and the same for **Confirm signup** with `confirmation.html`. The subject for both is `Your sign-in code is {{ .Token }}`.

If the email arrives as markup, or with no code, put the old one back: check out the commit before the change and run the script from there, or paste the old body from the file's history (`git log -p supabase/templates/ club/theme/emails/`). Then open an issue.

## Set who the club is

The club's name, the address people write to, its time zone, its site and the address its emails come from are one row in the database, `public.club_settings`. The app's header and page titles, the calendar feed, the calendar emails and the days a meetup falls on all read it. Nobody reads or writes the row through the API, and there is no screen for it: an admin changes it in the SQL editor. See what it holds:

```sql
select name, contact_email, time_zone, time_zone_name, site_url, sender_email from public.club_settings;
```

Change what needs changing; leave the other columns out of the statement:

```sql
update public.club_settings
   set name = '<the club's name, as it is shown>',
       contact_email = '<the address people write to>',
       time_zone = '<an IANA zone, such as America/New_York>',
       time_zone_name = '<how the emails name it, usually your city>',
       site_url = '<https://the-site, with no slash at its end>',
       sender_email = '<the address the emails are sent from>'
 where true;
```

The database refuses a zone it doesn't know, an address that isn't one, and a site with a path. What each change does:

- **`name`, `contact_email`**: the next email and the next calendar refresh carry the new one at once. A browser shows what it was told on its last visit, and the new one from the visit after: the first screen of a visit doesn't wait for the database.
- **`time_zone`**: set it before the first meetup and then leave it alone. A meetup is kept as an instant, and its day is read on this clock, so a change moves which day past meetups fall on: a season's first and last days, who was new on which night, and the idle weeks between two rated games, which the next rating replay counts again. If the club really moves, change it between seasons, then [rebuild every rating](#rebuild-every-rating) and check the season dates. `time_zone_name` is only the word the emails print after a time: with "Rookwood", "7:00 PM (Rookwood time)".
- **`site_url`**: where the emails and the calendar link back to. Calendar entries are named after its host, so changing the host makes every calendar that added a meetup see a new entry beside the old one. Add the new address to Supabase Auth's redirect list before the change.
- **`sender_email`**: has to be on a domain verified with Resend, or every calendar email is refused. The sign-in emails are Supabase Auth's and have their own sender, in the dashboard.

The SQL editor leaves no row in the audit log: write down what was changed, when, and who asked.

## Turn on the reminder before a meetup

A club can have everyone with a space on a meetup sent a reminder email some hours before it starts. A new project starts with it off. It needs the calendar emails to be sending already (see [Send calendar emails from the hosted project](#send-calendar-emails-from-the-hosted-project)). Turn it on in the SQL editor, with the number of hours and the project's own functions address:

```sql
update public.club_settings
   set reminder_hours = 8,
       functions_url = 'https://<project-ref>.supabase.co/functions/v1'
 where true;
```

- **`reminder_hours`**: how long before the start the reminder goes, from 1 to 168. With 8, a meetup at 7:00 PM is reminded at 11:00 AM. Empty, no reminder is sent.
- **`functions_url`**: where the project's edge functions answer, with no slash at the end. The database has no other way to know it. Left empty, reminders are still queued, and go with the next send anything else asks for rather than on time.

What it does from then on: every five minutes the `meetup-reminders` job queues one reminder for each player who has had a space on an open meetup since before those hours began, and asks the `emails-due` function to send what is due. Each player is reminded of a meetup once. Nobody is reminded who is on the waitlist, has calendar emails turned off, is already checked in, or signed up or was moved in from the waitlist inside those hours, since they have just had an email saying the same. A meetup already inside its hours when this is turned on is reminded at the next run.

The job shows `emails-due` a key the database makes for itself the first time a reminder is due, kept in Vault as `email_timer_key`. Nobody sets it or needs to read it, and it opens that one send and nothing else. To change it, delete it; the next run makes another:

```sql
delete from vault.secrets where name = 'email_timer_key';
```

Reminders count toward the 60 calendar emails in any 24 hours, and go after cancellations, moves, "You're in" emails and confirmations. One held back by the limit is tried again every five minutes until the meetup starts, and dropped then. Check how they went:

```sql
select e.name, e.starts_at,
       count(*) filter (where o.sent_at is not null) as sent,
       count(*) filter (where o.skipped_at is not null) as skipped,
       count(*) filter (where o.sent_at is null and o.failed_at is null and o.skipped_at is null) as waiting
  from public.email_outbox o join public.events e on e.id = o.event_id
 where o.kind = 'reminder' group by e.id order by e.starts_at desc limit 10;
-- What the job's asks were answered: 200 is a send asked for, 401 a key the function did not know.
select id, status_code, error_msg, created from net._http_response order by id desc limit 10;
```

To turn it off, empty the hours; reminders already queued still go:

```sql
update public.club_settings set reminder_hours = null where true;
```

Write down when it was turned and who asked: the SQL editor leaves no row in the audit log.

## Turn on the first-check-in gate

A new account can be made to check in to one meetup before it reads other members' names, ratings and who is coming. The app is built for it and a new project starts with it off, so that everyone signed up for a club's first meetup sees who else is coming. While it is off, anyone who signs up can read those. Turn it on after that meetup, in the SQL editor:

```sql
update public.club_settings set first_checkin_gate = true where true;
```

It takes effect at once; an account that is signed in sees the change the next time it opens the app. Everyone who has ever been checked in, that meetup included, still sees members. Check who would not, before or after:

```sql
select count(*) from public.profiles p
 where not exists (select 1 from public.first_checkins f where f.user_id = p.id);
```

To turn it off again, the same statement with `false`. Write down when it was turned and who asked, on the issue that tracks it: the SQL editor leaves no row in the audit log.

## Turn on the bot check on sign-in

Supabase Auth can ask for a Cloudflare Turnstile token before it sends a sign-in email, so a script cannot use up the hour's emails. The app is built for it and it is off. Do the steps in this order: the Auth server must not start asking for a token before the site sends one.

1. In Cloudflare, under Turnstile, add a widget for the site's domain (and the project's `pages.dev` address if people still use it). Mode: Managed. It gives a **site key** (public) and a **secret key**.
2. In GitHub, add the repository variable `TURNSTILE_SITE_KEY` with the site key (Settings > Secrets and variables > Actions > Variables), and run the Deploy workflow, or merge anything.
3. Open the live sign-in page and ask for a sign-in email. It should arrive as before: the site now sends a token, which the Auth server ignores until the next step.
4. In the Supabase dashboard, under Authentication > Attack Protection, turn on CAPTCHA protection, choose Turnstile and paste the **secret key**.
5. Ask for a sign-in email again, and sign in with its code, on a phone.

To turn it off, undo step 4 first, then delete the variable and deploy. Previews and the demo have no key and ask for no sign-in email, so they are unaffected. A local stack asks for no token.

## Turn on page views

GoatCounter counts which screens are opened: no cookie, and every id taken out of the address before it is sent. The app is built for it and it is off.

1. Make a site at goatcounter.com for the club. Its code gives the address `https://<code>.goatcounter.com/count`.
2. In GitHub, add the repository variable `GOATCOUNTER_URL` with that address, and run the Deploy workflow, or merge anything.
3. Open the live homepage, then the GoatCounter dashboard: one view of `/`.

The privacy page names GoatCounter by itself once the variable is set. To turn it off, delete the variable and deploy.

## Turn on the board count at social meetups

A social meetup can be given a number of boards, and then it keeps finding games all evening: a player taps "Find me a game" and the app pairs them when a board and an opponent are free. The line is held by a small Cloudflare Worker (`apps/room`), not the database, and is forgotten when the meetup closes. The app is built for it and it is off: without the Worker the meetup form has no board count, and a social meetup is paired once.

Nothing is set on Cloudflare by hand. The Deploy workflow hands the Worker what it needs each time it runs.

1. The Cloudflare API token in the repository's secrets needs a second permission, "Workers Scripts: Edit". Edit the token in the Cloudflare dashboard; its value does not change.
2. Make the Worker's own key, a long random string: `openssl rand -hex 32`. Add it in GitHub as the repository secret `ROOM_KEY` (Settings > Secrets and variables > Actions), and keep no other copy.
3. Run the Deploy workflow, or merge anything. Its "Meetup rooms" job publishes the Worker, gives it the key and the project's two public values, and puts the key's hash in the project's Vault. The job's log has the Worker's address, `https://meetup-rooms.<your-subdomain>.workers.dev`.
4. Add the repository variable `ROOM_URL` with that address (the Variables tab of the same page), and run Deploy once more. The site is now built to call the Worker.
5. Check it: `curl -i <the address>/rooms/00000000-0000-4000-8000-000000000000` answers 401. Then make a social meetup in the app: the form now asks "Boards in the room".

**What the key opens.** The Worker has no key to the whole database. It asks the database with the sign-in of the member whose tap it is answering, and adds `ROOM_KEY`. The database keeps only the key's SHA-256, as the Vault secret `meetup_room_key_hash`, and takes the key for two functions: reading a meetup's check-ins and games, and writing a social meetup's games while it is open. Someone who got hold of the key would also need a member's sign-in, and could do those two things and nothing else. To change the key, replace the secret and run Deploy: the old one stops working when the job writes the new hash.

To turn it off, delete the `ROOM_URL` variable and the `ROOM_KEY` secret and deploy. Meetups that already have a board count go back to being paired once. The Worker keeps nothing after a meetup, so there is nothing to clean up; delete it in the Cloudflare dashboard if you like, and the key's hash in the Supabase dashboard's Vault, where it is `meetup_room_key_hash`.

## Publish a post on the blog

A post is a file in the club's own folder, `club/posts/`, and publishing it is a pull request in the club's repository. Nothing here touches the database. Until the folder holds a post the app has no blog: no "Blog" link in the menu, the sidebar or the signed-out header, no row on the homepage, and nothing at `/blog`.

1. Add a file to `club/posts/`, named for its day and its address in lower case with hyphens: `2026-12-14-our-first-meetup.md` is dated 14 December 2026 and opens at `/blog/our-first-meetup`. Start it with the header, then write the post in Markdown:

   ```markdown
   ---
   title: Our first meetup
   summary: One line for the list of posts and the homepage.
   ---

   The first paragraph.

   ## A section
   ```

2. Keep to the club's copy rules (`design/design-system/README.md`): no emojis, no em dashes, real numbers only, and no venue, day or time that is not confirmed. Never name a person without their yes. Whatever is in a post is public, so nothing for members only goes in one.
3. A picture goes in `apps/web/public/post-images/` and is written `![What it shows](/post-images/room.jpg)`. No photo of a person without their consent.
4. `pnpm --filter @fscc/web test scripts/posts.test.ts` checks the file. It names what is wrong: a missing title, HTML typed into the post, a link that is not on this site, `https` or `mailto`, a `#` heading (start sections with `##`).
5. Open a pull request. Its preview shows the post as it will look, at `/blog`. When it is merged, the deploy puts the post up within a few minutes, newest first, and on the homepage's "From the blog" row.

To change a post, edit its file the same way. To take one down, delete the file. Renaming a file changes the post's address, and the old address then says the post doesn't exist, so leave the name alone once a link is out.

## Check a deployed edge function answers

A merge to `main` deploys every function. From a machine that can reach supabase.co:

```bash
curl -i -X POST "$SUPABASE_URL/functions/v1/night-status" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Content-Type: application/json" \
  -d '{"eventId":"00000000-0000-4000-8000-000000000000"}'
```

It should answer 401 `not-signed-in`. Logs are in the dashboard under Edge Functions.

## Backups

The free plan keeps no backups we can restore, so `.github/workflows/backup.yml` dumps the hosted database every Monday and before every deploy, encrypts it with [age](https://age-encryption.org), keeps it as an artifact for 35 days, and restores it on the runner to prove it works. The scripts are in `supabase/backup/`: `dump.sh`, `restore.sh` (local database only, never a hosted one) and `check.sql` (counts and hashes that must match after a restore).

A backup holds players' emails. Never commit the plain files, attach them anywhere or paste them; delete them when you are done. The app's tables are all it holds. The one table the scripts know of that is not the app's, a mailing list named `public.signups` that the first club's project had before the app, is left out: export one like it from the dashboard if it needs keeping.

### Set up your key (once per admin)

```bash
brew install age                        # or: sudo apt install age
age-keygen -o ~/fscc-backup-key.txt     # prints "Public key: age1..."
```

Keep the key file and a copy in your password manager; nobody can recover it. Add the public key (the `age1...` line, never the file) to the repository variable `BACKUP_AGE_RECIPIENT` (Settings > Secrets and variables > Actions > Variables), space-separated with the other admins' keys. Then run **Back up the database** from the Actions tab once and check it goes green.

### Restore into your local database (the drill)

Do this whenever someone gets a key, and before you need it for real. It replaces your local database and leaves the hosted one alone. On an up-to-date `main`:

1. Actions > Back up the database > a green run > Artifacts. Unzip it to get `fscc-db-<date>-<reason>.tar.gz.age`.
2. Decrypt:

   ```bash
   mkdir -p ~/fscc-restore
   age --decrypt -i ~/fscc-backup-key.txt fscc-db-<date>-<reason>.tar.gz.age | tar -C ~/fscc-restore -xzf -
   cat ~/fscc-restore/MANIFEST.txt
   ```

3. `supabase start`, then:

   ```bash
   supabase/backup/restore.sh ~/fscc-restore
   ```

   It should end with `Restored. Every count, standing and rating matches the backup.` If not, the differences are in `~/fscc-restore/check.diff`.
4. Look at it in Studio or the app (sign-in emails go to the local inbox, so no real player is reached).
5. Clean up: `supabase db reset` puts the seed back; `rm -rf ~/fscc-restore`.

If `data.sql` fails on an `auth` table column, the hosted Auth is newer than the pinned CLI: bump the version in `.github/actions/setup/action.yml` and locally, and try again. A backup taken before `check.sql` last changed needs the `check.sql` of its own day.

### Put a backup back into production

Not done yet. Restore locally first, then into a **new** project so the old one survives a mistake:

1. Disable the Deploy workflow.
2. Create a Supabase project. Check out a commit whose newest migration is the backup's `last_migration`, `supabase link --project-ref <new ref>`, then `supabase db push --remote --yes`.
3. Load the rows into the new project's session-pooler connection string. `empty-public.sql` first takes out the rows the migrations put in (the club's league), in the same transaction:

   ```bash
   cat supabase/backup/empty-public.sql ~/fscc-restore/data.sql | docker exec -i supabase_db_chess-league-app \
     psql "<session pooler connection string>" -X -q -v ON_ERROR_STOP=1 --single-transaction
   ```

4. `supabase db query --remote --read-only -o csv -f supabase/backup/check.sql` should print the same as `check.csv`.
5. Point `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`, `SUPABASE_URL` and `SUPABASE_ANON_KEY` at it, copy the Authentication settings (site URL, redirect URLs, providers) and the functions' `RESEND_API_KEY` across, re-enable Deploy and run it.
