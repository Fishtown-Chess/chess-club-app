import { describe, expect, it } from "vitest";
import type { Game, GameResult, PlayerId } from "../types.ts";
import { emptyRecord, perGameScoring, type SeasonRecord } from "../season.ts";
import { closeNight, startNewSeason, type LadderState, type NightInput } from "./night.ts";
import { rounds, seatQuads, type Quad } from "./quads.ts";
import golden from "./__fixtures__/golden-nights.json";

function state(ladder: PlayerId[], absence = 2): LadderState {
  const records: Record<PlayerId, SeasonRecord> = {};
  for (const id of ladder) records[id] = emptyRecord();
  return { season: 1, settings: { absence }, ladder, records, nights: [], champions: [] };
}

/** Decide every game in a quad so that seating order is also finishing order (higher seat beats lower). */
function sweep(quad: Quad, flip: PlayerId[] = []): Quad {
  const seat = new Map(quad.ids.map((id, i) => [id, i]));
  const games = quad.games.map((g): Game => {
    const w = seat.get(g.white)!;
    const b = seat.get(g.black)!;
    let result: GameResult = w < b ? 1 : 0;
    if (flip.includes(g.white) || flip.includes(g.black)) result = (1 - result) as GameResult;
    return { ...g, result };
  });
  return { ...quad, games };
}

function night(quads: Quad[], finale = false, date = "2026-03-01"): NightInput {
  return { date, quads, finale };
}

const sixteen = Array.from({ length: 16 }, (_, i) => `p${i + 1}`);

