/**
 * Swiss pairing for one round.
 *
 * `pairSwissRound()` is the only way into the pairing engine. The engine is the
 * npm package `@echecs/swiss` (FIDE Dutch system), pinned to an exact version
 * and wrapped here so that nothing else in the club's code knows its types.
 * A new major version, or a different engine, is a change to
 * this file and its tests.
 *
 * What the wrapper adds:
 *   - our own types, with results in the chess notation the database stores;
 *   - the seeding order (rating, then id), which the engine takes from the
 *     order of the list it is given;
 *   - checks the engine does not make: unknown ids, a player listed twice, a
 *     round with a game still to be reported;
 *   - board numbers;
 *   - a pairing for the players the engine leaves out. When a small room runs
 *     out of opponents nobody has met, the engine returns fewer boards and says
 *     nothing. Here those players are paired anyway, as a rematch, and the board
 *     is marked so the organizer can see it;
 *   - no second odd-room bye, which scores nothing, while someone playing has had
 *     neither a bye nor a forfeit win: they sit out instead, at the price of a rematch;
 *   - requested byes: a player who asked to sit the round out is
 *     left out of the pairing and named in the answer, and a round they sat out
 *     earlier is told to the engine as the zero-point bye it was;
 *   - accelerated pairings, when the night asks for them: in rounds
 *     1 and 2 the top half of round 1's field pairs as if a point ahead.
 */
import { pair, type CompletedRound, type Game as EngineGame } from "@echecs/swiss";
import type { PlayerId } from "../types.ts";

/**
 * A finished game's result, as the database's `game_result` type writes it.
 * `+/-` is a win for White by forfeit, `-/+` for Black, `-/-` a double forfeit.
 */
export type SwissResult = "1-0" | "0-1" | "1/2-1/2" | "+/-" | "-/+" | "-/-";

/** Someone who has been part of tonight's event, whether or not they play this round. */
export interface SwissPlayer {
  id: PlayerId;
  /** Club rating as it was when the night started. It decides the seeding. */
  rating: number;
  /** True when the player is not to be paired this round: left early, or sitting out. */
  out?: boolean;
}

export interface SwissGame {
  white: PlayerId;
  black: PlayerId;
  /** Null while the game has no result. A round with such a game cannot be followed by another. */
  result: SwissResult | null;
}

/**
 * One finished round. `byes` are the players who sat out because the room was odd: a full point
 * for a player's first of the night, nothing for a second. `requestedByes` are the
 * players who sat out, for no points, because they asked to; left out, nobody did.
 * `section` is set on a night in rating sections, where each section has rounds of its own:
 * the round is that section's. Left out, the round is the night's.
 */
export interface SwissRound {
  games: readonly SwissGame[];
  byes: readonly PlayerId[];
  requestedByes?: readonly PlayerId[];
  section?: number;
}

export interface SwissBoard {
  /** 1 is the top board: the highest score, then the highest seed. */
  board: number;
  white: PlayerId;
  black: PlayerId;
  /** True when these two have already played tonight and there was nobody new left for them. */
  rematch: boolean;
}

export interface SwissPairings {
  boards: SwissBoard[];
  /** The player who sits this round out, when the number playing is odd: a point, if it is their first bye of the night. */
  bye: PlayerId | null;
  /**
   * The players who sit this round out, for no points, because they asked to,
   * in seeding order. They are on no board and are never the `bye`.
   */
  requestedByes: PlayerId[];
}

export interface SwissPairingOptions {
  /**
   * How many rounds the night has. In the last round the engine lets a player with more than half
   * the points, and whoever is paired against them, have a third game in a row with the same
   * colour or three more of one colour than the other, as FIDE's rules do, so that the leaders can
   * meet. Leave it out and every round is treated as the last.
   */
  totalRounds?: number;
  /**
   * The players who have asked to sit this round out. They are left out of the
   * pairing before the room is counted, so they decide whether anyone gets the bye, and they come
   * back as `requestedByes`. Someone named here who is not in the room, or is `out`, is passed
   * over: a bye is for a player who would otherwise have been paired.
   */
  sittingOut?: readonly PlayerId[];
  /**
   * Accelerated pairings for a big room (US Chess rule 28R1, the added score
   * method). In rounds 1 and 2 the top half of round 1's field, by the seeding, is paired as if it
   * had a point more than it has. It changes who meets whom and nothing else: not the points, the
   * table, the tiebreaks or the board order. From round 3 on it changes nothing. Left out, off.
   */
  accelerated?: boolean;
}

