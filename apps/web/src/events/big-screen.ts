// The big screen: one night on a TV or a projector at the front of the room, read from
// across it. What it says at each point of the night and how a long list is made to fit are worked
// out here, with no React and no Supabase, so they can be tested on their own. The screen itself
// is src/routes/BigScreen.tsx.
import { DEFAULT_INITIAL_RATING, sectionFor, type NightSection } from "@fscc/rules";
import {
  clockTime,
  findsGames,
  isRequestedBye,
  phaseOf,
  resultLabel,
  resultNote,
  roundIsOver,
  sectionsOf,
  waitingByes,
  type Attendee,
  type Board,
  type BoardPlayer,
  type Round,
  type Tonight,
} from "./events";
import { closedQuads, nameList, nightNameOf, quadBoards, quadTable, tableNote } from "../ladder/ladder";

/** Where the night is, as the big screen shows it. */
export type ScreenPhase =
  | { kind: "cancelled" }
  /** Open, and round 1 is not paired yet: who is in the room. On a Ladder night, until the quads are seated. */
  | { kind: "before-round-1" }
  /**
   * An open Ladder night with its quads seated: every quad, its boards, its table and
   * the round it is on. The quads play at their own pace, so there is no one round for the room.
   */
  | { kind: "quads" }
  /**
   * A round is being played: its boards, with the results as they come in. Its boards stay up until
   * every result is final, so a result that can still be disputed is never taken down as if settled.
   */
  | { kind: "playing"; round: Round }
  /**
   * An open social meetup that keeps finding games, once it has started: the map of
   * its boards, as the organizer's phone has it. `round` holds the games on now.
   */
  | { kind: "room"; round: Round }
  /** Every board of the round has a final result and there are rounds to come: the standings. */
  | { kind: "between-rounds"; round: Round }
  /** Every board of the last round has a final result: the standings, until an organizer closes the night. */
  | { kind: "last-round-over"; round: Round }
  /** Closed: the final table. */
  | { kind: "closed" };

export function screenPhase(tonight: Tonight): ScreenPhase {
  const { night, rounds } = tonight;
  if (night.status === "cancelled") return { kind: "cancelled" };
  if (night.status === "closed") return { kind: "closed" };
  const round = rounds.at(-1);
  if (!round) return { kind: "before-round-1" };
  if (findsGames(night)) return { kind: "room", round };
  if (night.format === "ladder") return { kind: "quads" };
  // Not over while a reported result is still inside its window (rule 3): pairing the next
  // round, or the window passing, makes it final.
  if (!roundIsOver(round) || round.boards.some((board) => board.status !== "final")) return { kind: "playing", round };
  const last = night.rounds !== null && round.number >= night.rounds;
  return last ? { kind: "last-round-over", round } : { kind: "between-rounds", round };
}

/** The boards of a round with a game on them, from the top. */
export function gamesOf(round: Round): Board[] {
  return round.boards.filter((board) => board.black !== null);
}

/**
 * Who sits the round out because the room is odd: one player, nobody in an even room. Their first
 * bye of the night is a point, a second nothing.
 */
export function byesOf(round: Round): BoardPlayer[] {
  return round.boards.filter((board) => board.black === null && !isRequestedBye(board)).map((board) => board.white);
}

/** Who sits the round out, for no points, because they asked to. */
export function requestedByesOf(round: Round): BoardPlayer[] {
  return round.boards.filter(isRequestedBye).map((board) => board.white);
}

/**
 * Who has asked to sit a round out that is not paired yet, for everyone in the room
 * to see, as US Chess advises: "Ana Quill, round 3", by round.
 */
export function sittingOutLater(tonight: Tonight): string[] {
  const name = (userId: string) => tonight.attendees.find((person) => person.userId === userId)?.displayName ?? "A player";
  return waitingByes(tonight).map((request) => `${name(request.userId)}, round ${request.round}`);
}

/** Who is checked in under one section before round 1, by their club rating against the split. */
export interface ScreenHere {
  section: NightSection;
  people: Attendee[];
  /** Who of them has asked to sit a round out, as `sittingOutLater()` names them. */
  later: string[];
}

/**
 * Who is checked in, section by section, before round 1 of a night in sections:
 * each by their club rating now against the split, as `sectionFor()` places them when round 1 is
 * paired, a player with no rating yet at the club's starting rating. A preview: the server places
 * everyone when it pairs. A rating its player hid is placed by it where the viewer
 * can read it (staff); where they can't, the player is in `unplaced`, to be placed by
 * the pairing. Null for a night of one section.
 */
