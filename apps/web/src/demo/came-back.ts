// The came-back board in the demo: the database's rules for who was new and who came back,
// worked out from the demo's own nights. The Warm-up season's eight, this season's three and
// tonight's, as the demo bar has it, plus a few made-up visitors on warm-up nights, so the board
// shows first-timers who came back and first-timers who did not.
import type { CameBackBoard, CameBackNight, CameBackStore, FirstTimer, Outcome } from "../came-back/came-back";
import { HEARD_SOURCES, type HeardSource } from "../came-back/heard";
import { clubTimeZone } from "../club/club";
import type { DemoRound } from "./demo-night";
import { demoPastNights } from "./demo-night";
import { demoLastSeason, demoLastSeasonNights } from "./last-season";
import { personById } from "./personas";
import type { DemoStore } from "./store";
import type { DemoTonight } from "./tonight";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Minutes the club's clock is ahead of UTC at that instant: for Rookwood, -240 in summer and -300 in winter. */
function clubOffset(at: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: clubTimeZone(),
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(at));
  const n = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  const wall = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"));
  return Math.round((wall - Math.floor(at / MINUTE) * MINUTE) / MINUTE);
}

/**
 * Four weeks after an instant on the club's clock, as the database works it out: the same time of
 * day 28 days later, which is an hour more or less than 672 hours when the clocks change between.
 */
export function fourWeeksOn(iso: string): string {
  const start = Date.parse(iso);
  const naive = start + 28 * DAY;
  return new Date(naive + (clubOffset(start) - clubOffset(naive)) * MINUTE).toISOString();
}

/** A night as the board reads it: when it was, and who came. */
export interface Attended {
  id: string;
  name: string;
  startsAt: string;
  status: "open" | "closed";
  season: { id: string; name: string } | null;
  /** Everyone with a game in round one, a bye included. Null when round one is not paired. */
  roundOne: ReadonlySet<string> | null;
  /** Everyone with a standing check-in or a game. */
  came: ReadonlySet<string>;
}

/**
 * The board from a list of nights, by the database's rules (came_back_first_timers() and
 * came_back_nights()): a first night is the earliest a player came to; coming back is a later
 * night that starts within four weeks of it on the club's clock, the last minute included; and
 * until the four weeks are up, someone not back yet is not known either way.
 */
export function workOutBoard(
  nights: readonly Attended[],
  about: (id: string) => { name: string; former: boolean; heard: HeardSource | null },
  now: Date,
): CameBackBoard {
  const order = [...nights].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
  const first = new Map<string, Attended>();
  for (const night of order) for (const id of night.came) if (!first.has(id)) first.set(id, night);

  const firstTimers: FirstTimer[] = [...first].map(([userId, night]) => {
    const knownBy = fourWeeksOn(night.startsAt);
    const back = order.find(
      (later) => later.came.has(userId) && Date.parse(later.startsAt) > Date.parse(night.startsAt) && Date.parse(later.startsAt) <= Date.parse(knownBy),
    );
    const outcome: Outcome = back ? "back" : now.getTime() > Date.parse(knownBy) ? "not-back" : "not-known";
    return { eventId: night.id, userId, ...about(userId), outcome, backAt: back?.startsAt ?? null, knownBy };
  });

  const rows = order.reverse().map((night): CameBackNight => {
    const mine = firstTimers.filter((player) => player.eventId === night.id);
    const count = (outcome: Outcome) => mine.filter((player) => player.outcome === outcome).length;
    return {
      id: night.id,
      name: night.name,
      startsAt: night.startsAt,
      status: night.status,
      season: night.season,
      atRoundOne: night.roundOne?.size ?? null,
      came: night.came.size,
      newPlayers: mine.length,
      cameBack: count("back"),
      notBack: count("not-back"),
      notKnown: count("not-known"),
      knownBy: fourWeeksOn(night.startsAt),
      heard: Object.fromEntries(
        HEARD_SOURCES.map(({ value }) => [value, mine.filter((player) => player.heard === value).length]),
      ) as CameBackNight["heard"],
    };
  });
  return { nights: rows, firstTimers };
}

const visitorId = (n: number) => `a0000000-0000-4000-8000-${String(200 + n).padStart(12, "0")}`;

/**
 * Made-up visitors to the Warm-up season, not in the seed. Each checked in after the last round was
 * paired, so they are in no game and the nights' tables are as they were; their check-ins stand, and
 * that is coming to a night. Warm-up night numbers, the first of each list being their first night.
 * One asked to be removed, and is counted under a placeholder.
 */
const VISITORS: readonly { name: string; former?: boolean; nights: readonly number[] }[] = [
  { name: "Arlo Finch", nights: [2, 3, 5] },
  { name: "Bea Sandoval", nights: [4] },
  { name: "Former player 1", former: true, nights: [5, 6] },
  { name: "Cal Moreno", nights: [6] },
  // Back in the end, on this season's first night: too late to count as coming back.
  { name: "Dot Ferreira", nights: [7] },
  { name: "Ezra Quill", nights: [8] },
];
const DOT = visitorId(5);