/** How many rounds accelerated pairings add their point in: rounds 1 and 2. */
export const ACCELERATED_ROUNDS = 2;

export type SwissPairingProblem =
  | "too-few-players"
  | "duplicate-player"
  | "unknown-player"
  | "player-twice-in-round"
  | "round-unfinished"
  /** A round robin was asked for and the room does not fit one (round-robin.ts). */
  | "round-robin-does-not-fit"
  /** A round robin was asked for after round 1. */
  | "round-robin-not-first-round"
  /** A round robin was asked for while someone in the room has asked to sit a round out. */
  | "round-robin-bye-requested"
  /** A round robin was asked for on a night in sections, whose sections pair as a Swiss. */
  | "round-robin-sectioned";

/** Thrown when the input cannot be paired. `problem` is stable; `message` is for a log. */
export class SwissPairingError extends Error {
  readonly problem: SwissPairingProblem;
  constructor(problem: SwissPairingProblem, message: string) {
    super(message);
    this.name = "SwissPairingError";
    this.problem = problem;
  }
}

/** The seeding: by rating, highest first, then by id. */
const bySeed = (a: SwissPlayer, b: SwissPlayer) => b.rating - a.rating || (a.id < b.id ? -1 : 1);

/** Who a forfeit gave the round to: White for `+/-`, Black for `-/+`, nobody otherwise. */
function forfeitWinner(game: SwissGame): PlayerId | null {
  return game.result === "+/-" ? game.white : game.result === "-/+" ? game.black : null;
}

/**
 * For each round, the players whose free round there is their first of the night: an odd-room bye,
 * or an opponent who did not turn up, which counts as a bye (a no-show is
 * an absence, not a forfeit). Only the first scores: it counts as a win, and any further free round
 * on the same night scores nothing, whatever the reason. A requested bye is not one
 * of these: it is always worth nothing, and it does not make a later free round a second.
 */
function scoringByes(history: readonly SwissRound[]): Set<PlayerId>[] {
  const had = new Set<PlayerId>();
  return history.map((round) => {
    const free = [...round.byes, ...round.games.map(forfeitWinner).filter((id): id is PlayerId => id !== null)];
    const first = new Set(free.filter((id) => !had.has(id)));
    for (const id of free) had.add(id);
    return first;
  });
}

/**
 * A point for a win or a first free round (an odd-room bye, or an opponent who did not come);
 * half for a draw; nothing for a second free round, a requested bye or a round the player missed.
 */
export function swissPoints(history: readonly SwissRound[]): Record<PlayerId, number> {
  const points: Record<PlayerId, number> = {};
  const add = (id: PlayerId, n: number) => {
    points[id] = (points[id] ?? 0) + n;
  };
  const scoring = scoringByes(history);
  for (const [index, round] of history.entries()) {
    for (const id of round.byes) add(id, scoring[index]!.has(id) ? 1 : 0);
    for (const id of round.requestedByes ?? []) add(id, 0);
    for (const game of round.games) {
      const free = forfeitWinner(game);
      const white = game.result === "1-0" ? 1 : game.result === "1/2-1/2" ? 0.5 : 0;
      const black = game.result === "0-1" ? 1 : game.result === "1/2-1/2" ? 0.5 : 0;
      add(game.white, free === game.white ? Number(scoring[index]!.has(free)) : white);
      add(game.black, free === game.black ? Number(scoring[index]!.has(free)) : black);
    }
  }
  return points;
}

/**
 * Whether a result was played over the board. A forfeit is not a game: nobody sat down, so it gives
 * no colour and the two may still be paired. Null is a game with no result yet.
 */
export function isPlayedResult(result: SwissResult | null): boolean {
  return result === "1-0" || result === "0-1" || result === "1/2-1/2";
}

/**
 * A game as the engine takes it. A forfeit that is the winner's second free round of the night
 * scores nothing, so the engine is told neither scored, as for a double no-show, and its
 * score groups agree with the table.
 */
