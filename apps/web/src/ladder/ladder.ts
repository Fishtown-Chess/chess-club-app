// A Ladder night and a Ladder season as the screens show them (docs/the-ladder.md):
// the player's quad and their games in it, each quad's table, what holds seating and closing up in
// words, and the season's ladder with who moved. No React and no Supabase. Who sits where, who won
// and who moves are the server's; the quad table here is the same rules code the
// server ranks with (`ladderQuadTables()` in packages/rules), so a phone can show it as it stands.
import {
  ladderQuadTables,
  type LadderClosingBlocker,
  type LadderNightGame,
  type LadderQuadTable,
  type LadderSeatingBlocker,
} from "@fscc/rules";
import { ordinal, playingOn, pointsWord, type Board, type BoardPlayer, type NightQuad, type Tonight, type YourGame } from "../events/events";
import type { Season } from "../events/season";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
/** The night's line on Tonight before the quads are seated. */
export const LADDER_SOON = "Quads are seated when the organizer starts the meetup. Yours shows up here then.";
/** The night's line on Tonight for a player checked in after the quads were seated. */
export const LADDER_LATE =
  "The quads were seated before you checked in, so you're not in one yet. Find an organizer: they can seat everyone again while nobody has played.";
/** Under the player's quad: how a quad is won, where it bites. */
export const QUAD_RULE = "A win is 1, a draw ½. The most points wins the quad and moves up; last place moves down.";
/** The ladder page with nobody on it yet. */
export const LADDER_EMPTY = "Nobody is on the ladder yet. It fills up when the first meetup's quads are seated.";
/** The ladder page before any night of the season has closed: nobody has moved. */
export const NO_MOVES_YET = "Nobody has moved yet. The ladder moves when the first meetup closes.";
/** The ladder page after the season's first closed night: everyone who stayed is in their first week, not new. */
export const FIRST_WEEK = "It was the season's first meetup, so everyone else is in their first week.";

/** A player's name as the night has it, from the boards or the lists. */
export function nightNameOf(tonight: Pick<Tonight, "rounds" | "attendees">): (userId: string) => string {
  const names = new Map<string, string>();
  for (const person of tonight.attendees) names.set(person.userId, person.displayName);
  for (const round of tonight.rounds) {
    for (const board of round.boards) {
      names.set(board.white.userId, board.white.displayName);
      if (board.black) names.set(board.black.userId, board.black.displayName);
    }
  }
  return (userId) => names.get(userId) ?? "A player";
}

/** The quad the player sits in tonight, or null when they are in none. */
export function quadOf(tonight: Pick<Tonight, "quads">, userId: string): NightQuad | null {
  return tonight.quads?.find((quad) => quad.players.includes(userId)) ?? null;
}

/** A game of a quad, with the round it is in. */
export interface QuadBoard {
  round: number;
  board: Board & { black: BoardPlayer };
}

/** A quad's games, round by round and then board by board. */
export function quadBoards(tonight: Pick<Tonight, "rounds">, quad: number): QuadBoard[] {
  return tonight.rounds.flatMap((round) =>
    round.boards
      .filter((board): board is Board & { black: BoardPlayer } => board.quad === quad && board.black !== null)
      .sort((a, b) => a.board - b.board)
      .map((board) => ({ round: round.number, board })),
  );
}

/** The player's games tonight in their quad, in the order they are played. */
export function yourLadderGames(tonight: Tonight, userId: string): YourGame[] {
  const quad = quadOf(tonight, userId);
  if (!quad) return [];
  return quadBoards(tonight, quad.number)
    .filter(({ board }) => board.white.userId === userId || board.black.userId === userId)
    .map(({ round, board }) => playingOn(tonight, tonight.rounds.find((candidate) => candidate.number === round)!, board, userId));
}

/**
 * The player's game now: the first of theirs with no result, round by round, not
 * the latest round's, since a quad plays at its own pace. Once every one has a result, the last.
 */
export function yourLadderGame(tonight: Tonight, userId: string): YourGame | null {
  const games = yourLadderGames(tonight, userId);
  return games.find((game) => game.result === null) ?? games.at(-1) ?? null;
}