/**
 * A made-up answer to "How did you hear about us?" for the demo's made-up people, from their id:
 * mostly a friend and Instagram, some Reddit, a few who walked by, and some who did not say. The
 * personas who sign up in the demo answer for themselves instead (or don't).
 */
function madeUpHeard(userId: string): HeardSource | null {
  if (personById(userId)) return null;
  const n = parseInt(userId.slice(-4), 16);
  return (["friend", "instagram", "friend", "reddit", null, "instagram", "walked_by", null] as const)[n % 8] ?? null;
}

/** Everyone with a game in the rounds given: round one alone, or all of them. */
function playersOf(rounds: readonly Pick<DemoRound, "number" | "boards">[], roundOneOnly: boolean): Set<string> {
  const ids = new Set<string>();
  for (const round of rounds) {
    if (roundOneOnly && round.number !== 1) continue;
    for (const board of round.boards) {
      ids.add(board.white);
      if (board.black !== null) ids.add(board.black);
    }
  }
  return ids;
}

/** The board as the demo's nights stand now, with no check of who is asking. */
export function demoBoard(store: DemoStore, tonight: DemoTonight, now: Date): CameBackBoard {

  function nightsNow(now: Date): Attended[] {
    const warmUp = demoLastSeason(now);
    const season = tonight.seasonNow(now);
    const thisSeason = { id: season.id, name: season.name };
    const nights: Attended[] = [];

    demoLastSeasonNights(now).forEach(({ night, rounds }, index) => {
      const came = playersOf(rounds, false);
      VISITORS.forEach((visitor, v) => {
        if (visitor.nights.includes(index + 1)) came.add(visitorId(v + 1));
      });
      nights.push({ id: night.id, name: night.name, startsAt: night.startsAt, status: "closed", season: { id: warmUp.id, name: warmUp.name }, roundOne: playersOf(rounds, true), came });
    });

    demoPastNights(now).forEach(({ night, rounds }, index) => {
      const came = playersOf(rounds, false);
      if (index === 0) came.add(DOT);
      nights.push({ id: night.id, name: night.name, startsAt: night.startsAt, status: "closed", season: thisSeason, roundOne: playersOf(rounds, true), came });
    });

    // Tonight, as the demo bar has it: whoever is checked in, and whoever has played, early leavers too.
    const own = tonight.tonightNow(now);
    if (own && own.night.status !== "cancelled") {
      const played = own.rounds.flatMap((round) => round.boards.flatMap((board) => [board.white.userId, ...(board.black ? [board.black.userId] : [])]));
      const roundOne = own.rounds.find((round) => round.number === 1);
      nights.push({
        id: own.night.id,
        name: own.night.name,
        startsAt: own.night.startsAt,
        status: own.night.status === "closed" ? "closed" : "open",
        season: thisSeason,
        roundOne: roundOne ? new Set(roundOne.boards.flatMap((board) => [board.white.userId, ...(board.black ? [board.black.userId] : [])])) : null,
        came: new Set([...own.attendees.filter((row) => row.checkedIn).map((row) => row.userId), ...played]),
      });
    }

    // Nights an organizer made and opened in the demo: on the board, and nobody has come yet.
    const seasons = [thisSeason, { id: warmUp.id, name: warmUp.name }, ...store.state.madeSeasons];
    for (const made of store.state.madeNights) {
      if (made.status !== "open" && made.status !== "closed") continue;
      const of = seasons.find((candidate) => candidate.id === made.seasonId);
      nights.push({ id: made.id, name: made.name, startsAt: made.startsAt, status: made.status, season: of ? { id: of.id, name: of.name } : null, roundOne: null, came: new Set() });
    }
    return nights;
  }

  function about(id: string) {
    const v = VISITORS.findIndex((_, index) => visitorId(index + 1) === id);
    // A removed player's answer went with their account.
    if (v !== -1) return { name: VISITORS[v]!.name, former: VISITORS[v]!.former ?? false, heard: VISITORS[v]!.former ? null : madeUpHeard(id) };
    return { name: store.nameOf(id), former: false, heard: store.state.heard[id] ?? madeUpHeard(id) };
  }

  return workOutBoard(nightsNow(now), about, now);
}

export function demoCameBack(store: DemoStore, tonight: DemoTonight): CameBackStore {
  const { pause, delayMs } = store;
  return {
    async load() {
      await pause(delayMs);
      // As in the database: organizers and admins only.
      if (!store.viewerCanOrganize()) throw new Error("Only an organizer or an admin can see who was new and who came back.");
      return demoBoard(store, tonight, new Date());
    },
  };
}