export function hereBySection(tonight: Tonight): { sections: ScreenHere[]; unplaced: Attendee[] } | null {
  const sections = sectionsOf(tonight);
  const split = tonight.night.splitRating;
  if (sections === null || split === undefined) return null;
  const here = tonight.attendees.filter((person) => person.checkedIn);
  const ratingOf = (person: Attendee): number | null =>
    person.hiddenRating !== undefined ? person.hiddenRating : (person.rating ?? DEFAULT_INITIAL_RATING);
  return {
    sections: sections.map((section) => {
      const people = here.filter((person) => {
        const rating = ratingOf(person);
        return rating !== null && sectionFor(rating, split) === section.number;
      });
      const ids = new Set(people.map((person) => person.userId));
      const requests = tonight.byeRequests?.filter((request) => ids.has(request.userId));
      return { section, people, later: sittingOutLater({ ...tonight, ...(requests ? { byeRequests: requests } : {}) }) };
    }),
    unplaced: here.filter((person) => ratingOf(person) === null),
  };
}

/** A board's result as the big screen writes it. Null while the game is being played: the cell stays empty. */
export function screenResult(board: Board): string | null {
  if (board.status !== "flagged" && board.result === null) return null;
  return resultLabel(board);
}

/**
 * Whether a board's result can still change, and why (rule 3: a result that can still change
 * never looks final). "disputed" while a player says it is wrong and no organizer has settled it;
 * "waiting" for a report from before that still inside its window. Null for
 * a settled result, and while the game is being played.
 */
export function screenUnsettled(board: Board): "waiting" | "disputed" | null {
  return resultNote(board);
}

