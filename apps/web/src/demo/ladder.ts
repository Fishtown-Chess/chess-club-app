// The demo's Ladder (see demo.ts): a Ladder season whose first night closed a week
// ago, and tonight's night as its second, once the demo bar makes tonight a Ladder night. Seating,
// taking it back and closing are worked out in the tab with the same rules code as seat-quads and
// close-night: seatLadderNight(), ladderBoards(), ladderQuadTables(), ladderClosingReadiness() and
// closeLadderNight() from packages/rules.
import {
  closeLadderNight,
  ladderBoards,
  ladderClosingReadiness,
  ladderQuadTables,
  ladderSeatingReadiness,
  seatLadderNight,
  type ClosedLadderNight,
  type LadderNightGame,
  type LadderNightStatus,
  type LadderPositionView,
  type LadderQuadSeats,
  type LadderResultView,
  type SwissResult,
} from "@fscc/rules";
import { clubDate, type Night, type NightQuad } from "../events/events";
import type { Season } from "../events/season";
import type { NightResult } from "../functions/functions";
import { ladderMoves, type LadderTable } from "../ladder/ladder";
import { DEMO_LEAGUE_ID, demoGameId, demoNight, demoPeople, demoRating, type DemoBoard, type DemoRound } from "./demo-night";
import type { DemoStore } from "./store";

/** The demo's Ladder season. Not in the seed: the demo bar puts tonight in it. */
export const DEMO_LADDER_SEASON_ID = "b0000000-0000-4000-8000-000000000003";
/** The Ladder season's first night, closed a week before tonight. */
export const DEMO_LADDER_PAST_NIGHT_ID = "c0000000-0000-4000-8000-000000000010";
/** Tonight's name once the demo bar makes it a Ladder night. */
export const DEMO_LADDER_NIGHT_NAME = "Ladder night 2";

const DAY = 24 * 60 * 60_000;
/** The season's per-game points, as the database has them for per_game. */
const POINTS = { win: 10, draw: 6, loss: 2 };
/** Missed weeks in a row before a drop, as a Ladder night without a setting has it. */
const ABSENCE = 2;

const seedId = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Who played the season's first night: the seed's first sixteen. Ellie Park, the player persona, is new tonight. */
const FIRST_NIGHT = Array.from({ length: 16 }, (_, index) => seedId(index + 1));

/** The Ladder season: from a few days before its first night to seven weeks after tonight. */
export function demoLadderSeason(now: Date): Season {
  const tonight = demoNight("open", now)!;
  const day = (offset: number) => clubDate(new Date(Date.parse(tonight.startsAt) + offset * DAY));
  return { id: DEMO_LADDER_SEASON_ID, name: "The Ladder, autumn", startsOn: day(-10), endsOn: day(49), scoringRule: "per_game", format: "ladder", leagueId: DEMO_LEAGUE_ID };
}

/** A made-up result for the first night: mostly the higher rated wins, with draws and the odd upset. */
function firstNightResult(round: number, board: number, white: string, black: string): SwissResult {
  const roll = (round * 7 + board * 3) % 10;
  if (roll < 2) return "1/2-1/2";
  const favourite = demoRating(white) >= demoRating(black) ? "1-0" : "0-1";
  if (roll === 2) return favourite === "1-0" ? "0-1" : "1-0";
  return favourite;
}

/** The season's first night as close-night left it. */
export interface DemoLadderPast {
  night: Night;
  quads: LadderQuadSeats[];
  games: LadderNightGame[];
  closed: ClosedLadderNight;
}

let past: Omit<DemoLadderPast, "night"> | null = null;

