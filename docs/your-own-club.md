# Run it for your own club

What it takes to run this app for your club: the accounts, where each key goes, the first deploy, and where everything about your club is kept. Everything here fits the free plan of each service; the limits are at the end.

It was built by one club for its own meetups, and the code names no club. Who your club is, is one row in the database; what it says about itself and how it looks are a folder of files you write. [Make it yours](#make-it-yours) lists each piece.

## Try it first

No accounts needed. With the tools in [CONTRIBUTING.md](../CONTRIBUTING.md#local-setup):

```bash
pnpm install
VITE_DEMO=true pnpm --filter @fscc/web build && pnpm --filter @fscc/web preview
```

That is the whole app on made-up people in one browser tab, saving nothing. The strip at the bottom switches between a player, an organizer and an admin, and stands in for the sign-in email and the opponent.

For the real thing on your machine, with a database, sign-in emails caught in a local inbox and 24 seeded players, follow [Running the database locally](../CONTRIBUTING.md#running-the-database-locally), then `pnpm dev`.

## What you need

| Account | What it does here | Needed |
| --- | --- | --- |
| GitHub | Your fork, and the workflows that test, deploy and back up | Yes |
| [Supabase](https://supabase.com) | The database, sign-in and the edge functions that pair rounds and settle results | Yes |
| [Cloudflare](https://www.cloudflare.com) | Pages hosts the site; DNS for your domain if you keep it there | Yes |
| A domain you can add DNS records to | The address people open, and the address sign-in emails come from | For email, yes |
| [Resend](https://resend.com) | Sends the sign-in emails and the calendar emails. Supabase's built-in sender only delivers to your own project's team | Yes |
| Google Cloud | An OAuth client, for "Continue with Google" | Optional |
| Cloudflare Turnstile | A bot check before a sign-in email is sent | Optional |
| Cloudflare Workers | Holds the line at a social meetup that keeps finding games all evening | Optional |
| [GoatCounter](https://www.goatcounter.com) | Page views, with no cookie and no ids | Optional |

## Make it yours

Do this in your fork before the first deploy. Your club's files live in one folder, `club/`, at the top of the repository, which the app's own code never changes: pulling a newer version of the app leaves it alone.

| What | Where |
| --- | --- |
| The club's name, contact address, time zone, site address and who emails come from | One row in the database, `public.club_settings`, set once in Supabase's SQL editor after the first deploy: [Set who the club is](runbook.md#set-who-the-club-is). The page titles, the header, the calendar feed and the emails read it; nothing is rebuilt |
| The name before the app has loaded, the address on the door code, your colours, your mark, the install name and the icons | Files you write in `club/theme/`: [Your club's own look](#your-clubs-own-look). Without them the app is plain: greys and one red, a pawn for a mark, "Chess Club" for a name |
| The lines on the homepage, Who we are, the rules, the terms, the club's lines of the privacy notice and the questions people ask | Files you write in `club/wording/`: [Your club's own words](#your-clubs-own-words). Any you leave out reads as a neutral default |
| The sign-in emails | The core's, in `supabase/templates/`, sign off as "Chess Club". Yours go in `club/theme/emails/` under the same two names: [Your club's own look](#your-clubs-own-look) |
| The calendar emails' and the unsubscribe page's colours | Still written into the code: `packages/rules/src/calendar-email.ts` and `supabase/functions/unsubscribe/page.ts`. They carry your club's name from the settings row, on one dark look |
| The first league's name | A new database starts with one league, named "Chess Club", so the first season has a league to be in. Rename it in the app as an admin (Organize, Leagues, the league, Change the league) |
| The club the demo is of | `club/demo/club.ts`, if you publish a demo: [Your club's own demo](#your-clubs-own-demo). Without it the demo is of a made-up club |
| The Cloudflare Pages project's name | A repository variable, `CLOUDFLARE_PAGES_PROJECT`, which you set in step 5 of [the first deploy](#the-first-deploy). No file names it |
| Type, spacing and the plain palette | `design/design-system/tokens.json` is the build's input. Change a colour for your club in `club/theme/theme.json`, not there |

The tests, the seed and the demo are written against a made-up club, Rookwood Chess Club at `rookwood.example.com`, on New York's clock. Leave it as it is: the app's tests read it and never your files, so they pass whatever your club is called.

### Your club's own words

The app's long wording is in seven pieces. Each has a neutral default in `apps/web/src/club-defaults/wording/`, which says what the app does and names no club, place or person. To write your own, make a folder named `club` at the top of your repository, copy the default to the same path under it, and change the words:

```bash
mkdir -p club/wording
cp apps/web/src/club-defaults/wording/rules.ts club/wording/rules.ts
```

The build takes your file when it is there and the default when it is not, one piece at a time, so write only the ones you want. Restart `pnpm dev` after adding or removing one.

| File | What it holds |
| --- | --- |
| `landing.ts` | The line under your club's name on the homepage, a promise set large above it if you have one, and a line about the club on the sign-in screen |
| `about.ts` | Who we are: your story, a paragraph each |
| `rules.ts` | How we play: the rules of engagement under their headings, who to tell, what happens when one is broken, and how to help or host |
| `terms.ts` | The terms of use, the youngest age you take (the tick box says it), and the day the rules or terms last changed |
| `privacy.ts` | Your lines of "What we keep about you": who you are, your age line, where your Supabase project keeps its data, and the service your email address is with. The rest of that page describes the app and stays as it is |
| `leaving.ts` | What deleting an account takes away and what it leaves, a line each, and who an organizer, an admin or a suspended player asks in place of the button. The privacy page and the question behind "Delete my account" read the same lines. What happens is the app's; change the words, not the facts |
| `faq.ts` | Questions people ask. Yours can be the whole list, or the default's (imported from `apps/web/src/club-defaults/wording/faq`) with one heading's questions swapped for your own, so the answers about the app stay the app's |

A piece is plain strings in a TypeScript file, with its shape written down in `apps/web/src/wording/types.ts`; `pnpm typecheck` fails on one of the wrong shape. A string can hold a link, `[how we play](/rules)`, and a few names the app fills in: `{club}` (your club's name), `{email}` (its address, as a link), `{age}` (the youngest age) and `{starting-rating}`.

Three things to know before you change the rules or terms:

- **The defaults are a starting point, not legal advice.** They leave out everything only your club can decide: whether it charges, who runs it, what its venues ask, which law it answers to. Read every line, make them yours, and have someone who knows the law where you meet read the terms and the privacy lines.
- **Keep each rule's `id`.** A ban names the rule that was broken by it, and other screens link to it. Change the words freely; add a new id for a new rule.
- **A change that matters asks every player to agree again**: [Ask everyone to agree to the rules and terms again](runbook.md#ask-everyone-to-agree-to-the-rules-and-terms-again).

Tests of your own words go beside them as `club/wording/*.test.ts` and run with `pnpm test`. The app's tests read the defaults, so they pass whatever you write.

### Your club's own look

The core's look is plain on purpose. Yours is a folder, `club/theme/`, beside `club/wording/`. Start from the default:

```bash
mkdir -p club/theme/public
cp apps/web/src/club-defaults/theme/theme.json club/theme/theme.json
```

| File | What it holds |
| --- | --- |
| `theme.json` | `name`: what a browser tab says until the app has loaded, and the label on the door sheet. `address`: your site's front door, which the door code holds and the sitemap is written for, like `https://chess.example/`. `colors`: any colours of the palette you change, by the names in `design/design-system/tokens.json`, each with a `dark` (the app) and a `light` (print) value |
| `public/favicon.svg` | Your mark: the header, the big screen and the door sheet show it. Draw it in a `viewBox` that starts at `0 0`, wider than tall (the core's is 200 by 140) |
| `public/apple-touch-icon.png`, `icon-192.png`, `icon-512.png` | The icons a phone shows once the app is on its home screen: 180, 192 and 512 pixels square |
| `public/site.webmanifest` | The install name, and `theme_color` and `background_color`, which must be your `ground` colour's `dark` value (a test checks) |
| `public/door-code.svg` | The door code for your address. You don't draw it: `pnpm --filter @fscc/web door-code` does, with a printable sheet in `club/theme/door-kit/`, after you set `address` |
| `emails/magic_link.html`, `emails/confirmation.html` | Your sign-in emails, copied from `supabase/templates/` and changed. The deploy sends them to your project in place of the core's. A local stack still shows the core's |

A file in `club/theme/public/` is served in place of the one with the same name in `apps/web/public/`; any you leave out is the core's. A colour you leave out is the core's too, so `"colors": {}` is a fine start. Pick colours with the same contrast as the ones they replace: words on `ground` and `ground-raised` should stay near 13:1.

Print the door code only once the address is the one you will keep: a printed code can't be changed, so if the site ever moves, the old address has to go on serving it.

Restart `pnpm dev` after changing `theme.json`.

### Your club's own demo

A demo build (`VITE_DEMO=true`) is the whole app on made-up people, and the deploy publishes one beside your site, at `https://demo.<CLOUDFLARE_PAGES_PROJECT>.pages.dev`. It asks nothing of your database, so it cannot read the settings row: the club it is of is one more file. Without the file the demo is of the made-up Rookwood Chess Club. To make it yours:

```bash
mkdir -p club/demo
cp apps/web/src/club-defaults/demo/club.ts club/demo/club.ts
```

Fix the file's one import to reach the app from there (`../../apps/web/src/demo/its-club`), then give it your club's name, address, clock and site, the name and slug of your league, and where you meet. The players, meetups and games of the demo stay the made-up ones.

## The first deploy

1. **Supabase.** Create a project. Note its reference (the short id in its URL), the database password, the project URL and the publishable (anon) key, and make an access token under Account > Access Tokens.
2. **Email.** In Resend, add your domain and its DNS records, then make an API key with sending access to that domain only. In the Supabase dashboard under Authentication > SMTP, turn on custom SMTP: host `smtp.resend.com`, port 465, user `resend`, the key as the password, and your sender name and address. Make a second key the same way for the calendar emails and give it to the functions: `supabase secrets set RESEND_API_KEY=<the key> --project-ref <project-ref>`.
3. **Where sign-in comes back to.** Under Authentication > URL Configuration, set the Site URL to the address people will open, and add it to the redirect URLs. Under the Email provider, leave "Confirm email" on: with it off, anyone can make an account for an address that is not theirs.
4. **Cloudflare.** Make an API token with the "Cloudflare Pages: Edit" permission and note your account id. You don't create the Pages project: the first deploy does.
5. **GitHub.** Add the seven secrets in [CONTRIBUTING.md](../CONTRIBUTING.md#secrets-the-pipeline-needs) under Settings > Secrets and variables > Actions, and beside them, under Variables, `CLOUDFLARE_PAGES_PROJECT`: a name for your site on Cloudflare Pages in lower-case letters, digits and hyphens, such as `riverside-chess`. It becomes the site's `pages.dev` address, and the deploy stops without it. Make your backup key and the `BACKUP_AGE_RECIPIENT` variable as [the runbook](runbook.md#set-up-your-key-once-per-admin) says. Without that variable the deploy still runs, with no backup before it.
6. **Deploy.** Push to `main`, or run the Deploy workflow by hand. It builds the database from `supabase/migrations/`, deploys the edge functions, sends the two sign-in email templates to the project and publishes the site. Add your domain to the Pages project in the Cloudflare dashboard afterwards.
7. **Who the club is.** In the SQL editor, set your club's name, contact address, time zone, site address and email sender: [Set who the club is](runbook.md#set-who-the-club-is). Do it before the first meetup is made: its day is read on the club's clock. Until you do, the row holds placeholders: "Chess Club", `club@example.com`, UTC and `https://example.com`. Rename the first league to match, in the app, once you are an admin.
8. **The first admin.** Sign in on the live site once, then make that account an admin in the SQL editor: [Make the first admin](runbook.md#make-the-first-admin). After that, roles are changed in the app.

Then check it as a player would: sign out, ask for a sign-in email on a phone, and sign in with its code.

The optional pieces each have their steps in the runbook, in the order that locks nobody out: [the bot check](runbook.md#turn-on-the-bot-check-on-sign-in), [page views](runbook.md#turn-on-page-views), [calendar emails](runbook.md#send-calendar-emails-from-the-hosted-project) and [the board count at social meetups](runbook.md#turn-on-the-board-count-at-social-meetups). Google sign-in is an OAuth client whose id and secret go in the Supabase dashboard under Authentication > Providers.

## HTTPS only

The site tells every browser that opens it to come back over https and nothing else (`Strict-Transport-Security`), for one day after each visit. Nothing takes that back sooner: for that day the browser refuses plain http at that host name, on every port. So check these on your own domain before people use the site there:

1. The domain shows as Active under the Pages project's Custom domains, and `https://<your site>/` opens with no certificate warning. If people reach the app at more than one name, `www.` and without it, check each: each sends the header for itself.
2. Nothing else is served over plain http at the same host name, such as an older site on another port. Other names under your domain are not touched: the header covers the one host that sent it, and the site is on no preload list.
3. You will not need plain http at that name again. If the name ever moves somewhere that cannot serve https, people who visited in the last day cannot open it until their day runs out.

Then see it: `curl -sI https://<your site>/ | grep -i strict-transport-security` answers `max-age=86400`. The `pages.dev` addresses, yours, the previews' and the demo's, are not sent the header and need none: browsers already refuse plain http for every address ending in `.dev`.

## Search engines

A deployed site can be found by search engines: its `robots.txt` lets them read it. The screens behind sign-in show a crawler only the sign-in form, so what can be listed is what anyone can read: the homepage, how a meetup works, who you are, the questions, the rules, the privacy notice and the terms.

- **A sitemap** of those pages is written when the build knows your site's address, which is `address` in `club/theme/theme.json` ([Your club's own look](#your-clubs-own-look)). Without that file, or with `https://example.com/` still in it, there is no sitemap and `robots.txt` names none.
- **To stay unlisted**, add the repository variable `UNLISTED` with the value `true` (Settings > Secrets and variables > Actions > Variables), and run the Deploy workflow, or merge anything. `robots.txt` then asks every search engine to stay out, and no sitemap is written. To be listed again, delete the variable and deploy.
- **Previews and the demo are never listed.** Their `robots.txt` says to stay out whatever the variable says, and Cloudflare marks every preview deployment as not to be indexed.

Check what your site says with `curl -s https://<your site>/robots.txt`. It is a request, which the well-known search engines honour: a page another site links to can still be shown by its address alone, without its words.

## What runs by itself

| Workflow | What it does for you |
| --- | --- |
| `deploy.yml` | On every merge to `main`: a backup, then migrations, functions and the site |
| `backup.yml` | Every Monday and before every deploy: an encrypted dump, restored once on the runner to prove it opens |
| `keepalive.yml` | A daily request, so a free Supabase project isn't paused for being idle |
| `preview.yml` | A demo build of every pull request on Cloudflare Pages. It never talks to your real project |

A failed deploy, backup or keepalive opens an issue in your repository. The jobs an admin does by hand, such as removing a player who asks or restoring a backup, are in [the runbook](runbook.md).

## The free plans' limits

- **Supabase** pauses a free project that has had no requests for about a week, which is what the daily keepalive prevents. It keeps no backup you can download, which is what the weekly dump is for.
- **Resend** sends about 100 emails a day on its free plan. Sign-in emails and calendar emails share it: the functions stop at 60 calendar emails in any 24 hours and leave the rest for sign-in.
- **GitHub Actions** minutes are unlimited on a public repository and limited on a private one. A private fork on the free plan also saves branch protection without enforcing it.
- **Cloudflare Workers** allows 100,000 requests a day on its free plan, and as many rows written by Durable Objects. A meetup's tap is one request and a few rows, so a club's evening is far inside it. Past the limit the Worker answers with an error until midnight UTC, and the app says it could not reach the room.
- **Cloudflare Pages** has a monthly limit on builds, which this app doesn't use: the site is built on GitHub and uploaded.
