// A Ladder night as the functions read it, on top of loadNightState(): its quads,
// the season's ladder, and the night's games as the Ladder's rules take them. seat-quads,
// close-night and night-status read a Ladder night through here, so they see it the same way.
// Reads only; uses the service role, which sees every row.
import {
  ladderClosingReadiness,
  type LadderGameStatus,
  type LadderNightStatus,
  type LadderQuadSeats,
  ladderQuadTables,
  type LadderQuadView,
  ladderSeatingReadiness,
  seatLadderNight,
} from "../../../packages/rules/src/index.ts";
import type { Client } from "./auth.ts";
import type { NightState } from "./night-state.ts";

/** A night's quads as the database holds them, top first, members in seat order. */
export interface LadderSection {
  id: string;
  number: number;
  label: string;
  members: { userId: string; seat: number; wonArmageddon: boolean }[];
}

export interface LadderNight {
  /** Empty before seating. */
  sections: LadderSection[];
  /** The season's ladder, top first, as `ladder_positions` holds it. Empty for a night of no season. */
  ladder: string[];
  /** Weeks missed in a row, by player on the ladder. */
  missed: Record<string, number>;
  /** An open night of the same season with its quads seated, other than this one. */
  otherSeatedNight: { eventId: string; name: string } | null;
  /** The night's date, YYYY-MM-DD, as its start time says in UTC. Only the record of the night uses it. */
  date: string;
}

/** The Ladder's settings: drop a quad after `absence` missed weeks in a row (default 2); `finale`. */
export function ladderSettings(settings: unknown): { absence: number; finale: boolean } {
  const object = settings !== null && typeof settings === "object" && !Array.isArray(settings)
    ? settings as Record<string, unknown>
    : {};
  const absence = typeof object.absence === "number" && Number.isInteger(object.absence) && object.absence >= 0
    ? object.absence
    : 2;
  return { absence, finale: object.finale === true };
}

export async function loadLadderNight(admin: Client, state: NightState): Promise<LadderNight> {
  const eventId = state.event.id;
  const seasonId = state.event.season_id;
  const [event, sections, members, positions, others] = await Promise.all([
    admin.from("events").select("starts_at").eq("id", eventId).single(),
    admin.from("event_sections").select("id, number, label").eq("event_id", eventId).order("number"),
    admin.from("event_section_members").select("section_id, user_id, seat, won_armageddon").eq("event_id", eventId),
    seasonId === null
      ? Promise.resolve({ data: [], error: null })
      : admin.from("ladder_positions").select("user_id, rank, missed_weeks").eq("season_id", seasonId),
    seasonId === null ? Promise.resolve({ data: [], error: null }) : admin
      .from("events")
      .select("id, name, event_sections!inner(id)")
      .eq("season_id", seasonId)
      .eq("status", "open")
      .neq("id", eventId)
      .limit(1),
  ]);
  if (event.error) throw event.error;
  if (sections.error) throw sections.error;
  if (members.error) throw members.error;
  if (positions.error) throw positions.error;
  if (others.error) throw others.error;
  const ranked = [...positions.data].sort((a, b) =>
    (a.rank ?? 0) - (b.rank ?? 0) || (a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0)
  );
  const other = others.data[0];
  return {
    sections: sections.data.map((section) => ({
      id: section.id,
      number: section.number,
      label: section.label ?? `Quad ${section.number}`,
      members: members.data
        .filter((member) => member.section_id === section.id)
        .map((member) => ({ userId: member.user_id, seat: member.seat ?? 0, wonArmageddon: member.won_armageddon }))
        .sort((a, b) => a.seat - b.seat),
    })),
    ladder: ranked.map((row) => row.user_id),
    missed: Object.fromEntries(ranked.map((row) => [row.user_id, row.missed_weeks])),
    otherSeatedNight: other ? { eventId: other.id, name: other.name } : null,
    date: event.data.starts_at.slice(0, 10),
  };
}

/**
 * Each quad's seats, top first, for the rules. The armageddon winner is `picks`' for its quad
 * number when given, and otherwise the one the database keeps.
 */
