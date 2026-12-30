// The organizer's writes in Supabase, behind the OrganizerStore seam. Row-level security lets
// organizers and admins insert and update seasons and nights, correct games and settle no-show
// claims; a player who tried would change nothing (04_events_and_checkins.sql, 06_result_flow.sql,
// 07_no_show_claims.sql). A write that can finish a round (a result, a claim or dispute settled, a
// report put back) goes through the settle-result function, which pairs the next round when it does,
// and a night made, opened, moved or cancelled through save-night, which sends the calendar emails
// it queues: each writes as the organizer, so the same policies decide. Every
// change to a game or a claim is audited by the database, and the results board reads who settled
// each game back from the log (loadSettled).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "../lib/database.types";
import { besideName } from "../events/events";
import { NameTakenError } from "../profile/profile";
import { NIGHT_COLUMNS, settingsObject, toNight, type NightRow } from "../events/night-row";
import { PairedOnError, StaleError, type Member, type NightFields, type OrganizerNight, type OrganizerStore, type OrganizerTap, type SeasonFields } from "./organize";
import { latestSettled, type SettledAuditRow } from "./settled";
import type { CasualNightAnswer, CheckInAnswer, RoundTapAnswer, SaveNightAnswer, SeasonAnswer, SettleResultAnswer } from "@fscc/rules";
import { DatabaseRefusal, writeThrough } from "../functions/write-through";
import { RoomRefusedError, type RoomClient } from "../events/room";

type Client = SupabaseClient<Database>;

/**
 * The room is not where the organizer's screen saw it: the meetup stopped finding
 * games (FSK03), the player left (FSK04), the tap is too late to take back (FSK05), or it no longer
 * fits the board (FSK07). The page says so and shows the room as it stands.
 */
const ROOM_MOVED = new Set(["FSK03", "FSK04", "FSK05", "FSK06", "FSK07"]);

async function roomMoved<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    throw error instanceof RoomRefusedError && ROOM_MOVED.has(error.code) ? new StaleError() : error;
  }
}

/** A night's columns, with the season the organizer put it in. */
const ORGANIZER_NIGHT_COLUMNS = `${NIGHT_COLUMNS}, season_id` as const;


/**
 * The league a season or night is saved with: the one given, or none named, which
 * the database takes as its season's for a night in one, and otherwise the only league while there
 * is one. A night or season being changed keeps its league when none is named.
 */
const leagueOf = (fields: { leagueId: string | null }) => (fields.leagueId ? { league_id: fields.leagueId } : {});

const nightRow = (fields: NightFields) => ({
  name: fields.name,
  season_id: fields.seasonId,
  ...leagueOf(fields),
  location: fields.location,
  address: fields.address,
  starts_at: fields.startsAt,
  checkin_opens_at: fields.checkinOpensAt,
  checkin_closes_at: fields.checkinClosesAt,
  time_control_minutes: fields.minutes,
  time_control_increment: fields.increment,
  spaces: fields.spaces,
  spaces_grace_minutes: fields.spacesGraceMinutes,
  boards: fields.boards,
  auto_rounds: fields.autoRounds,
});

/** What only a Swiss night's settings hold: its rounds, accelerated pairings and its split into sections. */
const SWISS_ONLY = new Set(["rounds", "accelerated", "split_rating"]);

/**
 * A Swiss night's settings: what was there, with its rounds, `accelerated: true` when it is on, and
 * `split_rating` for two sections. Off, and one section, leave the key out, so a night that never
 * had either is stored as before.
 */
function swissSettings(kept: Record<string, Json | undefined>, fields: NightFields): Record<string, Json | undefined> {
  const rest = Object.fromEntries(Object.entries(kept).filter(([key]) => key !== "accelerated" && key !== "split_rating"));
  return {
    ...rest,
    rounds: fields.rounds,
    ...(fields.accelerated ? { accelerated: true } : {}),
    ...(fields.splitRating != null ? { split_rating: fields.splitRating } : {}),
  };
}

/** A write through a function that answers whether it changed anything: nothing changed means the state the screen saw is gone. */
function stillAsSeenThrough(answer: { changed: boolean }) {
  if (!answer.changed) throw new StaleError();
}

/** settle-result, as the organizer: it pairs the next round when the write finished one. */
const settle = (client: Client, body: Record<string, unknown>) => writeThrough<SettleResultAnswer>(client, "settle-result", body);

/** check-in, as the organizer: a waiting player moved up, or a name fixed at the table. */
const atTheDoor = (client: Client, body: Record<string, unknown>) => writeThrough<CheckInAnswer>(client, "check-in", body);

