import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { CheckInKeptError, ClaimTooSoonError, GameChangedError, RoomTapRefusedError } from "./events";
import { SeasonOverError, SuspendedError } from "./season";
import { NightFullError } from "./spaces";
import { supabaseEvents } from "./supabase-events";
import { RoomRefusedError, type RoomClient, type RoomView } from "./room";

const NOW = new Date("2026-11-19T23:30:00Z");

const eventRow = {
  id: "e1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  starts_at: "2026-11-20T00:00:00+00:00",
  checkin_opens_at: "2026-11-19T23:00:00+00:00",
  checkin_closes_at: "2026-11-20T00:00:00+00:00",
  location: "The back room",
  settings: { rounds: 5 },
  time_control_minutes: 10,
  time_control_increment: 0,
  auto_rounds: true,
  next_round_held: false,
  calendar_sequence: 2,
};

interface Answers {
  events?: unknown;
  event_signups?: unknown;
  event_checkins?: unknown;
  profiles?: unknown;
  rounds?: unknown;
  games?: unknown;
  /** The viewer's own games that have ended, asked on their own at an open social meetup. */
  games_ended?: unknown;
  ratings?: unknown;
  result_submissions?: unknown;
  no_show_claims?: unknown;
  result_flags?: unknown;
  rating_history?: unknown;
  event_results?: unknown;
  seasons?: unknown;
  season_standings?: unknown;
  /** Who signed up for the whole season. */
  season_signups?: unknown;
  /** What `events` answers when it is narrowed by eq, for the past nights, one night or a season's. */
  eventsByEq?: unknown;
  /** What `seasons` answers when it is narrowed by eq to one season. */
  seasonsByEq?: unknown;
  insert?: unknown;
  delete?: unknown;
  /** What night_spaces() answers. */
  night_spaces?: unknown;
  /** What night_counts() answers. */
  night_counts?: unknown;
  /** What upcoming_nights() answers. */
  upcoming_nights?: unknown;
  /** The audit rows a viewer may read about their own games. */
  audit_log?: unknown;
  /** The viewer's own "can't make it" for the night, as maybeSingle() answers it. */
  event_declines?: unknown;
  /** Who is signed in in this browser, as auth.getSession() answers: their id, or nobody. */
  viewer?: string;
  /** A Ladder night's quads and who sits in each. */
  event_sections?: unknown;
  event_section_members?: unknown;
  /** Who is looking for a game, and whose wait a game ended. */
  casual_waits?: unknown;
  /** The boards marked in use without the app, which those who see members read. */
  casual_boards_in_use?: unknown;
  /** What the player's taps at a meetup that finds games answer. */
  find_me_a_game?: unknown;
  stop_looking?: unknown;
  say_what_i_see?: unknown;
  take_back_my_tap?: unknown;
}

/** A stand-in for the Supabase client: just the calls supabase-events.ts makes, recorded. */
function fakeClient(answers: Answers = {}) {
  const calls: unknown[] = [];
  const ok = { data: [], error: null };
  const answer = (table: string) => Promise.resolve(answers[table as keyof Answers] ?? ok);
  const from = (table: string) => ({
    select: (columns: string) => ({
      or: (filter: string) => ({
        order: (column: string, options: unknown) => ({
          limit: (count: number) => {
            calls.push({ table, columns, or: filter, order: [column, options], limit: count });
            return Promise.resolve(answers.events ?? { data: [eventRow], error: null });
          },
        }),
      }),
      // Awaited as it is, or ordered and limited (past nights), or asked for one row (one night).
      eq: (column: string, value: string) => {
        const call: Record<string, unknown> = { table, columns, eq: [column, value] };
        calls.push(call);
        const byEq = () =>
          table === "events"
            ? Promise.resolve(answers.eventsByEq ?? { data: [eventRow], error: null })
            : table === "seasons"
              ? Promise.resolve(answers.seasonsByEq ?? { data: null, error: null })
              : answer(table);
        return Object.assign(byEq(), {
          order: (orderBy: string, options: unknown) => ({
            limit: (count: number) => {
              Object.assign(call, { order: [orderBy, options], limit: count });
              return byEq();
            },
          }),
          maybeSingle: () => {
            call.maybeSingle = true;
            return byEq();
          },
          // Narrowed once more in PostgREST's own words: who is looking, and whose wait a game ended.
          or: (filter: string) => {
            call.or = filter;
            return byEq();
          },
          // Narrowed once more, to one row: a player's check-in, read after a delete removed nothing.
          eq: (column2: string, value2: string) => ({
            maybeSingle: () => {
              Object.assign(call, { eq2: [column2, value2], maybeSingle: true });
              return Promise.resolve(answers[table as keyof Answers] ?? { data: null, error: null });
            },
          }),
        });
      },
      // The list of seasons, latest first.
      order: (column: string, options: unknown) => {
        calls.push({ table, columns, order: [column, options] });
        return answer(table);
      },
      // Awaited as it is, or narrowed once more with .is() or .eq(), which the call records too.
      in: (column: string, values: string[]) => {
        const call: Record<string, unknown> = { table, columns, in: [column, values] };
        calls.push(call);
        return Object.assign(answer(table), {
          is: (c: string, v: unknown) => {
            call.is = [c, v];
            return answer(table);
          },
          not: (c: string, operator: string, v: unknown) => ({
            or: (filter: string) => {
              call.not = [c, operator, v];
              call.or = filter;
              return answer(`${table}_ended`);
            },
          }),
          eq: (c: string, v: unknown) => {
            call.eq = [c, v];
            return answer(table);
          },
          // A season's results, a page at a time: the answer's rows are cut to the page asked for.
          order: (first: string) => ({
            order: (second: string) => ({
              range: async (start: number, end: number) => {
                call.order = [first, second];
                call.ranges = [...((call.ranges as number[][] | undefined) ?? []), [start, end]];
                const whole = (await answer(table)) as { data: unknown[] | null; error: unknown };
                return whole.data ? { ...whole, data: whole.data.slice(start, end + 1) } : whole;
              },
            }),
          }),
        });
      },
    }),
    insert: (row: unknown) => {
      calls.push({ table, insert: row });
      return Promise.resolve(answers.insert ?? { error: null });
    },
    delete: () => ({
      eq: (c1: string, v1: string) => ({
        eq: (c2: string, v2: string) => {
          const call: Record<string, unknown> = { table, delete: { [c1]: v1, [c2]: v2 } };
          calls.push(call);
          // Awaited as it is, or asked for the rows it removed: by default the one it was narrowed to.
          return Object.assign(Promise.resolve(answers.delete ?? { error: null }), {
            select: (columns: string) => {
              call.select = columns;
              return Promise.resolve(answers.delete ?? { data: [{ [c2]: v2 }], error: null });
            },
          });
        },
      }),
    }),
  });
  const rpc = (name: string, args: unknown) => {
    calls.push({ rpc: name, args });
    return Promise.resolve(answers[name as keyof Answers] ?? ok);
  };
  // The session is kept in the browser: asking for it is no request, so it is not recorded.
  const session = answers.viewer === undefined ? null : { user: { id: answers.viewer } };
  const auth = { getSession: () => Promise.resolve({ data: { session }, error: null }) };
  // The functions a report or a sign-up goes through, recorded, answering as the
  // database answers the insert they make for the player: a refusal comes back with its code, and
  // no code at all is no answer.
  const functions = {
    invoke: (name: string, options: { body: unknown }) => {
      calls.push({ fn: name, body: options.body });
      const refused = (answers.insert as { error?: { code: string; message: string } } | undefined)?.error;
      if (!refused) return Promise.resolve({ data: { created: true, nextRound: null }, error: null });
      if (refused.code === "") return Promise.resolve({ data: null, error: new FunctionsFetchError(refused.message) });
      const body = JSON.stringify({ error: "refused", sqlState: refused.code, message: refused.message });
      return Promise.resolve({ data: null, error: new FunctionsHttpError(new Response(body, { status: 409 })) });
    },
  };
  return { client: { from, rpc, auth, functions } as unknown as SupabaseClient<Database>, calls };
}

