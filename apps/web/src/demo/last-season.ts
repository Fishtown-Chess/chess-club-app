// The demo's season before this one: eight weekly nights that fourteen of the seed's players
// came to, made up so that a regular's profile has enough games to page through, a second season
// to narrow them by, and a bye, a bye she asked for and two forfeits among them.
//
// It exists for the profile's history. Its nights open from there, each with its rounds and its
// final table, and they are not in the list of past nights or in the season's table, which show
// the season under way as they did. It is not replayed into the club ratings either: those start
// this season from the seed's ratings, as before. Each game's change here is worked out with the
// same Glicko-2 as the rest, in a replay of its own, and a regular's history is strung backwards
// from the rating they started this season on, so the list runs on from one season into the next.
import {
  INITIAL_VOLATILITY,
  rateGame,
  SEEDED_DEVIATION,
  shownRating,
  swissNightResults,
  type ClubRating,
  type SwissPlayer,
  type SwissResult,
  type SwissRound,
} from "@fscc/rules";
import { clubTimeZone } from "../club/club";
import { clubDate, type Season } from "../events/season";
import { DEMO_LEAGUE_ID, demoNight, demoRating, pastGameId, type DemoBoard, type DemoPastNight, type DemoRound } from "./demo-night";

export const DEMO_LAST_SEASON_ID = "b0000000-0000-4000-8000-000000000002";

const WEEK = 7 * 24 * 60 * 60_000;
const NIGHTS = 8;
const ROUNDS = 5;
/** The last of its nights was this many weeks before tonight: five weeks before this season's first. */
const ENDED_WEEKS_AGO = 8;

// The seed's players 8 to 21: Mei Tanaka to Ravi Patel, Ellie Park among them. The organizers, the
// top seeds and the three who gave no rating joined this season.
const seedId = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PLAYERS: readonly string[] = Array.from({ length: 14 }, (_, index) => seedId(8 + index));
/** Ellie Park, the demo's player: the made-up byes and forfeits are hers, so her history shows them. */
const REGULAR = seedId(20);

const nightId = (n: number) => `c0000000-0000-4000-8000-${String(100 + n).padStart(12, "0")}`;

/** Who plays whom in round `r` of an all-play-all of the fourteen: every pair meets once in thirteen rounds. */
function pairs(r: number): [string, string][] {
  const last = PLAYERS.length - 1;
  const turned = (index: number) => PLAYERS[(index + r) % last]!;
  const out: [string, string][] = [[turned(0), PLAYERS[last]!]];
  for (let i = 1; i < PLAYERS.length / 2; i++) out.push([turned(i), turned(last - i)]);
  // Colours turn about. Everyone moves one place along each round, so going by the place gives a
  // player White one round and Black the next; the one who stays put goes by the round.
  return out.map(([a, b], index) => ((index === 0 ? r : index) % 2 === 0 ? [a, b] : [b, a]));
}

/** A made-up result: mostly the higher rated wins, with draws and the odd upset, as on the season's nights. */
function madeUpResult(night: number, round: number, board: number, white: string, black: string): SwissResult {
  // Stirred, because a player's board goes up one with each round: a plain sum would give them the
  // same roll all night.
  const roll = (night * 7 + round * 3 + board * 5 + (night + 1) * (round + 2) * (board + 3)) % 10;
  if (roll < 3) return "1/2-1/2";
  const favourite = demoRating(white) >= demoRating(black) ? "1-0" : "0-1";
  if (roll === 3) return favourite === "1-0" ? "0-1" : "1-0";
  return favourite;
}

interface Played {
  nights: Omit<DemoPastNight, "night">[];
  /** What each rated game moved, by game id, in whole points. */
  changes: Map<string, { white: number; black: number }>;
  /**
   * Where each player's rating stood when the season ended: how many rated games, how sure, and the
   * rating the replay started them on and left them on, for the season's rating-gain award.
   */
  standing: Map<string, { games: number; deviation: number; from: number; to: number }>;
}

let played: Played | null = null;