/** round-taps, as the organizer: a hold, or two players' boards swapped. */
const roundTap = (client: Client, body: Record<string, unknown>) => writeThrough<RoundTapAnswer>(client, "round-taps", body);

/** save-night, as the organizer: it sends the calendar emails the write queued. */
const saveNight = (client: Client, body: Record<string, unknown>) => writeThrough<SaveNightAnswer>(client, "save-night", body);
/** The leagues function, for a season: written as the organizer, who the database then judges. */
const saveSeason = (client: Client, body: Record<string, unknown>) => writeThrough<SeasonAnswer>(client, "leagues", { action: "season", ...body });

/** A season's form as the leagues function reads it. The league and the format are left out when the form had none. */
const seasonBody = (fields: SeasonFields) => ({
  name: fields.name,
  ...(fields.leagueId ? { leagueId: fields.leagueId } : {}),
  startsOn: fields.startsOn,
  endsOn: fields.endsOn,
  ...(fields.format ? { format: fields.format } : {}),
});

/** Game ids a request filters on at once, to keep its address short: 30 boards and 5 rounds is 150. */
const IDS_AT_ONCE = 50;

const inChunks = <T>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

/** Someone whose profile is gone, by the start of their id. */
const unknownName = (userId: string) => `Someone (${userId.slice(0, 8)})`;

/** `%` and `_` in a name are letters to look for, not wildcards. */
const literal = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * `rooms` is the meetup rooms' Worker. Without it no meetup keeps finding games: a meetup's board
 * count is left out, the form does not ask for one, and the store has no taps.
 */