function toEngineGame(game: SwissGame, scores: boolean): EngineGame {
  const { white, black } = game;
  if (forfeitWinner(game) !== null && !scores) return { white, black, result: "none", forfeit: "both" };
  switch (game.result) {
    case "1-0":
      return { white, black, result: "white" };
    case "0-1":
      return { white, black, result: "black" };
    case "1/2-1/2":
      return { white, black, result: "draw" };
    case "+/-":
      return { white, black, result: "white", forfeit: "black" };
    case "-/+":
      return { white, black, result: "black", forfeit: "white" };
    default:
      return { white, black, result: "none", forfeit: "both" };
  }
}

/**
 * Refuses a night that cannot be paired from, whichever way the next round is paired: a player
 * listed twice, a round naming someone who is not in the list or seating someone twice, a game
 * with no result. Exported for round-robin.ts, which pairs from a schedule and makes the same
 * checks first; callers use `pairSwissRound()` or `pairNightRound()`.
 */
export function checkNight(players: readonly SwissPlayer[], history: readonly SwissRound[]): void {
  const known = new Set<PlayerId>();
  for (const player of players) {
    if (known.has(player.id)) {
      throw new SwissPairingError("duplicate-player", `Player ${player.id} is listed twice.`);
    }
    known.add(player.id);
  }
  history.forEach((round, index) => {
    const seen = new Set<PlayerId>();
    const sits = (id: PlayerId) => {
      if (!known.has(id)) {
        throw new SwissPairingError("unknown-player", `Round ${index + 1} has a player who is not in the list: ${id}.`);
      }
      if (seen.has(id)) {
        throw new SwissPairingError("player-twice-in-round", `Player ${id} appears twice in round ${index + 1}.`);
      }
      seen.add(id);
    };
    for (const game of round.games) {
      sits(game.white);
      sits(game.black);
      if (game.result === null) {
        throw new SwissPairingError(
          "round-unfinished",
          `Round ${index + 1} has a game with no result: ${game.white} against ${game.black}.`,
        );
      }
    }
    for (const id of round.byes) sits(id);
    for (const id of round.requestedByes ?? []) sits(id);
  });
}

/** What the fallback needs to know about tonight so far. */
interface Tonight {
  /** Position in the seeding, 0 for the top seed. */
  seed: ReadonlyMap<PlayerId, number>;
  points: Readonly<Record<PlayerId, number>>;
  history: readonly SwissRound[];
}

function timesPlayed(a: PlayerId, b: PlayerId, history: readonly SwissRound[]): number {
  let n = 0;
  for (const round of history) {
    for (const g of round.games) {
      if (isPlayedResult(g.result) && ((g.white === a && g.black === b) || (g.white === b && g.black === a))) n++;
    }
  }
  return n;
}

/** Whites minus Blacks, over games that were played. */
function colourBalance(id: PlayerId, history: readonly SwissRound[]): number {
  let n = 0;
  for (const round of history) {
    for (const g of round.games) {
      if (!isPlayedResult(g.result)) continue;
      if (g.white === id) n++;
      if (g.black === id) n--;
    }
  }
  return n;
}

type Colour = "W" | "B";

/** The colours a player has had so far, in order, over games that were played. */
function coloursOf(id: PlayerId, history: readonly SwissRound[]): Colour[] {
  const had: Colour[] = [];
  for (const round of history) {
    for (const g of round.games) {
      if (!isPlayedResult(g.result)) continue;
      if (g.white === id) had.push("W");
      if (g.black === id) had.push("B");
    }
  }
  return had;
}

/**
 * Whether a player who has had these colours must not be given `colour` next: it would be the same
 * colour a third time running, or three more of it than of the other. These are the two things
 * FIDE's colour rules do not allow before the last round, and the engine keeps to them on the
 * boards it makes.
 */
function mustNotHave(colour: Colour, had: readonly Colour[]): boolean {
  const same = had.filter((c) => c === colour).length;
  const twiceRunning = had.length >= 2 && had.at(-1) === colour && had.at(-2) === colour;
  return twiceRunning || same - (had.length - same) >= 2;
}

