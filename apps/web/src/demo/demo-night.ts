// The demo's one club night (see demo.ts). Made up, like everything else in the demo: the same
// 24 people as supabase/seed.sql, and a night whose check-in window moves with the demo bar so
// every state of the home screen can be looked at without waiting for the clock.
import {
  pairingReadiness,
  pairSwissRound,
  swissNightResults,
  type NightGameStatus,
  type ReportStatus,
  type RoundPairing,
  type SwissNightResult,
  type SwissPlayer,
  type SwissResult,
  type SwissRound,
} from "@fscc/rules";
import { club } from "@club/demo/club";
import type { Attendee, FinalResult, Night, NoShowClaim } from "../events/events";
import { DEFAULT_SPACES_GRACE_MINUTES } from "../events/spaces";
import { clubDate, type Season } from "../events/season";
import type { NightStatus } from "../functions/functions";
import type { StaffMove } from "../events/organizer-change";
import type { SettledAction } from "../organize/settled";

/** Where the demo's night is in its evening. The demo bar switches between them. */
export type DemoNight = "none" | "before" | "open" | "closed" | "cancelled";

export const DEMO_NIGHT_ID = "c0000000-0000-4000-8000-000000000002";

/**
 * The demo's night is full: twenty spaces, all taken by the twenty who signed
 * up, and three more waiting, in this order. A newcomer sees "Join the waitlist".
 */
export const DEMO_SPACES = 20;

const MINUTE = 60_000;

/**
 * Minutes from the next quarter hour that check-in opens, check-in closes and the night starts,
 * for each state. Counting from the quarter hour keeps the times on the screen tidy ("7:15 PM",
 * not "7:09 PM") and still puts "now" on the right side of each one.
 *
 * "closed" starts the night two quarter hours back, not one: it is between fifteen and thirty
 * minutes old, so the five minutes it holds its spaces after the start are always
 * over, and the state shows a night whose spaces are released whatever the clock says.
 */
const TIMES: Record<Exclude<DemoNight, "none">, { opens: number; closes: number; starts: number }> = {
  before: { opens: 120, closes: 180, starts: 180 },
  open: { opens: -30, closes: 60, starts: 60 },
  closed: { opens: -90, closes: -30, starts: -30 },
  cancelled: { opens: 120, closes: 180, starts: 180 },
};

export function demoNight(state: DemoNight, now: Date): Night | null {
  if (state === "none") return null;
  const quarter = 15 * MINUTE;
  const base = Math.ceil(now.getTime() / quarter) * quarter;
  const at = (minutes: number) => new Date(base + minutes * MINUTE).toISOString();
  const { opens, closes, starts } = TIMES[state];
  return {
    id: DEMO_NIGHT_ID,
    name: "Swiss night 4",
    status: state === "cancelled" ? "cancelled" : "open",
    format: "swiss",
    startsAt: at(starts),
    checkinOpensAt: at(opens),
    checkinClosesAt: at(closes),
    location: "The back room",
    address: club.address,
    rounds: 5,
    timeControl: { minutes: 10, increment: 0 },
    // As the database gives a Swiss night: three minutes for the opponent to answer a report.
    confirmWindowSeconds: 180,
    spaces: DEMO_SPACES,
    // Held for five minutes after the start, as a night is unless its organizer says otherwise.
    spacesGraceMinutes: DEFAULT_SPACES_GRACE_MINUTES,
    // Never moved yet: the calendar entry's first version.
    sequence: 0,
    leagueId: DEMO_LEAGUE_ID,
  };
}

// The seed's 24 players, in its order, so player 20 is Ellie Park, 2 is Priya Raman and 1 is Marcus Bell.
const NAMES = [
  "Marcus Bell",
  "Priya Raman",
  "Dmitri Volkov",
  "Hannah Osei",
  "Theo Lindqvist",
  "Rosa Delgado",
  "Jamal Carter",
  "Mei Tanaka",
  "Owen Fitzgerald",
  "Sofia Marchetti",
  "Kwame Mensah",
  "Lena Hoffmann",
  "Diego Alvarez",
  "Grace Nakamura",
  "Felix Brandt",
  "Aisha Rahman",
  "Tomasz Kowalski",
  "Nora Quinn",
  "Sam Okafor",
  "Ellie Park",
  "Ravi Patel",
  "Maya Johansson",
  "Ben Castellano",
  "Zoe Whitfield",
];

