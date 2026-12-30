// Nights in Supabase, behind the EventStore seam. Row-level security decides
// what a write may do: a player signs up for an open night and checks in during its window, and
// reports or disputes their own game's result, for themselves only. Every signed-in member
// reads the night's rounds, games, names, ratings and final table; who reported a
// game, and a no-show claim on it, only its two players and the organizers. A rating its player
// hid is read only by them and the organizers, and goes through besideName() like every other.
import { REALTIME_SUBSCRIBE_STATES, type PostgrestError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import type { ByeRefusal, CheckInAnswer, ReportResultAnswer, RoundTapAnswer, SignUpAnswer } from "@fscc/rules";
import { sendEmailsDue } from "../functions/emails-due";
import { DatabaseRefusal, writeThrough } from "../functions/write-through";
import {
  ClaimTooSoonError,
  ByeRefusedError,
  besideName,
  CheckInKeptError,
  CLOSED_NIGHT_STAYS_HOURS,
  disputeReason,
  findsGames,
  GameChangedError,
  pickTonight,
  ratingSettled,
  RoomTapRefusedError,
  type Attendee,
  type Board,
  type EventStore,
  type FinalResult,
  type Looking,
  type Night,
  type NightQuad,
  type NoShowClaim,
  type Round,
  type Tonight,
} from "./events";
import { loadEndOfNight } from "../end-of-night/supabase-end-of-night";
import { loadLadder } from "../ladder/supabase-ladder";
import { intervalSeconds, NIGHT_COLUMNS, toNight, type NightRow } from "./night-row";
import { organizerChange, type ResultState, type StaffMove } from "./organizer-change";
import { SeasonOverError, SuspendedError, type SeasonNight, type SeasonStanding } from "./season";
import { NightFullError, type Spaces } from "./spaces";
import { SEASON_COLUMNS, toSeason } from "./season-row";
import { RoomRefusedError, type RoomCall, type RoomClient } from "./room";

type Client = SupabaseClient<Database>;

/**
 * A night as the players' screens read it: the shared columns, and the confirm window, which the
 * home screen tells a player whose opponent has reported. A window it cannot read is left out.
 */
const PLAYERS_NIGHT_COLUMNS = `${NIGHT_COLUMNS}, result_confirm_window` as const;
function toPlayersNight(row: NightRow & { result_confirm_window: string }): Night {
  const confirmWindowSeconds = intervalSeconds(row.result_confirm_window);
  return { ...toNight(row), ...(confirmWindowSeconds === null ? {} : { confirmWindowSeconds }) };
}

/** An empty answer, shaped like a query's, for a read a night does not need. */
const none = <T>() => Promise.resolve({ data: [] as T[], error: null });

// When the report that stands was made, too, so the player's card counts down to it standing.
// Its quad too, on a Ladder night, and its section on a night in sections.
const GAME_COLUMNS = "id, round_id, board, white_id, black_id, result, result_status, result_submitted_at, section_id";
type GameRow = Pick<
  Database["public"]["Tables"]["games"]["Row"],
  "id" | "round_id" | "board" | "white_id" | "black_id" | "result" | "result_status" | "result_submitted_at"
> &
  Partial<Pick<Database["public"]["Tables"]["games"]["Row"], "section_id" | "created_at" | "finalized_at">>;
// At a social meetup that keeps finding games a board has one game after another:
// when each was made, and whether it has ended.
const ROOM_GAME_COLUMNS = `${GAME_COLUMNS}, created_at, finalized_at` as const;

/**
 * An organizer's change to a game, as the audit log keeps it: only the result and
 * where it stood, before and after, out of the whole row it holds.
 */
const AUDIT_COLUMNS =
  "id, row_id, action, created_at, old_result:old_value->>result, old_status:old_value->>result_status, new_result:new_value->>result, new_status:new_value->>result_status";
interface AuditRow {
  id: number;
  row_id: string;
  action: string;
  created_at: string;
  old_result: unknown;
  old_status: unknown;
  new_result: unknown;
  new_status: unknown;
}

const RESULTS: readonly unknown[] = ["1-0", "0-1", "1/2-1/2", "+/-", "-/+", "-/-"];
const STATUSES: readonly unknown[] = ["pending", "submitted", "flagged", "final"];

/** A game's result and status as an audit row has them, or null for a row that does not have both. */
function stateOf(result: unknown, status: unknown): ResultState | null {
  if (!STATUSES.includes(status) || (result !== null && !RESULTS.includes(result))) return null;
  return { result: result as ResultState["result"], status: status as ResultState["status"] };
}

/** Each game's organizer changes, oldest first, from its audit rows. A row that is not an update says nothing. */
function movesByGame(rows: readonly AuditRow[]): Map<string, StaffMove[]> {
  const moves = new Map<string, StaffMove[]>();
  for (const row of [...rows].sort((a, b) => a.id - b.id)) {
    const before = stateOf(row.old_result, row.old_status);
    const after = stateOf(row.new_result, row.new_status);
    if (row.action !== "UPDATE" || !before || !after) continue;
    moves.set(row.row_id, [...(moves.get(row.row_id) ?? []), { at: row.created_at, before, after }]);
  }
  return moves;
}

/** Postgres's code for "that row is already there". */
const ALREADY_THERE = "23505";

/** Postgres's code for a value that is not what the column holds: here, an id that is not an id. */
const NOT_AN_ID = "22P02";

/** The database's answer to a check-in with no space on a full night. */
const NIGHT_FULL = "FSP01";

/** The database's answer to a sign-up for a banned player. */
const BANNED = "FSB01";

/** Postgres's code for a write row-level security refuses: here, a season that is over. */
const REFUSED_BY_POLICY = "42501";

/** The database's answer to a no-show claim made before five minutes have passed since pairing. */
const CLAIM_TOO_SOON = "FSR02";

/** The start of the id that stands in for a waiting player the viewer may not see. */
const UNNAMED = "unnamed-";

/** What night_spaces() answers for a night with a limit, or nothing for one without. */
type SpacesRow = Database["public"]["Functions"]["night_spaces"]["Returns"][number];

/**
 * How the database refuses a write about a game that has moved on. The policies refuse a report
 * once the game has one (42501); two reports at the same moment both pass them, and the second
 * meets the first in the one-report-per-game index (23505); a check in a trigger that sees the
 * other write land first refuses it too (23514). A game that is gone, because an organizer took
 * its round back, is refused by the same policies (42501), or by its foreign key (23503) when the
 * write was on its way as the round was taken back: the screen tells that case apart by
 * looking for the game once it has loaded the night again.
 */
const MOVED_ON = new Set([ALREADY_THERE, "42501", "23514", "23503"]);

/** A refused write about a game: GameChangedError when the game moved on, the error otherwise. */
function refusal(error: PostgrestError | DatabaseRefusal): Error {
  return MOVED_ON.has(error.code) ? new GameChangedError(error.message) : error;
}

/**
 * How the room refuses a tap because it is not where the screen saw it: the meetup closed or
 * stopped finding games (FSK03), the player is not checked in (FSK04), it is too late or the room
 * has moved on (FSK05), there is nothing to say that about (FSK06), and a tap that is not theirs to
 * take back (42501). And its limits on one player: the game "Find me a game" would end was made
 * less than a minute ago (FSK08), and they have said a game is already on at three boards (FSK09)
 * or nobody is here of three pairings (FSK10).
 */
const ROOM_MOVED_ON = new Set(["FSK03", "FSK04", "FSK05", "FSK06", "FSK08", "FSK09", "FSK10", "42501"]);

/** A refused tap: RoomTapRefusedError when the room moved on, the error otherwise. */
function roomRefusal(error: unknown): unknown {
  return error instanceof RoomRefusedError && ROOM_MOVED_ON.has(error.code) ? new RoomTapRefusedError(error.code, error.message) : error;
}

/**
 * How request_bye() and withdraw_bye() refuse.
 * FSC03 is a round that is paired already: the screens offer only rounds that are not, so a
 * refusal is the round having been paired at that moment. Anything else is thrown as it is.
 */
const BYE_REFUSALS: Record<string, ByeRefusal> = {
  FSC03: "round-paired",
  FSC04: "not-open",
  FSC08: "not-checked-in",
};
function byeRefusal(error: PostgrestError | DatabaseRefusal, round: number): Error {
  const reason = BYE_REFUSALS[error.code];
  return reason ? new ByeRefusedError(reason, round, error.message) : error;
}

/** Rows asked for at once. Under PostgREST's cap (max_rows, 1,000 here and on the hosted project), so a short page means the end. */
const RESULTS_AT_ONCE = 500;

/**
 * Every result of a season's closed nights, a page at a time: one request stops at the
 * cap without an error, and a long season's later rows were dropped. In a fixed order, so no row
 * is skipped or read twice between pages.
 */
async function everySeasonResult(client: Client, eventIds: string[]) {
  const rows: { event_id: string; user_id: string; section: number | null; place: number | null; game_points: number; season_points: number }[] = [];
  for (let from = 0; ; from += RESULTS_AT_ONCE) {
    const page = await client
      .from("event_results")
      .select("event_id, user_id, section, place, game_points, season_points")
      .in("event_id", eventIds)
      .order("event_id", { ascending: true })
      .order("user_id", { ascending: true })
      .range(from, from + RESULTS_AT_ONCE - 1);
    if (page.error) return { data: null, error: page.error };
    rows.push(...page.data);
    if (page.data.length < RESULTS_AT_ONCE) return { data: rows, error: null };
  }
}

/** A row of upcoming_nights(), with the columns that may be null said to be. */
type UpcomingRow = Omit<Database["public"]["Functions"]["upcoming_nights"]["Returns"][number], "location" | "rounds" | "spaces" | "spaces_left"> & {
  location: string | null;
  rounds: number | null;
  spaces: number | null;
  spaces_left: number | null;
};

/**
 * `rooms` is the meetup rooms' Worker. Without it no meetup keeps finding games: a board count
 * someone gave a meetup is left out, and it is the social meetup it was before, paired once.
 */
export function supabaseEvents(client: Client, rooms: RoomClient | null = null): EventStore {
  const nightSeen = (row: Parameters<typeof toPlayersNight>[0]): Night => {
    const night = toPlayersNight(row);
    return rooms === null && typeof night.boards === "number" ? { ...night, boards: null } : night;
  };
  /** The open meetups this browser has seen finding games: a check-in at one is told to its room. */
  const finding = new Set<string>();
  /** The screens watching a meetup, and the room's socket once the meetup is seen to find games. */
  const watching = new Map<string, { changed: () => void; stop?: () => void }>();
  const tellRoom = (eventId: string, left?: string) => {
    // The room hears of it at the next tap in any case; told now, the line moves at once.
    if (rooms && finding.has(eventId)) void rooms.sync(eventId, left).catch(() => undefined);
  };

  /**
   * Whether a write names somebody other than the signed-in person: an organizer's tap for a player,
   * which goes through a function, where their own goes as it did. The session is kept in this
   * browser, so asking for it is no request.
   */
  const someoneElse = async (userId: string) => (await client.auth.getSession()).data.session?.user.id !== userId;

  /** An organizer's bye for a player, or taking it back, through round-taps: refused as the database refuses the player's own. */
  async function organizersBye(action: "bye" | "bye-back", eventId: string, userId: string, round: number): Promise<void> {
    try {
      await writeThrough<RoundTapAnswer>(client, "round-taps", { action, eventId, userId, round });
    } catch (error) {
      throw error instanceof DatabaseRefusal ? byeRefusal(error, round) : error;
    }
  }

  /** Everything shown about one night: who is coming, its rounds, and its final table once closed. */
  async function details(night: Night): Promise<Tonight> {
    const closed = night.status === "closed";
    // A night with a limit: the database counts its spaces and puts its waitlist in order.
    const limited = night.spaces !== null && night.spaces !== undefined;
    // Who is looking: for their own "can't make it" on an open night, and their own games'
    // changes. The session is kept in this browser: asking for it is no request.
    const viewer = (await client.auth.getSession()).data.session?.user.id ?? null;
    const open = night.status === "open";
    // A social meetup that keeps finding games: while it is open the screens need
    // the games that are on and who is looking, not every game of the evening.
    const room = findsGames(night);
    // Who played whom lists a closed social meetup's games in the order they were made,
    // so each game's own time is read even when its board count was cleared on the day.
    const made = room || (night.format === "casual" && !open);
    // A Ladder night's quads and who sits in each, which every member may read.
    const ladder = night.format === "ladder";
    const [sections, members] = await Promise.all([
      ladder
        ? client.from("event_sections").select("id, number, label").eq("event_id", night.id)
        : none<{ id: string; number: number; label: string | null }>(),
      ladder
        ? client.from("event_section_members").select("section_id, user_id, seat, won_armageddon").eq("event_id", night.id)
        : none<{ section_id: string; user_id: string; seat: number | null; won_armageddon: boolean }>(),
    ]);
    if (sections.error) throw sections.error;
    if (members.error) throw members.error;
    const quadOfSection = new Map(sections.data.map((row) => [row.id, row.number]));
    const quads: NightQuad[] = [...sections.data]
      .sort((a, b) => a.number - b.number)
      .map((row) => {
        const seated = members.data
          .filter((member) => member.section_id === row.id)
          .sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0) || (a.user_id < b.user_id ? -1 : 1));
        return {
          number: row.number,
          label: row.label ?? `Quad ${row.number}`,
          players: seated.map((member) => member.user_id),
          pick: seated.find((member) => member.won_armageddon)?.user_id ?? null,
        };
      });
    const quadsOf = ladder ? { quads } : {};
    // A night in sections: its sections, once round 1 has written them.
    const sectioned = night.splitRating !== undefined;
    const [signups, checkins, rounds, results, byes, places, declined, sectionRows, counted] = await Promise.all([
      client.from("event_signups").select("user_id, place, moved_in_at").eq("event_id", night.id),
      client.from("event_checkins").select("user_id").eq("event_id", night.id),
      client.from("rounds").select("id, number, pairing, section_id, created_at").eq("event_id", night.id),
      closed
        ? client.from("event_results").select("user_id, section, place, game_points, season_points").eq("event_id", night.id)
        : none<{ user_id: string; section: number | null; place: number | null; game_points: number; season_points: number }>(),
      // Requested byes: who asked to sit which round out. A closed night needs none.
      closed ? none<{ user_id: string; round: number }>() : client.from("bye_requests").select("user_id, round").eq("event_id", night.id),
      limited ? client.rpc("night_spaces", { p_event: night.id }) : none<SpacesRow>(),
      // Whether the viewer said they can't make it. The policies let a player
      // read their own and staff every one; the viewer's own is all a screen needs.
      open && viewer !== null
        ? client.from("event_declines").select("user_id").eq("event_id", night.id).eq("user_id", viewer).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      sectioned
        ? client.from("event_sections").select("id, number, label").eq("event_id", night.id)
        : none<{ id: string; number: number; label: string | null }>(),
      // The night's numbers: what an account that has never checked in is shown in
      // place of the names, which the database does not let it read.
      open && viewer !== null ? client.rpc("night_counts", { p_event: night.id }) : none<{ coming: number; here: number; waiting: number }>(),
    ]);
    if (counted.error) throw counted.error;
    const nightNumbers = counted.data[0];
    const withCounts = nightNumbers ? { counts: { coming: nightNumbers.coming, here: nightNumbers.here, waiting: nightNumbers.waiting } } : {};
    if (sectionRows.error) throw sectionRows.error;
    const sectionNumber = new Map(sectionRows.data.map((row) => [row.id, row.number]));
    // Each with its own hold, once each section pairs its own.
    const nightSections = [...sectionRows.data].sort((a, b) => a.number - b.number).map((row) => ({
      number: row.number,
      label: row.label ?? `Section ${row.number}`,
      nextRoundHeld: (night.heldSections ?? []).includes(row.number),
    }));
    const withSections = nightSections.length > 0 ? { sections: nightSections } : {};
    if (declined.error) throw declined.error;
    if (places.error) throw places.error;
    if (signups.error) throw signups.error;
    if (byes.error) throw byes.error;
    const byeRequests = byes.data.map((row) => ({ userId: row.user_id, round: row.round })).sort((a, b) => a.round - b.round);
    if (checkins.error) throw checkins.error;
    if (rounds.error) throw rounds.error;
    if (results.error) throw results.error;
    // As close-night writes them, every row has a place; a row without one is not shown.
    const final: FinalResult[] | null = closed
      ? results.data.flatMap((row) =>
          row.place === null
            ? []
            : [
                {
                  userId: row.user_id,
                  place: row.place,
                  // A Ladder night's quad or a Swiss night's section: its place is the place within it.
                  ...(typeof row.section === "number" ? { section: row.section } : {}),
                  gamePoints: Number(row.game_points),
                  seasonPoints: Number(row.season_points),
                },
              ],
        )
      : null;

    const sectionOrder = (row: { section_id: string | null }) => (row.section_id ? (sectionNumber.get(row.section_id) ?? 0) : 0);
    const roundRows = [...rounds.data].sort((a, b) => a.number - b.number || sectionOrder(a) - sectionOrder(b));
    let games: GameRow[] = [];
    /** The viewer's own games that have ended, at an open social meetup they are not checked in to: see below. */
    let endedOfViewer: Pick<GameRow, "round_id" | "white_id" | "black_id">[] = [];
    if (roundRows.length > 0) {
      const ids = roundRows.map((round) => round.id);
      // While a social meetup is open only the games on now are read: a board count cleared on the
      // day leaves the games it ended behind.
      const casualOpen = night.format === "casual" && open;
      // So whether the viewer, not checked in, played a game that has ended, and so left and can
      // come back by themselves, is asked on its own, for them alone.
      const away = casualOpen && viewer !== null && !checkins.data.some((row) => row.user_id === viewer);
      const [rows, ended] = await Promise.all([
        !made
          ? casualOpen
            ? client.from("games").select(GAME_COLUMNS).in("round_id", ids).is("finalized_at", null)
            : client.from("games").select(GAME_COLUMNS).in("round_id", ids)
          : open
            ? client.from("games").select(ROOM_GAME_COLUMNS).in("round_id", ids).is("finalized_at", null)
            : client.from("games").select(ROOM_GAME_COLUMNS).in("round_id", ids),
        away
          ? client.from("games").select("round_id, white_id, black_id").in("round_id", ids).not("finalized_at", "is", null).or(`white_id.eq.${viewer},black_id.eq.${viewer}`)
          : none<Pick<GameRow, "round_id" | "white_id" | "black_id">>(),
      ]);
      if (rows.error) throw rows.error;
      if (ended.error) throw ended.error;
      games = rows.data;
      endedOfViewer = ended.data;
    }

    // Someone on the waitlist has said they're coming, and has no space: they are not `signedUp`.
    const signedUp = new Set(signups.data.filter((row) => row.place !== "waiting").map((row) => row.user_id));
    const movedIn = new Set(signups.data.filter((row) => row.place !== "waiting" && row.moved_in_at).map((row) => row.user_id));
    const spacesRow = places.data?.[0] ?? null;
    // An account that does not see members yet gets null for each other player waiting:
    // the line keeps its length and the viewer's own place. Each gets a stand-in id here.
    const waitlist = ((spacesRow?.waitlist ?? []) as (string | null)[]).map((id, index) => id ?? `${UNNAMED}${index + 1}`);
    const checkedIn = new Set(checkins.data.map((row) => row.user_id));
    /** Every game known to have been played tonight, for who played and who has left since. */
    const played = [...games, ...endedOfViewer];
    const playing = [
      ...new Set(played.flatMap((game) => (game.black_id ? [game.white_id, game.black_id] : [game.white_id]))),
    ].sort();
    const ids = [...new Set([...signedUp, ...checkedIn, ...playing, ...waitlist.filter((id) => !id.startsWith(UNNAMED))])];
    /** The night's spaces as the database counted them, with who is waiting, in its order; nothing with no limit. */
    const spacesWith = (waiting: Spaces["waiting"]): { spaces?: Spaces } =>
      spacesRow && limited
        ? { spaces: { limit: spacesRow.spaces, taken: spacesRow.taken, releasesAt: spacesRow.releases_at, released: spacesRow.released, waiting } }
        : {};
    // Said no, and nothing since: a sign-up or a check-in takes it away in the database.
    const saidNo = declined.data !== null ? { notComing: true } : {};
    if (ids.length === 0) {
      // Nobody the viewer may read (a new account before it signs up), or nobody
      // yet. The rounds paired so far are still said, without their boards: a late arrival is
      // told which round they play from.
      const bare: Round[] = [...new Set(roundRows.map((round) => round.number))]
        .sort((a, b) => a - b)
        .map((number) => ({ number, pairing: roundRows.find((round) => round.number === number)!.pairing, boards: [] }));
      return { night, attendees: [], rounds: bare, final, byeRequests, ...spacesWith([]), ...saidNo, ...quadsOf, ...withSections, ...withCounts };
    }
    // Someone who played tonight and is no longer checked in has left after their last round.
    const roundOf = new Map(roundRows.map((round) => [round.id, round.number]));
    const lastRoundOf = new Map<string, number>();
    for (const game of played) {
      for (const id of game.black_id ? [game.white_id, game.black_id] : [game.white_id]) {
        lastRoundOf.set(id, Math.max(lastRoundOf.get(id) ?? 0, roundOf.get(game.round_id) ?? 0));
      }
    }
    const left = playing.filter((id) => !checkedIn.has(id));

    // Who reported, claims nobody has settled and how ratings moved, for the latest round: the only
    // one anyone still reports in, as pairing a round settles the one before. The policies show a
    // player their own reports and claims. A closed night has none of these.
    // On a Ladder night every round is played at once, so every game is reported in.
    // On a night in sections each section has its own latest round.
    const latestIds = new Set(
      [...new Map(roundRows.map((round) => [round.section_id ?? "", round.id])).values()],
    );
    // A social game has no report, claim, dispute or rating move, and at a meetup that keeps
    // finding games there are too many of them to ask about.
    const latestGames =
      roundRows.length > 0 && !closed && !room ? games.filter((game) => ladder || latestIds.has(game.round_id)).map((game) => game.id) : [];
    // Who reported and who says a result is wrong, in every round while the night is open: a
    // result can be disputed about any round until the night closes. The policies
    // show a player those of their own games, and staff every game's.
    const openGames = closed || room ? [] : games.map((game) => game.id);
    // The viewer's own games, in every round, the night open or closed: what an organizer changed on
    // them is said on their card.
    const yours = new Set(
      games.filter((game) => !room && viewer !== null && (game.white_id === viewer || game.black_id === viewer)).map((game) => game.id),
    );
    const [profiles, ratings, reports, claims, moves, flags, audits, heard] = await Promise.all([
      // Whether they gave an outside rating, and whether they hid their rating. The
      // outside rating itself is not readable here: for a new player it is their club rating.
      client.from("profiles").select("id, display_name, outside_rating_given, rating_hidden").in("id", ids),
      // Everyone's club rating, for the boards, the table and the lists of who is coming and here.
      // A hidden one has no row unless the viewer is the player or staff. How many
      // rated games, for whether it has settled enough to suggest time odds on a board.
      client.from("ratings").select("user_id, rating, games_played").in("user_id", ids),
      openGames.length > 0
        ? client
            .from("result_submissions")
            .select("game_id, submitted_by")
            .in("game_id", openGames)
            .is("superseded_at", null)
        : none<{ game_id: string; submitted_by: string }>(),
      latestGames.length > 0
        ? client
            .from("no_show_claims")
            .select("id, game_id, claimed_by, absent_user_id")
            .in("game_id", latestGames)
            .eq("status", "pending")
        : none<{ id: string; game_id: string; claimed_by: string; absent_user_id: string }>(),
      latestGames.length > 0
        ? client.from("rating_history").select("game_id, user_id, rating_before, rating_after").in("game_id", latestGames)
        : none<{ game_id: string; user_id: string; rating_before: number; rating_after: number }>(),
      openGames.length > 0
        ? client.from("result_flags").select("game_id, flagged_by, reason").in("game_id", openGames).is("superseded_at", null)
        : none<{ game_id: string; flagged_by: string; reason: string }>(),
      // Every change an organizer made to those games: the database audits each one, and a game's
      // two players may read the rows about it (audit_row_is_mine()).
      yours.size > 0
        ? client.from("audit_log").select(AUDIT_COLUMNS).in("row_id", [...yours]).eq("table_name", "games")
        : none<AuditRow>(),
      // Who is looking, and who was already at each board that has a game: the room's, not the database's.
      room && open && rooms ? rooms.read(night.id) : null,
    ]);
    if (profiles.error) throw profiles.error;
    if (ratings.error) throw ratings.error;
    if (reports.error) throw reports.error;
    if (claims.error) throw claims.error;
    if (moves.error) throw moves.error;
    if (flags.error) throw flags.error;
    if (audits.error) throw audits.error;
    // A room that is of another round than the database's has not heard the pairing was taken back
    // and made again. Its line is not shown; it is told, and sends the new one when it has looked.
    const line = heard && roundRows.some((round) => round.id === heard.round) ? heard : null;
    if (heard && !line) void rooms?.sync(night.id).catch(() => undefined);
    // In the line's order, as the room settles it: the longest wait first.
    const looking: Looking[] = line?.looking ?? [];
    // Who was already waiting at a game's board when it was made.
    const heldBy = new Map(Object.entries(line?.heldBy ?? {}));
    if (room && open && rooms) {
      finding.add(night.id);
      const watched = watching.get(night.id);
      if (watched && !watched.stop) watched.stop = rooms.watch(night.id, watched.changed);
    } else {
      finding.delete(night.id);
    }
    const changesOn = movesByGame(audits.data as AuditRow[]);
    const disputeOn = new Map(flags.data.map((row) => [row.game_id, row.reason]));
    const disputerOf = new Map(flags.data.map((row) => [row.game_id, row.flagged_by]));
    const names = new Map(profiles.data.map((profile) => [profile.id, profile.display_name]));
    const gave = new Set(profiles.data.filter((profile) => profile.outside_rating_given).map((profile) => profile.id));
    const hidden = new Set(profiles.data.filter((profile) => profile.rating_hidden).map((profile) => profile.id));
    const clubRating = new Map(ratings.data.map((row) => [row.user_id, row.rating]));
    const ratingOf = (id: string) => besideName(clubRating.get(id) ?? null, hidden.has(id));
    const settled = new Set(ratings.data.filter((row) => ratingSettled(row.games_played)).map((row) => row.user_id));
    const reporterOf = new Map(reports.data.map((row) => [row.game_id, row.submitted_by]));
    const claimOn = new Map<string, NoShowClaim>(
      claims.data.map((row) => [row.game_id, { id: row.id, claimedBy: row.claimed_by, absentUserId: row.absent_user_id }]),
    );
    const moved = new Map(moves.data.map((row) => [`${row.game_id} ${row.user_id}`, row.rating_after - row.rating_before]));
    /**
     * Both players' changes on a counted game, each null where the viewer cannot read it;
     * null until the rating history has the game.
     */
    const changeOn = (game: GameRow): Board["ratingChange"] => {
      const white = moved.get(`${game.id} ${game.white_id}`) ?? null;
      const black = game.black_id ? (moved.get(`${game.id} ${game.black_id}`) ?? null) : null;
      return white === null && black === null ? null : { white, black };
    };

    const attendees: Attendee[] = [...new Set([...signedUp, ...checkedIn, ...left])]
      .filter((id) => names.has(id))
      .map((id) => ({
        userId: id,
        displayName: names.get(id)!,
        ...ratingOf(id),
        signedUp: signedUp.has(id),
        ...(movedIn.has(id) ? { movedIn: true } : {}),
        checkedIn: checkedIn.has(id),
        ratingGiven: gave.has(id),
        leftAfterRound: checkedIn.has(id) ? null : (lastRoundOf.get(id) ?? null),
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));

    const player = (id: string) => ({
      userId: id,
      displayName: names.get(id) ?? "A player",
      rating: ratingOf(id).rating,
      ...(settled.has(id) ? { settled: true as const } : {}),
    });
    const pairedAtOf = new Map(roundRows.map((round) => [round.id, round.created_at]));
    const boardsOf = (roundId: string): Board[] =>
      games
        .filter((game) => game.round_id === roundId)
        // A board that had one game after another lists them in the order played.
        .sort((a, b) => a.board - b.board || (a.created_at ?? "").localeCompare(b.created_at ?? ""))
        .map((game) => ({
          board: game.board,
          gameId: game.id,
          ...(game.section_id && quadOfSection.has(game.section_id) ? { quad: quadOfSection.get(game.section_id)! } : {}),
          white: player(game.white_id),
          black: game.black_id ? player(game.black_id) : null,
          result: game.result,
          status: game.result_status,
          ...(game.section_id && sectionNumber.has(game.section_id) ? { section: sectionNumber.get(game.section_id)! } : {}),
          // When its round was paired: a player's no-show claim opens five minutes on.
          // At a meetup that keeps finding games, when the game itself was made, as at
          // any closed social meetup.
          ...(made && game.created_at ? { pairedAt: game.created_at } : pairedAtOf.get(roundId) ? { pairedAt: pairedAtOf.get(roundId)! } : {}),
          ...(room && open ? { heldBy: heldBy.get(game.id) ?? null } : {}),
          ...(game.result_submitted_at ? { reportedAt: game.result_submitted_at } : {}),
          reportedBy: reporterOf.get(game.id) ?? null,
          noShowClaim: claimOn.get(game.id) ?? null,
          disputedAs: disputeOn.get(game.id) ?? null,
          disputedBy: disputerOf.get(game.id) ?? null,
          ratingChange: changeOn(game),
          ...(yours.has(game.id)
            ? { organizerChange: organizerChange(changesOn.get(game.id) ?? [], { result: game.result, status: game.result_status }) }
            : {}),
        }));
    // A round of each section with the same number is one round here, each board naming its
    // section: the screens read a section's own with nightInSection().
    const numbers = [...new Set(roundRows.map((round) => round.number))];
    const paired: Round[] = numbers.map((number) => {
      const parts = roundRows.filter((round) => round.number === number);
      return { number, pairing: parts[0]!.pairing, boards: parts.flatMap((round) => boardsOf(round.id)) };
    });
    const withLooking = room && open ? { looking, inUse: line?.inUse ?? [] } : {};
    return { night, attendees, rounds: paired, final, byeRequests, ...spacesWith(waitlist.map(player)), ...saidNo, ...quadsOf, ...withSections, ...withCounts, ...withLooking };
  }

  return {
    watchNight(eventId, watch) {
      // Private: the database lets a signed-in member with no ban in force join.
      const channel = client.channel(`night:${eventId}`, { config: { private: true } });
      let stopped = false;
      channel.on("broadcast", { event: "changed" }, () => watch.changed());
      // The channel carries the member's token, so it is set before joining.
      void client.realtime.setAuth().then(() => {
        if (stopped) return;
        channel.subscribe((status) => {
          // A screen that rejoins after a drop may have missed a nudge, so it looks again.
          const joined = status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED;
          if (joined) watch.changed();
          watch.joined(joined);
        });
      });
      // The room has its own socket, opened once the meetup is seen to be finding games.
      const watched = { changed: () => watch.changed() };
      watching.set(eventId, watched);
      return () => {
        stopped = true;
        void client.removeChannel(channel);
        (watched as { stop?: () => void }).stop?.();
        if (watching.get(eventId) === watched) watching.delete(eventId);
      };
    },
    async loadUpcoming() {
      // The one call an anonymous visitor may make: no table is read here.
      const { data, error } = await client.rpc("upcoming_nights");
      if (error) throw error;
      // The generated types can't say which columns of a function's table may be null.
      return (data as UpcomingRow[]).map((row) => ({
        id: row.id,
        name: row.name,
        startsAt: row.starts_at,
        location: row.location,
        format: row.format,
        rounds: row.rounds,
        timeControl: { minutes: row.time_control_minutes, increment: row.time_control_increment },
        coming: row.coming,
        spaces: row.spaces,
        spacesLeft: row.spaces_left,
      }));
    },

    async loadTonight(now) {
      // Open nights, cancelled ones that have not started yet, and closed ones still on the home
      // screen. The rest are left out here, in the query, so years of them can never crowd out the
      // next real one.
      const closedSince = new Date(now.getTime() - CLOSED_NIGHT_STAYS_HOURS * 3_600_000).toISOString();
      const events = await client
        .from("events")
        .select(PLAYERS_NIGHT_COLUMNS)
        .or(
          `status.eq.open,and(status.eq.cancelled,starts_at.gt."${now.toISOString()}"),and(status.eq.closed,starts_at.gt."${closedSince}")`,
        )
        .order("starts_at", { ascending: true })
        .limit(20);
      if (events.error) throw events.error;
      const night = pickTonight(events.data.map(nightSeen), now);
      return night ? details(night) : null;
    },

    async loadPastNights() {
      const events = await client
        .from("events")
        .select(PLAYERS_NIGHT_COLUMNS)
        .eq("status", "closed")
        .order("starts_at", { ascending: false })
        .limit(100);
      if (events.error) throw events.error;
      return events.data.map(nightSeen);
    },

    async loadNight(eventId) {
      const event = await client.from("events").select(PLAYERS_NIGHT_COLUMNS).eq("id", eventId).maybeSingle();
      // A mangled address: there is no such night, and nothing is wrong with the connection.
      if (event.error?.code === NOT_AN_ID) return null;
      if (event.error) throw event.error;
      // A draft is for organizers; the policies keep it from players anyway.
      if (!event.data || event.data.status === "draft") return null;
      return details(nightSeen(event.data));
    },

    // The end-of-night card: the player's setting and their nights before this one, and the
    // next open night, read as Tonight reads a night.
    async loadEndOfNight(night, userId) {
      return loadEndOfNight(client, night, userId, async () => {
        const next = await client
          .from("events")
          .select(PLAYERS_NIGHT_COLUMNS)
          .eq("status", "open")
          .gt("starts_at", night.startsAt)
          .order("starts_at", { ascending: true })
          .limit(1);
        if (next.error) throw next.error;
        const found = next.data[0];
        return found ? details(nightSeen(found)) : null;
      });
    },

    async loadSeasons() {
      const seasons = await client.from("seasons").select(SEASON_COLUMNS).order("starts_on", { ascending: false });
      if (seasons.error) throw seasons.error;
      return seasons.data.map(toSeason);
    },

    // A Ladder season's ladder, as seat-quads and close-night wrote it.
    loadLadder: (seasonId) => loadLadder(client, seasonId),

    // The season's table is what close-night wrote: season_standings for the totals, event_results
    // for each night. Nothing is added up here.
    async loadSeason(seasonId) {
      const season = await client.from("seasons").select(SEASON_COLUMNS).eq("id", seasonId).maybeSingle();
      if (season.error?.code === NOT_AN_ID) return null;
      if (season.error) throw season.error;
      if (!season.data) return null;
      const [standings, nights, signUps] = await Promise.all([
        client
          .from("season_standings")
          .select("user_id, points, nights_played, wins, draws, losses")
          .eq("season_id", seasonId),
        client.from("events").select("id, name, starts_at, status, format").eq("season_id", seasonId),
        // Who signed up for the whole season: every member reads it, as who is coming.
        client.from("season_signups").select("season_id, user_id, created_at").eq("season_id", seasonId),
      ]);
      if (standings.error) throw standings.error;
      if (nights.error) throw nights.error;
      if (signUps.error) throw signUps.error;

      const closed = nights.data.filter((night) => night.status === "closed");
      const open = nights.data.filter((night) => night.status === "open");
      const ids = standings.data.map((row) => row.user_id);
      // A Swiss night's sections, for the section each player played in. A Ladder
      // night's quads are in the same table, and are not sections.
      const swissClosed = closed.filter((night) => night.format === "swiss").map((night) => night.id);
      const [results, profiles, ratings, rounds, sections] = await Promise.all([
        closed.length > 0
          ? everySeasonResult(client, closed.map((night) => night.id))
          : none<{ event_id: string; user_id: string; section: number | null; place: number | null; game_points: number; season_points: number }>(),
        ids.length > 0
          ? client.from("profiles").select("id, display_name, rating_hidden").in("id", ids)
          : none<{ id: string; display_name: string; rating_hidden: boolean }>(),
        // Each player's club rating, for the wide table's column. A hidden one has no row
        // unless the viewer is the player or staff, and besideName() keeps it out of the column for
        // them too.
        ids.length > 0 ? client.from("ratings").select("user_id, rating").in("user_id", ids) : none<{ user_id: string; rating: number }>(),
        // Whether an open night has a round paired: it is being played, whatever its start time says.
        open.length > 0
          ? client.from("rounds").select("event_id").in("event_id", open.map((night) => night.id))
          : none<{ event_id: string }>(),
        swissClosed.length > 0
          ? client.from("event_sections").select("event_id, number, label").in("event_id", swissClosed)
          : none<{ event_id: string; number: number; label: string | null }>(),
      ]);
      if (results.error) throw results.error;
      if (profiles.error) throw profiles.error;
      if (ratings.error) throw ratings.error;
      if (rounds.error) throw rounds.error;
      if (sections.error) throw sections.error;

      const sectionLabel = new Map(sections.data.map((row) => [`${row.event_id}:${row.number}`, row.label ?? `Section ${row.number}`]));
      const names = new Map(profiles.data.map((profile) => [profile.id, profile.display_name]));
      const hidden = new Set(profiles.data.filter((profile) => profile.rating_hidden).map((profile) => profile.id));
      const clubRating = new Map(ratings.data.map((row) => [row.user_id, row.rating]));
      const paired = new Set(rounds.data.map((round) => round.event_id));
      const nightOf = new Map(closed.map((night) => [night.id, night]));
      const nightsOf = new Map<string, SeasonNight[]>();
      for (const row of results.data) {
        const night = nightOf.get(row.event_id);
        if (!night || row.place === null) continue;
        const list = nightsOf.get(row.user_id) ?? [];
        const section = row.section === null ? undefined : sectionLabel.get(`${row.event_id}:${row.section}`);
        list.push({
          eventId: night.id,
          name: night.name,
          startsAt: night.starts_at,
          place: row.place,
          gamePoints: Number(row.game_points),
          seasonPoints: Number(row.season_points),
          ...(section === undefined ? {} : { section }),
        });
        nightsOf.set(row.user_id, list);
      }
      const table: SeasonStanding[] = standings.data.map((row) => ({
        userId: row.user_id,
        displayName: names.get(row.user_id) ?? "A player",
        points: Number(row.points),
        nightsPlayed: row.nights_played,
        wins: row.wins,
        draws: row.draws,
        losses: row.losses,
        rating: besideName(clubRating.get(row.user_id) ?? null, hidden.has(row.user_id)).rating,
        nights: (nightsOf.get(row.user_id) ?? []).sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
      }));
      return {
        season: toSeason(season.data),
        standings: table,
        openNights: open.map((night) => ({
          id: night.id,
          name: night.name,
          startsAt: night.starts_at,
          paired: paired.has(night.id),
        })),
        signUps: [...signUps.data].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((row) => row.user_id),
      };
    },

    // A real sign-up for each night: the database's triggers make them, and every
    // rule on a night's sign-up applies. A ban is FSB01; a season that is over, its policy (42501).
    // Through the sign-up function, which writes it as the player and sends the season's email;
    // signed up already is no failure. The season is the caller's own.
    async signUpForSeason(seasonId) {
      try {
        await writeThrough<SignUpAnswer>(client, "sign-up", { seasonId });
      } catch (error) {
        if (!(error instanceof DatabaseRefusal)) throw error;
        if (error.code === ALREADY_THERE) return;
        if (error.code === BANNED) throw new SuspendedError(error.message);
        if (error.code === REFUSED_BY_POLICY) throw new SeasonOverError(error.message);
        throw error;
      }
    },

    // Leaving takes the player off the season's nights still to come. A delete the policy refuses
    // (the season is over) removes nothing and is no error, so ask for what it removed.
    // The nights it takes them off move their waitlists on, so the emails that queues are asked for.
    async leaveSeason(seasonId, userId) {
      const removed = await client.from("season_signups").delete().eq("season_id", seasonId).eq("user_id", userId).select("user_id");
      if (removed.error) throw removed.error;
      if (removed.data.length > 0) {
        sendEmailsDue(client);
        return;
      }
      const kept = await client.from("season_signups").select("user_id").eq("season_id", seasonId).eq("user_id", userId).maybeSingle();
      if (kept.error) throw kept.error;
      if (kept.data) throw new SeasonOverError();
    },

    // Through the sign-up function, which writes it as the caller and sends the confirmation.
    // Tapping twice, or on two phones, is not a failure.
    async signUp(eventId, userId) {
      try {
        await writeThrough<SignUpAnswer>(client, "sign-up", { eventId, userId });
      } catch (error) {
        if (error instanceof DatabaseRefusal && error.code === ALREADY_THERE) return;
        throw error;
      }
    },

    // "Can't make it" is kept: one insert, and the database takes the sign-up
    // away with it, a space or a waitlist place, and moves the line on. Said already, on another
    // phone or by a second tap, is no failure: the sign-up goes the old way too, in case that phone
    // said they were coming in between. Either way the space may go to the next player waiting, who
    // is sent a "You're in" email: the send is asked for, not waited for.
    async withdraw(eventId, userId) {
      const { error } = await client.from("event_declines").insert({ event_id: eventId, user_id: userId });
      if (error?.code !== ALREADY_THERE) {
        if (error) throw error;
        sendEmailsDue(client);
        return;
      }
      const removed = await client.from("event_signups").delete().eq("event_id", eventId).eq("user_id", userId);
      if (removed.error) throw removed.error;
      sendEmailsDue(client);
    },

    // A player's own check-in is the browser's insert. A check-in an organizer makes for somebody
    // else goes through the check-in function, which writes it as the organizer: the browser's own
    // write of another person's row is refused.
    async checkIn(eventId, userId) {
      if (await someoneElse(userId)) {
        try {
          await writeThrough<CheckInAnswer>(client, "check-in", { action: "in", eventId, userId });
        } catch (error) {
          throw error instanceof DatabaseRefusal && error.code === NIGHT_FULL ? new NightFullError(error.message) : error;
        }
        return tellRoom(eventId);
      }
      const { error } = await client.from("event_checkins").insert({ event_id: eventId, user_id: userId });
      // A full night, and no space of their own: where they stand, not a lost connection.
      if (error?.code === NIGHT_FULL) throw new NightFullError(error.message);
      if (error && error.code !== ALREADY_THERE) throw error;
      tellRoom(eventId);
    },

    async undoCheckIn(eventId, userId) {
      // An organizer's, for somebody else, through the check-in function: it says whether the
      // check-in went, and whether it is still there when it did not.
      if (await someoneElse(userId)) {
        const answer = await writeThrough<CheckInAnswer>(client, "check-in", { action: "out", eventId, userId });
        if (answer.changed) return tellRoom(eventId, userId);
        if (answer.checkedIn) throw new CheckInKeptError();
        return;
      }
      // A delete the policies don't allow is no error: it removes nothing. So ask for what it removed
      // (an organizer an admin made a player again was told "marked as left"). Nothing removed
      // and the check-in still there is a refusal; already gone, a second tap or another phone, is
      // no failure, as a check-in already there is none.
      const removed = await client.from("event_checkins").delete().eq("event_id", eventId).eq("user_id", userId).select("user_id");
      if (removed.error) throw removed.error;
      if (removed.data.length > 0) return tellRoom(eventId, userId);
      const kept = await client.from("event_checkins").select("user_id").eq("event_id", eventId).eq("user_id", userId).maybeSingle();
      if (kept.error) throw kept.error;
      if (kept.data) throw new CheckInKeptError();
    },

    // The three facts a player writes about their own game. A report is final the
    // moment it is saved, through the report-result function, which writes it as the
    // player and pairs the next round when it was the last of its round. A dispute,
    // by either player about any round while the night is open, leaves the result counting and asks
    // an organizer to look. A claim waits for an organizer, and opens five minutes after the round is
    // paired (FSR02). Neither can finish a round, so both are still written here.
    async reportResult(gameId, _userId, result) {
      try {
        await writeThrough<ReportResultAnswer>(client, "report-result", { gameId, result });
      } catch (error) {
        throw error instanceof DatabaseRefusal ? refusal(error) : error;
      }
    },

    async disputeResult(gameId, userId, says, names) {
      const { error } = await client
        .from("result_flags")
        .insert({ game_id: gameId, flagged_by: userId, reason: disputeReason(says, names) });
      if (error) throw refusal(error);
    },

    // Requested byes. The two database functions hold the rules: who may ask for
    // whom, and which rounds. A player's own is the browser's call to them. A bye for somebody else
    // is an organizer's tap, which the round-taps function asks for as the organizer: the
    // browser's own call is refused. Asking twice, or taking back what is not there, is no failure.
    async requestBye(eventId, userId, round) {
      if (await someoneElse(userId)) return await organizersBye("bye", eventId, userId, round);
      const { error } = await client.rpc("request_bye", { p_event: eventId, p_round: round, p_player: userId });
      if (error) throw byeRefusal(error, round);
    },

    async withdrawBye(eventId, userId, round) {
      if (await someoneElse(userId)) return await organizersBye("bye-back", eventId, userId, round);
      const { error } = await client.rpc("withdraw_bye", { p_event: eventId, p_round: round, p_player: userId });
      if (error) throw byeRefusal(error, round);
    },

    // A player's taps at a social meetup that keeps finding games. The room holds the rule: a tap
    // answers its id, which "Undo" takes, or null when nothing changed.
    async roomTap(eventId, tap) {
      if (!rooms) throw new RoomTapRefusedError("FSK03");
      const call: RoomCall = tap.kind === "find" ? { kind: "find", endingGameId: tap.endingGameId } : tap.kind === "stop" ? { kind: "stop" } : { kind: tap.seen };
      try {
        return await rooms.tap(eventId, call);
      } catch (error) {
        throw roomRefusal(error);
      }
    },

    async takeBackTap(tapId) {
      if (!rooms) throw new RoomTapRefusedError("FSK03");
      try {
        await rooms.undo(tapId);
      } catch (error) {
        throw roomRefusal(error);
      }
    },

    async claimNoShow(gameId, userId, absentUserId) {
      const { error } = await client
        .from("no_show_claims")
        .insert({ game_id: gameId, claimed_by: userId, absent_user_id: absentUserId });
      // Too soon after the round was paired: the screen says when, from the detail.
      if (error?.code === CLAIM_TOO_SOON) throw new ClaimTooSoonError(error.details, error.message);
      if (error) throw refusal(error);
    },
  };
}