/** The quad's table as it stands, by the server's own ranking (`ladderQuadTables()`). */
export function quadTable(tonight: Pick<Tonight, "rounds">, quad: NightQuad): LadderQuadTable {
  const games: LadderNightGame[] = quadBoards(tonight, quad.number).map(({ round, board }) => ({
    // One quad is worked out on its own, so its games are quad 1 of one.
    quad: 1,
    round,
    board: board.board,
    white: board.white.userId,
    black: board.black.userId,
    result: board.result,
  }));
  const [table] = ladderQuadTables([{ ids: quad.players, pick: quad.pick }], games);
  return { ...table!, quad: quad.number };
}

/** "Ada", "Ada and Ben", "Ada, Ben and Cora". */
export function nameList(names: readonly string[]): string {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** What the quad's table says under it while it is not settled: a tie for first, and the armageddon pick. */
export function tableNote(table: LadderQuadTable, nameOf: (userId: string) => string): string | null {
  if (!table.done) return "Not every game has a result yet, so the order can still change.";
  if (table.needsPick) {
    return `${nameList(table.tied.map(nameOf))} are tied for first. They play one armageddon game, and the organizer enters who won.`;
  }
  if (table.pick) return `${nameOf(table.pick)} won the armageddon game for first.`;
  return null;
}

/** "You're White", "You're Black": who moves first, a single word for the quad's list of games. */
export const colourWord = (colour: YourGame["colour"]) => (colour === "white" ? "White" : "Black");

/** What stops the quads being seated, in plain words (`seat-quads`' blockers). */
export function describeSeatBlocker(blocker: LadderSeatingBlocker): string {
  switch (blocker.kind) {
    case "not-open":
      return blocker.status === "draft" ? "The meetup is still a draft. Open it first." : `The meetup is ${blocker.status}.`;
    case "not-ladder":
      return "This isn't a Ladder meetup, so it has no quads to seat.";
    case "seated":
      return "The quads are seated already.";
    case "too-few-players":
      return blocker.checkedIn === 0
        ? "Nobody is checked in yet. A quad needs at least 2."
        : blocker.checkedIn === 1
          ? "Only 1 player is checked in. A quad needs at least 2."
          : `${blocker.checkedIn} players are checked in. A quad needs at least 2.`;
    case "another-night-seated":
      return `${blocker.name} is seated and still open. The ladder moves one meetup at a time, so close that one first.`;
  }
}

/**
 * What stops a Ladder night closing that a Swiss night never has, in plain words; null for a game
 * still to settle, which reads as it does on a Swiss night. `nameOf` names the players tied.
 */
export function describeLadderHold(
  blocker: LadderClosingBlocker | LadderSeatingBlocker | { kind: string },
  nameOf?: (userId: string) => string,
): string | null {
  switch (blocker.kind) {
    case "not-seated":
      return "The quads aren't seated yet.";
    case "not-ladder":
    case "seated":
    case "another-night-seated":
      return describeSeatBlocker(blocker as LadderSeatingBlocker);
    case "armageddon": {
      const { quad, tied } = blocker as Extract<LadderClosingBlocker, { kind: "armageddon" }>;
      return nameOf
        ? `Quad ${quad}: ${nameList(tied.map(nameOf))} are tied for first. Pick who won the armageddon game.`
        : `Quad ${quad} is tied for first. Pick who won the armageddon game.`;
    }
    default:
      return null;
  }
}

/** Who would sit where if the quads were seated now, a line a quad: "Quad 1: Ada, Ben, Cora and Dev." */
export function seatingPreview(quads: readonly (readonly string[])[], nameOf: (userId: string) => string): string[] {
  return quads.map((ids, index) => `Quad ${index + 1}: ${nameList(ids.map(nameOf))}.`);
}

/** What seating does, said before the tap. */
export function seatingLine(checkedIn: number, quads: number): string {
  const many = quads === 1 ? "1 quad" : `${quads} quads`;
  return `${checkedIn} checked in, so ${many}. Seating writes every game of the meetup at once: each quad keeps its boards for the whole meetup, and a quad plays at its own pace.`;
}

/** Why the seating can't be taken back, when it can't: somebody has played. */
export const UNSEAT_STARTED = "Somebody has played, so the seating stays. A late arrival waits for next week, or plays a casual game.";

// The ladder page ------------------------------------------------------------------------------------

/**
 * Since last week: up a quad, down one, new to the ladder, or where they were. "first" is everyone
 * who stayed where the season's first closed night seated them: nobody had a place before it, so
 * nobody is new against anyone.
 */
export type LadderMove = "up" | "down" | "new" | "first" | null;

/** The words for a move, in the ladder's own column. */
export const MOVE_WORDS: Record<Exclude<LadderMove, null>, string> = { up: "Up", down: "Down", new: "New", first: "First week" };

/** One place on the season's ladder, as the page shows it. */
export interface LadderRow {
  userId: string;
  displayName: string;
  /** 1 is the top. */
  rank: number;
  /** The quad the place is in on a full ladder: ranks 1 to 4 are Quad 1. */
  quad: number;
  missedWeeks: number;
  move: LadderMove;
}

/** A Ladder season's ladder, as `loadLadder` answers. */
export interface LadderTable {
  season: Season;
  /** Top first. */
  rows: LadderRow[];
  /** The night the moves are from: the season's latest closed night. Null before any has closed. */
  lastNight: { id: string; name: string; startsAt: string } | null;
}

/** A place on the ladder as `ladder_positions` holds it. */
export interface LadderPlace {
  userId: string;
  rank: number;
  quad: number;
  missedWeeks: number;
}

/** One player's line of a closed Ladder night, as `event_results` holds it. */
export interface LadderNightLine {
  userId: string;
  /** The quad they played in, 1 the top. */
  section: number;
  /** Their place in it, 1 the winner. */
  place: number;
}

/**
 * Who one closed Ladder night moved, from what it wrote (docs/the-ladder.md, "Moving up and down"):
 * every quad's winner climbs a quad but the top one's, and every quad's last place drops one but the
 * bottom one's. Everyone else in the lines stayed, as null. Places in a quad are never shared.
 */
export function nightMoves(lines: readonly LadderNightLine[]): Map<string, "up" | "down" | null> {
  const sizes = new Map<number, number>();
  for (const line of lines) sizes.set(line.section, (sizes.get(line.section) ?? 0) + 1);
  const bottom = Math.max(0, ...sizes.keys());
  const moveOf = (line: LadderNightLine): "up" | "down" | null => {
    if (line.place === 1 && line.section > 1) return "up";
    if (line.place === sizes.get(line.section) && line.section < bottom && line.place > 1) return "down";
    return null;
  };
  return new Map(lines.map((line) => [line.userId, moveOf(line)]));
}

/**
 * Who moved at the season's latest closed night, from what it wrote: its winners and last places
 * as `nightMoves()` says. A player who was not there and has now missed `absence` weeks in a row
 * (or a multiple of it) dropped a quad for it. Anyone else whose first closed night
 * of the season it was is new; on the season's first closed night, when nobody played one before
 * it, they are all in their first week instead. `before` is everyone who played a closed
 * night of the season before it.
 */
export function ladderMoves(
  places: readonly LadderPlace[],
  last: { lines: readonly LadderNightLine[]; absence: number } | null,
  before: ReadonlySet<string>,
): Map<string, LadderMove> {
  const moves = new Map<string, LadderMove>();
  if (!last) return moves;
  const night = nightMoves(last.lines);
  const firstWeek = before.size === 0;
  for (const place of places) {
    if (!night.has(place.userId)) {
      const dropped = last.absence > 0 && place.missedWeeks > 0 && place.missedWeeks % last.absence === 0;
      moves.set(place.userId, dropped ? "down" : null);
    } else {
      const stayed = before.has(place.userId) ? null : firstWeek ? "first" : "new";
      moves.set(place.userId, night.get(place.userId) ?? stayed);
    }
  }
  return moves;
}

/** The line under the ladder that says what its move words mean: the ones it shows, then how ranks make quads. */
export function moveKey(rows: readonly Pick<LadderRow, "move">[]): string {
  const shown = new Set(rows.map((row) => row.move));
  const firstWeek = shown.has("first");
  const words = [
    "Up: won their quad and climbed one.",
    firstWeek ? "Down: last in their quad." : "Down: last in their quad, or missed weeks in a row.",
    ...(shown.has("new") ? ["New: first meetup on the ladder."] : []),
    ...(firstWeek ? ["First week: seated by club rating on the season's first meetup, and stayed there."] : []),
  ];
  return `${words.join(" ")} Ranks 1 to 4 are Quad 1, 5 to 8 Quad 2, and so on; who plays together at a meetup depends on who comes.`;
}

// A closed Ladder night -------------------------------------------------------------------------------

/** One player's line in a closed Ladder night's quad, as close-night wrote it. */
export interface ClosedQuadRow {
  userId: string;
  displayName: string;
  /** Their place in the quad, 1 the winner. */
  place: number;
  /** The quad table's points. */
  points: number;
  seasonPoints: number;
  /** Up a quad for winning it, down one for last place, or null for staying. */
  move: "up" | "down" | null;
}

/** One quad of a closed Ladder night: its players first to last, as close-night wrote them. */
export interface ClosedQuad {
  number: number;
  label: string;
  rows: ClosedQuadRow[];
  /** Who won the armageddon game for first, when one was played. */
  pick: string | null;
}

/** The words for a closed quad's move column. */
export const QUAD_MOVE_WORDS = { up: "Up", down: "Down" } as const;

/**
 * A closed Ladder night's results quad by quad: each quad's places and points as close-night
 * wrote them to `event_results`, and who moved by them. Empty when the night's
 * results do not say their quad, so the screen shows its one table instead.
 */
export function closedQuads(tonight: Pick<Tonight, "final" | "quads" | "rounds" | "attendees">): ClosedQuad[] {
  const final = tonight.final ?? [];
  const lines = final.flatMap((row) => (row.section === undefined ? [] : [{ ...row, section: row.section }]));
  if (lines.length === 0 || lines.length < final.length) return [];
  const nameOf = nightNameOf(tonight);
  const moves = nightMoves(lines);
  const numbers = [...new Set(lines.map((row) => row.section))].sort((a, b) => a - b);
  return numbers.map((number) => {
    const seated = tonight.quads?.find((quad) => quad.number === number);
    return {
      number,
      label: seated?.label ?? `Quad ${number}`,
      pick: seated?.pick ?? null,
      rows: lines
        .filter((row) => row.section === number)
        .sort((a, b) => a.place - b.place)
        .map((row) => ({
          userId: row.userId,
          displayName: nameOf(row.userId),
          place: row.place,
          points: row.gamePoints,
          seasonPoints: row.seasonPoints,
          move: moves.get(row.userId) ?? null,
        })),
    };
  });
}

/**
 * How the player's Ladder night went, in a sentence or two: "You finished 2nd of 4 in Quad 2, with
 * 1½ points, and earned 18 season points. You move up a quad." Null when they were in no quad.
 */
export function yourQuadFinish(quads: readonly ClosedQuad[], me: string): string | null {
  for (const quad of quads) {
    const mine = quad.rows.find((row) => row.userId === me);
    if (!mine) continue;
    const where = mine.place === 1 ? `You won ${quad.label}` : `You finished ${ordinal(mine.place)} of ${quad.rows.length} in ${quad.label}`;
    const move = mine.move === "up" ? " You move up a quad." : mine.move === "down" ? " You move down a quad." : "";
    return `${where}, with ${pointsWord(mine.points)}, and earned ${pointsWord(mine.seasonPoints, "season ")}.${move}`;
  }
  return null;
}

/** "Missed 2 weeks in a row", for a player who has; null for one who hasn't. */
export function missedLine(weeks: number): string | null {
  if (weeks === 0) return null;
  return weeks === 1 ? "Missed last week" : `Missed ${weeks} weeks in a row`;
}

/** The ladder's quad bands, top first, with who is in each: ranks 1 to 4 are Quad 1, and so on. */
export function ladderBands(rows: readonly LadderRow[]): { quad: number; rows: LadderRow[] }[] {
  const bands = new Map<number, LadderRow[]>();
  for (const row of [...rows].sort((a, b) => a.rank - b.rank)) bands.set(row.quad, [...(bands.get(row.quad) ?? []), row]);
  return [...bands.entries()].sort((a, b) => a[0] - b[0]).map(([quad, inBand]) => ({ quad, rows: inBand }));
}

/** The settings key a Ladder night drops a quad by: missed weeks in a row. 2 when the night says nothing. */
export function absenceOf(settings: unknown): number {
  const object = settings !== null && typeof settings === "object" && !Array.isArray(settings) ? (settings as Record<string, unknown>) : {};
  const absence = object.absence;
  return typeof absence === "number" && Number.isInteger(absence) && absence >= 0 ? absence : 2;
}