describe("supabaseEvents.loadTonight", () => {
  it("asks for open nights, cancelled ones still to come and ones closed in the last six hours, soonest first", async () => {
    const fake = fakeClient();
    await supabaseEvents(fake.client).loadTonight(NOW);
    expect(fake.calls[0]).toEqual({
      table: "events",
      columns:
        "id, name, status, format, starts_at, checkin_opens_at, checkin_closes_at, location, address, settings, time_control_minutes, time_control_increment, spaces, spaces_grace_minutes, auto_rounds, next_round_held, held_sections, calendar_sequence, league_id, boards, result_confirm_window",
      or: 'status.eq.open,and(status.eq.cancelled,starts_at.gt."2026-11-19T23:30:00.000Z"),and(status.eq.closed,starts_at.gt."2026-11-19T17:30:00.000Z")',
      order: ["starts_at", { ascending: true }],
      limit: 20,
    });
  });

  it("reads the night's confirm window in seconds, and leaves out one it cannot read", async () => {
    const nightWith = async (window: unknown) => {
      const fake = fakeClient({ events: { data: [{ ...eventRow, result_confirm_window: window }], error: null } });
      return (await supabaseEvents(fake.client).loadTonight(NOW))?.night;
    };
    // Three minutes, as the database gives a Swiss night, and the fifteen it gave before.
    expect(await nightWith("00:03:00")).toMatchObject({ id: "e1", confirmWindowSeconds: 180 });
    expect(await nightWith("00:15:00")).toMatchObject({ confirmWindowSeconds: 900 });
    // The screen then says only that the report stands, with no length.
    expect(await nightWith("1 mon")).not.toHaveProperty("confirmWindowSeconds");
    expect(await nightWith(undefined)).not.toHaveProperty("confirmWindowSeconds");
  });

  it("returns the night with everyone who signed up or checked in, by name", async () => {
    const fake = fakeClient({
      event_signups: { data: [{ user_id: "u2" }, { user_id: "u1" }], error: null },
      event_checkins: { data: [{ user_id: "u1" }, { user_id: "u3" }], error: null },
      profiles: {
        data: [
          { id: "u3", display_name: "Walk-in Wes", outside_rating_given: false, rating_hidden: false },
          { id: "u1", display_name: "Ellie Park", outside_rating_given: true, rating_hidden: false },
          { id: "u2", display_name: "Marcus Bell", outside_rating_given: true, rating_hidden: false },
        ],
        error: null,
      },
      // Everyone on the lists carries their club rating; a new account may have none yet.
      ratings: { data: [{ user_id: "u1", rating: 1180 }], error: null },
    });
    await expect(supabaseEvents(fake.client).loadTonight(NOW)).resolves.toEqual({
      night: {
        id: "e1",
        name: "Swiss night 2",
        status: "open",
        format: "swiss",
        startsAt: "2026-11-20T00:00:00+00:00",
        checkinOpensAt: "2026-11-19T23:00:00+00:00",
        checkinClosesAt: "2026-11-20T00:00:00+00:00",
        location: "The back room",
        rounds: 5,
        timeControl: { minutes: 10, increment: 0 },
        autoRounds: true,
        nextRoundHeld: false,
        // The calendar entry's SEQUENCE, so a re-added entry outranks the feed's.
        sequence: 2,
      },
      attendees: [
        { userId: "u1", displayName: "Ellie Park", rating: 1180, signedUp: true, checkedIn: true, ratingGiven: true, leftAfterRound: null },
        { userId: "u2", displayName: "Marcus Bell", rating: null, signedUp: true, checkedIn: false, ratingGiven: true, leftAfterRound: null },
        // Gave no rating of their own when they joined, so an organizer may want to ask.
        { userId: "u3", displayName: "Walk-in Wes", rating: null, signedUp: false, checkedIn: true, ratingGiven: false, leftAfterRound: null },
      ],
      rounds: [],
      final: null,
      // Nobody has asked to sit a round out.
      byeRequests: [],
    });
    expect(fake.calls.slice(1)).toEqual([
      { table: "event_signups", columns: "user_id, place, moved_in_at", eq: ["event_id", "e1"] },
      { table: "event_checkins", columns: "user_id", eq: ["event_id", "e1"] },
      { table: "rounds", columns: "id, number, pairing, section_id, created_at", eq: ["event_id", "e1"] },
      { table: "bye_requests", columns: "user_id, round", eq: ["event_id", "e1"] },
      { table: "profiles", columns: "id, display_name, outside_rating_given, rating_hidden", in: ["id", ["u2", "u1", "u3"]] },
      { table: "ratings", columns: "user_id, rating, games_played", in: ["user_id", ["u2", "u1", "u3"]] },
    ]);
  });

  it("keeps a hidden rating from beside the name, and hands it to the check-in list alone", async () => {
    const fake = fakeClient({
      event_checkins: { data: [{ user_id: "u1" }, { user_id: "u2" }, { user_id: "u3" }], error: null },
      rounds: { data: [{ id: "r1", number: 1, pairing: "swiss", created_at: "2026-11-19T23:40:00+00:00" }], error: null },
      games: {
        data: [{ id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: null, result_status: "pending" }],
        error: null,
      },
      profiles: {
        data: [
          { id: "u1", display_name: "Ellie Park", outside_rating_given: true, rating_hidden: true },
          { id: "u2", display_name: "Marcus Bell", outside_rating_given: true, rating_hidden: false },
          { id: "u3", display_name: "Walk-in Wes", outside_rating_given: false, rating_hidden: true },
        ],
        error: null,
      },
      // As an organizer reads them: Ellie's hidden rating is there. Wes hid his, and the database
      // kept it from this viewer, as it does from every other player.
      ratings: { data: [{ user_id: "u1", rating: 1180 }, { user_id: "u2", rating: 1810 }], error: null },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.attendees).toEqual([
      expect.objectContaining({ userId: "u1", rating: null, hiddenRating: 1180 }),
      expect.objectContaining({ userId: "u2", rating: 1810 }),
      expect.objectContaining({ userId: "u3", rating: null, hiddenRating: null }),
    ]);
    expect(tonight?.attendees[1]).not.toHaveProperty("hiddenRating");
    // Nobody's board, list or table shows it: not even an organizer's, which the room may see.
    expect(tonight?.rounds[0]?.boards[0]?.white).toEqual({ userId: "u1", displayName: "Ellie Park", rating: null });
    expect(tonight?.rounds[0]?.boards[0]?.black).toEqual({ userId: "u2", displayName: "Marcus Bell", rating: 1810 });
    // How the round was paired comes with it, for the organizer's swap.
    expect(tonight?.rounds[0]?.pairing).toBe("swiss");
    // And when, on each board: a player's no-show claim opens five minutes on.
    expect(tonight?.rounds[0]?.boards[0]?.pairedAt).toBe("2026-11-19T23:40:00+00:00");
  });

  it("marks a board player whose rating has fifteen rated games behind it as settled, for time odds", async () => {
    const fake = fakeClient({
      event_checkins: { data: [{ user_id: "u1" }, { user_id: "u2" }], error: null },
      rounds: { data: [{ id: "r1", number: 1 }], error: null },
      games: {
        data: [{ id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: null, result_status: "pending" }],
        error: null,
      },
      profiles: {
        data: [
          { id: "u1", display_name: "Ellie Park", outside_rating_given: true, rating_hidden: false },
          { id: "u2", display_name: "Marcus Bell", outside_rating_given: true, rating_hidden: false },
        ],
        error: null,
      },
      ratings: {
        data: [
          { user_id: "u1", rating: 600, games_played: 15 },
          { user_id: "u2", rating: 1810, games_played: 14 },
        ],
        error: null,
      },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.rounds[0]?.boards[0]?.white).toEqual({ userId: "u1", displayName: "Ellie Park", rating: 600, settled: true });
    // Fourteen games: still settling, so no suggestion yet.
    expect(tonight?.rounds[0]?.boards[0]?.black).toEqual({ userId: "u2", displayName: "Marcus Bell", rating: 1810 });
  });

  it("reads whether the viewer said they can't make it to an open night, their own answer only", async () => {
    const fake = fakeClient({ viewer: "u1", event_declines: { data: { user_id: "u1" }, error: null } });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.notComing).toBe(true);
    expect(fake.calls).toContainEqual({
      table: "event_declines",
      columns: "user_id",
      eq: ["event_id", "e1"],
      eq2: ["user_id", "u1"],
      maybeSingle: true,
    });

    // Said nothing: nothing is said about it.
    const silent = await supabaseEvents(fakeClient({ viewer: "u1" }).client).loadTonight(NOW);
    expect(silent).not.toHaveProperty("notComing");

    // A night that isn't open asks nothing more of anyone, so its answers are not read.
    const closed = fakeClient({
      viewer: "u1",
      eventsByEq: { data: { ...eventRow, status: "closed" }, error: null },
      event_declines: { data: { user_id: "u1" }, error: null },
    });
    expect(await supabaseEvents(closed.client).loadNight("e1")).not.toHaveProperty("notComing");
    expect(closed.calls.some((call) => (call as { table?: string }).table === "event_declines")).toBe(false);
  });

  it("fails when it can't read the answer, as for every other read of the night", async () => {
    const fake = fakeClient({ viewer: "u1", event_declines: { data: null, error: { message: "event_declines offline" } } });
    await expect(supabaseEvents(fake.client).loadTonight(NOW)).rejects.toEqual({ message: "event_declines offline" });
  });

  it("is null when no night is planned, and asks nothing more", async () => {
    const fake = fakeClient({ events: { data: [], error: null } });
    await expect(supabaseEvents(fake.client).loadTonight(NOW)).resolves.toBeNull();
    expect(fake.calls).toHaveLength(1);
  });

  it("does not ask for names when nobody is coming yet", async () => {
    const fake = fakeClient();
    await expect(supabaseEvents(fake.client).loadTonight(NOW)).resolves.toMatchObject({ attendees: [] });
    expect(fake.calls.map((call) => (call as { table: string }).table)).toEqual([
      "events",
      "event_signups",
      "event_checkins",
      "rounds",
      "bye_requests",
    ]);
  });

  it("reads no rounds from settings that have none, or that are not an object", async () => {
    for (const settings of [{}, { rounds: "five" }, [], null, "x"]) {
      const fake = fakeClient({ events: { data: [{ ...eventRow, settings }], error: null } });
      const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
      expect(tonight?.night.rounds).toBeNull();
    }
  });

  it("returns every round in order, each board with its players' names and club ratings", async () => {
    const fake = fakeClient({
      event_checkins: { data: [{ user_id: "u1" }, { user_id: "u2" }, { user_id: "u3" }], error: null },
      rounds: { data: [{ id: "r2", number: 2 }, { id: "r1", number: 1 }], error: null },
      games: {
        data: [
          { id: "g3", round_id: "r2", board: 2, white_id: "u3", black_id: null, result: "+/-", result_status: "final" },
          { id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1-0", result_status: "final" },
          { id: "g2", round_id: "r2", board: 1, white_id: "u2", black_id: "u1", result: null, result_status: "pending" },
        ],
        error: null,
      },
      profiles: {
        data: [
          { id: "u1", display_name: "Ellie Park" },
          { id: "u2", display_name: "Marcus Bell" },
          { id: "u3", display_name: "Walk-in Wes" },
        ],
        error: null,
      },
      ratings: { data: [{ user_id: "u1", rating: 1180 }, { user_id: "u2", rating: 1810 }], error: null },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    const ellie = { userId: "u1", displayName: "Ellie Park", rating: 1180 };
    const marcus = { userId: "u2", displayName: "Marcus Bell", rating: 1810 };
    const wes = { userId: "u3", displayName: "Walk-in Wes", rating: null };
    const unclaimed = { reportedBy: null, noShowClaim: null, disputedAs: null, disputedBy: null, ratingChange: null };
    expect(tonight?.rounds).toEqual([
      {
        number: 1,
        boards: [{ board: 1, gameId: "g1", white: ellie, black: marcus, result: "1-0", status: "final", ...unclaimed }],
      },
      {
        number: 2,
        boards: [
          { board: 1, gameId: "g2", white: marcus, black: ellie, result: null, status: "pending", ...unclaimed },
          { board: 2, gameId: "g3", white: wes, black: null, result: "+/-", status: "final", ...unclaimed },
        ],
      },
    ]);
    expect(fake.calls).toContainEqual({
      table: "games",
      columns: "id, round_id, board, white_id, black_id, result, result_status, result_submitted_at, section_id",
      in: ["round_id", ["r1", "r2"]],
    });
    expect(fake.calls).toContainEqual({ table: "ratings", columns: "user_id, rating, games_played", in: ["user_id", ["u1", "u2", "u3"]] });
  });

  it("reads a Ladder night's quads, in seat order, and which quad each game is in", async () => {
    const fake = fakeClient({
      events: { data: [{ ...eventRow, name: "Ladder night 2", format: "ladder", settings: {} }], error: null },
      event_checkins: { data: ["u1", "u2", "u3", "u4"].map((id) => ({ user_id: id })), error: null },
      event_sections: { data: [{ id: "s2", number: 2, label: null }, { id: "s1", number: 1, label: "Quad 1" }], error: null },
      event_section_members: {
        data: [
          { section_id: "s1", user_id: "u2", seat: 2, won_armageddon: false },
          { section_id: "s1", user_id: "u1", seat: 1, won_armageddon: true },
          { section_id: "s2", user_id: "u3", seat: 1, won_armageddon: false },
          { section_id: "s2", user_id: "u4", seat: 2, won_armageddon: false },
        ],
        error: null,
      },
      rounds: { data: [{ id: "r1", number: 1 }, { id: "r2", number: 2 }], error: null },
      games: {
        data: [
          { id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1-0", result_status: "final", section_id: "s1" },
          { id: "g2", round_id: "r1", board: 2, white_id: "u3", black_id: "u4", result: null, result_status: "pending", section_id: "s2" },
          { id: "g3", round_id: "r2", board: 1, white_id: "u2", black_id: "u1", result: null, result_status: "pending", section_id: "s1" },
        ],
        error: null,
      },
      profiles: { data: ["u1", "u2", "u3", "u4"].map((id) => ({ id, display_name: `Player ${id}` })), error: null },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.quads).toEqual([
      { number: 1, label: "Quad 1", players: ["u1", "u2"], pick: "u1" },
      { number: 2, label: "Quad 2", players: ["u3", "u4"], pick: null },
    ]);
    expect(tonight?.rounds.map((round) => round.boards.map((board) => [board.gameId, board.quad]))).toEqual([
      [
        ["g1", 1],
        ["g2", 2],
      ],
      [["g3", 1]],
    ]);
    // Every round is played at once, so claims are read for every game, not the latest round's alone.
    expect(fake.calls).toContainEqual({
      table: "no_show_claims",
      columns: "id, game_id, claimed_by, absent_user_id",
      in: ["game_id", ["g1", "g2", "g3"]],
      eq: ["status", "pending"],
    });
    expect(fake.calls).toContainEqual({ table: "event_sections", columns: "id, number, label", eq: ["event_id", "e1"] });
  });

  it("reads each section's own rounds as one round per number, and each section's clock and hold", async () => {
    const fake = fakeClient({
      events: { data: [{ ...eventRow, settings: { rounds: 3, split_rating: 1000 }, held_sections: [2] }], error: null },
      event_checkins: { data: ["u1", "u2", "u3", "u4"].map((id) => ({ user_id: id })), error: null },
      event_sections: {
        data: [
          { id: "s1", number: 1, label: "Open" },
          { id: "s2", number: 2, label: "Under 1000" },
        ],
        error: null,
      },
      // Open is on its round 2 while Under 1000 is on round 1; each numbers its own boards from 1.
      rounds: {
        data: [
          { id: "r3", number: 2, pairing: "swiss", section_id: "s1" },
          { id: "r2", number: 1, pairing: "swiss", section_id: "s2" },
          { id: "r1", number: 1, pairing: "swiss", section_id: "s1" },
        ],
        error: null,
      },
      games: {
        data: [
          { id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1-0", result_status: "final", section_id: "s1" },
          { id: "g2", round_id: "r2", board: 1, white_id: "u3", black_id: "u4", result: null, result_status: "pending", section_id: "s2" },
          { id: "g3", round_id: "r3", board: 1, white_id: "u2", black_id: "u1", result: null, result_status: "pending", section_id: "s1" },
        ],
        error: null,
      },
      profiles: { data: ["u1", "u2", "u3", "u4"].map((id) => ({ id, display_name: `Player ${id}` })), error: null },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.night.heldSections).toEqual([2]);
    expect(tonight?.sections).toEqual([
      { number: 1, label: "Open", nextRoundHeld: false },
      { number: 2, label: "Under 1000", nextRoundHeld: true },
    ]);
    expect(tonight?.rounds.map((round) => [round.number, round.boards.map((board) => [board.gameId, board.section, board.board])])).toEqual([
      [
        1,
        [
          ["g1", 1, 1],
          ["g2", 2, 1],
        ],
      ],
      [2, [["g3", 1, 1]]],
    ]);
    // Each section's latest round is read for claims: Under 1000's round 1 and Open's round 2.
    expect(fake.calls).toContainEqual({
      table: "no_show_claims",
      columns: "id, game_id, claimed_by, absent_user_id",
      in: ["game_id", ["g2", "g3"]],
      eq: ["status", "pending"],
    });
  });

  it("reads no quads for a Swiss night", async () => {
    const fake = fakeClient();
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight).not.toHaveProperty("quads");
    expect(fake.calls.some((call) => (call as { table: string }).table === "event_sections")).toBe(false);
  });

  it("knows who has left: played tonight and no longer checked in, after their last round", async () => {
    const fake = fakeClient({
      event_signups: { data: [{ user_id: "u1" }], error: null },
      // u2 played rounds 1 and 2 and has gone; u3 never signed up, played round 1 and has gone too.
      event_checkins: { data: [{ user_id: "u1" }, { user_id: "u4" }], error: null },
      profiles: {
        data: ["u1", "u2", "u3", "u4"].map((id) => ({ id, display_name: `Player ${id}`, external_rating: 1000 })),
        error: null,
      },
      rounds: { data: [{ id: "r1", number: 1 }, { id: "r2", number: 2 }], error: null },
      games: {
        data: [
          { id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1-0", result_status: "final" },
          { id: "g2", round_id: "r1", board: 2, white_id: "u3", black_id: "u4", result: "0-1", result_status: "final" },
          { id: "g3", round_id: "r2", board: 1, white_id: "u2", black_id: "u4", result: null, result_status: "pending" },
          { id: "g4", round_id: "r2", board: 2, white_id: "u1", black_id: null, result: "+/-", result_status: "final" },
        ],
        error: null,
      },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.attendees.map(({ userId, checkedIn, leftAfterRound }) => ({ userId, checkedIn, leftAfterRound }))).toEqual([
      { userId: "u1", checkedIn: true, leftAfterRound: null },
      // Leaving during round 2: the game on round 2 still stands.
      { userId: "u2", checkedIn: false, leftAfterRound: 2 },
      { userId: "u3", checkedIn: false, leftAfterRound: 1 },
      { userId: "u4", checkedIn: true, leftAfterRound: null },
    ]);
  });

  it("names a player it cannot find as a player, rather than failing", async () => {
    const fake = fakeClient({
      rounds: { data: [{ id: "r1", number: 1 }], error: null },
      games: {
        data: [{ id: "g1", round_id: "r1", board: 1, white_id: "gone", black_id: null, result: "+/-", result_status: "final" }],
        error: null,
      },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.rounds[0]?.boards[0]?.white).toEqual({ userId: "gone", displayName: "A player", rating: null });
    expect(tonight?.attendees).toEqual([]);
  });

  it("knows who reported each game of the latest round, and any claim on it, as far as the viewer may see", async () => {
    const fake = fakeClient({
      rounds: { data: [{ id: "r1", number: 1 }, { id: "r2", number: 2 }], error: null },
      games: {
        data: [
          { id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1-0", result_status: "final" },
          {
            id: "g2",
            round_id: "r2",
            board: 1,
            white_id: "u2",
            black_id: "u1",
            result: "0-1",
            result_status: "submitted",
            result_submitted_at: "2026-11-20T00:41:00+00:00",
          },
          { id: "g3", round_id: "r2", board: 2, white_id: "u3", black_id: "u4", result: null, result_status: "pending", result_submitted_at: null },
        ],
        error: null,
      },
      // As the policies answer a player in games 2 and 3: their own rows, and nobody else's.
      result_submissions: { data: [{ game_id: "g2", submitted_by: "u1" }], error: null },
      no_show_claims: { data: [{ id: "c1", game_id: "g3", claimed_by: "u3", absent_user_id: "u4" }], error: null },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.rounds[1]?.boards.map(({ gameId, reportedBy, noShowClaim }) => ({ gameId, reportedBy, noShowClaim }))).toEqual([
      { gameId: "g2", reportedBy: "u1", noShowClaim: null },
      // The claim's id is what an organizer settles it by.
      { gameId: "g3", reportedBy: null, noShowClaim: { id: "c1", claimedBy: "u3", absentUserId: "u4" } },
    ]);
    // When the report was made, which every game says, so the player's card counts down to it standing.
    expect(tonight?.rounds[1]?.boards.map((board) => board.reportedAt)).toEqual(["2026-11-20T00:41:00+00:00", undefined]);
    expect(tonight?.rounds[1]?.boards[1]).not.toHaveProperty("reportedAt");
    // Who reported is asked for every round of an open night: a result can be disputed about any
    // round until the night closes. Claims are the latest round's only.
    expect(fake.calls).toContainEqual({
      table: "result_submissions",
      columns: "game_id, submitted_by",
      in: ["game_id", ["g1", "g2", "g3"]],
      is: ["superseded_at", null],
    });
    expect(fake.calls).toContainEqual({
      table: "no_show_claims",
      columns: "id, game_id, claimed_by, absent_user_id",
      in: ["game_id", ["g2", "g3"]],
      eq: ["status", "pending"],
    });
  });

  it("knows who says a result is wrong, and what they say it was, in every round of an open night", async () => {
    const fake = fakeClient({
      rounds: { data: [{ id: "r1", number: 1 }, { id: "r2", number: 2 }], error: null },
      games: {
        data: [
          { id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1-0", result_status: "final" },
          { id: "g2", round_id: "r1", board: 2, white_id: "u3", black_id: "u4", result: "0-1", result_status: "final" },
          { id: "g3", round_id: "r2", board: 1, white_id: "u1", black_id: "u3", result: "1/2-1/2", result_status: "final" },
        ],
        error: null,
      },
      result_flags: {
        data: [
          { game_id: "g1", flagged_by: "u2", reason: "It was a draw (½-½)." },
          { game_id: "g3", flagged_by: "u1", reason: "u1 won (1-0)." },
        ],
        error: null,
      },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    const disputes = tonight?.rounds.flatMap((round) => round.boards.map(({ gameId, disputedBy, disputedAs }) => ({ gameId, disputedBy, disputedAs })));
    expect(disputes).toEqual([
      { gameId: "g1", disputedBy: "u2", disputedAs: "It was a draw (½-½)." },
      { gameId: "g2", disputedBy: null, disputedAs: null },
      // The player's own report, said to be wrong by the one who made it.
      { gameId: "g3", disputedBy: "u1", disputedAs: "u1 won (1-0)." },
    ]);
    // A dispute an organizer has settled is superseded, so it is not asked for.
    expect(fake.calls).toContainEqual({
      table: "result_flags",
      columns: "game_id, flagged_by, reason",
      in: ["game_id", ["g1", "g2", "g3"]],
      is: ["superseded_at", null],
    });
  });

  it("asks a closed night for no reports or disputes: nothing can be disputed after closing", async () => {
    const fake = fakeClient({
      events: { data: [{ ...eventRow, status: "closed" }], error: null },
      rounds: { data: [{ id: "r1", number: 1 }], error: null },
      games: {
        data: [{ id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1-0", result_status: "final" }],
        error: null,
      },
    });
    await supabaseEvents(fake.client).loadTonight(NOW);
    const tables = fake.calls.map((call) => (call as { table: string }).table);
    expect(tables).not.toContain("result_flags");
    expect(tables).not.toContain("result_submissions");
  });

  it("knows how both players' ratings moved on each counted game of the latest round", async () => {
    const fake = fakeClient({
      rounds: { data: [{ id: "r1", number: 1 }], error: null },
      games: {
        data: [
          { id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1-0", result_status: "final" },
          { id: "g2", round_id: "r1", board: 2, white_id: "u3", black_id: "u4", result: "1-0", result_status: "final" },
          { id: "g3", round_id: "r1", board: 3, white_id: "u5", black_id: null, result: "+/-", result_status: "final" },
        ],
        error: null,
      },
      rating_history: {
        data: [
          { game_id: "g1", user_id: "u1", rating_before: 1180, rating_after: 1196 },
          { game_id: "g1", user_id: "u2", rating_before: 1810, rating_after: 1794 },
          // Only one side readable: u4 hid their rating, and the database kept their row from this
          // viewer. u3's own change still shows.
          { game_id: "g2", user_id: "u3", rating_before: 900, rating_after: 920 },
        ],
        error: null,
      },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.rounds[0]?.boards.map((board) => board.ratingChange)).toEqual([{ white: 16, black: -16 }, { white: 20, black: null }, null]);
    expect(fake.calls).toContainEqual({
      table: "rating_history",
      columns: "game_id, user_id, rating_before, rating_after",
      in: ["game_id", ["g1", "g2", "g3"]],
    });
  });

  // What an organizer changed on the viewer's own games, from the audit rows the
  // database lets a game's two players read.
  describe("what an organizer changed on the viewer's own games", () => {
    const rounds = { data: [{ id: "r1", number: 1 }, { id: "r2", number: 2 }], error: null };
    const games = {
      data: [
        { id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1/2-1/2", result_status: "final" },
        { id: "g2", round_id: "r1", board: 2, white_id: "u3", black_id: "u4", result: "1-0", result_status: "final" },
        { id: "g3", round_id: "r2", board: 1, white_id: "u5", black_id: "u1", result: null, result_status: "pending" },
      ],
      error: null,
    };
    const row = (id: number, gameId: string, before: [string | null, string], after: [string | null, string], action = "UPDATE") => ({
      id,
      row_id: gameId,
      action,
      created_at: `2026-11-20T01:0${id}:00+00:00`,
      old_result: before[0],
      old_status: before[1],
      new_result: after[0],
      new_status: after[1],
    });

    it("reads only the viewer's games' rows, and says what changed on each", async () => {
      const fake = fakeClient({
        rounds,
        games,
        viewer: "u1",
        audit_log: {
          // Out of order, as rows can come: the log's id orders them.
          data: [
            row(3, "g3", ["0-1", "final"], [null, "pending"]),
            row(2, "g1", ["1-0", "final"], ["1/2-1/2", "final"]),
            row(1, "g1", ["1-0", "submitted"], ["1-0", "final"]),
            // An insert says nothing about a change.
            { ...row(0, "g3", [null, "pending"], [null, "pending"], "INSERT"), old_result: null, old_status: null },
          ],
          error: null,
        },
      });
      const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
      const changes = tonight?.rounds.map((round) => round.boards.map((board) => board.organizerChange));
      // g2 is not the viewer's: nothing is read or said about it.
      expect(changes).toEqual([[{ kind: "changed", from: "1-0" }, undefined], [{ kind: "sent-back", from: "0-1" }]]);
      expect(fake.calls).toContainEqual({
        table: "audit_log",
        columns:
          "id, row_id, action, created_at, old_result:old_value->>result, old_status:old_value->>result_status, new_result:new_value->>result, new_status:new_value->>result_status",
        in: ["row_id", ["g1", "g3"]],
        eq: ["table_name", "games"],
      });
    });

    it("says nothing for a game no organizer changed, and reads nothing with nobody signed in", async () => {
      const mine = fakeClient({ rounds, games, viewer: "u1" });
      const tonight = await supabaseEvents(mine.client).loadTonight(NOW);
      expect(tonight?.rounds.flatMap((round) => round.boards.map((board) => board.organizerChange))).toEqual([null, undefined, null]);
      const nobody = fakeClient({ rounds, games });
      await supabaseEvents(nobody.client).loadTonight(NOW);
      expect(nobody.calls.map((call) => (call as { table?: string }).table)).not.toContain("audit_log");
    });

    it("fails when the rows cannot be read", async () => {
      const fake = fakeClient({ rounds, games, viewer: "u1", audit_log: { data: null, error: { message: "audit_log offline" } } });
      await expect(supabaseEvents(fake.client).loadTonight(NOW)).rejects.toEqual({ message: "audit_log offline" });
    });
  });

  it("asks nobody who reported before a round is paired", async () => {
    const fake = fakeClient({ event_signups: { data: [{ user_id: "u1" }], error: null } });
    await supabaseEvents(fake.client).loadTonight(NOW);
    const tables = fake.calls.map((call) => (call as { table: string }).table);
    expect(tables).not.toContain("result_submissions");
    expect(tables).not.toContain("no_show_claims");
  });

  it.each([
    "events",
    "event_signups",
    "event_checkins",
    "rounds",
    "games",
    "profiles",
    "ratings",
    "result_submissions",
    "no_show_claims",
    "rating_history",
  ] as const)("fails when %s cannot be read", async (table) => {
    const fake = fakeClient({
      event_signups: { data: [{ user_id: "u1" }], error: null },
      rounds: { data: [{ id: "r1", number: 1 }], error: null },
      games: {
        data: [{ id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: null, result: "+/-", result_status: "final" }],
        error: null,
      },
      [table]: { data: null, error: { message: `${table} offline` } },
    });
    await expect(supabaseEvents(fake.client).loadTonight(NOW)).rejects.toEqual({ message: `${table} offline` });
  });
});

describe("supabaseEvents, what a player does", () => {
  it("signs up through the sign-up function, which sends the confirmation, and checks in with a row for the player", async () => {
    const fake = fakeClient({ viewer: "u1" });
    const store = supabaseEvents(fake.client);
    await store.signUp("e1", "u1");
    await store.checkIn("e1", "u1");
    expect(fake.calls).toEqual([
      { fn: "sign-up", body: { eventId: "e1", userId: "u1" } },
      { table: "event_checkins", insert: { event_id: "e1", user_id: "u1" } },
    ]);
  });

  it("says the player can't make it with one insert, which the database keeps and which takes their sign-up away", async () => {
    const fake = fakeClient();
    await supabaseEvents(fake.client).withdraw("e1", "u1");
    // Then it asks for the emails that are due: the space may have gone to someone waiting.
    expect(fake.calls).toEqual([
      { table: "event_declines", insert: { event_id: "e1", user_id: "u1" } },
      { fn: "emails-due", body: {} },
    ]);
  });

  it("treats a no said already as said, and takes the sign-up away the old way in case another phone added one", async () => {
    const fake = fakeClient({ insert: { error: { code: "23505", message: "duplicate key" } } });
    await expect(supabaseEvents(fake.client).withdraw("e1", "u1")).resolves.toBeUndefined();
    expect(fake.calls).toEqual([
      { table: "event_declines", insert: { event_id: "e1", user_id: "u1" } },
      { table: "event_signups", delete: { event_id: "e1", user_id: "u1" } },
      { fn: "emails-due", body: {} },
    ]);
  });

  it("fails when that delete fails, and asks for no emails", async () => {
    const lost = { code: "", message: "Failed to fetch" };
    const fake = fakeClient({ insert: { error: { code: "23505", message: "duplicate key" } }, delete: { error: lost } });
    await expect(supabaseEvents(fake.client).withdraw("e1", "u1")).rejects.toEqual(lost);
    expect(fake.calls.some((call) => typeof call === "object" && call !== null && "fn" in call)).toBe(false);
  });

  it("undoes a check-in by deleting the player's own row", async () => {
    const fake = fakeClient({ viewer: "u1" });
    await supabaseEvents(fake.client).undoCheckIn("e1", "u1");
    expect(fake.calls).toEqual([
      // Taking a check-in back asks for what it removed: a delete the policies refuse removes nothing, and says nothing.
      { table: "event_checkins", delete: { event_id: "e1", user_id: "u1" }, select: "user_id" },
    ]);
  });

  it("says so when the database keeps a check-in it was asked to take back", async () => {
    // Nothing removed, and the check-in is still there: an organizer an admin has made a player again.
    const fake = fakeClient({ viewer: "u1", delete: { data: [], error: null }, event_checkins: { data: { user_id: "u1" }, error: null } });
    const kept = supabaseEvents(fake.client).undoCheckIn("e1", "u1");
    await expect(kept).rejects.toBeInstanceOf(CheckInKeptError);
    // With the code a write the policies refuse has, so the organizer's page asks about the role.
    await expect(kept).rejects.toMatchObject({ code: "42501" });
    expect(fake.calls).toEqual([
      { table: "event_checkins", delete: { event_id: "e1", user_id: "u1" }, select: "user_id" },
      { table: "event_checkins", columns: "user_id", eq: ["event_id", "e1"], eq2: ["user_id", "u1"], maybeSingle: true },
    ]);
  });

  it("treats a check-in already gone as taken back, not as a failure", async () => {
    // A second tap, or another phone first: nothing removed, and nothing there.
    const fake = fakeClient({ viewer: "u1", delete: { data: [], error: null }, event_checkins: { data: null, error: null } });
    await expect(supabaseEvents(fake.client).undoCheckIn("e1", "u1")).resolves.toBeUndefined();
  });

  it("fails when it can't tell whether a check-in it removed nothing of is still there", async () => {
    const lost = { code: "", message: "Failed to fetch" };
    const fake = fakeClient({ viewer: "u1", delete: { data: [], error: null }, event_checkins: { data: null, error: lost } });
    await expect(supabaseEvents(fake.client).undoCheckIn("e1", "u1")).rejects.toEqual(lost);
  });

  it("treats a row that is already there as done, not as a failure", async () => {
    const fake = fakeClient({ viewer: "u1", insert: { error: { code: "23505", message: "duplicate key" } } });
    const store = supabaseEvents(fake.client);
    await expect(store.signUp("e1", "u1")).resolves.toBeUndefined();
    await expect(store.checkIn("e1", "u1")).resolves.toBeUndefined();
  });

  it("fails when the database refuses: outside the window, or for somebody else", async () => {
    const refused = { code: "42501", message: "new row violates row-level security policy" };
    const store = supabaseEvents(fakeClient({ viewer: "u1", insert: { error: refused }, delete: { error: refused } }).client);
    await expect(store.signUp("e1", "u1")).rejects.toMatchObject(refused);
    await expect(store.checkIn("e1", "u1")).rejects.toEqual(refused);
    await expect(store.withdraw("e1", "u1")).rejects.toEqual(refused);
    await expect(store.undoCheckIn("e1", "u1")).rejects.toEqual(refused);
  });
});

describe("supabaseEvents, an organizer checks a player in or out", () => {
  // The signed-in person is the organizer, o1: a check-in for anybody else goes through the check-in
  // function, which writes it as them, and the browser writes no row of its own.
  function door(answer: { data?: unknown; error?: { code: string; message: string } }) {
    const calls: unknown[] = [];
    const invoke = (name: string, options: { body: unknown }) => {
      calls.push({ fn: name, body: options.body });
      if (!answer.error) return Promise.resolve({ data: answer.data, error: null });
      const body = JSON.stringify({ error: "refused", sqlState: answer.error.code, message: answer.error.message });
      return Promise.resolve({ data: null, error: new FunctionsHttpError(new Response(body, { status: 409 })) });
    };
    const from = (table: string) => {
      throw new Error(`the browser wrote ${table} itself`);
    };
    const auth = { getSession: () => Promise.resolve({ data: { session: { user: { id: "o1" } } }, error: null }) };
    return { calls, store: supabaseEvents({ from, auth, functions: { invoke } } as unknown as SupabaseClient<Database>) };
  }

  it("checks a player in through the check-in function, and one checked in already is no failure", async () => {
    const { calls, store } = door({ data: { changed: true } });
    await store.checkIn("e1", "u1");
    expect(calls).toEqual([{ fn: "check-in", body: { action: "in", eventId: "e1", userId: "u1" } }]);
    await expect(door({ data: { changed: false } }).store.checkIn("e1", "u1")).resolves.toBeUndefined();
  });

  it("passes the database's refusal on with its code, and says a full night as it says the player's own", async () => {
    const refused = { code: "FSB01", message: "a banned player cannot be signed up, checked in or seated" };
    await expect(door({ error: refused }).store.checkIn("e1", "u1")).rejects.toMatchObject(refused);
    const full = { code: "FSP01", message: "the night is full: join the waitlist, or find an organizer" };
    await expect(door({ error: full }).store.checkIn("e1", "u1")).rejects.toBeInstanceOf(NightFullError);
  });

  it("takes a check-in back through the check-in function", async () => {
    const { calls, store } = door({ data: { changed: true, checkedIn: false } });
    await store.undoCheckIn("e1", "u1");
    expect(calls).toEqual([{ fn: "check-in", body: { action: "out", eventId: "e1", userId: "u1" } }]);
  });

  it("treats a check-in already gone as taken back, and says so when the database keeps it", async () => {
    await expect(door({ data: { changed: false, checkedIn: false } }).store.undoCheckIn("e1", "u1")).resolves.toBeUndefined();
    // Nothing removed, and the check-in is still there: an organizer an admin has made a player again.
    const kept = door({ data: { changed: false, checkedIn: true } }).store.undoCheckIn("e1", "u1");
    await expect(kept).rejects.toBeInstanceOf(CheckInKeptError);
    await expect(kept).rejects.toMatchObject({ code: "42501" });
  });

  it("writes the organizer's own check-in as any player's: the browser's own row", async () => {
    const fake = fakeClient({ viewer: "o1" });
    await supabaseEvents(fake.client).checkIn("e1", "o1");
    await supabaseEvents(fake.client).undoCheckIn("e1", "o1");
    expect(fake.calls).toEqual([
      { table: "event_checkins", insert: { event_id: "e1", user_id: "o1" } },
      { table: "event_checkins", delete: { event_id: "e1", user_id: "o1" }, select: "user_id" },
    ]);
  });
});

describe("supabaseEvents, a night with a limit", () => {
  const limited = { ...eventRow, spaces: 2 };
  const people = {
    data: [
      { id: "u1", display_name: "Ana Silva", outside_rating_given: true, rating_hidden: false },
      { id: "u2", display_name: "Ben Okafor", outside_rating_given: true, rating_hidden: false },
      { id: "u3", display_name: "Cara Lee", outside_rating_given: true, rating_hidden: false },
      { id: "u4", display_name: "Dev Shah", outside_rating_given: true, rating_hidden: false },
    ],
    error: null,
  };

  it("asks the database for the night's spaces, and lists who waits in its order, apart from who is coming", async () => {
    const fake = fakeClient({
      events: { data: [limited], error: null },
      event_signups: {
        data: [
          { user_id: "u1", place: "in", moved_in_at: null },
          { user_id: "u2", place: "in", moved_in_at: "2026-11-19T22:00:00+00:00" },
          { user_id: "u3", place: "waiting", moved_in_at: null },
          { user_id: "u4", place: "waiting", moved_in_at: null },
        ],
        error: null,
      },
      night_spaces: {
        data: [{ spaces: 2, taken: 2, waiting: 2, released: false, releases_at: "2026-11-20T00:00:00+00:00", waitlist: ["u4", "u3"] }],
        error: null,
      },
      profiles: people,
      ratings: { data: [{ user_id: "u4", rating: 1250 }], error: null },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.night.spaces).toBe(2);
    expect(tonight?.spaces).toEqual({
      limit: 2,
      taken: 2,
      releasesAt: "2026-11-20T00:00:00+00:00",
      released: false,
      // The database's order, not the browser's.
      waiting: [
        { userId: "u4", displayName: "Dev Shah", rating: 1250 },
        { userId: "u3", displayName: "Cara Lee", rating: null },
      ],
    });
    // Those waiting have no space, so they are not among those coming.
    expect(tonight?.attendees.map((person) => [person.displayName, person.signedUp, person.movedIn ?? false])).toEqual([
      ["Ana Silva", true, false],
      ["Ben Okafor", true, true],
    ]);
    expect(fake.calls).toContainEqual({ rpc: "night_spaces", args: { p_event: "e1" } });
  });

  // An account that has never checked in reads its own sign-up and nobody
  // else's, so the database hands it the night's numbers, and the waitlist with only itself named.
  it("reads the night's numbers, and keeps a hidden waitlist's length and the viewer's own place", async () => {
    const fake = fakeClient({
      viewer: "u3",
      events: { data: [limited], error: null },
      event_signups: { data: [{ user_id: "u3", place: "waiting", moved_in_at: null }], error: null },
      night_spaces: {
        data: [{ spaces: 2, taken: 2, waiting: 3, released: false, releases_at: "2026-11-20T00:00:00+00:00", waitlist: [null, "u3", null] }],
        error: null,
      },
      night_counts: { data: [{ coming: 2, here: 0, waiting: 3 }], error: null },
      profiles: { data: [{ id: "u3", display_name: "Cara Lee" }], error: null },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.counts).toEqual({ coming: 2, here: 0, waiting: 3 });
    // Three in the line, the viewer second: the other two are there, unnamed.
    expect(tonight?.spaces?.waiting.map((person) => person.displayName)).toEqual(["A player", "Cara Lee", "A player"]);
    expect(tonight?.spaces?.waiting[1]?.userId).toBe("u3");
    expect(new Set(tonight?.spaces?.waiting.map((person) => person.userId)).size).toBe(3);
    expect(fake.calls).toContainEqual({ rpc: "night_counts", args: { p_event: "e1" } });
    // The stand-ins are never asked about: only the viewer's own profile is.
    const asked = fake.calls.filter((call) => typeof call === "object" && call !== null && "table" in call && call.table === "profiles");
    expect(JSON.stringify(asked)).not.toContain("unnamed-");
  });

  it("asks for no numbers with nobody signed in, and leaves them out", async () => {
    const fake = fakeClient({ events: { data: [limited], error: null } });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight).not.toHaveProperty("counts");
    expect(fake.calls.some((call) => typeof call === "object" && call !== null && "rpc" in call && call.rpc === "night_counts")).toBe(false);
  });

  it("says where a night with nobody coming yet stands", async () => {
    const fake = fakeClient({
      events: { data: [limited], error: null },
      night_spaces: {
        data: [{ spaces: 2, taken: 0, waiting: 0, released: false, releases_at: "2026-11-20T00:00:00+00:00", waitlist: [] }],
        error: null,
      },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.spaces).toMatchObject({ limit: 2, taken: 0, waiting: [] });
  });

  it("asks nothing more of a night with no limit, and says nothing about spaces", async () => {
    const fake = fakeClient({ event_signups: { data: [{ user_id: "u1", place: "in", moved_in_at: null }], error: null }, profiles: people });
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight).not.toHaveProperty("spaces");
    expect(fake.calls.some((call) => "rpc" in (call as object))).toBe(false);
  });

  it("fails when the night's spaces cannot be read", async () => {
    const refused = { code: "42501", message: "permission denied" };
    const fake = fakeClient({ events: { data: [limited], error: null }, night_spaces: { data: null, error: refused } });
    await expect(supabaseEvents(fake.client).loadTonight(NOW)).rejects.toEqual(refused);
  });

  it("says the night is full when a check-in has no space, and passes other refusals on", async () => {
    const full = { code: "FSP01", message: "the night is full: join the waitlist, or find an organizer" };
    const store = supabaseEvents(fakeClient({ viewer: "u1", insert: { error: full } }).client);
    await expect(store.checkIn("e1", "u1")).rejects.toBeInstanceOf(NightFullError);
    // Signing up on a full night is no refusal: the database puts them on the waitlist.
    const joined = fakeClient({ viewer: "u1" });
    await supabaseEvents(joined.client).signUp("e1", "u3");
    expect(joined.calls).toEqual([{ fn: "sign-up", body: { eventId: "e1", userId: "u3" } }]);
  });
});

describe("supabaseEvents, a player's result", () => {
  it("writes a report, a dispute and a claim as the player's own rows, and never a confirmation", async () => {
    const fake = fakeClient();
    const store = supabaseEvents(fake.client);
    expect(store).not.toHaveProperty("confirmResult");
    await store.reportResult("g1", "u1", "1-0");
    await store.disputeResult("g3", "u1", "1/2-1/2");
    await store.claimNoShow("g4", "u1", "u2");
    expect(fake.calls).toEqual([
      // Through report-result, which pairs the next round when it was the last.
      { fn: "report-result", body: { gameId: "g1", result: "1-0" } },
      { table: "result_flags", insert: { game_id: "g3", flagged_by: "u1", reason: "It was a draw (½-½)." } },
      { table: "no_show_claims", insert: { game_id: "g4", claimed_by: "u1", absent_user_id: "u2" } },
    ]);
  });

  it("writes a dispute's words with who the player says won, by name", async () => {
    const fake = fakeClient();
    await supabaseEvents(fake.client).disputeResult("g3", "u1", "0-1", { white: "Ellie Park", black: "Mei Tanaka" });
    expect(fake.calls).toEqual([{ table: "result_flags", insert: { game_id: "g3", flagged_by: "u1", reason: "Mei Tanaka won (0-1)." } }]);
  });

  // The race: both players report at once. Whichever the database takes second is refused, by the
  // policy if the first had landed, or by the one-report-per-game index if not.
  it.each([
    ["23505", "duplicate key value violates unique constraint \"result_submissions_one_live_per_game\""],
    ["42501", "new row violates row-level security policy for table \"result_submissions\""],
    ["23514", "only a submitted result can be flagged (game is final)"],
    // On its way as the organizer took the round back: the game is gone by the time it lands.
    ["23503", "insert or update on table \"result_submissions\" violates foreign key constraint \"result_submissions_game_id_fkey\""],
  ])("calls a %s refusal the game moving on, so the screen loads it again", async (code, message) => {
    const store = supabaseEvents(fakeClient({ insert: { error: { code, message } } }).client);
    for (const write of [
      () => store.reportResult("g1", "u1", "1-0"),
      () => store.disputeResult("g1", "u1", "0-1"),
      () => store.claimNoShow("g1", "u1", "u2"),
    ]) {
      const error: unknown = await write().then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(GameChangedError);
      expect((error as Error).message).toBe(message);
    }
  });

  it("says a claim made in the five minutes after pairing is too soon, with when it opens", async () => {
    const tooSoon = { code: "FSR02", message: "A no-show claim opens 5 minutes after the round is paired.", details: "2026-11-20T00:42:00Z" };
    const error: unknown = await supabaseEvents(fakeClient({ insert: { error: tooSoon } }).client)
      .claimNoShow("g1", "u1", "u2")
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(error).toBeInstanceOf(ClaimTooSoonError);
    expect((error as ClaimTooSoonError).opensAt?.toISOString()).toBe("2026-11-20T00:42:00.000Z");
  });

  it("passes any other failure on as it is", async () => {
    const offline = { code: "", message: "Failed to fetch" };
    const store = supabaseEvents(fakeClient({ insert: { error: offline } }).client);
    // The report goes through a function, which was not reached.
    await expect(store.reportResult("g1", "u1", "1-0")).rejects.toMatchObject({ code: "unreachable" });
    await expect(store.disputeResult("g1", "u1", "1-0")).rejects.toEqual(offline);
    await expect(store.claimNoShow("g1", "u1", "u2")).rejects.toEqual(offline);
  });
});

describe("supabaseEvents, a closed night and the nights before", () => {
  const closedRow = { ...eventRow, status: "closed" };
  /** Later the same evening: the night started at midnight UTC and was closed after it. */
  const LATER = new Date("2026-11-20T03:00:00Z");
  const playedNight = {
    rounds: { data: [{ id: "r1", number: 1 }], error: null },
    games: {
      data: [{ id: "g1", round_id: "r1", board: 1, white_id: "u1", black_id: "u2", result: "1-0", result_status: "final" }],
      error: null,
    },
    profiles: {
      data: [
        { id: "u1", display_name: "Ellie Park" },
        { id: "u2", display_name: "Marcus Bell" },
      ],
      error: null,
    },
  };

  it("reads a closed night's final table as the database has it, and nobody's reports", async () => {
    const fake = fakeClient({
      events: { data: [closedRow], error: null },
      ...playedNight,
      event_results: {
        data: [
          { user_id: "u1", place: 1, game_points: 1, season_points: 10 },
          { user_id: "u2", place: 2, game_points: 0, season_points: 2 },
          { user_id: "u3", place: null, game_points: 0, season_points: 0 },
        ],
        error: null,
      },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(LATER);
    expect(tonight?.night.status).toBe("closed");
    expect(tonight?.final).toEqual([
      { userId: "u1", place: 1, gamePoints: 1, seasonPoints: 10 },
      { userId: "u2", place: 2, gamePoints: 0, seasonPoints: 2 },
    ]);
    expect(fake.calls).toContainEqual({
      table: "event_results",
      columns: "user_id, section, place, game_points, season_points",
      eq: ["event_id", "e1"],
    });
    const tables = fake.calls.map((call) => (call as { table: string }).table);
    expect(tables).not.toContain("result_submissions");
    expect(tables).not.toContain("no_show_claims");
  });

  it("reads a closed Ladder night's quad for each player, so its page shows the results quad by quad", async () => {
    const fake = fakeClient({
      events: { data: [{ ...closedRow, format: "ladder", settings: {} }], error: null },
      ...playedNight,
      event_results: {
        data: [
          { user_id: "u1", place: 1, game_points: 1, season_points: 10, section: 1 },
          { user_id: "u2", place: 2, game_points: 0, season_points: 2, section: 1 },
        ],
        error: null,
      },
    });
    const tonight = await supabaseEvents(fake.client).loadTonight(LATER);
    expect(tonight?.final).toEqual([
      { userId: "u1", place: 1, gamePoints: 1, seasonPoints: 10, section: 1 },
      { userId: "u2", place: 2, gamePoints: 0, seasonPoints: 2, section: 1 },
    ]);
  });

  it("does not ask for a final table while the night is open", async () => {
    const fake = fakeClient(playedNight);
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.final).toBeNull();
    expect(fake.calls.map((call) => (call as { table: string }).table)).not.toContain("event_results");
  });

  it("fails when the final table cannot be read", async () => {
    const fake = fakeClient({ events: { data: [closedRow], error: null }, event_results: { data: null, error: { message: "offline" } } });
    await expect(supabaseEvents(fake.client).loadTonight(LATER)).rejects.toEqual({ message: "offline" });
  });

  it("lists the closed nights, newest first", async () => {
    const older = { ...closedRow, id: "e0", name: "Swiss night 1", starts_at: "2026-11-13T00:00:00+00:00" };
    const fake = fakeClient({ eventsByEq: { data: [closedRow, older], error: null } });
    const nights = await supabaseEvents(fake.client).loadPastNights();
    expect(nights.map((night) => [night.id, night.status])).toEqual([
      ["e1", "closed"],
      ["e0", "closed"],
    ]);
    expect(fake.calls).toEqual([
      {
        table: "events",
        columns:
          "id, name, status, format, starts_at, checkin_opens_at, checkin_closes_at, location, address, settings, time_control_minutes, time_control_increment, spaces, spaces_grace_minutes, auto_rounds, next_round_held, held_sections, calendar_sequence, league_id, boards, result_confirm_window",
        eq: ["status", "closed"],
        order: ["starts_at", { ascending: false }],
        limit: 100,
      },
    ]);
    const failing = fakeClient({ eventsByEq: { data: null, error: { message: "offline" } } });
    await expect(supabaseEvents(failing.client).loadPastNights()).rejects.toEqual({ message: "offline" });
  });

  it("loads one night by its id, with its rounds and table, and nothing for a draft or a wrong id", async () => {
    const fake = fakeClient({
      ...playedNight,
      eventsByEq: { data: closedRow, error: null },
      event_results: { data: [{ user_id: "u1", place: 1, game_points: 1, season_points: 10 }], error: null },
    });
    const night = await supabaseEvents(fake.client).loadNight("e1");
    expect(night?.night.name).toBe("Swiss night 2");
    expect(night?.rounds[0]?.boards[0]?.white.displayName).toBe("Ellie Park");
    expect(night?.final).toEqual([{ userId: "u1", place: 1, gamePoints: 1, seasonPoints: 10 }]);
    expect(fake.calls[0]).toMatchObject({ table: "events", eq: ["id", "e1"], maybeSingle: true });

    const missing = fakeClient({ eventsByEq: { data: null, error: null } });
    await expect(supabaseEvents(missing.client).loadNight("nope")).resolves.toBeNull();
    const draft = fakeClient({ eventsByEq: { data: { ...eventRow, status: "draft" }, error: null } });
    await expect(supabaseEvents(draft.client).loadNight("e1")).resolves.toBeNull();
    const failing = fakeClient({ eventsByEq: { data: null, error: { message: "offline" } } });
    await expect(supabaseEvents(failing.client).loadNight("e1")).rejects.toEqual({ message: "offline" });
  });

  it("says there is no such night when the address is not an id at all, as for any night that is not there", async () => {
    // What the database answers /nights/not-a-uuid with: a refusal to read the id, not a failure to reach it.
    const notAnId = { code: "22P02", message: 'invalid input syntax for type uuid: "not-a-uuid"' };
    const mangled = fakeClient({ eventsByEq: { data: null, error: notAnId } });
    await expect(supabaseEvents(mangled.client).loadNight("not-a-uuid")).resolves.toBeNull();
    // Any other refusal is still a failure.
    const refused = fakeClient({ eventsByEq: { data: null, error: { code: "42501", message: "permission denied" } } });
    await expect(supabaseEvents(refused.client).loadNight("e1")).rejects.toMatchObject({ code: "42501" });
  });
});

describe("supabaseEvents, the season", () => {
  const seasonRow = { id: "s1", name: "Season 1", starts_on: "2026-10-31", ends_on: "2026-12-26", scoring_rule: "per_game" };
  const nights = [
    { id: "e1", name: "Swiss night 1", starts_at: "2026-11-06T00:00:00+00:00", status: "closed", format: "swiss" },
    { id: "e2", name: "Swiss night 2", starts_at: "2026-11-13T00:00:00+00:00", status: "closed", format: "swiss" },
    { id: "e3", name: "Swiss night 3", starts_at: "2026-11-20T00:00:00+00:00", status: "open", format: "swiss" },
  ];
  const filled = {
    seasonsByEq: { data: seasonRow, error: null },
    season_standings: {
      data: [
        { user_id: "u1", points: 34, nights_played: 2, wins: 5, draws: 2, losses: 3 },
        { user_id: "u2", points: 20, nights_played: 1, wins: 2, draws: 1, losses: 2 },
      ],
      error: null,
    },
    eventsByEq: { data: nights, error: null },
    event_results: {
      data: [
        { event_id: "e1", user_id: "u1", section: null, place: 2, game_points: 3, season_points: 16 },
        { event_id: "e2", user_id: "u1", section: null, place: 1, game_points: 4, season_points: 18 },
        { event_id: "e2", user_id: "u2", section: null, place: 3, game_points: 2.5, season_points: 20 },
        { event_id: "e2", user_id: "u3", section: null, place: null, game_points: 0, season_points: 0 },
      ],
      error: null,
    },
    // Two signed up for the whole season, read in the order they did.
    season_signups: {
      data: [
        { season_id: "s1", user_id: "u2", created_at: "2026-11-02T12:00:00+00:00" },
        { season_id: "s1", user_id: "u1", created_at: "2026-11-01T12:00:00+00:00" },
      ],
      error: null,
    },
    // Ellie hid her rating: she reads her own row, and it still stays out of the column.
    profiles: { data: [{ id: "u1", display_name: "Ellie Park", rating_hidden: true }], error: null },
    ratings: {
      data: [
        { user_id: "u1", rating: 1180 },
        { user_id: "u2", rating: 1810 },
      ],
      error: null,
    },
  };

  it("lists every season, the latest first", async () => {
    const fake = fakeClient({ seasons: { data: [seasonRow], error: null } });
    await expect(supabaseEvents(fake.client).loadSeasons()).resolves.toEqual([
      { id: "s1", name: "Season 1", startsOn: "2026-10-31", endsOn: "2026-12-26", scoringRule: "per_game", format: "swiss" },
    ]);
    expect(fake.calls).toEqual([
      { table: "seasons", columns: "id, name, starts_on, ends_on, scoring_rule, format, league_id", order: ["starts_on", { ascending: false }] },
    ]);
    const failing = fakeClient({ seasons: { data: null, error: { message: "offline" } } });
    await expect(supabaseEvents(failing.client).loadSeasons()).rejects.toEqual({ message: "offline" });
  });

  it("reads a season's table as close-night wrote it, each player's nights newest first", async () => {
    const fake = fakeClient(filled);
    const season = await supabaseEvents(fake.client).loadSeason("s1");
    expect(season?.season.name).toBe("Season 1");
    expect(season?.standings).toEqual([
      {
        userId: "u1",
        displayName: "Ellie Park",
        points: 34,
        nightsPlayed: 2,
        wins: 5,
        draws: 2,
        losses: 3,
        rating: null,
        nights: [
          { eventId: "e2", name: "Swiss night 2", startsAt: "2026-11-13T00:00:00+00:00", place: 1, gamePoints: 4, seasonPoints: 18 },
          { eventId: "e1", name: "Swiss night 1", startsAt: "2026-11-06T00:00:00+00:00", place: 2, gamePoints: 3, seasonPoints: 16 },
        ],
      },
      {
        userId: "u2",
        displayName: "A player",
        points: 20,
        nightsPlayed: 1,
        wins: 2,
        draws: 1,
        losses: 2,
        rating: 1810,
        nights: [{ eventId: "e2", name: "Swiss night 2", startsAt: "2026-11-13T00:00:00+00:00", place: 3, gamePoints: 2.5, seasonPoints: 20 }],
      },
    ]);
    // The open night, with its start time and whether a round has been paired: none has.
    expect(season?.openNights).toEqual([{ id: "e3", name: "Swiss night 3", startsAt: "2026-11-20T00:00:00+00:00", paired: false }]);
    expect(season?.signUps).toEqual(["u1", "u2"]);
    expect(fake.calls).toEqual([
      { table: "seasons", columns: "id, name, starts_on, ends_on, scoring_rule, format, league_id", eq: ["id", "s1"], maybeSingle: true },
      {
        table: "season_standings",
        columns: "user_id, points, nights_played, wins, draws, losses",
        eq: ["season_id", "s1"],
      },
      { table: "events", columns: "id, name, starts_at, status, format", eq: ["season_id", "s1"] },
      { table: "season_signups", columns: "season_id, user_id, created_at", eq: ["season_id", "s1"] },
      {
        table: "event_results",
        columns: "event_id, user_id, section, place, game_points, season_points",
        in: ["event_id", ["e1", "e2"]],
        order: ["event_id", "user_id"],
        ranges: [[0, 499]],
      },
      { table: "profiles", columns: "id, display_name, rating_hidden", in: ["id", ["u1", "u2"]] },
      { table: "ratings", columns: "user_id, rating", in: ["user_id", ["u1", "u2"]] },
      { table: "rounds", columns: "event_id", in: ["event_id", ["e3"]] },
      { table: "event_sections", columns: "event_id, number, label", in: ["event_id", ["e1", "e2"]] },
    ]);
  });

  it("names the section a player played in on a Swiss night in sections, and not a Ladder night's quad", async () => {
    const fake = fakeClient({
      ...filled,
      eventsByEq: {
        data: [nights[0], { ...nights[1], format: "ladder", name: "Ladder night" }],
        error: null,
      },
      event_results: {
        data: [
          { event_id: "e1", user_id: "u1", section: 2, place: 1, game_points: 3, season_points: 16 },
          { event_id: "e2", user_id: "u1", section: 1, place: 1, game_points: 2, season_points: 18 },
          { event_id: "e1", user_id: "u2", section: 1, place: 3, game_points: 2.5, season_points: 20 },
        ],
        error: null,
      },
      event_sections: {
        data: [
          { event_id: "e1", number: 1, label: "Open" },
          { event_id: "e1", number: 2, label: "Under 1000" },
        ],
        error: null,
      },
    });
    const season = await supabaseEvents(fake.client).loadSeason("s1");
    const [ellie, other] = season!.standings;
    expect(ellie!.nights.map((night) => [night.eventId, night.section])).toEqual([
      ["e2", undefined],
      ["e1", "Under 1000"],
    ]);
    expect(other!.nights[0]).toMatchObject({ eventId: "e1", section: "Open" });
    expect(fake.calls).toContainEqual({ table: "event_sections", columns: "event_id, number, label", in: ["event_id", ["e1"]] });
  });

  it("reads a long season's results a page at a time, so none is dropped at the cap", async () => {
    // 1,001 rows: two full pages and one more row. Every one is u1's on night e1.
    const many = Array.from({ length: 1001 }, () => ({ event_id: "e1", user_id: "u1", place: 1, game_points: 1, season_points: 10 }));
    const fake = fakeClient({ ...filled, event_results: { data: many, error: null } });
    const season = await supabaseEvents(fake.client).loadSeason("s1");
    expect(season?.standings[0]?.nights).toHaveLength(1001);
    const reads = fake.calls.filter((call) => (call as { table: string }).table === "event_results") as { ranges: number[][] }[];
    expect(reads.flatMap((read) => read.ranges)).toEqual([
      [0, 499],
      [500, 999],
      [1000, 1499],
    ]);
  });

  it("says an open night is paired once it has a round, whatever its start time", async () => {
    const fake = fakeClient({ ...filled, rounds: { data: [{ event_id: "e3" }, { event_id: "e3" }], error: null } });
    const season = await supabaseEvents(fake.client).loadSeason("s1");
    expect(season?.openNights).toEqual([{ id: "e3", name: "Swiss night 3", startsAt: "2026-11-20T00:00:00+00:00", paired: true }]);
  });

  it("asks for no results or names before anything has been counted, and for no rounds with no night open", async () => {
    const fake = fakeClient({ seasonsByEq: { data: seasonRow, error: null }, eventsByEq: { data: [nights[2]], error: null } });
    const season = await supabaseEvents(fake.client).loadSeason("s1");
    expect(season?.standings).toEqual([]);
    expect(fake.calls.map((call) => (call as { table: string }).table)).toEqual(["seasons", "season_standings", "events", "season_signups", "rounds"]);

    const quiet = fakeClient({ seasonsByEq: { data: seasonRow, error: null }, eventsByEq: { data: [], error: null } });
    await expect(supabaseEvents(quiet.client).loadSeason("s1")).resolves.toMatchObject({ openNights: [] });
    expect(quiet.calls.map((call) => (call as { table: string }).table)).toEqual(["seasons", "season_standings", "events", "season_signups"]);
  });

  it("is nothing for a season that is not there", async () => {
    const fake = fakeClient({ seasonsByEq: { data: null, error: null } });
    await expect(supabaseEvents(fake.client).loadSeason("nope")).resolves.toBeNull();
  });

  it("is nothing for an address that is not an id at all", async () => {
    const notAnId = { code: "22P02", message: 'invalid input syntax for type uuid: "not-a-uuid"' };
    const fake = fakeClient({ seasonsByEq: { data: null, error: notAnId } });
    await expect(supabaseEvents(fake.client).loadSeason("not-a-uuid")).resolves.toBeNull();
  });

  it.each(["seasonsByEq", "season_standings", "eventsByEq", "season_signups", "event_results", "profiles", "rounds", "event_sections"] as const)(
    "fails when %s cannot be read",
    async (key) => {
      const fake = fakeClient({ ...filled, [key]: { data: null, error: { message: `${key} offline` } } });
      await expect(supabaseEvents(fake.client).loadSeason("s1")).rejects.toEqual({ message: `${key} offline` });
    },
  );
});

describe("supabaseEvents, signing up for the season", () => {
  it("signs the player up with one row, the database making each night's sign-up, and twice is no failure", async () => {
    const fake = fakeClient();
    await supabaseEvents(fake.client).signUpForSeason!("s1", "u1");
    // Through the sign-up function, which sends the season's email; the season is the caller's own.
    expect(fake.calls).toEqual([{ fn: "sign-up", body: { seasonId: "s1" } }]);
    const twice = fakeClient({ insert: { error: { code: "23505", message: "duplicate key" } } });
    await expect(supabaseEvents(twice.client).signUpForSeason!("s1", "u1")).resolves.toBeUndefined();
  });

  it("says a ban and a season that is over as such, and passes anything else on", async () => {
    const banned = fakeClient({ insert: { error: { code: "FSB01", message: "a banned player cannot be signed up" } } });
    await expect(supabaseEvents(banned.client).signUpForSeason!("s1", "u1")).rejects.toBeInstanceOf(SuspendedError);
    const over = fakeClient({ insert: { error: { code: "42501", message: "new row violates row-level security policy" } } });
    await expect(supabaseEvents(over.client).signUpForSeason!("s1", "u1")).rejects.toBeInstanceOf(SeasonOverError);
    const lost = { code: "08006", message: "offline" };
    await expect(supabaseEvents(fakeClient({ insert: { error: lost } }).client).signUpForSeason!("s1", "u1")).rejects.toMatchObject(lost);
  });

  it("takes the player off the season, and says when the database kept them on it", async () => {
    const fake = fakeClient();
    await supabaseEvents(fake.client).leaveSeason!("s1", "u1");
    // The nights it took them off may have moved someone into a space, so the emails due are asked for.
    expect(fake.calls).toEqual([
      { table: "season_signups", delete: { season_id: "s1", user_id: "u1" }, select: "user_id" },
      { fn: "emails-due", body: {} },
    ]);
    // Removed nothing, and not there either: off already, on another phone. Nothing moved, so nothing is asked for.
    const gone = fakeClient({ delete: { data: [], error: null } });
    await expect(supabaseEvents(gone.client).leaveSeason!("s1", "u1")).resolves.toBeUndefined();
    expect(gone.calls.some((call) => typeof call === "object" && call !== null && "fn" in call)).toBe(false);
    // Removed nothing and still there: the season is over, and its policy kept the row.
    const kept = fakeClient({ delete: { data: [], error: null }, season_signups: { data: { user_id: "u1" }, error: null } });
    await expect(supabaseEvents(kept.client).leaveSeason!("s1", "u1")).rejects.toBeInstanceOf(SeasonOverError);
    const lost = { message: "offline" };
    await expect(supabaseEvents(fakeClient({ delete: { data: null, error: lost } }).client).leaveSeason!("s1", "u1")).rejects.toEqual(lost);
  });
});

describe("the homepage's next nights", () => {
  const row = {
    id: "e1",
    name: "Swiss night 5",
    starts_at: "2026-11-20T00:00:00+00:00",
    location: "The back room",
    format: "swiss",
    rounds: 5,
    time_control_minutes: 10,
    time_control_increment: 5,
    coming: 14,
    spaces: 20,
    spaces_left: 6,
  };

  it("asks upcoming_nights() and nothing else, since a visitor may read no table", async () => {
    const fake = fakeClient({ upcoming_nights: { data: [row], error: null } });
    const nights = await supabaseEvents(fake.client).loadUpcoming!();
    expect(fake.calls).toEqual([{ rpc: "upcoming_nights", args: undefined }]);
    expect(nights).toEqual([
      {
        id: "e1",
        name: "Swiss night 5",
        startsAt: "2026-11-20T00:00:00+00:00",
        location: "The back room",
        format: "swiss",
        rounds: 5,
        timeControl: { minutes: 10, increment: 5 },
        coming: 14,
        spaces: 20,
        spacesLeft: 6,
      },
    ]);
  });

  it("keeps what a casual night with no limit leaves empty", async () => {
    const casual = { ...row, format: "casual", rounds: null, location: null, spaces: null, spaces_left: null };
    const fake = fakeClient({ upcoming_nights: { data: [casual], error: null } });
    const [night] = await supabaseEvents(fake.client).loadUpcoming!();
    expect(night).toMatchObject({ format: "casual", rounds: null, location: null, spaces: null, spacesLeft: null });
  });

  it("throws what the database says when the read fails", async () => {
    const error = { message: "permission denied", code: "42501" };
    const fake = fakeClient({ upcoming_nights: { data: null, error } });
    await expect(supabaseEvents(fake.client).loadUpcoming!()).rejects.toBe(error);
  });
});

describe("supabaseEvents, a social meetup that keeps finding games", () => {
  const GAMES = "id, round_id, board, white_id, black_id, result, result_status, result_submitted_at, section_id";
  const roomEvent = { ...eventRow, format: "casual", settings: {}, boards: 12 };
  const game = (id: string, board: number, white: string, black: string, createdAt: string, endedAt: string | null = null) => ({
    id,
    round_id: "r1",
    board,
    white_id: white,
    black_id: black,
    result: null,
    result_status: "pending",
    created_at: createdAt,
    finalized_at: endedAt,
  });
  const STARTED = "2026-11-20T00:00:00+00:00";
  const SENT = "2026-11-20T00:40:00+00:00";
  const room = {
    events: { data: [roomEvent], error: null },
    viewer: "u1",
    event_checkins: { data: ["u1", "u2", "u3", "u4", "u5", "u6"].map((user_id) => ({ user_id })), error: null },
    rounds: { data: [{ id: "r1", number: 1, pairing: "casual", section_id: null, created_at: STARTED }], error: null },
    games: { data: [game("g9", 7, "u2", "u1", SENT), game("g2", 2, "u3", "u4", STARTED)], error: null },
    profiles: { data: ["u1", "u2", "u3", "u4", "u5", "u6"].map((id) => ({ id, display_name: `Player ${id}` })), error: null },
  };

  // The room as the Worker shows it: u2 was waiting at board 7 when u1 was sent there, u5 waits at
  // board 4 and u6 is next in line for a board.
  const view: RoomView = {
    rev: 3,
    round: "r1",
    looking: [
      { userId: "u5", board: 4, since: "2026-11-20T00:35:00+00:00" },
      { userId: "u6", board: null, since: "2026-11-20T00:41:00+00:00" },
    ],
    inUse: [],
    heldBy: { g9: "u2" },
  };
  /** A Worker that answers `seen`, and keeps what it was asked. */
  function fakeRooms(seen: RoomView | null = view, refuse?: unknown) {
    const asked: unknown[] = [];
    const watchers: (() => void)[] = [];
    const stopped: string[] = [];
    const answer = <T,>(value: T) => (refuse === undefined ? Promise.resolve(value) : Promise.reject(refuse instanceof Error ? refuse : new Error("refused", { cause: refuse })));
    const rooms: RoomClient = {
      read: (eventId) => {
        asked.push({ read: eventId });
        return answer(seen);
      },
      tap: (eventId, tap) => {
        asked.push({ tap: eventId, ...tap });
        return answer(tap.kind === "stop" ? null : "e1.t1");
      },
      undo: (tapId) => {
        asked.push({ undo: tapId });
        return answer(undefined);
      },
      sync: (eventId, left) => {
        asked.push(left === undefined ? { sync: eventId } : { sync: eventId, left });
        return answer(undefined);
      },
      watch: (eventId, changed) => {
        asked.push({ watch: eventId });
        watchers.push(changed);
        return () => stopped.push(eventId);
      },
    };
    return { rooms, asked, watchers, stopped };
  }

  it("reads the number of boards, the games that are on, who was already at each board and who is looking", async () => {
    const fake = fakeClient(room);
    const worker = fakeRooms();
    const tonight = await supabaseEvents(fake.client, worker.rooms).loadTonight(NOW);
    expect(tonight?.night.boards).toBe(12);
    expect(tonight?.rounds).toHaveLength(1);
    expect(tonight?.rounds[0]?.boards.map((board) => [board.board, board.gameId, board.pairedAt, board.heldBy])).toEqual([
      // The first pairing: both were sent to the board.
      [2, "g2", STARTED, null],
      // Found later: u2 was waiting at board 7, and u1 was sent there. Its own time, not the round's.
      [7, "g9", SENT, "u2"],
    ]);
    expect(tonight?.looking).toEqual([
      { userId: "u5", board: 4, since: "2026-11-20T00:35:00+00:00" },
      { userId: "u6", board: null, since: "2026-11-20T00:41:00+00:00" },
    ]);
    // Only the games with no end, and the line from the room: what a phone reads stays small all evening.
    expect(fake.calls).toContainEqual({ table: "games", columns: `${GAMES}, created_at, finalized_at`, in: ["round_id", ["r1"]], is: ["finalized_at", null] });
    expect(worker.asked).toEqual([{ read: "e1" }]);
  });

  it("reads the boards marked in use without the app from the room", async () => {
    const tonight = await supabaseEvents(fakeClient(room).client, fakeRooms({ ...view, inUse: [3, 9] }).rooms).loadTonight(NOW);
    expect(tonight?.inUse).toEqual([3, 9]);
  });

  it("reads none where no board is marked, or the room has not started", async () => {
    expect((await supabaseEvents(fakeClient(room).client, fakeRooms().rooms).loadTonight(NOW))?.inUse).toEqual([]);
    expect((await supabaseEvents(fakeClient(room).client, fakeRooms(null).rooms).loadTonight(NOW))?.inUse).toEqual([]);
  });

  it("shows no line from a room that is of another round, and tells it to look again", async () => {
    // The pairing was taken back and made again: the database has a new round, the room the old one.
    const fake = fakeClient(room);
    const worker = fakeRooms({ ...view, round: "r0" });
    const tonight = await supabaseEvents(fake.client, worker.rooms).loadTonight(NOW);
    expect(tonight?.looking).toEqual([]);
    expect(tonight?.rounds[0]?.boards.map((board) => board.heldBy)).toEqual([null, null]);
    expect(worker.asked).toEqual([{ read: "e1" }, { sync: "e1" }]);
  });

  it("asks for no reports, claims, disputes or rating moves: a social game has none", async () => {
    const fake = fakeClient(room);
    await supabaseEvents(fake.client, fakeRooms().rooms).loadTonight(NOW);
    const tables = fake.calls.map((call) => (call as { table?: string }).table);
    for (const table of ["result_submissions", "no_show_claims", "result_flags", "rating_history", "audit_log"]) expect(tables).not.toContain(table);
  });

  it("reads who is looking when no game is on", async () => {
    const fake = fakeClient({ ...room, games: { data: [], error: null } });
    const tonight = await supabaseEvents(fake.client, fakeRooms().rooms).loadTonight(NOW);
    expect(tonight?.rounds).toEqual([{ number: 1, pairing: "casual", boards: [] }]);
    expect(tonight?.looking).toHaveLength(2);
  });

  it("shows nobody looking while the room says the meetup is not finding games yet", async () => {
    const tonight = await supabaseEvents(fakeClient(room).client, fakeRooms(null).rooms).loadTonight(NOW);
    expect(tonight?.looking).toEqual([]);
    expect(tonight?.rounds[0]?.boards.map((board) => board.heldBy)).toEqual([null, null]);
  });

  it("fails when it cannot read who is looking, as for every other read of the meetup", async () => {
    const offline = new Error("The meetup room answered 503.");
    await expect(supabaseEvents(fakeClient(room).client, fakeRooms(view, offline).rooms).loadTonight(NOW)).rejects.toBe(offline);
  });

  it("without the meetup rooms' Worker a board count is left out, and the meetup is one paired once", async () => {
    const fake = fakeClient(room);
    const tonight = await supabaseEvents(fake.client).loadTonight(NOW);
    expect(tonight?.night.boards).toBeNull();
    expect(tonight).not.toHaveProperty("looking");
    const store = supabaseEvents(fake.client);
    await expect(store.roomTap?.("e1", { kind: "stop" })).rejects.toMatchObject({ code: "FSK03" });
    await expect(store.takeBackTap?.("e1.t1")).rejects.toMatchObject({ code: "FSK03" });
  });

  it("opens the room's socket once a watched meetup is seen to find games, and closes it with the watch", async () => {
    const worker = fakeRooms();
    const fake = fakeClient(room);
    // The night's own channel, which this test does not listen to.
    const channel = { on: () => channel, subscribe: () => channel };
    Object.assign(fake.client, { channel: () => channel, realtime: { setAuth: () => new Promise(() => undefined) }, removeChannel: () => Promise.resolve("ok") });
    const store = supabaseEvents(fake.client, worker.rooms);
    const changed = vi.fn();
    const stop = store.watchNight!("e1", { changed, joined: () => undefined });
    expect(worker.watchers).toHaveLength(0);
    await store.loadTonight(NOW);
    await store.loadTonight(NOW);
    expect(worker.watchers).toHaveLength(1);
    worker.watchers[0]!();
    expect(changed).toHaveBeenCalledTimes(1);
    stop();
    expect(worker.stopped).toEqual(["e1"]);
  });

  it("tells the room of a check-in and of one taken back, at a meetup it has seen finding games", async () => {
    const worker = fakeRooms();
    const fake = fakeClient({ ...room, viewer: "u1" });
    const store = supabaseEvents(fake.client, worker.rooms);
    await store.checkIn("e1", "u1");
    expect(worker.asked).toEqual([]);
    await store.loadTonight(NOW);
    await store.checkIn("e1", "u1");
    await store.undoCheckIn("e1", "u1");
    expect(worker.asked.slice(1)).toEqual([{ sync: "e1" }, { sync: "e1", left: "u1" }]);
  });

  it("reads every game of a closed meetup, and nobody looking", async () => {
    const played = [game("g1", 7, "u1", "u3", STARTED, "2026-11-20T00:30:00+00:00"), game("g9", 7, "u2", "u1", SENT, "2026-11-20T02:00:00+00:00")];
    const fake = fakeClient({ ...room, events: { data: [{ ...roomEvent, status: "closed" }], error: null }, games: { data: played, error: null } });
    // Later that evening: a closed meetup stays on the screen for six hours from its start.
    const worker = fakeRooms();
    const tonight = await supabaseEvents(fake.client, worker.rooms).loadTonight(new Date("2026-11-20T02:30:00Z"));
    expect(tonight?.rounds[0]?.boards.map((board) => [board.gameId, board.pairedAt])).toEqual([
      ["g1", STARTED],
      ["g9", SENT],
    ]);
    expect(tonight?.rounds[0]?.boards[0]).not.toHaveProperty("heldBy");
    expect(tonight).not.toHaveProperty("looking");
    expect(tonight).not.toHaveProperty("inUse");
    expect(fake.calls).toContainEqual({ table: "games", columns: `${GAMES}, created_at, finalized_at`, in: ["round_id", ["r1"]] });
    expect(worker.asked).toEqual([]);
  });

  it("reads a closed social meetup whose board count was cleared on the day with each game's own time, so who played whom keeps the order played", async () => {
    const played = [game("g9", 7, "u2", "u1", SENT, "2026-11-20T02:00:00+00:00"), game("g1", 7, "u1", "u3", STARTED, "2026-11-20T00:30:00+00:00")];
    const fake = fakeClient({ ...room, events: { data: [{ ...roomEvent, status: "closed", boards: null }], error: null }, games: { data: played, error: null } });
    const tonight = await supabaseEvents(fake.client).loadTonight(new Date("2026-11-20T02:30:00Z"));
    expect(tonight?.rounds[0]?.boards.map((board) => [board.gameId, board.pairedAt])).toEqual([
      ["g1", STARTED],
      ["g9", SENT],
    ]);
    expect(fake.calls).toContainEqual({ table: "games", columns: `${GAMES}, created_at, finalized_at`, in: ["round_id", ["r1"]] });
  });

  it("reads a social meetup with no board count as it always has, without the games a board count cleared on the day ended", async () => {
    const fake = fakeClient({ ...room, events: { data: [{ ...roomEvent, boards: null }], error: null } });
    const worker = fakeRooms();
    const tonight = await supabaseEvents(fake.client, worker.rooms).loadTonight(NOW);
    expect(tonight?.night.boards).toBeNull();
    expect(tonight).not.toHaveProperty("looking");
    expect(tonight?.rounds[0]?.boards[0]).toMatchObject({ pairedAt: STARTED });
    expect(tonight?.rounds[0]?.boards[0]).not.toHaveProperty("heldBy");
    // Only a meetup that had a board count has games that ended: they are not on the boards.
    expect(fake.calls).toContainEqual({ table: "games", columns: GAMES, in: ["round_id", ["r1"]], is: ["finalized_at", null] });
    expect(worker.asked).toEqual([]);
  });

  it("tells a player who left after a game that ended that they left, so they can come back by themselves", async () => {
    const away = { data: ["u2", "u3", "u4", "u5", "u6"].map((user_id) => ({ user_id })), error: null };
    const ended = { data: [{ round_id: "r1", white_id: "u1", black_id: "u5" }], error: null };
    const fake = fakeClient({ ...room, event_checkins: away, games: { data: [game("g2", 2, "u3", "u4", STARTED)], error: null }, games_ended: ended });
    const tonight = await supabaseEvents(fake.client, fakeRooms().rooms).loadTonight(NOW);
    expect(tonight?.attendees.find((person) => person.userId === "u1")).toMatchObject({ checkedIn: false, leftAfterRound: 1 });
    // Asked for the viewer alone: what a phone reads every few seconds stays the games that are on.
    expect(fake.calls).toContainEqual({
      table: "games",
      columns: "round_id, white_id, black_id",
      in: ["round_id", ["r1"]],
      not: ["finalized_at", "is", null],
      or: "white_id.eq.u1,black_id.eq.u1",
    });
    // A player who is checked in is not asked about.
    const here = fakeClient(room);
    await supabaseEvents(here.client, fakeRooms().rooms).loadTonight(NOW);
    expect(here.calls.filter((call) => (call as { table?: string }).table === "games")).toHaveLength(1);
  });

  it("sends each tap to the room, and answers the tap's id or nothing when nothing changed", async () => {
    const worker = fakeRooms();
    const store = supabaseEvents(fakeClient({}).client, worker.rooms);
    expect(await store.roomTap?.("e1", { kind: "find", endingGameId: "g9" })).toBe("e1.t1");
    expect(await store.roomTap?.("e1", { kind: "find", endingGameId: null })).toBe("e1.t1");
    expect(await store.roomTap?.("e1", { kind: "stop" })).toBeNull();
    await store.roomTap?.("e1", { kind: "say", seen: "in_use" });
    await store.roomTap?.("e1", { kind: "say", seen: "nobody" });
    await store.takeBackTap?.("e1.t1");
    expect(worker.asked).toEqual([
      { tap: "e1", kind: "find", endingGameId: "g9" },
      { tap: "e1", kind: "find", endingGameId: null },
      { tap: "e1", kind: "stop" },
      { tap: "e1", kind: "in_use" },
      { tap: "e1", kind: "nobody" },
      { undo: "e1.t1" },
    ]);
  });

  it.each(["FSK03", "FSK04", "FSK05", "FSK06", "FSK08", "FSK09", "FSK10", "42501"])("says the room changed when the room refuses a tap with %s", async (code) => {
    const store = supabaseEvents(fakeClient({}).client, fakeRooms(view, new RoomRefusedError(code)).rooms);
    for (const attempt of [store.roomTap?.("e1", { kind: "find", endingGameId: null }), store.takeBackTap?.("e1.t1")]) {
      const error: unknown = await attempt?.then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(RoomTapRefusedError);
      expect(error).toMatchObject({ code });
    }
  });

  it("passes any other failure of a tap on as it is", async () => {
    const offline = new Error("Failed to fetch");
    const store = supabaseEvents(fakeClient({}).client, fakeRooms(view, offline).rooms);
    await expect(store.roomTap?.("e1", { kind: "stop" })).rejects.toBe(offline);
    await expect(store.takeBackTap?.("e1.t1")).rejects.toBe(offline);
    // A refusal the screens have no words for is passed on too.
    const odd = new RoomRefusedError("FSK07");
    await expect(supabaseEvents(fakeClient({}).client, fakeRooms(view, odd).rooms).roomTap?.("e1", { kind: "stop" })).rejects.toBe(odd);
  });
});