export function supabaseOrganize(client: Client, rooms: RoomClient | null = null): OrganizerStore {
  const toOrganizerNight = (row: NightRow & { season_id: string | null }): OrganizerNight => {
    const night = toNight(row);
    return { ...(rooms === null && typeof night.boards === "number" ? { ...night, boards: null } : night), seasonId: row.season_id };
  };
  // The pairing, the close and the board count are the database's. The room hears of each at its
  // next tap in any case; told now, every screen shows it at once.
  const tellRoom = (eventId: string) => void rooms?.sync(eventId).catch(() => undefined);

  return {
    async loadNights() {
      // How many are coming, here and played on each night come in the same request: three
      // computed fields on events, worked out by the database beside each row,
      // not a request a night.
      const rows = await client
        .from("events")
        .select(`${ORGANIZER_NIGHT_COLUMNS}, coming_count, here_count, played_count`)
        .order("starts_at", { ascending: false })
        .limit(100);
      if (rows.error) throw rows.error;
      return rows.data.map(
        (row): OrganizerNight => ({
          ...toOrganizerNight(row),
          counts: { coming: row.coming_count ?? 0, here: row.here_count ?? 0, played: row.played_count ?? 0 },
        }),
      );
    },

    async loadNight(id) {
      const row = await client.from("events").select(ORGANIZER_NIGHT_COLUMNS).eq("id", id).maybeSingle();
      if (row.error) throw row.error;
      return row.data ? toOrganizerNight(row.data) : null;
    },

    async createNight(fields) {
      // A new night is a draft: Swiss, a Ladder night in a Ladder season, or a casual
      // night with no season and no rounds to plan.
      const made = await saveNight(client, {
        night: { ...nightRow(fields), format: fields.format, settings: fields.format === "swiss" ? swissSettings({}, fields) : {} },
      });
      return made.eventId;
    },

    async updateNight(id, fields) {
      // Settings may hold more than the rounds one day: keep whatever else is there.
      const current = await client.from("events").select("settings").eq("id", id).single();
      if (current.error) throw current.error;
      const kept = settingsObject(current.data.settings);
      const settings =
        // A casual or Ladder night plans no rounds of its own.
        fields.format !== "swiss" ? Object.fromEntries(Object.entries(kept).filter(([key]) => !SWISS_ONLY.has(key))) : swissSettings(kept, fields);
      // A closed or cancelled night is not changed here: its table and season are written.
      stillAsSeenThrough(
        await saveNight(client, { eventId: id, changes: { ...nightRow(fields), format: fields.format, settings }, from: ["draft", "open"] }),
      );
      tellRoom(id);
    },

    async deleteDraft(id) {
      // Through save-night. The database deletes a draft only, so a night
      // opened meanwhile is left, and that is said as the screen being out of date.
      stillAsSeenThrough(await saveNight(client, { eventId: id, deleteDraft: true }));
    },

    async setNightStatus(id, status) {
      // Open a draft or a cancelled night; cancel an open one. Never a closed night. A draft is deleted,
      // not cancelled: nobody has seen it.
      const from: Database["public"]["Enums"]["event_status"][] = status === "open" ? ["draft", "cancelled"] : ["open"];
      stillAsSeenThrough(await saveNight(client, { eventId: id, changes: { status }, from }));
    },

    async createSeason(fields) {
      // Through the leagues function. A league or a format left out is the database's to choose:
      // the only league, and Swiss.
      const made = await saveSeason(client, seasonBody(fields));
      return made.seasonId;
    },

    async updateSeason(id, fields: SeasonFields) {
      // A change the policies do not allow changes no row, which the function answers as nothing
      // changed. A season has no state to race on, so that is the policies saying no, most likely to
      // an organizer an admin has made a player again: said as a guarded write is, so the form asks
      // about the role.
      stillAsSeenThrough(await saveSeason(client, { seasonId: id, ...seasonBody(fields) }));
    },

    async findMembers(query) {
      const people = await client
        .from("profiles")
        .select("id, display_name, rating_hidden")
        // A removed player's placeholder ("Former player N") has no account and can't be paired.
        .is("removed_at", null)
        // Asking for a sign-in email makes an account and a profile before anyone has proved the address
        // is theirs. Until its owner signs in and saves a name, it is not a member to check in.
        .not("confirmed_at", "is", null)
        .ilike("display_name", `%${literal(query.trim())}%`)
        .order("display_name", { ascending: true })
        .limit(20);
      if (people.error) throw people.error;
      if (people.data.length === 0) return [];
      const ratings = await client
        .from("ratings")
        .select("user_id, rating")
        .in("user_id", people.data.map((person) => person.id));
      if (ratings.error) throw ratings.error;
      const ratingOf = new Map(ratings.data.map((row) => [row.user_id, row.rating]));
      return people.data.map(
        // A hidden rating is the organizer's to see on the check-in list, and nobody's beside a name.
        (person): Member => ({
          userId: person.id,
          displayName: person.display_name,
          ...besideName(ratingOf.get(person.id) ?? null, person.rating_hidden),
        }),
      );
    },

    // On the game as the screen saw it: the same status and the same result.
    async setResult(gameId, result, seen) {
      stillAsSeenThrough(await settle(client, { action: "set", gameId, result, seen }));
    },

    async reopenGame(gameId, seen) {
      // The database retires the game's report, confirmation and dispute, and works ratings out again.
      // It refuses once a later round has been paired on the result (FSR01).
      try {
        stillAsSeenThrough(await settle(client, { action: "reopen", gameId, seen }));
      } catch (error) {
        if (error instanceof DatabaseRefusal && error.code === "FSR01") throw new PairedOnError();
        throw error;
      }
    },

    // The database puts the report back from its own record, the report and any dispute of it still
    // live and the time it was made, and answers false when the game is not as this organizer left
    // it a moment ago (restore_report()). Ratings are worked out again there.
    async restoreReport(gameId, result) {
      stillAsSeenThrough(await settle(client, { action: "restore", gameId, result }));
    },

    // The swap is the database's (swap_players()), under a lock on the night, asked for the organizer
    // by the round-taps function: the browser's own call is refused. Its
    // refusals that mean the boards moved on are said as a change: a player not where the screen saw
    // them (FSC01), a game started (FSC02), a later round (FSC03), a night or round it can't be done
    // to (FSC04). Anything else, such as a role taken away, is passed on.
    async swapPlayers(first, second) {
      try {
        await roundTap(client, { action: "swap", first: { gameId: first.gameId, userId: first.userId }, second: { gameId: second.gameId, userId: second.userId } });
      } catch (error) {
        throw error instanceof DatabaseRefusal && ["FSC01", "FSC02", "FSC03", "FSC04"].includes(error.code) ? new StaleError() : error;
      }
    },

    // A casual night: its one round, and closing it, are the database's functions,
    // called for the organizer by the casual-night function. The browser's
    // own call is refused. A refusal by the database comes back as its own error, code and all.
    async pairCasualNight(eventId) {
      await writeThrough<CasualNightAnswer>(client, "casual-night", { eventId, action: "pair" });
      tellRoom(eventId);
    },

    async closeCasualNight(eventId) {
      await writeThrough<CasualNightAnswer>(client, "casual-night", { eventId, action: "close" });
      tellRoom(eventId);
    },

    // An organizer's taps at a meetup that keeps finding games. The room holds the rule, and
    // refuses a tap it has moved past. A club with no rooms has no taps.
    ...(rooms
      ? {
          roomTap: (eventId: string, tap: OrganizerTap) => roomMoved(rooms.tap(eventId, tap)),
          takeBackRoomTap: (_eventId: string, tapId: string) => roomMoved(rooms.undo(tapId)),
        }
      : {}),

    // "Hold": written for the organizer by the round-taps function, and the browser's own write
    // is refused. The whole night's next round, or one section's on a night in sections; the
    // triggers clear or set the due time to match. Nothing changed is a night that is no longer
    // open, or no longer theirs to hold.
    async holdNextRound(eventId, held, section) {
      stillAsSeenThrough(await roundTap(client, { action: "hold", eventId, held, ...(section === undefined ? {} : { section }) }));
    },

    // "It stands": settle_dispute() answers {settled}, false when another phone
    // settled it first, which leaves the game as this one wanted it.
    async settleDispute(gameId) {
      await settle(client, { action: "stands", gameId });
    },

    async settleClaim(claimId, upheld) {
      stillAsSeenThrough(await settle(client, { action: "claim", claimId, upheld }));
    },

    // The came-back board's own function, narrowed to the nights that start at this one's instant,
    // so the mark on the check-in list always agrees with the board. Organizers only.
    async firstNights(night) {
      const from = new Date(Date.parse(night.startsAt));
      const before = new Date(from.getTime() + 1);
      const { data, error } = await client.rpc("came_back_first_timers", { p_from: from.toISOString(), p_before: before.toISOString() });
      if (error) throw error;
      return new Set(data.filter((row) => row.event_id === night.id).map((row) => row.player_id));
    },

    async bannedAmong(userIds) {
      if (userIds.length === 0) return new Set();
      // Organizers cannot read a ban: this says only which of these people have one in force.
      const { data, error } = await client.rpc("banned_among", { p_players: [...userIds] });
      if (error) throw error;
      return new Set(data);
    },

    // How many members haven't said whether they're coming. The database counts them, reading
    // bans, which organizers cannot, so it answers with the number alone (night_unanswered()).
    async unanswered(eventId) {
      const { data, error } = await client.rpc("night_unanswered", { p_event: eventId });
      if (error) throw error;
      return data;
    },

    // An organizer gives a waiting player a space now, through the check-in function: the browser's
    // own call to move_up() is refused. The database checks the role, the night
    // and the line, and writes the audit row; nothing changed is a player who no longer waits. The
    // function sends the "You're in" email the move queued, so nothing more is asked for here.
    async moveUp(eventId, userId) {
      const answer = await atTheDoor(client, { action: "move-up", eventId, userId });
      if (!answer.changed) throw new StaleError();
      return { overTheLimit: answer.overTheLimit ?? false, waitingAhead: answer.waitingAhead ?? 0 };
    },

    // The role as the database has it now (is_organizer()), for a refusal that may be an admin having
    // taken it away while the screen was open: the app's own copy is read at sign-in and on coming back.
    async stillOrganizer() {
      const { data, error } = await client.rpc("is_organizer");
      if (error) throw error;
      return data;
    },

    // An organizer fixes a name at the table, through the check-in function: the browser's own
    // change to somebody else's name is refused. The policies let organizers and admins change any
    // profile, and the database audits it and holds the one-member-to-a-name rule, a name given to an
    // account nobody has saved included, by name_key(). The database
    // is asked, not a look of our own first, as the profile's own save asks it.
    async renamePlayer(userId, name) {
      try {
        stillAsSeenThrough(await atTheDoor(client, { action: "name", userId, name }));
      } catch (error) {
        throw error instanceof DatabaseRefusal && error.code === "23505" ? new NameTakenError() : error;
      }
    },

    async loadSettled(gameIds) {
      if (gameIds.length === 0) return new Map();
      // Organizers and admins read the whole audit log. A game's rows
      // are found by its id; a claim's by the game it is on.
      const columns = "id, created_at, actor_id, table_name, action, old_value, new_value";
      const reads = inChunks(gameIds, IDS_AT_ONCE).flatMap((ids) => [
        client.from("audit_log").select(columns).eq("table_name", "games").eq("action", "UPDATE").in("row_id", ids),
        client.from("audit_log").select(columns).eq("table_name", "no_show_claims").eq("action", "UPDATE").in("new_value->>game_id", ids),
      ]);
      const rows: SettledAuditRow[] = [];
      for (const read of await Promise.all(reads)) {
        if (read.error) throw read.error;
        for (const row of read.data) {
          rows.push({
            id: row.id,
            at: row.created_at,
            actorId: row.actor_id,
            table: row.table_name,
            action: row.action,
            oldValue: row.old_value,
            newValue: row.new_value,
          });
        }
      }
      const actors = [...new Set(rows.map((row) => row.actorId))];
      if (actors.length === 0) return new Map();
      const names = await client.from("profiles").select("id, display_name").in("id", actors);
      if (names.error) throw names.error;
      const nameOf = new Map(names.data.map((row) => [row.id, row.display_name]));
      return latestSettled(rows, (userId) => nameOf.get(userId) ?? unknownName(userId));
    },
  };
}