/** The few words at the top right: which round, or where the night is instead. */
export function screenRound(tonight: Tonight, phase: ScreenPhase): string {
  const ladder = tonight.night.format === "ladder";
  // A social meetup has no rounds, results or table.
  const social = tonight.night.format === "casual";
  if (phase.kind === "cancelled") return "Cancelled";
  if (phase.kind === "closed") return social ? "Over" : ladder ? "Final tables" : "Final table";
  if (phase.kind === "before-round-1") return social ? "Before the start" : ladder ? "Before seating" : "Before round 1";
  if (phase.kind === "quads") return count(tonight.quads?.length ?? 0, "quad", "quads");
  if (phase.kind === "room") return count(gamesOf(phase.round).length, "game on", "games on");
  // One with no board count pairs once at the start and then steps back.
  if (social) return "Under way";
  const of = tonight.night.rounds === null ? "" : ` of ${tonight.night.rounds}`;
  return `Round ${phase.round.number}${of}`;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The line under it: how far along that is. */
export function screenDetail(tonight: Tonight, phase: ScreenPhase): string | null {
  switch (phase.kind) {
    case "cancelled":
      return null;
    case "before-round-1":
      return `${tonight.attendees.filter((person) => person.checkedIn).length} checked in`;
    case "quads": {
      const quads = screenQuads(tonight);
      return `${quads.filter((quad) => quad.done).length} of ${count(quads.length, "quad", "quads")} finished`;
    }
    case "playing": {
      // A social game has no result, so it is never finished as a round's is.
      if (tonight.night.format === "casual") return null;
      // Finished as roundIsOver() counts it: reported or settled. A disputed board is still open.
      const games = gamesOf(phase.round);
      const done = games.filter((board) => board.status === "submitted" || board.status === "final").length;
      return `${done} of ${count(games.length, "board", "boards")} finished`;
    }
    case "room": {
      const waiting = tonight.looking?.length ?? 0;
      return waiting === 0 ? null : `${waiting} waiting`;
    }
    case "between-rounds":
    case "last-round-over":
      return "Every board finished";
    case "closed":
      return tonight.final === null || tonight.night.format === "casual" ? null : count(tonight.final.length, "player", "players");
  }
}

/**
 * What the room is told, in a sentence or two. Before round 1 it follows the check-in window by the
 * clock, as the home screen does.
 */
export function screenNotice(tonight: Tonight, phase: ScreenPhase, now: Date): string {
  const { night } = tonight;
  switch (phase.kind) {
    case "cancelled":
      return "This meetup is cancelled.";
    case "before-round-1": {
      const window = phaseOf(night, now);
      if (window === "before-checkin") return `Check-in opens at ${clockTime(night.checkinOpensAt)}.`;
      if (window === "checkin-open") {
        return `Check-in is open until ${clockTime(night.checkinClosesAt)}. Check in on your phone when you're in the room.`;
      }
      if (night.format === "ladder") return "Check-in has closed. Not on the list? Find an organizer. Quads show up here when they're seated.";
      if (night.format === "casual") return "Check-in has closed. Not on the list? Find an organizer. Games show up here when the meetup starts.";
      return "Check-in has closed. Not on the list? Find an organizer. Pairings show up here when round 1 starts.";
    }
    case "quads":
      return screenQuads(tonight).every((quad) => quad.done)
        ? "Every quad has finished. The tables are final when an organizer closes the meetup."
        : "Find your quad and its boards. Each quad plays at its own pace: report each result on your phone.";
    case "playing":
      // A social meetup with no board count, after its first games: the guide's words.
      if (night.format === "casual") return "After your first game, play whoever's free, at whichever board opens up.";
      // Every board has a result, and one is a report from before reports were final at once still waiting: it is
      // final in a moment. A disputed one is final, and is shown with the standings, dimmed.
      if (roundIsOver(phase.round)) return `Round ${phase.round.number}'s results are in. A dimmed one can still change.`;
      return `Round ${phase.round.number} is being played. When your game is over, report the result on your phone.`;
    case "room":
      return "Want a game? Sit at a free board, or tap Find me a game on your phone.";
    // Every board has a result, but nobody may be pairing yet, and some of the results can still be
    // disputed: say only what is so, and what comes next.
    case "between-rounds":
      return `Round ${phase.round.number} is over. Round ${phase.round.number + 1} shows up here when it's paired.`;
    case "last-round-over":
      return "That was the last round. The table is final when an organizer closes the meetup.";
    case "closed":
      if (night.format === "casual") return "This meetup is over. Who played whom is on the meetup's page in the app.";
      return night.format === "ladder" && closedQuads(tonight).length > 0
        ? "This meetup is over. Here is how each quad finished."
        : "This meetup is over. Here is how it finished.";
  }
}

/** One place in a quad's table on the big screen. */
export interface ScreenQuadRow {
  userId: string;
  displayName: string;
  /** 1 first. */
  place: number;
  /** The quad table's points: a win is 1, a draw a half. */
  points: number;
  /** On a closed night, who moved by it: the winner up a quad, the last place down. */
  move: "up" | "down" | null;
}

/** A quad of a Ladder night as the big screen shows it. */
export interface ScreenQuad {
  number: number;
  label: string;
  /** Where it plays: "Boards 1 and 2", "Board 9". A quad keeps its boards for the whole meetup. */
  boards: string;
  /** The round it is on: its first with a game still to be reported. Null once every game has a result. */
  round: number | null;
  /** How many rounds it plays. */
  rounds: number;
  /** That round's games, from the top board. Empty once the quad is done. */
  games: Board[];
  /** Who in the quad sits that round out: a quad of three or five has one each round. */
  sittingOut: string[];
  /** Its table, first to last: as it stands while the night is played, as close-night wrote it once closed. */
  rows: ScreenQuadRow[];
  /** Every game has a result, or the night is closed. */
  done: boolean;
  /** A line under the table: a tie for first that wants an armageddon game, or who won it. */
  note: string | null;
}

/** "Board 9", "Boards 1 and 2". */
function boardsWord(numbers: readonly number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  return `${sorted.length === 1 ? "Board" : "Boards"} ${nameList(sorted.map(String))}`;
}

/**
 * Every quad of a seated Ladder night, top first, for the big screen. While the night is open, each
 * quad's table is the rules' own ranking as it stands (`quadTable()`, as the phones show it), and
 * the round it is on is its first with a game nobody has reported: a quad plays at its own pace. Once
 * the night is closed, its tables are close-night's (`closedQuads()`), with who moved.
 */
export function screenQuads(tonight: Tonight): ScreenQuad[] {
  const nameOf = nightNameOf(tonight);
  const boardsOf = (quad: number) => quadBoards(tonight, quad);
  if (tonight.night.status === "closed") {
    return closedQuads(tonight).map((quad) => {
      const games = boardsOf(quad.number);
      return {
        number: quad.number,
        label: quad.label,
        boards: boardsWord(games.map(({ board }) => board.board)),
        round: null,
        rounds: new Set(games.map(({ round }) => round)).size,
        games: [],
        sittingOut: [],
        rows: quad.rows.map(({ userId, displayName, place, points, move }) => ({ userId, displayName, place, points, move })),
        done: true,
        note: quad.pick ? `${nameOf(quad.pick)} won the armageddon game for first.` : null,
      };
    });
  }
  return (tonight.quads ?? []).map((quad) => {
    const games = boardsOf(quad.number);
    const table = quadTable(tonight, quad);
    const round = games.find(({ board }) => board.result === null)?.round ?? null;
    const now = round === null ? [] : games.filter((game) => game.round === round).map((game) => game.board);
    const playing = new Set(now.flatMap((board) => [board.white.userId, board.black?.userId]));
    return {
      number: quad.number,
      label: quad.label,
      boards: boardsWord(games.map(({ board }) => board.board)),
      round,
      rounds: new Set(games.map((game) => game.round)).size,
      games: now,
      sittingOut: round === null ? [] : quad.players.filter((id) => !playing.has(id)).map(nameOf),
      rows: table.order.map((userId, index) => ({ userId, displayName: nameOf(userId), place: index + 1, points: table.scores[userId] ?? 0, move: null })),
      done: round === null,
      // Only what the room needs: a tie for first and its armageddon game, not "the order can change".
      note: table.done ? tableNote(table, nameOf) : null,
    };
  });
}

/** How the quads are laid out on the big screen: a grid, a page of it at a time. */
export interface QuadFit {
  columns: number;
  rows: number;
  /** How many quads one page shows. */
  perPage: number;
  pages: number;
}

/** The most quads one page of the big screen holds: two rows of four, 32 players. */
export const QUADS_PER_PAGE = 8;

/**
 * Lays `length` quads out: one row of up to three, then two rows (four as two by two, five and six
 * three across, seven and eight four across). More than eight turn in pages of equal length.
 */
export function fitQuads(length: number): QuadFit {
  const pages = Math.max(1, Math.ceil(length / QUADS_PER_PAGE));
  const perPage = Math.max(1, Math.ceil(length / pages));
  const columns = perPage <= 3 ? perPage : perPage === 4 ? 2 : perPage <= 6 ? 3 : 4;
  return { columns, rows: Math.ceil(perPage / columns), perPage, pages };
}

/**
 * The sizes of type a list on the big screen can be set in, named by how many rows a column holds
 * at that size: 8 is the roomiest, 16 the smallest that still reads from the back of the room.
 * The stylesheet has a row height and a type size for each.
 */
export const TIERS = [8, 12, 16] as const;
export type Tier = (typeof TIERS)[number];

/** How a list is laid out so it fits the screen without scrolling. */
export interface Fit {
  tier: Tier;
  columns: number;
  /** Rows in each column. */
  rows: number;
  /** How many of the list one page shows. */
  perPage: number;
  /** More than one when the list does not fit even at the smallest size: the screen turns the pages. */
  pages: number;
}

/**
 * Fits a list of `length` rows into a panel that can hold up to `maxColumns` columns. The biggest
 * type that takes the whole list wins, then the fewest columns. A list too long for the smallest
 * type is split into pages of equal length, each set as big as it can be. `spare` is how many rows
 * of the panel something else needs (the bye line under the boards).
 */
export function fitRows(length: number, maxColumns: number, spare = 0): Fit {
  const holds = (tier: Tier, columns: number) => tier * columns - spare;
  const layout = (size: number): { tier: Tier; columns: number } | null => {
    for (const tier of TIERS) {
      for (let columns = 1; columns <= maxColumns; columns++) {
        if (size <= holds(tier, columns)) return { tier, columns };
      }
    }
    return null;
  };
  const most = holds(TIERS[TIERS.length - 1]!, maxColumns);
  const pages = Math.max(1, Math.ceil(length / most));
  const perPage = Math.max(1, Math.ceil(length / pages));
  const { tier, columns } = layout(perPage) ?? { tier: TIERS[TIERS.length - 1]!, columns: maxColumns };
  return { tier, columns, rows: Math.ceil(perPage / columns), perPage, pages };
}

/**
 * How the map of a social meetup's boards is laid out: as many tiles across as down,
 * or one more across, so 25 boards are five rows of five. One page, whatever the count.
 */
export function fitTiles(length: number): { columns: number; rows: number } {
  const columns = Math.max(1, Math.ceil(Math.sqrt(length)));
  return { columns, rows: Math.max(1, Math.ceil(length / columns)) };
}

/** Which page a turn of the screen shows: they come round in order, for ever. */
export function pageAt(turn: number, pages: number): number {
  return pages <= 1 ? 0 : turn % pages;
}

/** "1 to 15 of 30": which rows the page showing holds, for a list that turns. */
export function pageLabel(page: number, fit: Fit, length: number): string {
  const first = page * fit.perPage + 1;
  const last = Math.min(length, (page + 1) * fit.perPage);
  return first === last ? `${first} of ${length}` : `${first} to ${last} of ${length}`;
}
