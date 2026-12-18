// Everything about one night that the functions decide on, read in one place.
//
// night-status, pair-round and unpair-round all start here, so they see a night the same way.
// Reads only; uses the service role, which sees every row.
import type { ByeRequest, RoundPairing, SwissResult } from "../../../packages/rules/src/index.ts";
import type { Client } from "./auth.ts";
import { HttpError } from "./http.ts";
import { type EventFormat, type EventStatus, type NightInput, type ResultStatus } from "./night.ts";
import { playersFor, ratingsAtStart, type SectionPlan, sectionPlan, waitingByes } from "./swiss.ts";

export interface NightGame {
  id: string;
  roundId: string;
  /** The number of the round the game is in. */
  round: number;
  board: number;
  whiteId: string;
  /** Null for a bye. */
  blackId: string | null;
  result: SwissResult | null;
  resultStatus: ResultStatus;
  /** The quad the game belongs to, on a Ladder night. Null, or left out, for a night of one section. */
  sectionId?: string | null;
}

export interface NightState {
  event: {
    id: string;
    name: string;
    status: EventStatus;
    format: EventFormat;
    settings: unknown;
    /** The season the night counts toward, if any. */
    season_id: string | null;
  };
  /**
   * Every round, in order, with how it was paired: by Swiss pairing or from a round robin.
   * On a night in sections each section has rounds of its own, `sectionId`
   * naming it, and the rounds are in order by number and then section. Left out, or null, the round
   * is the night's.
   */
  rounds: {
    id: string;
    number: number;
    status: "pending" | "in_progress" | "complete";
    pairing: RoundPairing;
    sectionId?: string | null;
  }[];
  /** Every game of the night, by round and then board. */
  games: NightGame[];
  /** Who is checked in, leaving out anyone a ban keeps out. */
  checkedIn: string[];
  /** No-show claims on the night's games, settled or not. */
  claims: { gameId: string; status: "pending" | "confirmed" | "rejected" }[];
  /** Games someone has reported a result for, including reports retired when an organizer reset the game. */
  reportedGameIds: string[];
  /**
   * Games, in any round, a player says have the wrong result and no organizer has settled yet.
   * The result still counts; the dispute holds up only closing the night.
   */
  disputedGameIds: string[];
  /**
   * Every requested bye of the night, by round and then player: those waiting for
   * their rounds, and those whose round is paired, which the database keeps too.
   */
  byeRequests: ByeRequest[];
  /**
   * The night's sections (event_sections), top first: a Ladder night's quads, or a Swiss night's
   * two rating sections once round 1 is paired. Left out, or empty, for none.
   */
  sections?: { id: string; number: number; label: string | null }[];
  /**
   * Set when this is one section's part of a night in sections (`sectionState()`): its rounds, its
   * games and who is in it. Left out for the whole night.
   */
  section?: number;
}

