import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import cases from "./__fixtures__/rating-cases.json";
import {
  DEFAULT_INITIAL_RATING,
  glickoGame,
  glickoPeriod,
  idlePeriods,
  inflate,
  initialGlicko,
  INITIAL_DEVIATION,
  INITIAL_VOLATILITY,
  isProvisional,
  MAX_DEVIATION,
  PROVISIONAL_DEVIATION,
  RATING_FLOOR,
  rateGame,
  replayClubRatings,
  SEEDED_DEVIATION,
  shownRating,
  TAU,
  type ClubRating,
  type Glicko,
  type TimedGame,
} from "./glicko2.ts";
import type { GameResult } from "./types.ts";

// The clock the club's days are read on in these cases: Rookwood's.
const ZONE = "America/New_York";
const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const regular = (rating: number, deviation = 80): Glicko => ({ rating, deviation, volatility: INITIAL_VOLATILITY });

describe("the settings", () => {
  it("are the ones the club agreed", () => {
    expect(DEFAULT_INITIAL_RATING).toBe(400);
    expect(INITIAL_DEVIATION).toBe(350);
    expect(SEEDED_DEVIATION).toBe(200);
    expect(MAX_DEVIATION).toBe(350);
    expect(INITIAL_VOLATILITY).toBe(0.09);
    expect(TAU).toBe(0.75);
    expect(PROVISIONAL_DEVIATION).toBe(110);
    expect(RATING_FLOOR).toBe(100);
  });

  it("start a blank rating at 400 ± 350, and an outside rating there ± 200", () => {
    expect(initialGlicko(null)).toEqual({ rating: 400, deviation: 350, volatility: 0.09 });
    expect(initialGlicko(1180)).toEqual({ rating: 1180, deviation: 200, volatility: 0.09 });
  });

  it("call a rating provisional while its deviation is above 110", () => {
    expect(isProvisional(350)).toBe(true);
    expect(isProvisional(110.01)).toBe(true);
    expect(isProvisional(110)).toBe(false);
    expect(isProvisional(75)).toBe(false);
  });

  it("show a rating as a whole number", () => {
    expect(shownRating(562.43)).toBe(562);
    expect(shownRating(562.5)).toBe(563);
  });
});

describe("glickoPeriod", () => {
  it("reproduces Glickman's worked example", () => {
    // "Example of the Glicko-2 system", with his τ of 0.5: 1500 ± 200 plays 1400 ± 30 (win),
    // 1550 ± 100 (loss) and 1700 ± 300 (loss) in one period, and ends at 1464.06 ± 151.52, σ 0.05999.
    const after = glickoPeriod(
      { rating: 1500, deviation: 200, volatility: 0.06 },
      [
        { rating: 1400, deviation: 30, score: 1 },
        { rating: 1550, deviation: 100, score: 0 },
        { rating: 1700, deviation: 300, score: 0 },
      ],
      0.5,
    );
    expect(after.rating).toBeCloseTo(1464.06, 1);
    expect(after.deviation).toBeCloseTo(151.52, 1);
    expect(after.volatility).toBeCloseTo(0.05999, 4);
  });

  it("only grows the deviation in a period with no games", () => {
    const after = glickoPeriod({ rating: 1500, deviation: 200, volatility: 0.06 }, []);
    expect(after.rating).toBe(1500);
    expect(after.volatility).toBe(0.06);
    expect(after.deviation).toBeCloseTo(Math.sqrt((200 / 173.7178) ** 2 + 0.06 ** 2) * 173.7178, 9);
  });

  it("widens the volatility search step by step when τ is large and the player erratic", () => {
    // Only a τ far outside the paper's range needs more than one step; the result is still sane.
    const after = glickoPeriod({ rating: 1500, deviation: 50, volatility: 50 }, [{ rating: 1500, deviation: 50, score: 0.5 }], 3);
    expect(after.rating).toBeCloseTo(1500, 9);
    expect(after.volatility).toBeGreaterThan(0);
    expect(Number.isFinite(after.deviation)).toBe(true);
  });

  it("takes the large-surprise branch of the volatility search when a result is far off", () => {
    // A settled player losing to someone far weaker: delta² is bigger than φ² + v.
    const after = glickoPeriod({ rating: 2000, deviation: 30, volatility: 0.06 }, [{ rating: 400, deviation: 30, score: 0 }]);
    expect(after.volatility).toBeGreaterThan(0.06);
    expect(after.rating).toBeLessThan(2000);
  });
});