// The seed's outside ratings, in the same order; the last three gave none and start at 400.
const RATINGS = [
  1810, 1725, 1690, 1640, 1580, 1520, 1460, 1390, 1310, 1240, 1160, 1080, 960, 890, 820, 760, 680, 590, 480, 410, 320,
];
const STARTING_RATING = 400;

/** In the room once check-in has opened, as in the seed: players 1, 2, 3, 7 and 9. */
const EARLY = new Set([1, 2, 3, 7, 9]);

const seedId = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Owen Fitzgerald, who leaves once round 1 is played out, as somebody always does. */
export const DEMO_LEAVER = seedId(9);

/**
 * Who waits for a space on the demo's full night, first in line first: Ravi Patel, Maya
 * Johansson and Zoe Whitfield. Not Ben Castellano, who stands for a player from before the terms.
 */
export const DEMO_WAITLIST: readonly string[] = [seedId(21), seedId(22), seedId(24)];

// Made-up guests who came to the season's earlier nights, not tonight's, so a past night's table has
// thirty rows to read on a phone and the season forty. Not in the seed.
const GUESTS: readonly { name: string; rating: number }[] = [
  { name: "Iris Bellamy", rating: 1490 },
  { name: "Tobias Reyes", rating: 1330 },
  { name: "June Achterberg", rating: 1120 },
  { name: "Malik Osgood", rating: 930 },
  { name: "Celia Varga", rating: 710 },
  { name: "Hugo Lindahl", rating: 540 },
  { name: "Anika Brooks", rating: 1620 },
  { name: "Desmond Hale", rating: 1270 },
  { name: "Lucia Ferrante", rating: 1010 },
  { name: "Reuben Marsh", rating: 860 },
  { name: "Ingrid Solberg", rating: 640 },
  { name: "Kofi Antwi", rating: 1450 },
  { name: "Paloma Ruiz", rating: 1180 },
  { name: "Elias Thorne", rating: 790 },
  { name: "Wren Gallagher", rating: 600 },
  { name: "Omar Haddad", rating: 450 },
];
// In the players' range of ids, after the seed's 24: 101 onwards.
const guestId = (n: number) => `a0000000-0000-4000-8000-${String(100 + n).padStart(12, "0")}`;

/** Everyone the demo has made up, seed and guests, for an organizer looking a member up. */
export function demoPeople(): { userId: string; displayName: string }[] {
  return [
    ...NAMES.map((displayName, index) => ({ userId: seedId(index + 1), displayName })),
    ...GUESTS.map(({ name }, index) => ({ userId: guestId(index + 1), displayName: name })),
  ];
}

/** A demo player's name: one of the seed's 24 or a guest of the past night. Null for anyone else. */
export function demoName(userId: string): string | null {
  const n = NAMES.findIndex((_, index) => seedId(index + 1) === userId);
  if (n !== -1) return NAMES[n]!;
  const g = GUESTS.findIndex((_, index) => guestId(index + 1) === userId);
  return g === -1 ? null : GUESTS[g]!.name;
}

/** Whether a demo player gave a rating of their own: the seed's first 21 and the guests did. */
export function seedGaveRating(userId: string): boolean {
  const n = NAMES.findIndex((_, index) => seedId(index + 1) === userId);
  if (n !== -1) return RATINGS[n] !== undefined;
  return GUESTS.some((_, index) => guestId(index + 1) === userId);
}

/** A demo player's club rating: the seed's, a guest's, or the starting rating for anyone else. */
export function demoRating(userId: string): number {
  const n = NAMES.findIndex((_, index) => seedId(index + 1) === userId);
  if (n !== -1) return RATINGS[n] ?? STARTING_RATING;
  const g = GUESTS.findIndex((_, index) => guestId(index + 1) === userId);
  return g === -1 ? STARTING_RATING : GUESTS[g]!.rating;
}

