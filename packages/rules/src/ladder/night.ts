/**
 * Closing a Ladder night: final quad order, ladder movement, season points,
 * absence drops and the finale champion.
 *
 * Lifted from `closeNight()` in the first prototype of the Ladder, with the state it
 * reads and writes made explicit. Ladder movement, season points and absence
 * drops are the prototype's; the quad order comes from `rank()`, whose
 * tiebreaks follow docs/the-ladder.md.
 */
import type { Game, PlayerId } from "../types.ts";
import { emptyRecord, ladderSeasonScoring, type SeasonRecord, type SeasonScoringRule } from "../season.ts";
import { rank, type Ranking } from "./rank.ts";
import type { Quad } from "./quads.ts";

/** Everything the Ladder needs to remember between nights. */
export interface LadderState {
  season: number;
  settings: {
    /** Drop one quad after this many consecutive missed weeks; 0 never drops. */
    absence: number;
  };
  /** Every active player, top of the ladder first. */
  ladder: PlayerId[];
  /** Season records by player. Players without one are treated as new. */
  records: Record<PlayerId, SeasonRecord>;
  nights: NightRecord[];
  champions: { season: number; id: PlayerId }[];
}

/** What the organizer hands in when the last game is entered. */
export interface NightInput {
  /** ISO date (YYYY-MM-DD). */
  date: string;
  /** Tonight's quads, in ladder order, with every game decided and any armageddon picks set. */
  quads: Quad[];
  /** Season finale: the Quad 1 winner becomes champion. */
  finale: boolean;
}

export interface QuadRecord {
  ids: PlayerId[];
  games: Game[];
  /** Final order, first to last. */
  order: PlayerId[];
  scores: Record<PlayerId, number>;
}

/** The published record of one night. */
export interface NightRecord {
  /** 1-based week number within the season. */
  n: number;
  season: number;
  date: string;
  quads: QuadRecord[];
  /** Players who moved up a quad, top of the ladder first. */
  ups: PlayerId[];
  /** Players who moved down a quad, top of the ladder first. */
  downs: PlayerId[];
  /** Players dropped a quad for missing weeks. */
  drops: PlayerId[];
  champion: PlayerId | null;
}

export interface CloseNightOptions {
  /** How season points are awarded. Default: the Ladder's 10 / 6 / 2 per game. */
  scoring?: SeasonScoringRule;
}

export interface ClosedNight {
  state: LadderState;
  night: NightRecord;
}

/** Deep copy of plain JSON data. The prototype did the same; it keeps the package free of runtime-specific globals. */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** How many ladder places a player falls when dropped for absence. */
const DROP_PLACES = 4;

/**
 * Close the night. Returns a new state and the night's record; the input is
 * not modified.
 *
 * - Each quad is ranked with `rank()`. Every quad must be complete and every
 *   tie for first settled; otherwise this throws.
 * - The winner of each quad swaps ladder places with the last-placed player of
 *   the quad above. Everyone else keeps the ladder places their quad occupied,
 *   in finishing order.
 * - Season records are updated: nights, points per `scoring`, win/draw/loss,
 *   quad wins and Quad 1 appearances. A no-show (`forfeit`) scores the player who came as a
 *   win for season points; the player who didn't come earns nothing for it, and neither has it
 *   as a win, draw or loss.
 * - Players present tonight reset their missed-week count; absent players add
 *   one, and every `absence` consecutive misses drops them four ladder places.
 * - On a finale the Quad 1 winner is recorded as the season's champion.
 */
