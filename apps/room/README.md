# @fscc/room

The meetup rooms' Worker: a Cloudflare Worker with one Durable Object for each social meetup that has a board count. The object holds who is looking for a game, which boards are marked in use and the taps that can still be undone, for as long as the meetup is on. Games are still rows in Postgres. A club that doesn't deploy it loses nothing else: its casual nights are paired once, as before. Every module's header says what it does; this file is how to work on it.

```bash
pnpm --filter @fscc/room test        # Vitest: the room against a made-up database and storage
pnpm --filter @fscc/room typecheck
pnpm --filter @fscc/room dev         # wrangler dev on http://127.0.0.1:8787, needs .dev.vars
pnpm --filter @fscc/room run deploy  # wrangler deploy, needs a Cloudflare sign-in or token
```

## Running it beside the local stack

```bash
supabase start
cp apps/room/.dev.vars.example apps/room/.dev.vars   # then paste ANON_KEY from `supabase status -o env`
pnpm --filter @fscc/room dev
```

Then add `VITE_ROOM_URL=http://127.0.0.1:8787` to `apps/web/.env.local`. Without that line the web app shows no board count and never calls the Worker.

## What's where

| File | What |
| --- | --- |
| `src/room.ts` | `MeetupRoom`: the room itself, with no Cloudflare in it. It reads the night from the database before every tap, applies the rule from `packages/rules` (`casual-room.ts`, `casual-taps.ts`), writes the games the tap made or ended, and keeps the rest in storage. |
| `src/object.ts` | `MeetupRoomObject`: the Durable Object around it. Storage, the alarm, and the open screens' WebSockets. |
| `src/supabase.ts` | The three database functions it calls: `casual_room_me` with the member's own sign-in, `casual_room_state` and `casual_room_write` with that sign-in and the Worker's own key. |
| `src/index.ts` | The routes: `GET /rooms/<event>` (the room, or a WebSocket that is sent it after every change) and `POST /rooms/<event>/taps`, `/undo` and `/sync`. |

## Rules for changing it

- **The rule is not here.** Who is paired, the limits and what a tap may do are in `packages/rules`, with tests there. This package is the plumbing.
- **The database is asked first.** Check-ins, the board count, bans and closing live in Postgres, so every tap starts by reading `casual_room_state`. The room never trusts what it remembers about who is there.
- **A game is written before it is shown.** A change that makes or ends a game is kept as pending, written with `casual_room_write`, which takes the same games twice without harm, and only then becomes the room. A write that fails leaves the room as it was.
- **Nothing is kept afterwards.** The room forgets itself when the meetup stops finding games, and an alarm clears it 12 hours after its last change whatever happened. Don't add anything that has to outlive the meetup: that belongs in Postgres, behind a migration.
- **The Worker holds no key to the whole database.** It asks the database with the sign-in of the member it is answering, plus `ROOM_KEY`, a secret of its own that opens only `casual_room_state` and `casual_room_write`. The project's Vault keeps that key's hash, and no table does. Anything the Worker needs from the database is a function that checks both.