/** One board of a round the demo has paired, kept as the database keeps a game. */
export interface DemoBoard {
  board: number;
  white: string;
  /** Null for the bye, and for a requested bye, whose result is 1/2-1/2. */
  black: string | null;
  /** Null until someone reports it. */
  result: SwissResult | null;
  /** Nobody reported it, reported, disputed, settled. */
  status: ReportStatus;
  /** Who made the report that stands. */
  reportedBy: string | null;
  /** When that report was made (ISO), for the player's countdown to it standing. */
  reportedAt?: string;
  /** A no-show claim nobody has settled. */
  claim: NoShowClaim | null;
  /** On a disputed game, what the disputing player said it was. */
  disputedAs: string | null;
  /** Who says the result is wrong, while no organizer has settled it. */
  disputedBy?: string | null;
  /**
   * The dispute an organizer's result settled a moment ago, kept so their Undo can put it back, as
   * restore_report() does.
   */
  settledDispute?: { by: string; as: string | null } | null;
  rematch: boolean;
  /** On a Ladder night, the quad the game is in, 1 the top. */
  quad?: number;
  /** On a night in sections, the board's section: 1 the top. Left out otherwise. */
  section?: number;
  /** What an organizer last did to it, by whom (a user id) and when, as the audit log has it. */
  settled?: { action: SettledAction; by: string; at: string } | null;
  /**
   * Every change an organizer made to its result, oldest first, as the audit log has them: what the
   * players' cards say an organizer changed is worked out from these.
   */
  staffMoves?: StaffMove[];
  /**
   * At a social meetup that keeps finding games: the room's game this board shows.
   * A board has one game after another there, so the game's id comes from it, not from the board.
   */
  roomGame?: number;
}

/** A game's id at a social meetup that keeps finding games: the room's own number for it. */
export const roomGameId = (game: number): string => `demo-room-game-${game}`;

/** A round the demo has paired. */
export interface DemoRound {
  number: number;
  /**
   * On a night in sections, the section the round is of: each section has rounds of its own, round 1
   * one for each. Left out on any other night.
   */
  section?: number;
  /** How it was paired, as the database keeps it with the round: as a Swiss, or from a round robin. */
  pairing: RoundPairing;
  /** When it was paired (ISO): a player's no-show claim opens five minutes on. Left out of a round from before. */
  pairedAt?: string;
  boards: DemoBoard[];
}

/**
 * A board's game id: the same in the rounds the screen reads and in what pair-round answers. A
 * section's round numbers its own boards, so its games' ids name the section.
 */
export function demoGameId(round: number, board: number, section?: number): string {
  return section === undefined ? `demo-round-${round}-board-${board}` : `demo-round-${round}-section-${section}-board-${board}`;
}

/** A board's game id on a past night, so no two nights' games share one. */
export function pastGameId(nightId: string, round: number, board: number): string {
  return `${nightId}-round-${round}-board-${board}`;
}

/**
 * A round as an older demo saved it, from before a board had a status: a result was always
 * final then. Read so a tab left open across a deploy carries on where it was.
 */
export function upgradeRound(round: DemoRound): DemoRound {
  // A round saved before a round said how it was paired was a Swiss round: there was no other kind.
  const pairing = (round as Partial<DemoRound>).pairing ?? "swiss";
  return {
    number: round.number,
    ...(round.section !== undefined ? { section: round.section } : {}),
    pairing,
    boards: round.boards.map((board) => {
      const saved: Partial<DemoBoard> = board;
      return {
        board: board.board,
        white: board.white,
        black: board.black,
        result: board.result,
        status: saved.status ?? (board.result === null ? "pending" : "final"),
        reportedBy: saved.reportedBy ?? null,
        ...(saved.reportedAt ? { reportedAt: saved.reportedAt } : {}),
        // A claim saved before claims had ids gets one.
        claim: saved.claim ? { ...saved.claim, id: saved.claim.id ?? `claim-${round.number}-${board.board}` } : null,
        disputedAs: saved.disputedAs ?? null,
        ...(saved.disputedBy ? { disputedBy: saved.disputedBy } : {}),
        rematch: board.rematch,
        ...(saved.quad ? { quad: saved.quad } : {}),
        ...(saved.section !== undefined ? { section: saved.section } : {}),
        settled: saved.settled ?? null,
        ...(saved.staffMoves ? { staffMoves: saved.staffMoves } : {}),
      };
    }),
  };
}

/**
 * Who is coming and who is here, before anything the viewer has done. As in the seed, the first
 * twenty signed up. Nobody is in the room until check-in opens.
 */