/** The night, or a 404. */
export async function loadNightState(admin: Client, eventId: string): Promise<NightState> {
  const event = await admin
    .from("events")
    .select("id, name, status, format, settings, season_id")
    .eq("id", eventId)
    .maybeSingle();
  if (event.error) throw event.error;
  if (!event.data) throw new HttpError("not-found", "No meetup with that id.");

  const [rounds, checkins, byes, sections] = await Promise.all([
    admin.from("rounds").select("id, number, status, pairing, section_id").eq("event_id", eventId).order("number"),
    admin.from("event_checkins").select("user_id").eq("event_id", eventId),
    admin.from("bye_requests").select("user_id, round").eq("event_id", eventId),
    admin.from("event_sections").select("id, number, label").eq("event_id", eventId).order("number"),
  ]);
  if (rounds.error) throw rounds.error;
  if (checkins.error) throw checkins.error;
  if (byes.error) throw byes.error;
  if (sections.error) throw sections.error;
  const checkedIn = checkins.data.map((row) => row.user_id);
  const banned = await bannedAmong(admin, checkedIn);

  const sectionNumber = new Map(sections.data.map((section) => [section.id, section.number]));
  const numberOf = new Map(rounds.data.map((round) => [round.id, round.number]));
  // Each section's rounds after the night's own, top section first, for the same number.
  const sectionOrder = (sectionId: string | null | undefined) => (sectionId ? sectionNumber.get(sectionId) ?? 0 : 0);
  let games: NightGame[] = [];
  if (rounds.data.length > 0) {
    const rows = await admin
      .from("games")
      .select("id, round_id, board, white_id, black_id, result, result_status, section_id")
      .in("round_id", rounds.data.map((round) => round.id));
    if (rows.error) throw rows.error;
    const roundOf = (roundId: string): number => {
      const number = numberOf.get(roundId);
      // The games were asked for by these rounds' ids, so this means the query is wrong.
      if (number === undefined) throw new Error(`A game of ${eventId} is in round ${roundId}, which the meetup lacks.`);
      return number;
    };
    games = rows.data
      .map((game) => ({
        id: game.id,
        roundId: game.round_id,
        round: roundOf(game.round_id),
        board: game.board,
        whiteId: game.white_id,
        blackId: game.black_id,
        result: game.result,
        resultStatus: game.result_status,
        sectionId: game.section_id,
      }))
      .sort((a, b) => a.round - b.round || sectionOrder(a.sectionId) - sectionOrder(b.sectionId) || a.board - b.board);
  }

  let claims: NightState["claims"] = [];
  let reportedGameIds: string[] = [];
  let disputedGameIds: string[] = [];
  if (games.length > 0) {
    const ids = games.map((game) => game.id);
    const [claimRows, reports, disputes] = await Promise.all([
      admin.from("no_show_claims").select("game_id, status").in("game_id", ids),
      admin.from("result_submissions").select("game_id").in("game_id", ids),
      admin.from("result_flags").select("game_id").in("game_id", ids).is("superseded_at", null),
    ]);
    if (claimRows.error) throw claimRows.error;
    if (reports.error) throw reports.error;
    if (disputes.error) throw disputes.error;
    claims = claimRows.data.map((claim) => ({ gameId: claim.game_id, status: claim.status }));
    reportedGameIds = [...new Set(reports.data.map((report) => report.game_id))];
    disputedGameIds = [...new Set(disputes.data.map((dispute) => dispute.game_id))];
  }

  return {
    event: event.data,
    rounds: rounds.data
      .map(({ section_id, ...round }) => ({ ...round, sectionId: section_id }))
      .sort((a, b) => a.number - b.number || sectionOrder(a.sectionId) - sectionOrder(b.sectionId)),
    games,
    checkedIn: checkedIn.filter((id) => !banned.has(id)),
    claims,
    reportedGameIds,
    disputedGameIds,
    byeRequests: byes.data
      .map((row) => ({ player: row.user_id, round: row.round }))
      .sort((a, b) => a.round - b.round || (a.player < b.player ? -1 : a.player > b.player ? 1 : 0)),
    sections: sections.data,
  };
}

/**
 * Which of these players a ban keeps out now. They are not in the room: a
 * ban takes a check-in on an open night away when it starts, so this is nearly always nobody. The
 * one way a banned player can still be checked in is a night that was cancelled with them checked
 * in, and opened again. Left in, they would be paired against an empty seat, and the database
 * would refuse the round anyway. Asked of the database (bans_in_force()), so it answers by
 * the same clock as write_paired_round, which refuses a round with a banned player in it.
 */
export async function bannedAmong(admin: Client, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await admin.rpc("bans_in_force", { p_players: [...ids] });
  if (error) throw error;
  return new Set((data ?? []) as string[]);
}

/** A night's format, or a 404: what close-night reads first, to close a Swiss or a Ladder night. */
export async function nightFormat(admin: Client, eventId: string): Promise<EventFormat> {
  const event = await admin.from("events").select("format").eq("id", eventId).maybeSingle();
  if (event.error) throw event.error;
  if (!event.data) throw new HttpError("not-found", "No meetup with that id.");
  return event.data.format;
}

/** The latest round, or null before the first. On a night in sections, the latest of either section's. */
export function latestRound(state: NightState): NightState["rounds"][number] | null {
  return state.rounds.at(-1) ?? null;
}

/**
 * Whether the night's rounds are its sections': a night in sections once round 1
 * is paired, from when each section pairs its own next round. Never for one section's part of it.
 */
export function pairsBySection(state: Pick<NightState, "rounds" | "section">): boolean {
  return state.section === undefined && state.rounds.some((round) => round.sectionId);
}

/** The section number of a round of the night, or null for a round that is the night's. */
export function roundSection(state: Pick<NightState, "sections">, round: { sectionId?: string | null }): number | null {
  if (!round.sectionId) return null;
  return state.sections?.find((section) => section.id === round.sectionId)?.number ?? null;
}