/** Who had White the last time these two played, or null if they have not. */
function lastWhite(a: PlayerId, b: PlayerId, history: readonly SwissRound[]): PlayerId | null {
  let white: PlayerId | null = null;
  for (const round of history) {
    for (const g of round.games) {
      if (isPlayedResult(g.result) && ((g.white === a && g.black === b) || (g.white === b && g.black === a))) {
        white = g.white;
      }
    }
  }
  return white;
}

/**
 * Pairs the players the engine left out, allowing rematches. Exported for its tests; callers use
 * `pairSwissRound()`.
 *
 * The highest-placed player left is paired with whoever they have played least, then nearest on
 * points, then nearest in seeding, and so on down. If an odd number is left, the lowest-placed
 * player with the fewest byes takes the bye, so that in a very small room the bye goes round
 * instead of landing on one person.
 *
 * Colours on these boards. First, nobody is given the same colour a third time running, or three
 * more of one colour than the other, when the two the other way round would spare them: whichever
 * way round does that to fewer of the two is used. When that is level, the player who has had
 * White less gets White; if that is level too and they have met, colours are the reverse of last
 * time; otherwise the higher seed has White.
 */
export function pairLeftovers(
  leftovers: readonly PlayerId[],
  tonight: Tonight,
): { games: { white: PlayerId; black: PlayerId; rematch: boolean }[]; bye: PlayerId | null } {
  const pts = (id: PlayerId) => tonight.points[id] ?? 0;
  const seed = (id: PlayerId) => tonight.seed.get(id) ?? Number.MAX_SAFE_INTEGER;
  const waiting = [...leftovers].sort((a, b) => pts(b) - pts(a) || seed(a) - seed(b));

  let bye: PlayerId | null = null;
  if (waiting.length % 2 === 1) {
    const byes = (id: PlayerId) => tonight.history.filter((round) => round.byes.includes(id)).length;
    // From the bottom up, the first player with the fewest byes.
    const order = [...waiting].reverse().sort((a, b) => byes(a) - byes(b));
    bye = order[0]!;
    waiting.splice(waiting.indexOf(bye), 1);
  }

  const games: { white: PlayerId; black: PlayerId; rematch: boolean }[] = [];
  while (waiting.length > 1) {
    const a = waiting.shift()!;
    const cost = (id: PlayerId): [number, number, number] => [
      timesPlayed(a, id, tonight.history),
      Math.abs(pts(a) - pts(id)),
      seed(id),
    ];
    let best = 0;
    for (let i = 1; i < waiting.length; i++) {
      const x = cost(waiting[i]!);
      const y = cost(waiting[best]!);
      if (x[0] < y[0] || (x[0] === y[0] && (x[1] < y[1] || (x[1] === y[1] && x[2] < y[2])))) best = i;
    }
    const b = waiting.splice(best, 1)[0]!;
    games.push(orient(a, b, tonight.history));
  }
  return { games, bye };
}

/** How many of the two would get a colour they must not have, with `a` as White and with `b`. */
function wrongColours(a: PlayerId, b: PlayerId, history: readonly SwissRound[]): [number, number] {
  const hadA = coloursOf(a, history);
  const hadB = coloursOf(b, history);
  return [
    Number(mustNotHave("W", hadA)) + Number(mustNotHave("B", hadB)),
    Number(mustNotHave("B", hadA)) + Number(mustNotHave("W", hadB)),
  ];
}

/** Colours for a board the wrapper pairs, `a` placed above `b`, as `pairLeftovers()` describes. */
function orient(a: PlayerId, b: PlayerId, history: readonly SwissRound[]): { white: PlayerId; black: PlayerId; rematch: boolean } {
  const [wrongWithA, wrongWithB] = wrongColours(a, b, history);
  const balance = colourBalance(a, history) - colourBalance(b, history);
  const before = lastWhite(a, b, history);
  // `a` is placed above `b`, so with nothing else to go on `a` has White.
  const aIsWhite = wrongWithA !== wrongWithB ? wrongWithA < wrongWithB : balance !== 0 ? balance < 0 : before !== a;
  return { white: aIsWhite ? a : b, black: aIsWhite ? b : a, rematch: before !== null };
}

