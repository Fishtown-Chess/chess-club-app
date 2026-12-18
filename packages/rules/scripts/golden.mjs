// Regenerates src/ladder/__fixtures__/golden-nights.json.
//
// Seven seeded seasons are played through this package: players check in or
// stay away, quads are seated from the ladder, every game gets a random result,
// a tie for first gets a random armageddon pick, and the last night is a finale.
// The fixture records every night's input and the state that followed, so the
// test suite replays it and fails on any change to how a night closes.
//
// The fixture is a snapshot of this package, not of the first prototype of the Ladder
// it was lifted from: docs/the-ladder.md is the reference now, and
// the prototype's tiebreaks and five-player colours are no longer followed.
//
// Run with `pnpm --filter rules golden` after an intended rules change, and
// check the diff before committing it.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { closeNight } from "../src/ladder/night.ts";
import { seatQuads } from "../src/ladder/quads.ts";
import { blackWins, miniScores, rank, scores } from "../src/ladder/rank.ts";
import { emptyRecord } from "../src/season.ts";

/** Small seeded PRNG so the fixture is reproducible. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SCENARIOS = [
  { seed: 1, players: 16, nights: 8, absence: 2 },
  { seed: 2, players: 13, nights: 6, absence: 1 },
  { seed: 3, players: 10, nights: 5, absence: 0 },
  { seed: 4, players: 7, nights: 4, absence: 2 },
  { seed: 5, players: 21, nights: 3, absence: 3 },
  { seed: 6, players: 5, nights: 3, absence: 2 },
  { seed: 7, players: 6, nights: 4, absence: 2 },
];

const game = (g) => ({ r: g.round, w: g.white, b: g.black, res: g.result });
const quadOut = (q) => ({ ids: q.ids, games: q.games.map(game), pick: q.pick ?? null });
const date = (i) => `2026-01-${String(1 + i * 7).padStart(2, "0")}`;

/** How many quads this night had a tie that only "most wins with Black" separated. */
function blackWinTiebreaks(quad) {
  const s = scores(quad);
  const groups = new Map();
  for (const id of quad.ids) (groups.get(s[id]) ?? groups.set(s[id], []).get(s[id])).push(id);
  let n = 0;
  for (const group of groups.values()) {
    const mini = miniScores(quad, group);
    const black = blackWins(quad, group);
    const byMini = new Map();
    for (const id of group) (byMini.get(mini[id]) ?? byMini.set(mini[id], []).get(mini[id])).push(id);
    for (const level of byMini.values()) {
      if (level.length > 1 && new Set(level.map((id) => black[id])).size > 1) n++;
    }
  }
  return n;
}

let blackTies = 0;
let picks = 0;
const scenarios = SCENARIOS.map(({ seed, players, nights, absence }) => {
  const rnd = mulberry32(seed);
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const records = {};
  for (const id of ids) records[id] = emptyRecord();
  let state = { season: 1, settings: { absence }, ladder: ids.slice(), records, nights: [], champions: [] };
  const steps = [];
  for (let i = 0; i < nights; i++) {
    let present = ids.filter(() => rnd() < 0.85);
    if (present.length < 2) present = ids.slice(0, 2);
    const quads = seatQuads(state.ladder, present).map((q) => {
      const games = q.games.map((g) => {
        const x = rnd();
        return { ...g, result: x < 0.4 ? 1 : x < 0.6 ? 0.5 : 0 };
      });
      const quad = { ...q, games };
      blackTies += blackWinTiebreaks(quad);
      const r = rank(quad);
      if (r.needPick) {
        picks++;
        quad.pick = r.top[Math.floor(rnd() * r.top.length)];
      }
      return quad;
    });
    const input = { date: date(i), finale: i === nights - 1, quads };
    const { state: next, night } = closeNight(state, input);
    steps.push({
      input: { date: input.date, finale: input.finale, quads: quads.map(quadOut) },
      ladderAfter: next.ladder,
      night: { ...night, quads: night.quads.map((q) => ({ ...q, games: q.games.map(game) })) },
      playersAfter: next.records,
      championsAfter: next.champions,
    });
    state = next;
  }
  return { name: `seed ${seed}: ${players} players, ${nights} nights, absence ${absence}`, absence, ids, steps };
});

const totalNights = scenarios.reduce((n, s) => n + s.steps.length, 0);
const out = {
  generatedFrom: "packages/rules/scripts/golden.mjs (this package), seeded mulberry32",
  summary: { nights: totalNights, armageddonPicks: picks, tiesSettledByWinsWithBlack: blackTies },
  scenarios,
};
const target = join(dirname(fileURLToPath(import.meta.url)), "../src/ladder/__fixtures__/golden-nights.json");
writeFileSync(target, JSON.stringify(out) + "\n");
console.log(`wrote ${target}: ${totalNights} nights, ${picks} armageddon picks, ${blackTies} ties settled by wins with Black`);
