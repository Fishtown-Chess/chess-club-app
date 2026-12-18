/**
 * Scoring and ranking inside a quad.
 *
 * Lifted from `scores()`, `miniScores()`, `rank()` and `done()` in the Sunday
 * Ladder prototype, with the tiebreaks brought into line with the written rules
 * in docs/the-ladder.md ("Who wins the quad"): head to head, then most wins
 * with Black, then an armageddon game for first place or ladder position for
 * anything else.
 */
import type { Game, PlayerId } from "../types.ts";
import type { Quad } from "./quads.ts";

/** Points per player: win 1, draw 0.5, loss 0. Unplayed games count nothing. */
export function scores(quad: Pick<Quad, "ids" | "games">): Record<PlayerId, number> {
  const s: Record<PlayerId, number> = {};
  for (const id of quad.ids) s[id] = 0;
  for (const g of quad.games) {
    if (g.result == null) continue;
    s[g.white] = (s[g.white] ?? 0) + g.result;
    s[g.black] = (s[g.black] ?? 0) + (1 - g.result);
  }
  return s;
}

/**
 * Head-to-head mini-score: points from games played only among `group`.
 * With two tied players this is simply who won the game between them.
 */
export function miniScores(quad: Pick<Quad, "games">, group: readonly PlayerId[]): Record<PlayerId, number> {
  const set = new Set(group);
  const s: Record<PlayerId, number> = {};
  for (const id of group) s[id] = 0;
  for (const g of quad.games) {
    if (g.result == null || !set.has(g.white) || !set.has(g.black)) continue;
    s[g.white] = s[g.white]! + g.result;
    s[g.black] = s[g.black]! + (1 - g.result);
  }
  return s;
}

/** Games won with the black pieces, per player in `group`. Unplayed games and no-shows count nothing. */
export function blackWins(quad: Pick<Quad, "games">, group: readonly PlayerId[]): Record<PlayerId, number> {
  const set = new Set(group);
  const s: Record<PlayerId, number> = {};
  for (const id of group) s[id] = 0;
  for (const g of quad.games) {
    if (g.result === 0 && !g.forfeit && set.has(g.black)) s[g.black] = s[g.black]! + 1;
  }
  return s;
}

export interface Ranking {
  /** Players from first to last. */
  order: PlayerId[];
  /** Points per player. */
  scores: Record<PlayerId, number>;
  /** Everyone still level on points, head-to-head mini-score and wins with Black with the leader. */
  top: PlayerId[];
  /** True when more than one player is tied for first and no armageddon pick settles it. */
  needPick: boolean;
}

/**
 * Rank a quad, in the order docs/the-ladder.md gives under "Who wins the quad".
 *
 * 1. Points.
 * 2. Head-to-head mini-score among the players tied on points.
 * 3. Most wins with Black.
 * 4. Seating order (ladder position coming into the night) for anything still
 *    level, which is how a tie for last place is settled.
 *
 * A tie for first is special: seating order does not settle it. If the quad
 * carries an armageddon `pick` naming one of the tied players, that player goes
 * first; otherwise `needPick` is true and the organizer must supply one.
 */
export function rank(quad: Quad): Ranking {
  const s = scores(quad);
  const seed: Record<PlayerId, number> = {};
  const byScore = new Map<number, PlayerId[]>();
  const mini: Record<PlayerId, number> = {};
  quad.ids.forEach((id, i) => {
    seed[id] = i;
    const pts = s[id]!;
    const bucket = byScore.get(pts);
    if (bucket) bucket.push(id);
    else byScore.set(pts, [id]);
  });
  for (const group of byScore.values()) {
    const m = miniScores(quad, group);
    for (const id of group) mini[id] = m[id]!;
  }
  const black = blackWins(quad, quad.ids);
  const order = quad.ids
    .slice()
    .sort((a, b) => s[b]! - s[a]! || mini[b]! - mini[a]! || black[b]! - black[a]! || seed[a]! - seed[b]!);
  const leader = order[0];
  const level = (id: PlayerId, other: PlayerId): boolean =>
    s[id] === s[other] && mini[id] === mini[other] && black[id] === black[other];
  const top = leader === undefined ? [] : order.filter((id) => level(id, leader));
  let needPick = false;
  if (top.length > 1) {
    const pick = quad.pick;
    if (pick != null && top.includes(pick)) {
      order.splice(order.indexOf(pick), 1);
      order.unshift(pick);
    } else {
      needPick = true;
    }
  }
  return { order, scores: s, top, needPick };
}

/** True when every game in the quad has a result. */
export function done(quad: Pick<Quad, "games">): boolean {
  return quad.games.every((g: Game) => g.result != null);
}