describe("closeNight", () => {
  it("swaps each quad winner with the last place of the quad above (the-ladder.md: moving up and down)", () => {
    const s = state(sixteen);
    const quads = seatQuads(s.ladder, s.ladder).map((q) => sweep(q));
    const { state: next, night: rec } = closeNight(s, night(quads));
    // In every quad the top seat won and the bottom seat lost, so winners of quads 2-4 move up one quad
    // and last places of quads 1-3 move down one quad. Everyone else stays put.
    expect(next.ladder).toEqual([
      "p1", "p2", "p3", "p5",
      "p4", "p6", "p7", "p9",
      "p8", "p10", "p11", "p13",
      "p12", "p14", "p15", "p16",
    ]);
    expect(rec.ups).toEqual(["p5", "p9", "p13"]);
    expect(rec.downs).toEqual(["p4", "p8", "p12"]);
    expect(rec.drops).toEqual([]);
    expect(rec.champion).toBeNull();
    expect(rec.n).toBe(1);
    expect(rec.quads.map((q) => q.order)).toEqual([
      ["p1", "p2", "p3", "p4"],
      ["p5", "p6", "p7", "p8"],
      ["p9", "p10", "p11", "p12"],
      ["p13", "p14", "p15", "p16"],
    ]);
    expect(rec.quads[0]!.scores).toEqual({ p1: 3, p2: 2, p3: 1, p4: 0 });
  });

  it("keeps absent players in place and only reshuffles the ladder slots of those who played", () => {
    const s = state(["a", "b", "c", "d", "e", "f", "g", "h", "i"], 0);
    const present = ["a", "c", "d", "e", "f", "g", "h", "i"]; // b is away
    const quads = seatQuads(s.ladder, present);
    expect(quads.map((q) => q.ids)).toEqual([["a", "c", "d", "e"], ["f", "g", "h", "i"]]);
    // In quad 1 'e' (bottom seat) wins everything; in quad 2 'i' wins everything.
    const { state: next, night: rec } = closeNight(s, night([sweep(quads[0]!, ["e"]), sweep(quads[1]!, ["i"])]));
    // Quad 1 order: e, a, c, d. Quad 2 order: i, f, g, h. Swap d (last of 1) with i (winner of 2).
    expect(rec.quads.map((q) => q.order)).toEqual([["e", "a", "c", "d"], ["i", "f", "g", "h"]]);
    expect(next.ladder).toEqual(["e", "b", "a", "c", "i", "d", "f", "g", "h"]);
    expect(rec.ups).toEqual(["i"]);
    expect(rec.downs).toEqual(["d"]);
  });

  it("awards season points per game, 10 / 6 / 2 (the-ladder.md: the season)", () => {
    const s = state(["a", "b", "c", "d", "e", "f", "g", "h"]);
    const quads = seatQuads(s.ladder, s.ladder).map((q) => sweep(q));
    const { state: next } = closeNight(s, night(quads));
    // Three wins 30, two wins and a loss 22, one win and two losses 14, three losses 6.
    expect(next.records.a!.pts).toBe(30);
    expect(next.records.b!.pts).toBe(22);
    expect(next.records.c!.pts).toBe(14);
    expect(next.records.d!.pts).toBe(6);
    // Quad 2 scores the same way; the quad you play in makes no difference.
    expect(next.records.e!.pts).toBe(30);
    expect(next.records.f!.pts).toBe(22);
    expect(next.records.g!.pts).toBe(14);
    expect(next.records.h!.pts).toBe(6);
    expect(next.records.a).toMatchObject({ nights: 1, w: 3, d: 0, l: 0, quadWins: 1, q1: 1, miss: 0 });
    expect(next.records.d).toMatchObject({ nights: 1, w: 0, d: 0, l: 3, quadWins: 0, q1: 1 });
    expect(next.records.e).toMatchObject({ nights: 1, w: 3, quadWins: 1, q1: 0 });
  });

  it("records draws for both players", () => {
    const s = state(["a", "b", "c", "d"]);
    const quad: Quad = { ids: s.ladder, games: rounds(s.ladder).map((g) => ({ ...g, result: 0.5 })), pick: "b" };
    const { state: next, night: rec } = closeNight(s, night([quad]));
    for (const id of s.ladder) expect(next.records[id]).toMatchObject({ w: 0, d: 3, l: 0, nights: 1, pts: 18 });
    expect(rec.quads[0]!.order).toEqual(["b", "a", "c", "d"]);
    expect(next.records.b!.quadWins).toBe(1);
  });

  it("accumulates one player's points across nights", () => {
    let s = state(["a", "b", "c", "d"]);
    // Night 1: a wins. Night 2: d wins, a last. Night 3: a second.
    const n1 = seatQuads(s.ladder, s.ladder).map((q) => sweep(q));
    s = closeNight(s, night(n1, false, "2026-03-01")).state;
    const n2 = seatQuads(s.ladder, s.ladder).map((q) => sweep(q, ["d"]));
    s = closeNight(s, night(n2, false, "2026-03-08")).state;
    expect(s.nights.map((n) => n.n)).toEqual([1, 2]);
    expect(s.nights[1]!.quads[0]!.order).toEqual(["d", "a", "b", "c"]);
    // Only one quad, so nobody moves between quads, but the ladder reflects finishing order.
    expect(s.ladder).toEqual(["d", "a", "b", "c"]);
    expect(s.records.a!.pts).toBe(30 + 22);
    expect(s.records.d!.pts).toBe(6 + 30);
    expect(s.records.a!.nights).toBe(2);
  });

  it("drops a player one quad (four places) after the configured run of missed weeks (FAQ: what if I miss a week)", () => {
    let s = state(["a", "b", "c", "d", "e", "f", "g", "h"], 2);
    const present = ["b", "c", "d", "e", "f", "g", "h"];
    const play = () => seatQuads(s.ladder, present).map((q) => sweep(q));
    const first = closeNight(s, night(play(), false, "2026-03-01"));
    expect(first.night.drops).toEqual([]);
    expect(first.state.records.a!.miss).toBe(1);
    expect(first.state.ladder[0]).toBe("a");
    s = first.state;
    const second = closeNight(s, night(play(), false, "2026-03-08"));
    expect(second.night.drops).toEqual(["a"]);
    expect(second.state.records.a!.miss).toBe(2);
    expect(second.state.ladder.indexOf("a")).toBe(4);
    s = second.state;
    // Third miss: no drop (2 does not divide 3). Fourth: drops again.
    const third = closeNight(s, night(play(), false, "2026-03-15"));
    expect(third.night.drops).toEqual([]);
    const fourth = closeNight(third.state, night(seatQuads(third.state.ladder, present).map((q) => sweep(q)), false, "2026-03-22"));
    expect(fourth.night.drops).toEqual(["a"]);
    expect(fourth.state.records.a!.miss).toBe(4);
  });

  it("drops every missed week when absence is 1, never when it is 0, and caps at the bottom", () => {
    const quick = state(["a", "b", "c", "d", "e"], 1);
    const r1 = closeNight(quick, night(seatQuads(quick.ladder, ["a", "b", "c", "d"]).map((q) => sweep(q))));
    expect(r1.night.drops).toEqual(["e"]);
    expect(r1.state.ladder).toEqual(["a", "b", "c", "d", "e"]); // already last; stays last
    const r2 = closeNight(quick, night(seatQuads(quick.ladder, ["b", "c", "d", "e"]).map((q) => sweep(q))));
    expect(r2.night.drops).toEqual(["a"]);
    expect(r2.state.ladder).toEqual(["b", "c", "d", "e", "a"]);

    const never = state(["a", "b", "c", "d", "e"], 0);
    const r3 = closeNight(never, night(seatQuads(never.ladder, ["b", "c", "d", "e"]).map((q) => sweep(q))));
    expect(r3.night.drops).toEqual([]);
    expect(r3.state.records.a!.miss).toBe(1);
  });

  it("resets the missed-week count when a player returns", () => {
    const s = state(["a", "b", "c", "d", "e"], 2);
    s.records.a!.miss = 1;
    const r = closeNight(s, night(seatQuads(s.ladder, s.ladder.slice(0, 4)).map((q) => sweep(q))));
    expect(r.state.records.a!.miss).toBe(0);
    expect(r.state.records.e!.miss).toBe(1);
  });

  it("names the Quad 1 winner champion on the finale (the-ladder.md: the last night is a small finale)", () => {
    const s = state(["a", "b", "c", "d", "e", "f", "g", "h"]);
    const quads = seatQuads(s.ladder, s.ladder).map((q) => sweep(q, ["c"]));
    const { state: next, night: rec } = closeNight(s, night(quads, true));
    expect(rec.quads[0]!.order[0]).toBe("c");
    expect(rec.champion).toBe("c");
    expect(next.champions).toEqual([{ season: 1, id: "c" }]);
  });

  it("refuses to close with an unsettled tie for first or an unplayed game", () => {
    const s = state(["a", "b", "c", "d"]);
    const drawn: Quad = { ids: s.ladder, games: rounds(s.ladder).map((g) => ({ ...g, result: 0.5 })), pick: null };
    expect(() => closeNight(s, night([drawn]))).toThrow(/tied for first/);
    const partial = sweep(seatQuads(s.ladder, s.ladder)[0]!);
    partial.games[5]!.result = null;
    expect(() => closeNight(s, night([partial]))).toThrow(/unplayed/);
  });

  it("does not modify its input and numbers nights within the season", () => {
    const s = state(["a", "b", "c", "d"]);
    s.nights.push({ n: 3, season: 0, date: "2025-12-01", quads: [], ups: [], downs: [], drops: [], champion: null });
    const copy = JSON.parse(JSON.stringify(s)) as LadderState;
    const quads = seatQuads(s.ladder, s.ladder).map((q) => sweep(q));
    const { state: next, night: rec } = closeNight(s, night(quads));
    expect(s).toEqual(copy);
    expect(rec.n).toBe(1);
    expect(next.nights).toHaveLength(2);
    expect(next.nights[1]).toBe(rec);
  });

  it("creates a record for a player who has none and takes a pluggable scoring rule", () => {
    const s = state(["a", "b", "c", "d"]);
    delete s.records.c;
    const quads = seatQuads(s.ladder, s.ladder).map((q) => sweep(q));
    const { state: next } = closeNight(s, night(quads), { scoring: perGameScoring({ win: 100, draw: 50, loss: 10 }) });
    expect(next.records.a).toMatchObject({ pts: 300, nights: 1, w: 3 });
    expect(next.records.b!.pts).toBe(210);
    expect(next.records.c).toMatchObject({ pts: 120, nights: 1, w: 1, l: 2 });
    expect(next.records.d!.pts).toBe(30);
  });

  it("handles a night with two players and a night with nobody", () => {
    const two = state(["a", "b"]);
    const q = seatQuads(two.ladder, two.ladder)[0]!;
    q.games[0]!.result = 1;
    q.games[1]!.result = 0;
    const r = closeNight(two, night([q]));
    expect(r.night.quads[0]!.order).toEqual(["a", "b"]);
    expect(r.state.records.a!.pts).toBe(20);
    const none = closeNight(state(["a", "b"], 0), night([], true));
    expect(none.night.champion).toBeNull();
    expect(none.state.champions).toEqual([]);
    expect(none.state.ladder).toEqual(["a", "b"]);
  });
});