/** Rounds since these two last played: 1 for last round, Infinity if they have not. */
function roundsSince(a: PlayerId, b: PlayerId, history: readonly SwissRound[]): number {
  for (let i = history.length - 1; i >= 0; i--) {
    const played = history[i]!.games.some(
      (g) => isPlayedResult(g.result) && ((g.white === a && g.black === b) || (g.white === b && g.black === a)),
    );
    if (played) return history.length - i;
  }
  return Number.POSITIVE_INFINITY;
}

/** The most players on boards for which `spreadRematches()` tries every pairing. */
const SPREAD_LIMIT = 14;

/**
 * When the round has rematches, looks for another way of pairing the same players on boards (the
 * bye stays where it is) whose rematches were played longer ago. The order of what matters
 * is: fewest rematches, then fewest players handed a colour they must not have, then the rematch
 * played longest ago (the shortest gap as long as it can be, then the next). A different pairing
 * is only taken when it has no more rematches and no more colour trouble than `games`, and either
 * fewer rematches or older ones; recency never costs a rematch or a colour. Boards it keeps keep
 * their colours; new ones get theirs as `pairLeftovers()` gives them.
 *
 * shortcut: tries every pairing only up to SPREAD_LIMIT players on boards; above that it leaves
 * the round as it is. Move to a local search (swap two boards' partners) if larger rooms need it.
 */
function spreadRematches(
  games: { white: PlayerId; black: PlayerId; rematch: boolean }[],
  history: readonly SwissRound[],
): { white: PlayerId; black: PlayerId; rematch: boolean }[] {
  const ids = games.flatMap((g) => [g.white, g.black]);
  if (!games.some((g) => g.rematch) || ids.length > SPREAD_LIMIT) return games;

  const gap = (a: PlayerId, b: PlayerId) => roundsSince(a, b, history);
  const trouble = (a: PlayerId, b: PlayerId) => Math.min(...wrongColours(a, b, history));
  type Score = { rematches: number; trouble: number; gaps: number[] };
  const score = (pairs: readonly [PlayerId, PlayerId][]): Score => {
    const gaps = pairs.map(([a, b]) => gap(a, b)).filter((n) => n !== Number.POSITIVE_INFINITY).sort((x, y) => x - y);
    return { rematches: gaps.length, trouble: pairs.reduce((n, [a, b]) => n + trouble(a, b), 0), gaps };
  };
  /** Whether `x` comes before `y`, first number first. Equal rematch counts give gap lists of one length. */
  const less = (x: number[], y: number[]) => {
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! < y[i]!;
    return false;
  };
  const older = (s: Score) => s.gaps.map((n) => -n);

  const now = score(games.map((g) => [g.white, g.black]));
  let best: { pairs: [PlayerId, PlayerId][]; score: Score } | null = null;
  // Every pairing of `ids`, in the order the boards already have: the first found of equal ones wins.
  const go = (left: readonly PlayerId[], pairs: [PlayerId, PlayerId][], rematches: number, colour: number) => {
    if (rematches > now.rematches || colour > now.trouble) return;
    if (left.length === 0) {
      const s = score(pairs);
      // Taken only for fewer rematches or older ones; among those, fewest rematches, then colour trouble, then oldest.
      const takes = less([s.rematches, ...older(s)], [now.rematches, ...older(now)]);
      if (takes && (best === null || less([s.rematches, s.trouble, ...older(s)], [best.score.rematches, best.score.trouble, ...older(best.score)]))) {
        best = { pairs: [...pairs], score: s };
      }
      return;
    }
    const [a, ...rest] = left as [PlayerId, ...PlayerId[]];
    for (const b of rest) {
      pairs.push([a, b]);
      const met = gap(a, b) !== Number.POSITIVE_INFINITY;
      go(rest.filter((id) => id !== b), pairs, rematches + Number(met), colour + trouble(a, b));
      pairs.pop();
    }
  };
  go(ids, [], 0, 0);
  if (best === null) return games;

  const kept = (a: PlayerId, b: PlayerId) => games.find((g) => (g.white === a && g.black === b) || (g.white === b && g.black === a));
  // The search takes players in board order, so `a` is always placed above `b`.
  return (best as { pairs: [PlayerId, PlayerId][] }).pairs.map(([a, b]) => kept(a, b) ?? orient(a, b, history));
}