describe("glickoGame", () => {
  it("moves a newcomer far and the regular they beat a little", () => {
    const newcomer = initialGlicko(null);
    const reg = regular(900);
    const up = glickoGame(newcomer, reg, 1);
    const down = glickoGame(reg, newcomer, 0);
    expect(shownRating(up.rating)).toBe(934);
    expect(shownRating(down.rating)).toBe(878);
    expect(up.deviation).toBeLessThan(newcomer.deviation);
  });

  it("settles a newcomer within about three nights", () => {
    // Alternating wins and losses against settled 1000s, a surprise every game for a player starting
    // at 400: still provisional after one night of five, settled after three.
    let player = initialGlicko(null);
    for (let game = 0; game < 15; game++) {
      player = glickoGame(player, regular(1000, 60), (game % 2) as GameResult);
      if (game === 4) expect(isProvisional(player.deviation)).toBe(true);
    }
    expect(isProvisional(player.deviation)).toBe(false);
  });

  it("never takes a rating below the floor of 100", () => {
    const after = glickoGame({ rating: 110, deviation: 120, volatility: 0.09 }, regular(120, 150), 0);
    expect(after.rating).toBe(100);
  });

  it("does not lift a player seeded below the floor when they lose", () => {
    const after = glickoGame({ rating: 60, deviation: 350, volatility: 0.09 }, initialGlicko(null), 0);
    expect(after.rating).toBe(60);
  });

  it("agrees with every case in the fixture the database is tested against", () => {
    expect(cases.length).toBe(144);
    for (const c of cases) {
      const [rating, deviation, volatility, idle, opponentRating, opponentDeviation, score, r, d, v] = c as [
        number, number, number, number, number, number, GameResult, number, number, number,
      ];
      const player = inflate({ rating, deviation, volatility }, idle);
      const after = glickoGame(player, { rating: opponentRating, deviation: opponentDeviation, volatility: 0.09 }, score);
      expect(after.rating).toBeCloseTo(r, 6);
      expect(after.deviation).toBeCloseTo(d, 6);
      expect(after.volatility).toBeCloseTo(v, 9);
    }
  });

  it("is the same list the database's test carries, so the SQL formula is checked against these cases too", () => {
    // pgTAP cannot read a file, so supabase/tests/13_club_rating_formula.sql holds a copy between
    // two markers. `pnpm --filter rules rating-cases` writes both; this fails if only one changed.
    const sql = readFileSync(new URL("../../../supabase/tests/13_club_rating_formula.sql", import.meta.url), "utf8");
    const copy = /-- rating-cases:begin\n\$cases\$\n([\s\S]*?)\n\$cases\$\n-- rating-cases:end/.exec(sql);
    expect(copy).not.toBeNull();
    expect(JSON.parse(copy![1]!)).toEqual(cases);
  });
});

describe("idle weeks", () => {
  it.each([
    ["spring clock change: two weeks", "2027-03-04T19:00:00-05:00", "2027-03-18T19:00:00-04:00", 1],
    ["spring clock change: three weeks", "2027-03-04T19:00:00-05:00", "2027-03-25T19:00:00-04:00", 2],
    ["fall clock change: two weeks", "2027-11-04T19:00:00-04:00", "2027-11-18T19:00:00-05:00", 1],
    ["fall clock change: three weeks", "2027-11-04T19:00:00-04:00", "2027-11-25T19:00:00-05:00", 2],
    ["meetup starts half an hour earlier", "2026-12-03T19:00:00-05:00", "2026-12-17T18:30:00-05:00", 1],
    ["two games in one week", "2026-12-03T19:00:00-05:00", "2026-12-05T19:00:00-05:00", 0],
    ["exactly one week", "2026-12-03T19:00:00-05:00", "2026-12-10T19:00:00-05:00", 0],
    ["exactly two weeks", "2026-12-03T19:00:00-05:00", "2026-12-17T19:00:00-05:00", 1],
    ["exactly three weeks", "2026-12-03T19:00:00-05:00", "2026-12-24T19:00:00-05:00", 2],
  ])("count local calendar dates for %s", (_name, last, at, expected) => {
    expect(idlePeriods(Date.parse(last), Date.parse(at), ZONE)).toBe(expected);
  });

  it("count the days on the club's own clock, wherever the club is", () => {
    // Both games are on December 3 in Rookwood and in London. The later game, at 1:00 AM UTC
    // on the 17th, is still the 16th in Rookwood, thirteen days on and no week missed, and
    // already the 17th in London, fourteen days on and one week missed.
    const last = Date.parse("2026-12-03T23:30:00Z");
    const at = Date.parse("2026-12-17T01:00:00Z");
    expect(idlePeriods(last, at, ZONE)).toBe(0);
    expect(idlePeriods(last, at, "Europe/London")).toBe(1);
    // The same zone again answers the same: its formatter is kept, not made anew.
    expect(idlePeriods(last, at, "Europe/London")).toBe(1);
  });

  it("count one empty period for each full week missed", () => {
    expect(idlePeriods(null, 0, ZONE)).toBe(0);
    expect(idlePeriods(0, 0, ZONE)).toBe(0); // the same night
    expect(idlePeriods(0, WEEK, ZONE)).toBe(0); // the next week
    expect(idlePeriods(0, WEEK + 3 * DAY, ZONE)).toBe(0);
    expect(idlePeriods(0, 2 * WEEK, ZONE)).toBe(1); // missed one
    expect(idlePeriods(0, 13 * WEEK, ZONE)).toBe(12);
  });

  it("grow the deviation, and never past 350", () => {
    expect(inflate(regular(1200, 60), 0)).toEqual(regular(1200, 60));
    expect(inflate(regular(1200, 60), 12).deviation).toBeCloseTo(80.8, 1);
    expect(inflate(regular(1200, 60), 10_000).deviation).toBe(MAX_DEVIATION);
    expect(inflate(regular(1200, 60), 12).rating).toBe(1200);
  });
});