export function demoAttendees(state: DemoNight): Attendee[] {
  if (state === "none" || state === "cancelled") return [];
  const windowHasOpened = state !== "before";
  return NAMES.map((displayName, index) => {
    const n = index + 1;
    // The rating they started the season on; the demo backend shows the club rating as it stands.
    const userId = seedId(n);
    return { userId, displayName, rating: demoRating(userId), signedUp: n <= 20, checkedIn: windowHasOpened && EARLY.has(n) };
  }).filter((person) => person.signedUp || person.checkedIn);
}

/** Every game of the demo's night, as the rules check them before pairing a round or closing the night. */
export function demoGameStatuses(rounds: readonly DemoRound[]): NightGameStatus[] {
  return rounds.flatMap((round) =>
    round.boards.map((board) => ({
      round: round.number,
      board: board.board,
      status: board.status,
      claimed: board.claim !== null,
      ...(board.disputedBy ? { disputed: true } : {}),
      ...(round.section !== undefined ? { section: round.section } : {}),
    })),
  );
}

/**
 * What `night-status` says about the demo's night, by the same rule the server uses: the next round
 * waits on every board, of any round, that nobody has reported, that is disputed, or that has a
 * no-show claim to settle. An organizer can send an earlier round's game back to no result here too.
 */
export function demoNightStatus(
  night: Night,
  checkedIn: number,
  rounds: readonly DemoRound[],
  sittingOut = 0,
  /** Before round 1 of a night in sections: each section and how many in it would play. */
  sections?: readonly { number: number; label: string; playing: number }[],
): Omit<NightStatus, "nextBye"> {
  const readiness = pairingReadiness({
    status: night.status,
    format: night.format,
    settings: { rounds: night.rounds },
    roundsPaired: rounds.reduce((highest, round) => Math.max(highest, round.number), 0),
    games: demoGameStatuses(rounds),
    checkedIn,
    ...(sittingOut > 0 ? { sittingOut } : {}),
    ...(sections ? { sections } : {}),
    // A night in sections once round 1 is paired: each section pairs its own.
    ...(rounds.some((round) => round.section !== undefined) ? { bySection: true } : {}),
  });
  return { eventId: night.id, name: night.name, status: night.status, format: night.format, checkedIn, ...readiness };
}

/** The season the demo's nights belong to, as in the seed. */
export const DEMO_SEASON_ID = "b0000000-0000-4000-8000-000000000001";
/** The club's own league, which every night and season of the demo's own is in. */
export const DEMO_LEAGUE_ID = "d0000000-0000-4000-8000-000000000001";
/** A second league, with one season and no nights yet, so the league picker and field show. */
export const DEMO_KIDS_LEAGUE_ID = "d0000000-0000-4000-8000-000000000002";
export const DEMO_KIDS_SEASON_ID = "b0000000-0000-4000-8000-000000000004";

/** The past night with thirty players: Swiss night 1, as in the seed. */
export const DEMO_PAST_NIGHT_ID = "c0000000-0000-4000-8000-000000000001";

const seats = (from: number, to: number, id: (n: number) => string) =>
  Array.from({ length: to - from + 1 }, (_, index) => id(from + index));

/**
 * The season's nights before tonight's, a week apart, oldest first: thirty, then twenty-eight, then
 * thirty-two, forty different people in all.
 */
const PAST_NIGHTS: readonly { id: string; name: string; weeksAgo: number; players: readonly string[] }[] = [
  { id: DEMO_PAST_NIGHT_ID, name: "Swiss night 1", weeksAgo: 3, players: [...seats(1, 24, seedId), ...seats(1, 6, guestId)] },
  {
    id: "c0000000-0000-4000-8000-000000000003",
    name: "Swiss night 2",
    weeksAgo: 2,
    players: [...seats(1, 20, seedId), ...seats(7, 14, guestId)],
  },
  {
    id: "c0000000-0000-4000-8000-000000000004",
    name: "Swiss night 3",
    weeksAgo: 1,
    players: [...seats(3, 24, seedId), ...seats(1, 2, guestId), ...seats(9, 16, guestId)],
  },
];