/**
 * The players accelerated pairings add a point for (US Chess rule 28R1): the top
 * half, by the seeding, of round 1's field. That field is everyone paired in round 1: not those
 * sitting it out by request, and not the odd player, who has the bye. Exported for its tests;
 * callers use `pairSwissRound()`.
 *
 * Before round 1, `playing` is the field, less its bottom seed when it is odd: 28R1 takes the
 * odd player's bye out before the field is halved, and the bye in round 1 goes to the bottom seed.
 * Before round 2 the field is read back from round 1's boards, so nothing about it is kept, and
 * someone who arrived late or sat round 1 out is not in it. From round 3 on nobody is.
 */
export function acceleratedUpperHalf(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  playing: readonly SwissPlayer[],
): Set<PlayerId> {
  if (history.length >= ACCELERATED_ROUNDS) return new Set();
  let field: SwissPlayer[];
  if (history.length === 0) {
    field = [...playing].sort(bySeed);
    if (field.length % 2 === 1) field.pop();
  } else {
    const onBoards = new Set(history[0]!.games.flatMap((game) => [game.white, game.black]));
    field = players.filter((player) => onBoards.has(player.id)).sort(bySeed);
  }
  return new Set(field.slice(0, Math.floor(field.length / 2)).map((player) => player.id));
}

/**
 * The pairings for the next round of a Swiss.
 *
 * `players` is everyone who has been part of the night, including anyone marked `out`. `history`
 * is every round so far, each with a result for every game. The same input always gives the same
 * pairings, whatever order `players` arrives in.
 *
 * `options.sittingOut` names the players who asked to sit this round out. They
 * are left out before anything else is decided: an odd room with one of them sitting out is an
 * even one, and nobody gets the bye.
 *
 * `options.accelerated` turns on accelerated pairings: in rounds 1 and 2 the
 * players `acceleratedUpperHalf()` names are paired as if they had a point more. The engine works
 * the scores out from the rounds it is given, so the point reaches it as three rounds before round
 * 1 that nobody played: two in which each of those players has a half-point bye, and an empty one
 * last. The empty round is there so that the round just before the real ones, and in round 2 the
 * one before that, is the same for everyone, and the engine's rules about who floated down last
 * time treat the two halves alike. The points, the board order and the answer are the real ones.
 *
 * Throws `SwissPairingError` when fewer than two players are in and playing, a player is listed
 * twice, the history names someone who is not in `players`, a player appears twice in one round,
 * or a game has no result yet.
 */