/**
 * One section's part of a night in sections, as a night of its own: its rounds and
 * their games, claims, reports and disputes, who is checked in and in it, and their requested byes.
 * What is said of the night (nightStatus(), planRound()) is said of the section from it. `plan`
 * places everyone, as sectionPlan() does.
 */
export function sectionState(state: NightState, plan: SectionPlan, section: number): NightState {
  const id = state.sections?.find((candidate) => candidate.number === section)?.id;
  const rounds = id === undefined ? [] : state.rounds.filter((round) => round.sectionId === id);
  const roundIds = new Set(rounds.map((round) => round.id));
  const games = state.games.filter((game) => roundIds.has(game.roundId));
  const gameIds = new Set(games.map((game) => game.id));
  const inIt = (player: string) => plan.sectionOf.get(player) === section;
  return {
    ...state,
    rounds,
    games,
    checkedIn: state.checkedIn.filter(inIt),
    claims: state.claims.filter((claim) => gameIds.has(claim.gameId)),
    reportedGameIds: state.reportedGameIds.filter((game) => gameIds.has(game)),
    disputedGameIds: state.disputedGameIds.filter((game) => gameIds.has(game)),
    byeRequests: state.byeRequests.filter((request) => inIt(request.player)),
    section,
  };
}

/** How far the night got: its highest round, by either section on a night in sections. */
export function roundsReached(state: Pick<NightState, "rounds">): number {
  return state.rounds.reduce((highest, round) => Math.max(highest, round.number), 0);
}

/**
 * What nightStatus() needs from a night: every round's games and claims, not the latest round's
 * alone. planBoards() reads the whole night, so a game with no result in any round stops it.
 */
export function statusInput(state: NightState, ratings?: ReadonlyMap<string, number>): NightInput {
  // A night in sections starts only with two to pair in each: where everyone would
  // be placed takes the ratings, which a caller reads for a night in sections before round 1.
  const plan = ratings && state.rounds.length === 0 ? sectionPlan(state, ratings) : null;
  const out = new Set(sittingOutNext(state));
  return {
    ...(plan
      ? {
        sections: plan.sections.map(({ number, label }) => ({
          number,
          label,
          playing: state.checkedIn.filter((id) => !out.has(id) && plan.sectionOf.get(id) === number).length,
        })),
      }
      : {}),
    event: state.event,
    rounds: state.rounds,
    games: state.games.map((game) => ({
      id: game.id,
      round: game.round,
      board: game.board,
      resultStatus: game.resultStatus,
    })),
    pendingClaimGameIds: state.claims.filter((claim) => claim.status === "pending").map((claim) => claim.gameId),
    checkedIn: state.checkedIn.length,
    sittingOut: sittingOutNext(state).length,
    ...(pairsBySection(state) ? { bySection: true } : {}),
  };
}

/**
 * Who has asked to sit the next round out, among those checked in. In the database
 * a request belongs to a check-in, so that is all of them; the filter is for a state put together
 * by hand.
 */
export function sittingOutNext(state: Pick<NightState, "rounds" | "byeRequests" | "checkedIn">): string[] {
  const next = (state.rounds.at(-1)?.number ?? 0) + 1;
  const here = new Set(state.checkedIn);
  return waitingByes(state)
    .filter((request) => request.round === next && here.has(request.player))
    .map((request) => request.player);
}

/**
 * Everyone's club rating as it was when the night started (ratingsAtStart() in swiss.ts), for
 * everyone who has been part of the night.
 */
export async function loadRatingsAtStart(admin: Client, state: NightState): Promise<Map<string, number>> {
  const ids = playersFor(state, new Map()).map((player) => player.id);
  const counted = state.games.filter((game) => game.blackId !== null && game.resultStatus === "final");
  const [current, history] = await Promise.all([
    ids.length > 0
      ? admin.from("ratings").select("user_id, rating").in("user_id", ids)
      : Promise.resolve({ data: [], error: null }),
    counted.length > 0
      ? admin.from("rating_history").select("user_id, game_id, rating_before").in("game_id", counted.map((g) => g.id))
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (current.error) throw current.error;
  if (history.error) throw history.error;
  return ratingsAtStart(
    state,
    new Map(current.data.map((row) => [row.user_id, row.rating])),
    history.data.map((row) => ({ userId: row.user_id, gameId: row.game_id, ratingBefore: row.rating_before })),
  );
}