describe("rateGame", () => {
  const fresh = (outside: number | null): ClubRating => ({ ...initialGlicko(outside), games: 0, lastPlayedAt: null });

  it("rates both sides against each other as they stood before the game, and counts it for both", () => {
    const ann = fresh(1200);
    const bob = fresh(null);
    const next = rateGame(ann, bob, 1, WEEK, ZONE);
    expect(next.white).toEqual({ ...glickoGame(ann, bob, 1), games: 1, lastPlayedAt: WEEK });
    expect(next.black).toEqual({ ...glickoGame(bob, ann, 0), games: 1, lastPlayedAt: WEEK });
  });

  it("gives Black the other side of a draw and of a loss", () => {
    const ann = fresh(1200);
    const bob = fresh(1000);
    expect(rateGame(ann, bob, 0.5, 0, ZONE).black).toMatchObject(glickoGame(bob, ann, 0.5));
    expect(rateGame(ann, bob, 0, 0, ZONE).black).toMatchObject(glickoGame(bob, ann, 1));
  });

  it("grows each side's deviation for its own idle weeks first", () => {
    const ann: ClubRating = { ...regular(1200), games: 5, lastPlayedAt: 0 };
    const bob: ClubRating = { ...regular(1100), games: 9, lastPlayedAt: 10 * WEEK };
    const at = 11 * WEEK;
    const annNow = inflate(ann, 10);
    const next = rateGame(ann, bob, 0, at, ZONE);
    expect(next.white).toEqual({ ...glickoGame(annNow, bob, 0), games: 6, lastPlayedAt: at });
    expect(next.black).toEqual({ ...glickoGame(bob, annNow, 1), games: 10, lastPlayedAt: at });
  });
});

describe("replayClubRatings", () => {
  const games: TimedGame[] = [
    { white: "ann", black: "bob", result: 1, at: 0 },
    { white: "bob", black: "cat", result: 0.5, at: 0 },
    { white: "cat", black: "ann", result: 0, at: WEEK },
  ];

  it("starts unseeded players at 400 ± 350 and counts their games", () => {
    const out = replayClubRatings([games[0]!], ZONE);
    expect(Object.keys(out)).toEqual(["ann", "bob"]);
    expect(out.ann).toMatchObject({ games: 1, lastPlayedAt: 0 });
    expect(out.ann!.rating).toBeGreaterThan(400);
    expect(out.ann!.rating + out.bob!.rating).toBeCloseTo(800, 6); // equal players: the moves mirror
  });

  it("keeps a seeded player who has not played, at their outside rating ± 200", () => {
    expect(replayClubRatings([], ZONE, { ann: 1500, bob: null })).toEqual({
      ann: { rating: 1500, deviation: 200, volatility: 0.09, games: 0, lastPlayedAt: null },
      bob: { rating: 400, deviation: 350, volatility: 0.09, games: 0, lastPlayedAt: null },
    });
  });

  it("matches applying glickoGame() game by game, both sides from the ratings before the game", () => {
    const [ann0, bob0, cat0] = [initialGlicko(1200), initialGlicko(null), initialGlicko(null)];
    const ann1 = glickoGame(ann0, bob0, 1);
    const bob1 = glickoGame(bob0, ann0, 0);
    const bob2 = glickoGame(bob1, cat0, 0.5);
    const cat1 = glickoGame(cat0, bob1, 0.5);
    const cat2 = glickoGame(cat1, ann1, 0);
    const ann2 = glickoGame(ann1, cat1, 1);
    const out = replayClubRatings(games, ZONE, { ann: 1200 });
    expect(out.ann).toEqual({ ...ann2, games: 2, lastPlayedAt: WEEK });
    expect(out.bob).toEqual({ ...bob2, games: 2, lastPlayedAt: 0 });
    expect(out.cat).toEqual({ ...cat2, games: 2, lastPlayedAt: WEEK });
  });

  it("grows a returning player's deviation before their game", () => {
    const back = [{ white: "ann", black: "bob", result: 1 as const, at: 0 }, { white: "ann", black: "cat", result: 1 as const, at: 13 * WEEK }];
    const away = replayClubRatings(back, ZONE, { ann: 1200, cat: 1200 });
    const first = replayClubRatings([back[0]!], ZONE, { ann: 1200 }).ann!;
    const expected = glickoGame(inflate(first, 12), initialGlicko(1200), 1);
    expect(away.ann!.rating).toBeCloseTo(expected.rating, 9);
    expect(away.ann!.deviation).toBeCloseTo(expected.deviation, 9);
  });

  it("is deterministic and depends on order", () => {
    expect(replayClubRatings(games, ZONE)).toEqual(replayClubRatings(games, ZONE));
    expect(replayClubRatings(games.slice().reverse(), ZONE)).not.toEqual(replayClubRatings(games, ZONE));
  });
});