export function pairSwissRound(
  players: readonly SwissPlayer[],
  history: readonly SwissRound[],
  options: SwissPairingOptions = {},
): SwissPairings {
  checkNight(players, history);
  const asked = new Set(options.sittingOut ?? []);
  const room = players.filter((player) => !player.out).sort(bySeed);
  const requestedByes = room.filter((player) => asked.has(player.id)).map((player) => player.id);
  const playing = room.filter((player) => !asked.has(player.id));
  if (playing.length < 2) {
    const sitting = requestedByes.length === 0 ? "" : `, and ${requestedByes.length} asked to sit this round out`;
    throw new SwissPairingError("too-few-players", `A round needs at least two players; ${playing.length} are in${sitting}.`);
  }

  const points = swissPoints(history);
  const seed = new Map(playing.map((player, index) => [player.id, index]));
  const pts = (id: PlayerId) => points[id] ?? 0;

  // Accelerated pairings: the upper half's added point, for pairing only.
  const upper = options.accelerated ? acceleratedUpperHalf(players, history, playing) : new Set<PlayerId>();
  const ahead: CompletedRound[] =
    upper.size === 0
      ? []
      : [
          ...Array.from({ length: 2 }, () => ({ games: [], byes: [...upper].map((player) => ({ player, kind: "half" as const })) })),
          { games: [], byes: [] },
        ];
  /** Points for pairing: the real ones, and the added point while it lasts. */
  const pairingPoints: Record<PlayerId, number> = { ...points };
  for (const id of upper) pairingPoints[id] = pts(id) + 1;
  const pairingPts = (id: PlayerId) => pairingPoints[id] ?? 0;

  /** The engine's boards and bye for `among`, and the fallback's for whoever it leaves out. */
  const pairAmong = (among: readonly SwissPlayer[]) => {
    // The engine reads the seeding from the order of this list, and works the scores out again from
    // the rounds. `points` and `rank` are filled in because its types ask for them.
    const enginePlayers = among.map((player, index) => ({
      id: player.id,
      rating: player.rating,
      points: pairingPts(player.id),
      rank: index + 1,
    }));
    // The engine scores a "pairing" bye as a point and a "zero" bye as nothing: a second bye is the latter.
    const scoring = scoringByes(history);
    const engineRounds: CompletedRound[] = history.map((round, index) => ({
      games: round.games.map((game) => toEngineGame(game, scoring[index]!.has(forfeitWinner(game) ?? ""))),
      // A requested bye is the engine's zero-point bye: it scores nothing,
      // and unlike the odd-room bye it does not count against the player when the next odd-room bye
      // is handed out.
      byes: [
        ...round.byes.map((player) => ({ player, kind: scoring[index]!.has(player) ? ("pairing" as const) : ("zero" as const) })),
        ...(round.requestedByes ?? []).map((player) => ({ player, kind: "zero" as const })),
      ],
    }));
    const engine = pair(enginePlayers, [...ahead, ...engineRounds], {
      expectedRounds: (options.totalRounds ?? history.length + 1) + ahead.length,
    });

    let bye: PlayerId | null = engine.byes[0]?.player ?? null;
    const games = engine.games.map(({ white, black }) => ({ white, black, rematch: false }));

    const placed = new Set<PlayerId>(games.flatMap((game) => [game.white, game.black]));
    if (bye !== null) placed.add(bye);
    const leftovers = among.map((player) => player.id).filter((id) => !placed.has(id));
    if (leftovers.length > 0) {
      // The engine has run out of pairings nobody has played. It still hands out the bye, and by now
      // everyone has had one, so it picks the lowest score every time and the same player sits out
      // round after round. Give its choice back and let the fallback pick: fewest byes first.
      if (bye !== null) leftovers.push(bye);
      const extra = pairLeftovers(leftovers, { seed, points: pairingPoints, history });
      games.push(...extra.games);
      bye = extra.bye;
    }
    return { games, bye };
  };

  let { games, bye } = pairAmong(playing);
  // A second odd-room bye scores nothing. When it would be someone's second while a
  // player who has had neither a bye nor a forfeit win (FIDE counts that as the bye) is playing, one
  // of those sits out instead and the rest are paired again, a rematch if need be: the lowest placed
  // whose sitting out leaves the fewest rematches.
  const hadOddBye = (id: PlayerId) => history.some((round) => round.byes.includes(id));
  const forfeitWon = (id: PlayerId) =>
    history.some((round) => round.games.some((g) => (g.white === id && g.result === "+/-") || (g.black === id && g.result === "-/+")));
  if (bye !== null && hadOddBye(bye)) {
    const lowestFirst = [...playing].sort((a, b) => pairingPts(a.id) - pairingPts(b.id) || seed.get(b.id)! - seed.get(a.id)!);
    let fewest = Number.POSITIVE_INFINITY;
    for (const fresh of lowestFirst.filter((player) => !hadOddBye(player.id) && !forfeitWon(player.id))) {
      const rest = pairAmong(playing.filter((player) => player !== fresh)).games;
      const rematches = rest.filter((game) => game.rematch).length;
      if (rematches < fewest) [fewest, games, bye] = [rematches, rest, fresh.id];
    }
  }
  games = spreadRematches(games, history);

  const top = (game: { white: PlayerId; black: PlayerId }) => Math.max(pts(game.white), pts(game.black));
  const sum = (game: { white: PlayerId; black: PlayerId }) => pts(game.white) + pts(game.black);
  const best = (game: { white: PlayerId; black: PlayerId }) => Math.min(seed.get(game.white)!, seed.get(game.black)!);
  games.sort((a, b) => top(b) - top(a) || sum(b) - sum(a) || best(a) - best(b));

  return { boards: games.map((game, index) => ({ board: index + 1, ...game })), bye, requestedByes };
}