function play(): Played {
  const nights: Omit<DemoPastNight, "night">[] = [];
  const changes = new Map<string, { white: number; black: number }>();
  const ratings = new Map<string, ClubRating>();
  const get = (id: string): ClubRating =>
    ratings.get(id) ?? { rating: demoRating(id), deviation: SEEDED_DEVIATION, volatility: INITIAL_VOLATILITY, games: 0, lastPlayedAt: null };

  for (let night = 0; night < NIGHTS; night++) {
    const firstRound = (night * ROUNDS) % (PLAYERS.length - 1);
    // One week the regular was away. Another week the player she was due to meet in round 3 was,
    // so she sat that round out with the point: the season's bye.
    const away =
      night === 2 ? REGULAR : night === 5 ? pairs(firstRound + 2).find((pair) => pair.includes(REGULAR))!.find((id) => id !== REGULAR)! : null;
    const here: SwissPlayer[] = PLAYERS.filter((id) => id !== away).map((id) => ({ id, rating: demoRating(id) }));
    const history: SwissRound[] = [];
    const rounds: DemoRound[] = [];
    // The season is spaced a week apart, whatever today is: only the gaps matter to a rating.
    const at = night * WEEK;

    for (let round = 0; round < ROUNDS; round++) {
      const boards: DemoBoard[] = [];
      const byes: string[] = [];
      // One week she had to miss round 2 and asked to sit it out: no points, and
      // the player she was due to meet had the odd-room bye.
      const sat: string[] = [];
      const board = (white: string, black: string | null, result: SwissResult): DemoBoard => ({
        board: boards.length + 1,
        white,
        black,
        result,
        status: "final",
        reportedBy: null,
        claim: null,
        disputedAs: null,
        rematch: false,
      });
      for (const [white, black] of pairs(firstRound + round)) {
        if (white === away || black === away) {
          byes.push(white === away ? black : white);
          continue;
        }
        if (night === 3 && round === 1 && (white === REGULAR || black === REGULAR)) {
          sat.push(REGULAR);
          byes.push(white === REGULAR ? black : white);
          continue;
        }
        const hers = white === REGULAR || black === REGULAR;
        let result = madeUpResult(night, round + 1, boards.length + 1, white, black);
        // Two no-shows, upheld: the regular's opponent never came one week, and another week she was late herself.
        if (hers && night === 6 && round === 0) result = white === REGULAR ? "+/-" : "-/+";
        if (hers && night === 1 && round === 4) result = white === REGULAR ? "-/+" : "+/-";
        boards.push(board(white, black, result));
      }
      for (const id of byes) boards.push(board(id, null, "+/-"));
      for (const id of sat) boards.push(board(id, null, "1/2-1/2"));
      rounds.push({ number: round + 1, pairing: "swiss", boards });
      history.push({
        games: boards.flatMap(({ white, black, result }) => (black === null ? [] : [{ white, black, result }])),
        byes,
        ...(sat.length > 0 ? { requestedByes: sat } : {}),
      });

      // The ratings, game by game, as recompute_ratings() applies them: idle weeks first, and only a
      // game played to a result.
      for (const game of boards) {
        const { black, result } = game;
        if (black === null || (result !== "1-0" && result !== "0-1" && result !== "1/2-1/2")) continue;
        const [w, b] = [get(game.white), get(black)];
        const next = rateGame(w, b, result === "1-0" ? 1 : result === "0-1" ? 0 : 0.5, at, clubTimeZone());
        ratings.set(game.white, next.white);
        ratings.set(black, next.black);
        changes.set(pastGameId(nightId(night + 1), round + 1, game.board), {
          white: shownRating(next.white.rating) - shownRating(w.rating),
          black: shownRating(next.black.rating) - shownRating(b.rating),
        });
      }
    }
    nights.push({ rounds, results: swissNightResults(here, history) });
  }

  const standing = new Map(
    // A history is strung backwards from the rating a player started this season on (see the top of
    // the file), so that is where last season left them, and it began as far back as the replay moved them.
    [...ratings].map(([id, rating]) => {
      const to = demoRating(id);
      return [id, { games: rating.games, deviation: rating.deviation, from: to - (shownRating(rating.rating) - to), to }];
    }),
  );
  return { nights, changes, standing };
}

/**
 * Last season's nights, oldest first, each closed with the table close-night would have written.
 * Worked out once; their dates follow tonight's, a week apart.
 */
export function demoLastSeasonNights(now: Date): DemoPastNight[] {
  played ??= play();
  const tonight = demoNight("open", now)!;
  return played.nights.map((night, index) => {
    const weeksAgo = ENDED_WEEKS_AGO + (NIGHTS - 1 - index);
    const earlier = (iso: string) => new Date(Date.parse(iso) - weeksAgo * WEEK).toISOString();
    return {
      night: {
        ...tonight,
        id: nightId(index + 1),
        name: `Warm-up night ${index + 1}`,
        status: "closed",
        startsAt: earlier(tonight.startsAt),
        checkinOpensAt: earlier(tonight.checkinOpensAt),
        checkinClosesAt: earlier(tonight.checkinClosesAt),
      },
      ...night,
    };
  });
}

/** Last season: from a few days before its first night to a few days after its last. */
export function demoLastSeason(now: Date): Season {
  const nights = demoLastSeasonNights(now);
  const day = (iso: string, offsetDays: number) => clubDate(new Date(Date.parse(iso) + offsetDays * (WEEK / 7)));
  return {
    id: DEMO_LAST_SEASON_ID,
    name: "Warm-up season",
    startsOn: day(nights[0]!.night.startsAt, -3),
    endsOn: day(nights.at(-1)!.night.startsAt, 3),
    scoringRule: "per_game",
    leagueId: DEMO_LEAGUE_ID,
  };
}

/** What one of last season's rated games moved, in whole points. Undefined for a game that moved nothing. */
export function lastSeasonChange(gameId: string): { white: number; black: number } | undefined {
  played ??= play();
  return played.changes.get(gameId);
}

/** How many rated games a player had last season, how sure their rating was by its end, and where it started and ended. Null for someone who was not there. */
export function lastSeasonStanding(userId: string): { games: number; deviation: number; from: number; to: number } | null {
  played ??= play();
  return played.standing.get(userId) ?? null;
}
