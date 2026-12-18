# Security

A club that runs this app keeps real people's names, email addresses and game results in it, and the people who maintain it are volunteers. If you find a way to read or change something you shouldn't be able to, please tell us privately before telling anyone else.

## Reporting a problem

Use either of these. Please don't open a public issue or pull request for it.

- **On GitHub:** in the public repository, open the Security tab and choose "Report a vulnerability". Only the maintainers see the report.
- **By email:** enpassant@fishtownsocialchess.club, with "Security" in the subject.

It helps to say what you could read or do, as whom (signed out, a player, an organizer), and the steps or the request that shows it. A short description is enough to start.

## What to expect

A maintainer answers within a week, and says then whether we can reproduce it and what happens next. We'll tell you when a fix is deployed, and credit you in the fix unless you'd rather we didn't. There is no bounty: nobody here is paid.

## Testing

Test against your own copy, not a club's live site. `supabase start` gives you the whole stack with made-up players (see [supabase/README.md](supabase/README.md#running-it)), and nothing you do there reaches a real member. On a live site, please don't read other members' data, send email to addresses that aren't yours, or run anything automated.

## What counts

Most of what protects members' data is in the database: row-level security on every table, nothing granted to signed-out visitors beyond three functions that tell them nothing about a member, and the edge functions that decide pairings and results. [supabase/README.md](supabase/README.md#who-can-do-what) says who is meant to read and write what. Anything that gets round that table is what we most want to hear about:

- reading a member's email address, or another member's hidden rating or exact rating;
- a player writing what only an organizer or admin may, or an organizer acting on a league they don't run;
- changing a result, a pairing or a rating from the browser;
- a banned or removed account still reading members' data;
- a secret, key or real person's data in the repository or in a build.

The publishable Supabase key in the site's bundle is public on purpose and is not a finding by itself.

## Versions

Only the current `main` is supported.
