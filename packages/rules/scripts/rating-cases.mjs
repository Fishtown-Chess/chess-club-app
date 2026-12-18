// Regenerates src/__fixtures__/rating-cases.json.
//
// The club rating formula (Glicko-2) lives in two places: `glicko2.ts` and
// the rating trigger in the database (SQL). This file writes the cases both are tested
// against, so they cannot drift apart without a test failing on one side.
//
// The formula is written out again here on purpose, in the plainest way, without importing
// the package, straight from Glickman's "Example of the Glicko-2 system". If the package and
// this script ever disagree, the Vitest suite fails and a person decides which one is right.
//
// Each case is [rating, deviation, volatility, idleWeeks, opponentRating, opponentDeviation,
// score, newRating, newDeviation, newVolatility]: one player who has missed `idleWeeks` empty
// rating periods, then plays one game against an opponent as they stand. The results are
// floating point, so both sides compare them to a tolerance.
//
// The same list is written into supabase/tests/13_club_rating_formula.sql, between its two
// markers, because a pgTAP test cannot read a file. A Vitest test fails if the two copies differ.
//
// Run with `pnpm --filter rules rating-cases` after an intended change to the formula, and check
// the diff before committing it.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCALE = 173.7178;
const TAU = 0.75;
const EPSILON = 0.000001;
const FLOOR = 100;
const MAX_DEVIATION = 350;

function rate(rating, deviation, volatility, idleWeeks, opponentRating, opponentDeviation, score) {
  // Idle weeks: the deviation grows by one empty period each, up to the cap.
  let phi = deviation / SCALE;
  if (idleWeeks > 0) phi = Math.min(Math.sqrt(phi ** 2 + idleWeeks * volatility ** 2) * SCALE, MAX_DEVIATION) / SCALE;

  // Step 2: onto the Glicko-2 scale.
  const mu = (rating - 1500) / SCALE;
  const muJ = (opponentRating - 1500) / SCALE;
  const phiJ = opponentDeviation / SCALE;

  // Step 3: v. Step 4: delta.
  const gJ = 1 / Math.sqrt(1 + (3 * phiJ ** 2) / Math.PI ** 2);
  const e = 1 / (1 + Math.exp(-gJ * (mu - muJ)));
  const v = 1 / (gJ ** 2 * e * (1 - e));
  const delta = v * gJ * (score - e);

  // Step 5: the new volatility.
  const a = Math.log(volatility ** 2);
  const f = (x) =>
    (Math.exp(x) * (delta ** 2 - phi ** 2 - v - Math.exp(x))) / (2 * (phi ** 2 + v + Math.exp(x)) ** 2) - (x - a) / TAU ** 2;
  let A = a;
  let B;
  if (delta ** 2 > phi ** 2 + v) {
    B = Math.log(delta ** 2 - phi ** 2 - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k = k + 1;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > EPSILON) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA = fA / 2;
    }
    B = C;
    fB = fC;
  }
  const newVolatility = Math.exp(A / 2);

  // Steps 6 to 8.
  const phiStar = Math.sqrt(phi ** 2 + newVolatility ** 2);
  const newPhi = 1 / Math.sqrt(1 / phiStar ** 2 + 1 / v);
  const newMu = mu + newPhi ** 2 * gJ * (score - e);

  // The club's floor and cap.
  const lowest = rating < FLOOR ? rating : FLOOR;
  const newRating = Math.max(newMu * SCALE + 1500, lowest);
  const newDeviation = Math.min(newPhi * SCALE, MAX_DEVIATION);
  return [newRating, newDeviation, newVolatility].map((x) => Number(x.toPrecision(15)));
}

// Players: a newcomer on each start, a settling player, regulars, someone near the floor and
// someone seeded below it, and an erratic player.
const players = [
  [400, 350, 0.09],
  [1200, 200, 0.09],
  [640, 180, 0.09],
  [900, 80, 0.09],
  [1500, 75, 0.06],
  [1850, 60, 0.09],
  [110, 120, 0.09],
  [60, 350, 0.09],
  [1100, 90, 0.2],
];
// Opponents: a newcomer, a settled regular, a strong regular, and someone near the floor.
const opponents = [
  [400, 350],
  [900, 80],
  [1700, 60],
  [120, 150],
];
// Idle weeks: played last week, missed one, away about a season, and away long enough to hit the cap.
const idle = [0, 1, 12, 400];

const cases = [];
for (const [rating, deviation, volatility] of players) {
  for (const [opponentRating, opponentDeviation] of opponents) {
    for (const score of [1, 0.5, 0]) {
      for (const idleWeeks of idle) {
        // Every idle length for the regular; the rest only fresh, to keep the list readable.
        if (idleWeeks > 0 && rating !== 900) continue;
        const args = [rating, deviation, volatility, idleWeeks, opponentRating, opponentDeviation, score];
        cases.push([...args, ...rate(...args)]);
      }
    }
  }
}

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "src", "__fixtures__", "rating-cases.json");
const list = "[\n" + cases.map((c) => "  " + JSON.stringify(c)).join(",\n") + "\n]";
writeFileSync(out, list + "\n");
console.log(`Wrote ${cases.length} cases to ${out}`);

const sqlTest = join(here, "..", "..", "..", "supabase", "tests", "13_club_rating_formula.sql");
const sql = readFileSync(sqlTest, "utf8");
const block = /(-- rating-cases:begin\n\$cases\$\n)[\s\S]*?(\n\$cases\$\n-- rating-cases:end)/;
if (!block.test(sql)) throw new Error(`No rating-cases markers in ${sqlTest}`);
writeFileSync(sqlTest, sql.replace(block, (_, begin, end) => begin + list + end));
console.log(`Wrote the same cases into ${sqlTest}`);