describe("startNewSeason", () => {
  it("bumps the season, zeroes every record and keeps the ladder, nights and champions", () => {
    const s = state(["a", "b", "c", "d"]);
    const played = closeNight(s, night(seatQuads(s.ladder, s.ladder).map((q) => sweep(q)), true)).state;
    const next = startNewSeason(played);
    expect(next.season).toBe(2);
    expect(next.ladder).toEqual(played.ladder);
    expect(next.nights).toEqual(played.nights);
    expect(next.champions).toEqual(played.champions);
    for (const id of s.ladder) expect(next.records[id]).toEqual(emptyRecord());
    expect(played.season).toBe(1);
    expect(played.records.a!.pts).toBe(30);
    // Nights restart at 1 in the new season.
    const again = closeNight(next, night(seatQuads(next.ladder, next.ladder).map((q) => sweep(q))));
    expect(again.night.n).toBe(1);
    expect(again.night.season).toBe(2);
  });
});

describe("golden nights (scripts/golden.mjs)", () => {
  it("exercises armageddon picks and ties settled by wins with Black", () => {
    expect(golden.summary.nights).toBe(golden.scenarios.reduce((n, s) => n + s.steps.length, 0));
    expect(golden.summary.armageddonPicks).toBeGreaterThan(0);
    expect(golden.summary.tiesSettledByWinsWithBlack).toBeGreaterThan(0);
  });

  type FixtureGame = { r: number; w: string; b: string; res: number | null };
  const game = (g: FixtureGame): Game => ({ round: g.r, white: g.w, black: g.b, result: g.res as GameResult | null });

  for (const scenario of golden.scenarios) {
    it(scenario.name, () => {
      let s = state(scenario.ids, scenario.absence);
      for (const step of scenario.steps) {
        const quads: Quad[] = step.input.quads.map((q) => ({ ids: q.ids, games: q.games.map(game), pick: q.pick }));
        const { state: next, night: rec } = closeNight(s, { date: step.input.date, finale: step.input.finale, quads });
        expect(next.ladder).toEqual(step.ladderAfter);
        expect(next.records).toEqual(step.playersAfter);
        expect(next.champions).toEqual(step.championsAfter);
        expect(rec).toEqual({
          ...step.night,
          quads: step.night.quads.map((q) => ({ ...q, games: q.games.map(game) })),
        });
        s = next;
      }
    });
  }
});