/** The first night: seated by club rating, every game played, and closed with the rules. */
export function demoLadderPast(now: Date): DemoLadderPast {
  if (!past) {
    const ratings = new Map(FIRST_NIGHT.map((id) => [id, demoRating(id)]));
    const seating = seatLadderNight({ ladder: [], checkedIn: FIRST_NIGHT, ratings });
    const games = ladderBoards(seating.quads).map((board) => ({ ...board, result: firstNightResult(board.round, board.board, board.white, board.black) }));
    // A quad tied for first played its armageddon game: the first of those tied won it.
    const tables = ladderQuadTables(
      seating.quads.map((quad) => ({ ids: quad.ids })),
      games,
    );
    const quads = seating.quads.map((quad, index) => ({ ids: quad.ids, pick: tables[index]!.needsPick ? tables[index]!.tied[0]! : null }));
    const closed = closeLadderNight({ date: "2026-01-01", finale: false, ladder: seating.ladder, missed: {}, absence: ABSENCE, quads, games, points: POINTS });
    past = { quads, games, closed };
  }
  const tonight = demoNight("open", now)!;
  const earlier = (iso: string) => new Date(Date.parse(iso) - 7 * DAY).toISOString();
  return {
    night: {
      ...tonight,
      id: DEMO_LADDER_PAST_NIGHT_ID,
      name: "Ladder night 1",
      status: "closed",
      format: "ladder",
      rounds: null,
      startsAt: earlier(tonight.startsAt),
      checkinOpensAt: earlier(tonight.checkinOpensAt),
      checkinClosesAt: earlier(tonight.checkinClosesAt),
    },
    ...past,
  };
}

/** The first night's games as its page reads them: every quad's, round by round, all final. */
export function demoLadderPastRounds(now: Date): DemoRound[] {
  const rounds = new Map<number, DemoBoard[]>();
  for (const game of demoLadderPast(now).games) {
    const boards = rounds.get(game.round) ?? [];
    boards.push({
      board: game.board,
      white: game.white,
      black: game.black,
      result: game.result,
      status: "final",
      reportedBy: null,
      claim: null,
      disputedAs: null,
      rematch: false,
      quad: game.quad,
    });
    rounds.set(game.round, boards);
  }
  return [...rounds.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([number, boards]) => ({ number, pairing: "round_robin", boards: boards.sort((a, b) => a.board - b.board) }));
}

/** The first night's quads as its page reads them, with any armageddon winner. */
export function demoLadderPastQuads(now: Date): NightQuad[] {
  return demoLadderPast(now).quads.map((quad, index) => ({ number: index + 1, label: `Quad ${index + 1}`, players: [...quad.ids], pick: quad.pick ?? null }));
}

/** A Ladder night's result as close-night answers with it. */
const resultView = (result: ClosedLadderNight["results"][number]): LadderResultView => ({
  userId: result.id,
  section: result.quad,
  place: result.place,
  gamesPlayed: result.played,
  gamePoints: result.points,
  seasonPoints: result.seasonPoints,
  wins: result.wins,
  draws: result.draws,
  losses: result.losses,
  forfeitWins: result.forfeitWins,
  forfeitLosses: result.forfeitLosses,
});

/** The same, as a night's final table and the season read it. */
export const nightResultOf = (result: LadderResultView): NightResult => ({
  userId: result.userId,
  place: result.place,
  gamesPlayed: result.gamesPlayed,
  gamePoints: result.gamePoints,
  seasonPoints: result.seasonPoints,
  wins: result.wins,
  draws: result.draws,
  losses: result.losses,
  byes: 0,
  forfeitWins: result.forfeitWins,
  forfeitLosses: result.forfeitLosses,
});

/** What the demo keeps of tonight as a Ladder night. */
export interface DemoLadderNight {
  /** Tonight's quads once seated, top first, in seat order, with any armageddon winner. Empty before. */
  quads: { ids: string[]; pick: string | null }[];
  /** The season's ladder with tonight's newcomers on it, from the seating. Null before it. */
  ladder: string[] | null;
  /** What close-night answered, once tonight is closed. */
  closed: { results: LadderResultView[]; ladder: LadderPositionView[] } | null;
}

export const NO_LADDER_NIGHT: DemoLadderNight = { quads: [], ladder: null, closed: null };

/** A game of tonight's quads, as the rules take it. */
function gamesOf(rounds: readonly DemoRound[]): (LadderNightGame & { status: DemoBoard["status"]; claimed: boolean; disputed?: true })[] {
  return rounds.flatMap((round) =>
    round.boards.flatMap((board) =>
      board.black === null || board.quad === undefined
        ? []
        : [
            {
              quad: board.quad,
              round: round.number,
              board: board.board,
              white: board.white,
              black: board.black,
              result: board.result,
              status: board.status,
              claimed: board.claim !== null,
              ...(board.disputedBy ? { disputed: true as const } : {}),
            },
          ],
    ),
  );
}