/** A made-up result for a past board: mostly the higher rated wins, with draws and the odd upset. */
function pastResult(night: number, round: number, board: number, white: string, black: string): SwissResult {
  const roll = (night * 5 + round * 7 + board * 3) % 10;
  if (roll < 3) return "1/2-1/2";
  const favourite = demoRating(white) >= demoRating(black) ? "1-0" : "0-1";
  if (roll === 3) return favourite === "1-0" ? "0-1" : "1-0";
  return favourite;
}

/** A past night as the demo keeps it: its games, and the results close-night would have written. */
export interface DemoPastNight {
  night: Night;
  rounds: DemoRound[];
  /** In place order, with how each player's games went, as close-night works them out. */
  results: SwissNightResult[];
}

let played: Omit<DemoPastNight, "night">[] | null = null;

/** Five rounds paired by the same rules code as tonight, with made-up results. */
function playNight(index: number, ids: readonly string[]): Omit<DemoPastNight, "night"> {
  const players: SwissPlayer[] = ids.map((id) => ({ id, rating: demoRating(id) }));
  const history: SwissRound[] = [];
  const rounds: DemoRound[] = [];
  for (let number = 1; number <= 5; number++) {
    const { boards, bye } = pairSwissRound(players, history, { totalRounds: 5 });
    const games = boards.map(({ board, white, black, rematch }) => ({
      board,
      white,
      black,
      result: pastResult(index, number, board, white, black),
      status: "final" as const,
      reportedBy: null,
      claim: null,
      disputedAs: null,
      rematch,
    }));
    const byes =
      bye === null
        ? []
        : [{ board: boards.length + 1, white: bye, black: null, result: "+/-" as const, status: "final" as const, reportedBy: null, claim: null, disputedAs: null, rematch: false }];
    rounds.push({ number, pairing: "swiss", boards: [...games, ...byes] });
    history.push({ games: games.map(({ white, black, result }) => ({ white, black, result })), byes: bye === null ? [] : [bye] });
  }
  return { rounds, results: swissNightResults(players, history) };
}

/**
 * The season's nights before tonight's, oldest first: each paired and played as above,
 * and closed with the table close-night would have written. Worked out once, the first time they
 * are asked for; their dates follow tonight's, a week apart.
 */
export function demoPastNights(now: Date): DemoPastNight[] {
  played ??= PAST_NIGHTS.map((plan, index) => playNight(index, plan.players));
  const tonight = demoNight("open", now)!;
  return PAST_NIGHTS.map((plan, index) => {
    const earlier = (iso: string) => new Date(Date.parse(iso) - plan.weeksAgo * 7 * 24 * 60 * MINUTE).toISOString();
    return {
      night: {
        ...tonight,
        id: plan.id,
        name: plan.name,
        status: "closed",
        startsAt: earlier(tonight.startsAt),
        checkinOpensAt: earlier(tonight.checkinOpensAt),
        checkinClosesAt: earlier(tonight.checkinClosesAt),
      },
      ...played![index]!,
    };
  });
}

/** A night's results as the final table reads them. */
export const finalOf = (results: readonly SwissNightResult[]): FinalResult[] =>
  results.map((result) => ({ userId: result.id, place: result.place, gamePoints: result.points, seasonPoints: result.seasonPoints }));

/** Season 1, from a few days before its first night to five weeks after tonight's. */
export function demoSeason(now: Date): Season {
  const tonight = demoNight("open", now)!;
  const day = (offsetDays: number) => clubDate(new Date(Date.parse(tonight.startsAt) + offsetDays * 24 * 60 * MINUTE));
  return { id: DEMO_SEASON_ID, name: "Season 1", startsOn: day(-24), endsOn: day(35), scoringRule: "per_game", leagueId: DEMO_LEAGUE_ID };
}

/** The kids' league's first season: from two weeks after tonight, for eight weeks. No night is in it yet. */
export function demoKidsSeason(now: Date): Season {
  const tonight = demoNight("open", now)!;
  const day = (offsetDays: number) => clubDate(new Date(Date.parse(tonight.startsAt) + offsetDays * 24 * 60 * MINUTE));
  return { id: DEMO_KIDS_SEASON_ID, name: "Spring term", startsOn: day(15), endsOn: day(71), scoringRule: "per_game", leagueId: DEMO_KIDS_LEAGUE_ID };
}