export function quadSeats(ladder: LadderNight, picks: ReadonlyMap<number, string> = new Map()): LadderQuadSeats[] {
  return ladder.sections.map((section) => ({
    ids: section.members.map((member) => member.userId),
    pick: picks.get(section.number) ?? section.members.find((member) => member.wonArmageddon)?.userId ?? null,
  }));
}

/** The night's games with their quad numbers and where each result stands, by round and then board. */
export function quadGames(state: NightState, ladder: LadderNight): LadderGameStatus[] {
  const numberOf = new Map(ladder.sections.map((section) => [section.id, section.number]));
  const claimed = new Set(state.claims.filter((claim) => claim.status === "pending").map((claim) => claim.gameId));
  const disputed = new Set(state.disputedGameIds);
  return state.games.map((game) => {
    const quad = game.sectionId ? numberOf.get(game.sectionId) : undefined;
    if (quad === undefined || game.blackId === null) {
      throw new Error(`Game ${game.id} of Ladder night ${state.event.id} is not a game of one of its quads.`);
    }
    return {
      quad,
      round: game.round,
      board: game.board,
      white: game.whiteId,
      black: game.blackId,
      result: game.result,
      status: game.resultStatus,
      claimed: claimed.has(game.id),
      ...(disputed.has(game.id) ? { disputed: true } : {}),
    };
  });
}

/** Each quad as the functions answer with it, top first. */
export function quadViews(state: NightState, ladder: LadderNight): LadderQuadView[] {
  return ladder.sections.map((section) => {
    const games = state.games.filter((game) => game.sectionId === section.id);
    return {
      sectionId: section.id,
      number: section.number,
      label: section.label,
      players: section.members.map((member) => member.userId),
      rounds: games.reduce((most, game) => Math.max(most, game.round), 0),
      games: games.map((game) => ({
        gameId: game.id,
        round: game.round,
        board: game.board,
        whiteId: game.whiteId,
        blackId: game.blackId!,
      })),
    };
  });
}

/** Games someone has played on: a result, a report or a no-show claim. Any of them keeps the seating. */
export function touchedGames(state: NightState): { round: number; board: number }[] {
  const reported = new Set(state.reportedGameIds);
  const claimed = new Set(state.claims.map((claim) => claim.gameId));
  return state.games
    .filter((game) => game.resultStatus !== "pending" || reported.has(game.id) || claimed.has(game.id))
    .map((game) => ({ round: game.round, board: game.board }));
}

/** Club ratings now, for these players. Someone with no row has none, and starts at the bottom. */
export async function clubRatings(admin: Client, ids: readonly string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await admin.from("ratings").select("user_id, rating").in("user_id", [...new Set(ids)]);
  if (rows.error) throw rows.error;
  return new Map(rows.data.map((row) => [row.user_id, row.rating]));
}

/** Where a Ladder night stands, for night-status: seating, its quads and their tables, and closing. */
export async function ladderNightStatus(admin: Client, state: NightState): Promise<LadderNightStatus> {
  const ladder = await loadLadderNight(admin, state);
  const seated = ladder.sections.length > 0;
  const seating = ladderSeatingReadiness({
    status: state.event.status,
    format: state.event.format,
    seated,
    checkedIn: state.checkedIn.length,
    otherSeatedNight: ladder.otherSeatedNight,
  });
  let ifSeatedNow: string[][] | null = null;
  if (seating.canSeat) {
    const ratings = await clubRatings(admin, [...ladder.ladder, ...state.checkedIn]);
    ifSeatedNow = seatLadderNight({ ladder: ladder.ladder, checkedIn: state.checkedIn, ratings }).quads.map((q) =>
      q.ids
    );
  }
  const seats = quadSeats(ladder);
  const games = quadGames(state, ladder);
  const tables = ladderQuadTables(seats, games);
  const closing = ladderClosingReadiness({
    status: state.event.status,
    format: state.event.format,
    quads: seats,
    games,
  });
  return {
    seated,
    canSeat: seating.canSeat,
    seatBlockers: seating.blockers,
    ifSeatedNow,
    canUnseat: seated && state.event.status === "open" && touchedGames(state).length === 0,
    quads: quadViews(state, ladder).map((view, i) => ({ ...view, table: tables[i]! })),
    canClose: closing.canClose,
    closeBlockers: closing.blockers,
  };
}