/** Tonight's rounds as seat_quads() writes them: every game of every quad at once. */
function seatedRounds(quads: readonly { ids: readonly string[]; games: readonly { round: number; white: string; black: string }[] }[]): DemoRound[] {
  const rounds = new Map<number, DemoBoard[]>();
  for (const board of ladderBoards(quads.map((quad) => ({ ids: [...quad.ids], games: quad.games.map((game) => ({ ...game, result: null })) })))) {
    const boards = rounds.get(board.round) ?? [];
    boards.push({
      board: board.board,
      white: board.white,
      black: board.black,
      result: null,
      status: "pending",
      reportedBy: null,
      claim: null,
      disputedAs: null,
      rematch: false,
      quad: board.quad,
    });
    rounds.set(board.round, boards);
  }
  return [...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([number, boards]) => ({ number, pairing: "round_robin", boards }));
}

/**
 * Tonight as a Ladder night, for the demo's functions, stores and bar. `checkedInIds` is who is in
 * the room; `ratingsNow` gives club ratings as they stand, worked out once per seating.
 */
export function demoLadder(store: DemoStore, checkedInIds: () => string[], ratingsNow: () => (id: string) => number) {
  const ladderNight = () => store.state.ladderNight ?? NO_LADDER_NIGHT;
  /** The season's ladder coming into tonight: the first night's, top first. */
  const ladderBefore = (now: Date) => demoLadderPast(now).closed.ladder.map((place) => place.id);
  const seats = (): LadderQuadSeats[] => ladderNight().quads.map((quad) => ({ ids: quad.ids, pick: quad.pick }));

  /** Tonight's quads as the screens read them. */
  function quadsNow(): NightQuad[] {
    return ladderNight().quads.map((quad, index) => ({ number: index + 1, label: `Quad ${index + 1}`, players: quad.ids, pick: quad.pick }));
  }

  /** Who would sit where if seated now, from who is checked in. */
  function seating(now: Date) {
    const checkedIn = checkedInIds();
    const ratingOf = ratingsNow();
    const ratings = new Map(checkedIn.map((id) => [id, ratingOf(id)]));
    return seatLadderNight({ ladder: ladderBefore(now), checkedIn, ratings });
  }

  /** A game of tonight's has been touched: reported, settled or claimed. */
  const started = () =>
    store.state.rounds.flatMap((round) =>
      round.boards
        .filter((board) => board.black !== null && (board.status !== "pending" || board.reportedBy !== null || board.claim !== null))
        .map((board) => ({ round: round.number, board: board.board })),
    );

  function closing(night: Night, armageddon: readonly { quad: number; winner: string }[] = []) {
    const picks = new Map(armageddon.map((pick) => [pick.quad, pick.winner]));
    const quads = seats().map((quad, index) => ({ ...quad, pick: picks.get(index + 1) ?? quad.pick ?? null }));
    return { quads, readiness: ladderClosingReadiness({ status: night.status, format: night.format, quads, games: gamesOf(store.state.rounds) }) };
  }

  /** Where tonight stands, as night-status adds it for a Ladder night. */
  function status(night: Night, now: Date): LadderNightStatus {
    const seated = ladderNight().quads.length > 0;
    const readiness = ladderSeatingReadiness({ status: night.status, format: night.format, seated, checkedIn: checkedInIds().length, otherSeatedNight: null });
    const games = gamesOf(store.state.rounds);
    const tables = ladderQuadTables(seats(), games);
    const close = closing(night).readiness;
    return {
      seated,
      canSeat: readiness.canSeat,
      seatBlockers: readiness.blockers,
      ifSeatedNow: readiness.canSeat ? seating(now).quads.map((quad) => quad.ids) : null,
      canUnseat: seated && night.status === "open" && started().length === 0,
      quads: quadsNow().map((quad, index) => {
        const mine = store.state.rounds.flatMap((round) =>
          round.boards
            .filter((board) => board.quad === quad.number && board.black !== null)
            .map((board) => ({ gameId: demoGameId(round.number, board.board), round: round.number, board: board.board, whiteId: board.white, blackId: board.black! })),
        );
        return {
          sectionId: `demo-quad-${quad.number}`,
          number: quad.number,
          label: quad.label,
          players: quad.players,
          rounds: new Set(mine.map((game) => game.round)).size,
          games: mine,
          table: tables[index]!,
        };
      }),
      canClose: close.canClose,
      closeBlockers: close.blockers,
    };
  }

  /** Seats tonight, as seat_quads() does: the quads, their games, and the ladder with tonight's newcomers. */
  function seat(now: Date) {
    const seated = seating(now);
    store.change(
      {
        rounds: seatedRounds(seated.quads),
        ladderNight: { quads: seated.quads.map((quad) => ({ ids: quad.ids, pick: null })), ladder: seated.ladder, closed: null },
      },
      false,
    );
    store.nightChanged();
  }

  /** Takes the seating back, as unseat_quads() does: the games go, and the newcomers leave the ladder. */
  function unseat() {
    store.change({ rounds: [], ladderNight: NO_LADDER_NIGHT }, false);
    store.nightChanged();
  }

  /** Closes tonight with the rules' closeLadderNight(): the quads ranked, the ladder moved, the season points. */
  function close(night: Night, armageddon: readonly { quad: number; winner: string }[], now: Date) {
    const { quads } = closing(night, armageddon);
    const before = demoLadderPast(now).closed.ladder;
    const closed = closeLadderNight({
      date: clubDate(new Date(night.startsAt)),
      finale: false,
      ladder: ladderNight().ladder ?? ladderBefore(now),
      missed: Object.fromEntries(before.map((place) => [place.id, place.missed])),
      absence: ABSENCE,
      quads,
      games: gamesOf(store.state.rounds),
      points: POINTS,
    });
    const results = closed.results.map(resultView);
    const ladder = closed.ladder.map((place) => ({ userId: place.id, rank: place.rank, quad: place.quad, missedWeeks: place.missed }));
    store.change(
      {
        ladderNight: { ...ladderNight(), quads: quads.map((quad) => ({ ids: [...quad.ids], pick: quad.pick ?? null })), closed: { results, ladder } },
        closedResults: results.map(nightResultOf),
      },
      false,
    );
    store.nightChanged();
    return { results, ladder };
  }

  /** The Ladder season's ladder as loadLadder() reads it, with who moved at its latest closed night. */
  function ladderTable(now: Date, tonight: Night | null): LadderTable {
    const first = demoLadderPast(now);
    const names = new Map(demoPeople().map((person) => [person.userId, person.displayName]));
    const closedTonight = ladderNight().closed;
    const places = closedTonight
      ? closedTonight.ladder
      : (ladderNight().ladder ?? ladderBefore(now)).map((id, index) => {
          const was = first.closed.ladder.find((place) => place.id === id);
          return { userId: id, rank: index + 1, quad: Math.floor(index / 4) + 1, missedWeeks: was?.missed ?? 0 };
        });
    const lines = closedTonight
      ? closedTonight.results.map((result) => ({ userId: result.userId, section: result.section, place: result.place }))
      : first.closed.results.map((result) => ({ userId: result.id, section: result.quad, place: result.place }));
    const before = closedTonight ? new Set(FIRST_NIGHT) : new Set<string>();
    const moves = ladderMoves(places, { lines, absence: ABSENCE }, before);
    const last = closedTonight && tonight ? tonight : first.night;
    return {
      season: demoLadderSeason(now),
      rows: places.map((place) => ({ ...place, displayName: store.nameOf(place.userId) || names.get(place.userId) || "A player", move: moves.get(place.userId) ?? null })),
      lastNight: { id: last.id, name: last.name, startsAt: last.startsAt },
    };
  }

  /** The Ladder season's nights as the season's table adds them up: the first, and tonight's once closed. */
  function seasonNights(now: Date, tonight: Night | null): { night: Night; results: NightResult[] }[] {
    const first = demoLadderPast(now);
    const nights = [{ night: first.night, results: first.closed.results.map(resultView).map(nightResultOf) }];
    const closedTonight = ladderNight().closed;
    if (closedTonight && tonight) nights.push({ night: tonight, results: closedTonight.results.map(nightResultOf) });
    return nights;
  }

  return { quadsNow, status, seat, unseat, close, closing, started, ladderTable, seasonNights };
}

export type DemoLadder = ReturnType<typeof demoLadder>;

/** What the demo bar changes to make tonight a Ladder night of the Ladder season. */
export const LADDER_EDITS = { format: "ladder" as const, name: DEMO_LADDER_NIGHT_NAME, rounds: null };
