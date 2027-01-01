# @fscc/rules

The rules of play as pure TypeScript: pairing, standings and tiebreaks, season points, the club rating, and the Ladder for later. No React, no Supabase, no DOM. The same source runs in the edge functions (Deno), the web app and the demo (Vite), and Vitest, so the server and the browser agree by construction. Every module's header and every export's doc comment say what it does; this file is how to work on it.

```bash
pnpm --filter rules test          # Vitest with coverage; fails below 100%
pnpm --filter rules typecheck
pnpm --filter rules golden        # regenerate the Ladder's golden nights
pnpm --filter rules rating-cases  # regenerate the shared rating cases
```

## Rules for changing it

- **Tests come with every change, and coverage stays at 100%** for functions, lines, statements and branches.
- **Imports name their `.ts` files** (`./swiss/pairing.ts`) so Deno can load the source directly. Edge functions import `../../../packages/rules/src/index.ts`.
- **`src/index.ts` exports only what something outside the package uses** (the web app, the edge functions, the browser tests). Tests and scripts import the module itself. When a caller needs another name, add it to the index then.
- **Two runtime dependencies**, `@echecs/swiss` and its peer `@echecs/tournament`, pinned exactly and imported only in `swiss/pairing.ts`. `supabase/functions/deno.json` pins the same version; change both together. When upgrading, read the package's `.d.ts`, not its README, which describes an older API.
- **Some rules exist twice, on purpose,** because the database decides and the browser previews:
  - The Glicko-2 formula (`glicko2.ts`) is also in SQL. Both are tested against `src/__fixtures__/rating-cases.json` (144 cases, written by `scripts/rating-cases.mjs` without importing the package). Change both in one PR and regenerate.
  - Casual pairing (`casual.ts`) mirrors `pair_casual_night()`; `supabase/tests/53_a_casual_night.sql` uses the same eight players. `seatLateArrivals()` mirrors `seat_late_arrivals()`, with the arrivals of `89_a_late_arrival_at_a_casual_night_gets_a_board.sql`.
  - Requested-bye limits (`swiss/byes.ts`) mirror `request_bye()`; the database is the one that decides.
  - A season's trophies and awards (`season-awards.ts`) mirror `award_season()`, which decides; the demo runs this copy. `supabase/tests/94_trophies_for_a_seasons_top_three.sql` and `95_the_season_awards.sql` use the same table and the same season.
- **The edge functions' answers are typed in `functions.ts`**, which the web app imports too, so the two sides can't drift without failing typecheck.

## What's where

| Module | What |
| --- | --- |
| `swiss/pairing.ts` | `pairSwissRound()`: the next round's boards and bye. Seeds by rating then id; first bye of a night scores a point, a second only when unavoidable; rematches in small rooms when the engine gives up; accelerated pairings in rounds 1 and 2 when the night asks. |
| `swiss/round-robin.ts` | `pairNightRound()` and `roundRobinStatus()`: a small Swiss night paired from a round robin schedule. |
| `swiss/byes.ts` | Requested byes: which rounds a player may ask to sit out (any unpaired round, zero points). |
| `swiss/readiness.ts` | `pairingReadiness()`, `closingReadiness()`: what holds up the next round or closing. Used by `night-status`, `pair-round` and the demo. |
| `swiss/standings.ts` | `swissStandings()`, `swissNightResults()`: the table, tiebreaks and season points. |
| `swiss/settings.ts` | Rounds (default 5, max 9), time controls, and whether a night is accelerated. |
| `swiss/sections.ts` | A night in two rating sections: the split, who is in which section, `pairSectionedRound()` pairing each as a Swiss of its own, and `sectionedNightResults()` tabling each. |
| `casual.ts` | `pairCasualNight()`. |
| `casual-room.ts` | A social meetup that keeps finding games: the room, `findMeAGame()` and the other moves, each answering a new room. The only copy of this rule: the meetup rooms' Worker (`apps/room`) and the demo both run it. |
| `casual-taps.ts` | The taps as whoever holds the room answers them: `playerTap()`, `organizerTap()` and `takeBack()` for "Undo", with the code for a tap that is refused. |
| `time-odds.ts` | `timeOddsFor()`: suggests time odds when two paired players are far apart. A suggestion only. |
| `glicko2.ts` | The club rating: one game, idle weeks, starting points, a full replay. |
| `season.ts` | Season scoring rules: 10 a win, 6 a draw, 2 a loss. |
| `season-awards.ts` | `seasonPodium()` and `seasonAwards()`: a season's top three and its four awards (each for a player with at least 15 rated games in the season), for the demo. |
| `functions.ts` | The edge functions' answer types and error codes. |
| `club.ts` | `Club`: a club's name, contact address, time zone and site. Nothing here knows which club it is for; whatever tells a time or prints a name takes the club as an argument. |
| `calendar.ts` | A night in a calendar: the `.ics` file, the player's feed, the Google Calendar link, and the night's format line. The web's "Add to calendar" and the `calendar` and `send-emails` functions build every entry with it. |
| `calendar-email.ts` | The four calendar emails' subject, text and HTML, for `send-emails` and the demo. |
| `ladder/` | The Ladder format (quads, ranking, tiers, closing a night), from `docs/the-ladder.md`. Its round robin, `rounds()`, is what `swiss/round-robin.ts` pairs from. |
| `ladder/seating.ts`, `ladder/closing.ts` | A Ladder night as the server holds it: `seatLadderNight()` seats from the ladder and club ratings, `ladderBoards()` numbers the games; `ladderQuadTables()`, `ladderClosingReadiness()` and `closeLadderNight()` close it with `rank()` and `closeNight()`. Used by `seat-quads`, `close-night` and `night-status`. |

## Tiebreaks, in plain words

The order `swissStandings()` uses, and the wording the standings screen can show. It is US Chess rule 34E's default for a Swiss, then the result between the tied players:

1. **Points.** A win, or your first free round of the night, is 1; a draw a half. A second free round, a round you asked to sit out, or one you weren't there for scores nothing.
2. **Your opponents' points, leaving out the least telling one** (Modified Median, 34E1): the lowest if you scored more than half, the highest if less, both if exactly half; two at each end from nine rounds.
3. **Your opponents' points, all of them** (Solkoff, 34E2).
4. **Your running score after each round, added up** (Cumulative, 34E3), so points scored earlier count for more.
5. **Your opponents' Cumulative, added up** (Cumulative of Opposition, 34E9).
6. **The games between the players still level** (34E5): wins minus losses among them.

Players still level share a place, and the next place is skipped. A round without a game (a bye, a requested bye, a forfeit either way, a round you weren't there for) counts a half in your score as your opponents' tiebreaks see it, and an opponent who scored nothing in yours (34E1); Cumulative takes back the point it scored, if it scored one (34E3). `swissStandings()` documents exactly how.

## The Ladder's reference

`docs/the-ladder.md` is the written rules, and the tests quote the sections they check. `src/ladder/__fixtures__/golden-nights.json` replays 33 nights across seven seasons; after an intended rules change, run `pnpm --filter rules golden` and review the diff before committing.