export function closeNight(state: LadderState, night: NightInput, options: CloseNightOptions = {}): ClosedNight {
  const scoring = options.scoring ?? ladderSeasonScoring;
  const W: LadderState = clone(state);
  const P = W.records;
  const recordOf = (id: PlayerId): SeasonRecord => (P[id] ??= emptyRecord());

  const ranked: Ranking[] = night.quads.map(rank);
  ranked.forEach((r, qi) => {
    if (r.needPick) throw new Error(`Quad ${qi + 1} is tied for first; an armageddon pick is required.`);
    if (!night.quads[qi]!.games.every((g) => g.result != null)) throw new Error(`Quad ${qi + 1} has unplayed games.`);
  });
  const finals = ranked.map((r) => r.order);

  // Winners climb, last places fall.
  const newq = finals.map((a) => a.slice());
  const ups: PlayerId[] = [];
  const downs: PlayerId[] = [];
  for (let k = 0; k < finals.length - 1; k++) {
    const above = finals[k]!;
    const below = finals[k + 1]!;
    const d = above[above.length - 1]!;
    const u = below[0]!;
    newq[k]![newq[k]!.length - 1] = u;
    newq[k + 1]![0] = d;
    ups.push(u);
    downs.push(d);
  }
  const here = new Set<PlayerId>();
  for (const a of finals) for (const id of a) here.add(id);
  const slots: number[] = [];
  W.ladder.forEach((id, i) => {
    if (here.has(id)) slots.push(i);
  });
  const flat = newq.flat();
  slots.forEach((idx, i) => {
    W.ladder[idx] = flat[i]!;
  });

  // Season records.
  night.quads.forEach((q, qi) => {
    const ord = finals[qi]!;
    ord.forEach((id, pos) => {
      const p = recordOf(id);
      // A no-show the player lost is a round they weren't there for, not a game: it earns nothing.
      // One they won scores as a win.
      const results: (1 | 0.5 | 0)[] = [];
      for (const g of q.games) {
        if (g.result == null || (g.white !== id && g.black !== id)) continue;
        const r = g.white === id ? g.result : ((1 - g.result) as 1 | 0.5 | 0);
        if (r === 0 && g.forfeit) continue;
        results.push(r);
      }
      p.nights++;
      p.pts += scoring.pointsForNight({ playerId: id, groupIndex: qi, place: pos, results });
      if (pos === 0) p.quadWins++;
      if (qi === 0) p.q1++;
    });
    for (const g of q.games) {
      // A no-show is neither player's win, draw or loss.
      if (g.forfeit) continue;
      const w = recordOf(g.white);
      const b = recordOf(g.black);
      if (g.result === 1) {
        w.w++;
        b.l++;
      } else if (g.result === 0) {
        b.w++;
        w.l++;
      } else {
        w.d++;
        b.d++;
      }
    }
  });

  // Absence.
  const drops: PlayerId[] = [];
  const ab = W.settings.absence || 0;
  for (const id of W.ladder) {
    const p = recordOf(id);
    if (here.has(id)) p.miss = 0;
    else {
      p.miss = (p.miss || 0) + 1;
      if (ab > 0 && p.miss % ab === 0) drops.push(id);
    }
  }
  drops
    .map((id) => W.ladder.indexOf(id))
    .sort((a, b) => b - a)
    .forEach((idx) => {
      const id = W.ladder[idx]!;
      W.ladder.splice(idx, 1);
      W.ladder.splice(Math.min(idx + DROP_PLACES, W.ladder.length), 0, id);
    });

  const record: NightRecord = {
    n: W.nights.filter((x) => x.season === W.season).length + 1,
    season: W.season,
    date: night.date,
    quads: night.quads.map((q, qi) => ({ ids: q.ids, games: q.games, order: finals[qi]!, scores: ranked[qi]!.scores })),
    ups,
    downs,
    drops,
    champion: night.finale ? (finals[0]?.[0] ?? null) : null,
  };
  if (night.finale && record.champion != null) W.champions.push({ season: W.season, id: record.champion });
  W.nights.push(record);
  return { state: W, night: record };
}

/**
 * Start the next season: the season number goes up and every record resets.
 * The ladder order, nights and champions are kept. Returns a new state.
 */
export function startNewSeason(state: LadderState): LadderState {
  const W: LadderState = clone(state);
  W.season++;
  for (const id of Object.keys(W.records)) W.records[id] = emptyRecord();
  return W;
}
