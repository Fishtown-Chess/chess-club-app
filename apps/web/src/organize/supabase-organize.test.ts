import { FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import type { NightFields } from "./organize";
import { PairedOnError, StaleError } from "./organize";
import { NameTakenError } from "../profile/profile";
import { supabaseOrganize } from "./supabase-organize";
import { RoomRefusedError, type RoomClient } from "../events/room";

type Step = [string, ...unknown[]];
type Answer = { data: unknown; error: unknown };

/**
 * A stand-in for the Supabase client: every chain of calls on a table is recorded when it is
 * awaited, and answered by `answer`, which sees the table and the steps.
 */
function fakeClient(answer: (table: string, steps: Step[]) => Answer = () => ({ data: [], error: null })) {
  const calls: { table: string; steps: Step[] }[] = [];
  const chain = (table: string, steps: Step[]): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            calls.push({ table, steps });
            const result = answer(table, steps);
            return (resolve: (value: Answer) => void) => resolve(result);
          }
          return (...args: unknown[]) => chain(table, [...steps, [String(prop), ...args]]);
        },
      },
    );
  // The functions a night or a result goes through: recorded as `fn:<name>`, with
  // the body as their one step, and answered the same way; an error with a code comes back as the
  // function passes the database's refusal on.
  const functions = {
    invoke: (name: string, options: { body: unknown }) => {
      const steps: Step[] = [["invoke", options.body]];
      calls.push({ table: `fn:${name}`, steps });
      const result = answer(`fn:${name}`, steps);
      const refused = result.error as { code?: string; message?: string } | null;
      if (!refused) return Promise.resolve(result);
      const body = JSON.stringify({ error: "refused", sqlState: refused.code, message: refused.message });
      return Promise.resolve({ data: null, error: new FunctionsHttpError(new Response(body, { status: 409 })) });
    },
  };
  const client = { from: (table: string) => chain(table, []), functions } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

/** A function's answer to a write that changed something, or not. */
const changed = (yes = true) => ({ data: { eventId: "e1", changed: yes, nextRound: null }, error: null });

const has = (steps: Step[], name: string) => steps.find(([step]) => step === name);

const fields: NightFields = {
  name: "Swiss night 5",
  format: "swiss",
  autoRounds: true,
  accelerated: false,
  seasonId: "s1",
  leagueId: "l1",
  location: "The back room",
  address: null,
  startsAt: "2026-11-27T00:00:00.000Z",
  checkinOpensAt: "2026-11-26T23:00:00.000Z",
  checkinClosesAt: "2026-11-27T00:00:00.000Z",
  rounds: 5,
  minutes: 10,
  increment: 0,
  spaces: null,
  spacesGraceMinutes: 5,
  boards: null,
};

describe("supabaseOrganize", () => {
  it("lists every night, drafts too, the latest first, with its season", async () => {
    const fake = fakeClient(() => ({
      data: [
        {
          id: "e2",
          name: "Swiss night 5",
          status: "draft",
          format: "swiss",
          starts_at: "2026-11-27T00:00:00+00:00",
          checkin_opens_at: "2026-11-26T23:00:00+00:00",
          checkin_closes_at: "2026-11-27T00:00:00+00:00",
          location: null,
          settings: { rounds: 4 },
          time_control_minutes: 10,
          time_control_increment: 5,
          season_id: "s1",
          coming_count: 3,
          here_count: 0,
          played_count: 0,
        },
        {
          id: "e1",
          name: "Old night",
          status: "closed",
          format: "swiss",
          starts_at: "2026-11-20T00:00:00+00:00",
          checkin_opens_at: "2026-11-19T23:00:00+00:00",
          checkin_closes_at: "2026-11-20T00:00:00+00:00",
          location: "The back room",
          settings: [],
          time_control_minutes: 10,
          time_control_increment: 0,
          season_id: null,
          coming_count: 16,
          here_count: 0,
          played_count: 14,
        },
      ],
      error: null,
    }));
    const nights = await supabaseOrganize(fake.client).loadNights();
    expect(nights.map(({ id, status, rounds, timeControl, seasonId }) => ({ id, status, rounds, timeControl, seasonId }))).toEqual([
      { id: "e2", status: "draft", rounds: 4, timeControl: { minutes: 10, increment: 5 }, seasonId: "s1" },
      { id: "e1", status: "closed", rounds: null, timeControl: { minutes: 10, increment: 0 }, seasonId: null },
    ]);
    // How many came, from the same request: one call, the counts beside each night.
    expect(nights.map((night) => night.counts)).toEqual([
      { coming: 3, here: 0, played: 0 },
      { coming: 16, here: 0, played: 14 },
    ]);
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call?.table).toBe("events");
    expect(has(call!.steps, "select")?.[1]).toContain("season_id");
    expect(has(call!.steps, "select")?.[1]).toMatch(/coming_count, here_count, played_count$/);
    expect(has(call!.steps, "order")).toEqual(["order", "starts_at", { ascending: false }]);
    expect(has(call!.steps, "limit")).toEqual(["limit", 100]);
  });

  it("saves a new night as a Swiss draft through save-night, with its rounds in the settings, and returns its id", async () => {
    const fake = fakeClient(() => ({ data: { eventId: "e9", changed: true }, error: null }));
    expect(await supabaseOrganize(fake.client).createNight(fields)).toBe("e9");
    expect(fake.calls[0]).toEqual({
      table: "fn:save-night",
      steps: [
        [
          "invoke",
          { night: {
            name: "Swiss night 5",
            season_id: "s1",
            league_id: "l1",
            location: "The back room",
            address: null,
            starts_at: "2026-11-27T00:00:00.000Z",
            checkin_opens_at: "2026-11-26T23:00:00.000Z",
            checkin_closes_at: "2026-11-27T00:00:00.000Z",
            time_control_minutes: 10,
            time_control_increment: 0,
            spaces: null,
            spaces_grace_minutes: 5,
            boards: null,
            auto_rounds: true,
            format: "swiss",
            settings: { rounds: 5 },
          } },
        ],
      ],
    });
  });

  it("reads one night by its id, drafts too, or nothing", async () => {
    const row = {
      id: "e2", name: "Swiss night 5", status: "draft", format: "swiss", starts_at: "2026-11-27T00:00:00+00:00",
      checkin_opens_at: "2026-11-26T23:00:00+00:00", checkin_closes_at: "2026-11-27T00:00:00+00:00", location: null,
      settings: { rounds: 4 }, time_control_minutes: 10, time_control_increment: 0, season_id: "s1",
    };
    const found = fakeClient(() => ({ data: row, error: null }));
    expect(await supabaseOrganize(found.client).loadNight("e2")).toMatchObject({ id: "e2", status: "draft", rounds: 4, seasonId: "s1" });
    expect(found.calls[0]?.steps.slice(1)).toEqual([["eq", "id", "e2"], ["maybeSingle"]]);
    const none = fakeClient(() => ({ data: null, error: null }));
    expect(await supabaseOrganize(none.client).loadNight("nope")).toBeNull();
  });

  it("reads how long a night holds its spaces after its start, and saves it with the rest of the form through save-night", async () => {
    const row = {
      id: "e2", name: "Swiss night 5", status: "open", format: "swiss", starts_at: "2026-11-27T00:00:00+00:00",
      checkin_opens_at: "2026-11-26T23:00:00+00:00", checkin_closes_at: "2026-11-27T00:00:00+00:00", location: null,
      settings: { rounds: 4 }, time_control_minutes: 10, time_control_increment: 0, season_id: "s1", spaces: 16, spaces_grace_minutes: 10,
    };
    const found = fakeClient(() => ({ data: row, error: null }));
    expect(await supabaseOrganize(found.client).loadNight("e2")).toMatchObject({ spaces: 16, spacesGraceMinutes: 10 });
    // The column is among those every night is read with.
    expect(String(has(found.calls[0]!.steps, "select")?.[1])).toContain("spaces, spaces_grace_minutes,");
    const fake = fakeClient((table) => (table === "fn:save-night" ? changed() : { data: { settings: { rounds: 5 } }, error: null }));
    await supabaseOrganize(fake.client).updateNight("e2", { ...fields, spaces: 16, spacesGraceMinutes: 0 });
    const update = fake.calls.find((call) => call.table === "fn:save-night");
    const body = has(update!.steps, "invoke")?.[1] as { changes: object };
    expect(body.changes).toMatchObject({ spaces: 16, spaces_grace_minutes: 0 });
  });

  it("saves a social meetup's board count with the rest of the form, and none to clear it", async () => {
    const fake = fakeClient((table) => (table === "fn:save-night" ? changed() : { data: { settings: {} }, error: null }));
    await supabaseOrganize(fake.client).updateNight("e2", { ...fields, format: "casual", seasonId: null, boards: 25 });
    await supabaseOrganize(fake.client).updateNight("e2", { ...fields, format: "casual", seasonId: null, boards: null });
    const sent = fake.calls.filter((call) => call.table === "fn:save-night").map((call) => (has(call.steps, "invoke")?.[1] as { changes: { boards?: unknown } }).changes.boards);
    expect(sent).toEqual([25, null]);
  });

  it("keeps whatever else a night's settings hold when its rounds change", async () => {
    const fake = fakeClient((table) => (table === "fn:save-night" ? changed() : { data: { settings: { rounds: 5, note: "kept" } }, error: null }));
    await supabaseOrganize(fake.client).updateNight("e1", { ...fields, rounds: 4 });
    const update = fake.calls.find((call) => call.table === "fn:save-night");
    const body = has(update!.steps, "invoke")?.[1] as { eventId: string; changes: object; from: string[] };
    expect(body.changes).toMatchObject({ name: "Swiss night 5", settings: { rounds: 4, note: "kept" } });
    expect(body.eventId).toBe("e1");
    // A closed or cancelled night is left alone: its table and season are written.
    expect(body.from).toEqual(["draft", "open"]);
  });

  it("keeps accelerated pairings in a Swiss night's settings only while they are on", async () => {
    const created = fakeClient(() => ({ data: { eventId: "e9", changed: true }, error: null }));
    await supabaseOrganize(created.client).createNight({ ...fields, accelerated: true });
    expect((has(created.calls[0]!.steps, "invoke")?.[1] as { night: object }).night).toMatchObject({ settings: { rounds: 5, accelerated: true } });

    const was = (settings: object) => fakeClient((table) => (table === "fn:save-night" ? changed() : { data: { settings }, error: null }));
    const settingsWritten = async (fake: ReturnType<typeof was>, edited: NightFields) => {
      await supabaseOrganize(fake.client).updateNight("e1", edited);
      const update = fake.calls.find((call) => call.table === "fn:save-night");
      return (has(update!.steps, "invoke")?.[1] as { changes: { settings: object } }).changes.settings;
    };
    expect(await settingsWritten(was({ rounds: 5, note: "kept" }), { ...fields, accelerated: true })).toEqual({ rounds: 5, note: "kept", accelerated: true });
    // Off takes the key out, so the night reads as one that never had it.
    expect(await settingsWritten(was({ rounds: 5, accelerated: true, note: "kept" }), fields)).toEqual({ rounds: 5, note: "kept" });
    // A night that becomes casual loses its rounds and the setting with them.
    expect(await settingsWritten(was({ rounds: 5, accelerated: true, note: "kept" }), { ...fields, format: "casual", seasonId: null })).toEqual({ note: "kept" });
  });

  it("reads a Swiss night's accelerated pairings back from its settings", async () => {
    const row = (format: string, settings: object) => ({
      id: "e2", name: "Swiss night 5", status: "open", format, starts_at: "2026-11-27T00:00:00+00:00",
      checkin_opens_at: "2026-11-26T23:00:00+00:00", checkin_closes_at: "2026-11-27T00:00:00+00:00", location: null,
      settings, time_control_minutes: 10, time_control_increment: 0, season_id: null,
    });
    const read = async (format: string, settings: object) => supabaseOrganize(fakeClient(() => ({ data: row(format, settings), error: null })).client).loadNight("e2");
    expect(await read("swiss", { rounds: 4, accelerated: true })).toMatchObject({ accelerated: true });
    expect(await read("swiss", { rounds: 4 })).not.toHaveProperty("accelerated");
    expect(await read("swiss", { rounds: 4, accelerated: "yes" })).not.toHaveProperty("accelerated");
    expect(await read("casual", { accelerated: true })).not.toHaveProperty("accelerated");
  });

  it("says a write found its game, claim or night changed, rather than saying it saved", async () => {
    const nothing = fakeClient((_table, steps) => (has(steps, "select")?.[1] === "settings" ? { data: { settings: {} }, error: null } : { data: [], error: null }));
    const store = supabaseOrganize(nothing.client);
    const seen = { status: "pending" as const, result: null };
    await expect(store.setNightStatus("e1", "open")).rejects.toBeInstanceOf(StaleError);
    await expect(store.setNightStatus("e1", "cancelled")).rejects.toBeInstanceOf(StaleError);
    await expect(store.updateNight("e1", fields)).rejects.toBeInstanceOf(StaleError);
    await expect(store.setResult("g1", "1-0", seen)).rejects.toBeInstanceOf(StaleError);
    await expect(store.reopenGame("g1", { status: "final", result: "1-0" })).rejects.toBeInstanceOf(StaleError);
    await expect(store.settleClaim("c1", true)).rejects.toBeInstanceOf(StaleError);
    // A season has no state to race on: nothing changing there is the policies saying no, which the
    // form then asks about, as it does for a guarded write.
    await expect(store.updateSeason("s1", { name: "S", leagueId: "l1", startsOn: "2027-01-01", endsOn: "2027-03-31" })).rejects.toBeInstanceOf(StaleError);
  });

  it("says a game sent back after a later round was paired on its result was refused for that", async () => {
    const refused = { message: "Round 2 has been paired on this result since, so it can't go back to no result.", code: "FSR01" };
    const fake = fakeClient(() => ({ data: null, error: refused }));
    await expect(supabaseOrganize(fake.client).reopenGame("g1", { status: "final", result: "1-0" })).rejects.toBeInstanceOf(PairedOnError);
    // Any other refusal is passed on as it came.
    const other = { message: "permission denied for table games", code: "42501" };
    await expect(supabaseOrganize(fakeClient(() => ({ data: null, error: other })).client).reopenGame("g1", { status: "final", result: "1-0" })).rejects.toMatchObject(
      other,
    );
  });

  it("passes a refusal from the database on", async () => {
    const refused = { message: "new row violates row-level security policy", code: "42501" };
    const fake = fakeClient(() => ({ data: null, error: refused }));
    // Through the leagues function, which passes the database's refusal on with its code.
    await expect(supabaseOrganize(fake.client).createSeason({ name: "S", leagueId: "l1", startsOn: "2027-01-01", endsOn: "2027-03-31" })).rejects.toMatchObject(
      refused,
    );
  });

  it("deletes a night only while it is a draft, through save-night", async () => {
    const fake = fakeClient(() => changed());
    await supabaseOrganize(fake.client).deleteDraft("e3");
    // One call to the function, and no write of the browser's own: the database deletes a draft only.
    expect(fake.calls).toEqual([{ table: "fn:save-night", steps: [["invoke", { eventId: "e3", deleteDraft: true }]] }]);
    // Opened on another phone meanwhile: the function says nothing changed, so nothing was deleted.
    const opened = fakeClient(() => changed(false));
    await expect(supabaseOrganize(opened.client).deleteDraft("e3")).rejects.toBeInstanceOf(StaleError);
  });

  it("opens and cancels a night, and saves a season", async () => {
    const fake = fakeClient((table) => (table === "fn:leagues" ? { data: { seasonId: "s2", changed: true }, error: null } : changed()));
    const store = supabaseOrganize(fake.client);
    await store.setNightStatus("e1", "open");
    // Open a draft or a cancelled night; never a closed one. Through save-night, which sends what it queues.
    expect(fake.calls.at(-1)).toEqual({ table: "fn:save-night", steps: [["invoke", { eventId: "e1", changes: { status: "open" }, from: ["draft", "cancelled"] }]] });
    // Cancel an open night only: a draft is deleted, not cancelled.
    await store.setNightStatus("e1", "cancelled");
    expect(fake.calls.at(-1)?.steps[0]).toEqual(["invoke", { eventId: "e1", changes: { status: "cancelled" }, from: ["open"] }]);
    // A season goes through the leagues function, and its id is the function's answer.
    expect(await store.createSeason({ name: "Season 2", leagueId: "l1", startsOn: "2027-01-01", endsOn: "2027-03-31" })).toBe("s2");
    expect(fake.calls.at(-1)).toEqual({
      table: "fn:leagues",
      steps: [["invoke", { action: "season", name: "Season 2", leagueId: "l1", startsOn: "2027-01-01", endsOn: "2027-03-31" }]],
    });
    // With no league named, the database puts it in the only league: none is sent.
    await store.createSeason({ name: "Season 3", leagueId: null, startsOn: "2027-04-01", endsOn: "2027-06-30" });
    expect(fake.calls.at(-1)?.steps[0]).toEqual(["invoke", { action: "season", name: "Season 3", startsOn: "2027-04-01", endsOn: "2027-06-30" }]);
    // A change names the season, and the format only when the form chose one.
    await store.updateSeason("s2", { name: "Season 2, longer", leagueId: "l1", startsOn: "2027-01-01", endsOn: "2027-04-30", format: "ladder" });
    expect(fake.calls.at(-1)?.steps[0]).toEqual([
      "invoke",
      { action: "season", seasonId: "s2", name: "Season 2, longer", leagueId: "l1", startsOn: "2027-01-01", endsOn: "2027-04-30", format: "ladder" },
    ]);
    // No write to seasons is the browser's own.
    expect(fake.calls.filter((call) => call.table === "seasons")).toEqual([]);
  });

  it("sets a game's result final, sends one back to no result, and settles a claim through settle-result, each only as the screen saw it", async () => {
    const fake = fakeClient(() => changed());
    const store = supabaseOrganize(fake.client);
    const sent = () => has(fake.calls.at(-1)!.steps, "invoke")?.[1];
    // A dispute settled: only while the game is still flagged with the result that was reported.
    await store.setResult("g1", "1/2-1/2", { status: "flagged", result: "1-0" });
    expect(fake.calls.at(-1)?.table).toBe("fn:settle-result");
    expect(sent()).toEqual({ action: "set", gameId: "g1", result: "1/2-1/2", seen: { status: "flagged", result: "1-0" } });
    // A table with no phone: only while nobody has reported.
    await store.setResult("g2", "0-1", { status: "pending", result: null });
    expect(sent()).toEqual({ action: "set", gameId: "g2", result: "0-1", seen: { status: "pending", result: null } });
    await store.reopenGame("g1", { status: "final", result: "1/2-1/2" });
    expect(sent()).toEqual({ action: "reopen", gameId: "g1", seen: { status: "final", result: "1/2-1/2" } });
    await store.settleClaim("c1", true);
    expect(sent()).toEqual({ action: "claim", claimId: "c1", upheld: true });
    await store.settleClaim("c1", false);
    expect(sent()).toEqual({ action: "claim", claimId: "c1", upheld: false });
  });

  it("reads who settled each game from the audit log: the games' rows, the claims' rows, then the names", async () => {
    const fake = fakeClient((table, steps) => {
      if (table === "profiles") return { data: [{ id: "u1", display_name: "Priya Raman" }], error: null };
      const games = steps.some((step) => step[0] === "eq" && step[1] === "table_name" && step[2] === "games");
      const row = games
        ? {
            id: 7,
            created_at: "2026-11-20T01:42:00+00:00",
            actor_id: "u1",
            table_name: "games",
            action: "UPDATE",
            old_value: { id: "g1", result_status: "flagged", result: "1-0" },
            new_value: { id: "g1", result_status: "final", result: "1/2-1/2", finalized_by: "u1" },
          }
        : {
            id: 6,
            created_at: "2026-11-20T01:40:00+00:00",
            actor_id: "u9",
            table_name: "no_show_claims",
            action: "UPDATE",
            old_value: { id: "c1", game_id: "g2", status: "pending" },
            new_value: { id: "c1", game_id: "g2", status: "rejected" },
          };
      return { data: [row], error: null };
    });
    const settled = await supabaseOrganize(fake.client).loadSettled(["g1", "g2"]);
    expect(settled.get("g1")).toEqual({
      gameId: "g1",
      action: { kind: "result", result: "1/2-1/2" },
      by: "Priya Raman",
      at: "2026-11-20T01:42:00+00:00",
    });
    // An organizer whose profile is gone is named by the start of their id.
    expect(settled.get("g2")).toMatchObject({ action: { kind: "claim", upheld: false }, by: "Someone (u9)" });
    const [games, claims] = fake.calls;
    expect(games?.table).toBe("audit_log");
    expect(games?.steps.slice(1)).toEqual([
      ["eq", "table_name", "games"],
      ["eq", "action", "UPDATE"],
      ["in", "row_id", ["g1", "g2"]],
    ]);
    expect(claims?.steps.slice(1)).toEqual([
      ["eq", "table_name", "no_show_claims"],
      ["eq", "action", "UPDATE"],
      ["in", "new_value->>game_id", ["g1", "g2"]],
    ]);
    expect(has(fake.calls.at(-1)!.steps, "in")).toEqual(["in", "id", ["u1", "u9"]]);
  });

  it("asks for 150 games fifty at a time, and nothing for none", async () => {
    const fake = fakeClient();
    const ids = Array.from({ length: 150 }, (_, index) => `g${index}`);
    expect((await supabaseOrganize(fake.client).loadSettled(ids)).size).toBe(0);
    expect(fake.calls.filter((call) => call.table === "audit_log")).toHaveLength(6);
    expect(fake.calls.every((call) => call.table === "audit_log")).toBe(true);
    const none = fakeClient();
    expect((await supabaseOrganize(none.client).loadSettled([])).size).toBe(0);
    expect(none.calls).toHaveLength(0);
  });

  it("passes on a refusal to read the audit log", async () => {
    const refused = { message: "permission denied", code: "42501" };
    const fake = fakeClient(() => ({ data: null, error: refused }));
    await expect(supabaseOrganize(fake.client).loadSettled(["g1"])).rejects.toBe(refused);
  });

  it("finds members by name, with their club ratings, taking % and _ as letters", async () => {
    const fake = fakeClient((table) =>
      table === "profiles"
        ? {
            data: [
              { id: "u1", display_name: "Priya_Raman", rating_hidden: false },
              { id: "u2", display_name: "Priya Two", rating_hidden: false },
            ],
            error: null,
          }
        : { data: [{ user_id: "u1", rating: 812 }], error: null },
    );
    expect(await supabaseOrganize(fake.client).findMembers("  priya_ ")).toEqual([
      { userId: "u1", displayName: "Priya_Raman", rating: 812 },
      { userId: "u2", displayName: "Priya Two", rating: null },
    ]);
    const search = fake.calls[0]!;
    // Not a removed player's placeholder: it has no account and can't be paired.
    expect(has(search.steps, "is")).toEqual(["is", "removed_at", null]);
    // Nor an account nobody has signed in to and named: asking for a sign-in email makes one.
    expect(has(search.steps, "not")).toEqual(["not", "confirmed_at", "is", null]);
    expect(has(search.steps, "ilike")).toEqual(["ilike", "display_name", "%priya\\_%"]);
    expect(has(search.steps, "limit")).toEqual(["limit", 20]);
    expect(has(fake.calls[1]!.steps, "in")).toEqual(["in", "user_id", ["u1", "u2"]]);
  });

  it("keeps a hidden rating for the check-in list, and from beside the name", async () => {
    const fake = fakeClient((table) =>
      table === "profiles"
        ? { data: [{ id: "u1", display_name: "Priya Raman", rating_hidden: true }], error: null }
        : { data: [{ user_id: "u1", rating: 812 }], error: null },
    );
    expect(await supabaseOrganize(fake.client).findMembers("priya")).toEqual([
      { userId: "u1", displayName: "Priya Raman", rating: null, hiddenRating: 812 },
    ]);
    expect(fake.calls[0]!.steps[0]).toEqual(["select", "id, display_name, rating_hidden"]);
  });

  it("asks for no ratings when nobody matches", async () => {
    const fake = fakeClient(() => ({ data: [], error: null }));
    expect(await supabaseOrganize(fake.client).findMembers("zz")).toEqual([]);
    expect(fake.calls).toHaveLength(1);
  });
});

describe("moving a waiting player up", () => {
  const clientAnswering = (answer: { data: unknown; error: unknown }) => {
    const calls: { name: string; args: unknown }[] = [];
    const client = {
      rpc: (name: string, args: unknown) => {
        calls.push({ name, args });
        return { single: () => Promise.resolve(answer) };
      },
      // The emails that are due are asked for after a move: recorded as `fn:<name>`.
      functions: {
        invoke: (name: string, options: { body: unknown }) => {
          calls.push({ name: `fn:${name}`, args: options.body });
          return Promise.resolve({ data: {}, error: null });
        },
      },
    } as unknown as SupabaseClient<Database>;
    return { client, calls };
  };

  it("asks the database to, and says whether it went over the limit and ahead of whom", async () => {
    const { client, calls } = clientAnswering({ data: { moved: true, over_the_limit: true, waiting_ahead: 2 }, error: null });
    await expect(supabaseOrganize(client).moveUp!("e1", "u3")).resolves.toEqual({ overTheLimit: true, waitingAhead: 2 });
    // The player moved up is sent a "You're in" email, so the emails due are asked for.
    expect(calls).toEqual([
      { name: "move_up", args: { p_event: "e1", p_player: "u3" } },
      { name: "fn:emails-due", args: {} },
    ]);
  });

  it("says the line changed on another phone when they no longer wait", async () => {
    const { client, calls } = clientAnswering({ data: { moved: false, over_the_limit: false, waiting_ahead: 0 }, error: null });
    await expect(supabaseOrganize(client).moveUp!("e1", "u3")).rejects.toBeInstanceOf(StaleError);
    // Nobody moved, so no email is asked for.
    expect(calls.map((call) => call.name)).toEqual(["move_up"]);
  });

  it("passes the database's refusal on: a player, or a night that has started", async () => {
    const refused = { code: "22023", message: "the night has started: check them in instead" };
    const { client } = clientAnswering({ data: null, error: refused });
    await expect(supabaseOrganize(client).moveUp!("e1", "u3")).rejects.toEqual(refused);
  });
});

describe("putting a player's report back, for Undo after a result on a reported row", () => {
  it("asks settle-result to, naming the game and the result this organizer set: the report itself is the database's", async () => {
    const fake = fakeClient(() => changed());
    await supabaseOrganize(fake.client).restoreReport("g3", "0-1");
    expect(fake.calls).toEqual([{ table: "fn:settle-result", steps: [["invoke", { action: "restore", gameId: "g3", result: "0-1" }]] }]);
  });

  it("says the game changed when the database puts nothing back", async () => {
    await expect(supabaseOrganize(fakeClient(() => changed(false)).client).restoreReport("g3", "0-1")).rejects.toBeInstanceOf(StaleError);
  });

  it("passes the database's refusal on: someone who is not an organizer any more", async () => {
    const refused = { code: "42501", message: "only an organizer or an admin puts a report back" };
    await expect(supabaseOrganize(fakeClient(() => ({ data: null, error: refused })).client).restoreReport("g3", "0-1")).rejects.toMatchObject(refused);
  });
});

describe("swapping two players' boards", () => {
  const clientAnswering = (answer: { data: unknown; error: unknown }) => {
    const calls: { name: string; args: unknown }[] = [];
    const client = {
      rpc: (name: string, args: unknown) => {
        calls.push({ name, args });
        return Promise.resolve(answer);
      },
    } as unknown as SupabaseClient<Database>;
    return { client, calls };
  };
  const ana = { gameId: "g1", userId: "u-ana" };
  const dee = { gameId: "g2", userId: "u-dee" };

  it("asks the database to, naming each player on the game the screen saw them on", async () => {
    const { client, calls } = clientAnswering({ data: { swapped: true, flipped: false }, error: null });
    await supabaseOrganize(client).swapPlayers!(ana, dee);
    expect(calls).toEqual([{ name: "swap_players", args: { p_first_game: "g1", p_first: "u-ana", p_second_game: "g2", p_second: "u-dee" } }]);
  });

  it.each(["FSC01", "FSC02", "FSC03", "FSC04"])("says the boards changed when the database refuses with %s", async (code) => {
    const { client } = clientAnswering({ data: null, error: { code, message: "board 2 has started" } });
    await expect(supabaseOrganize(client).swapPlayers!(ana, dee)).rejects.toBeInstanceOf(StaleError);
  });

  it("passes any other refusal on: someone who is not an organizer any more", async () => {
    const refused = { code: "42501", message: "only an organizer or an admin can swap players" };
    const { client } = clientAnswering({ data: null, error: refused });
    await expect(supabaseOrganize(client).swapPlayers!(ana, dee)).rejects.toEqual(refused);
  });
});

describe("keeping a disputed result with It stands", () => {
  it("asks settle-result to say it stands, which settles the dispute as the organizer", async () => {
    const fake = fakeClient(() => changed());
    await supabaseOrganize(fake.client).settleDispute("g3");
    expect(fake.calls).toEqual([{ table: "fn:settle-result", steps: [["invoke", { action: "stands", gameId: "g3" }]] }]);
  });

  it("takes a dispute settled on another phone first as done", async () => {
    await expect(supabaseOrganize(fakeClient(() => changed(false)).client).settleDispute("g3")).resolves.toBeUndefined();
  });

  it("passes the database's refusal on", async () => {
    const refused = { code: "42501", message: "only an organizer or an admin settles a dispute" };
    await expect(supabaseOrganize(fakeClient(() => ({ data: null, error: refused })).client).settleDispute("g3")).rejects.toMatchObject(refused);
  });
});

describe("who is on their first night, for the check-in list", () => {
  it("asks the came-back board's function about the nights starting at this one's instant, and keeps this night's", async () => {
    const calls: { name: string; args: unknown }[] = [];
    const client = {
      rpc: (name: string, args: unknown) => {
        calls.push({ name, args });
        return Promise.resolve({
          data: [
            { event_id: "e2", player_id: "u-wes" },
            { event_id: "e2", player_id: "u-ana" },
            // Another night that starts at the same instant: not this one's.
            { event_id: "e9", player_id: "u-zed" },
          ],
          error: null,
        });
      },
    } as unknown as SupabaseClient<Database>;
    const ids = await supabaseOrganize(client).firstNights!({ id: "e2", startsAt: "2026-11-21T00:00:00+00:00" });
    expect([...ids].sort()).toEqual(["u-ana", "u-wes"]);
    expect(calls).toEqual([
      { name: "came_back_first_timers", args: { p_from: "2026-11-21T00:00:00.000Z", p_before: "2026-11-21T00:00:00.001Z" } },
    ]);
  });

  it("passes the database's refusal on", async () => {
    const client = {
      rpc: () => Promise.resolve({ data: null, error: { code: "42501", message: "refused" } }),
    } as unknown as SupabaseClient<Database>;
    await expect(supabaseOrganize(client).firstNights!({ id: "e2", startsAt: "2026-11-21T00:00:00Z" })).rejects.toMatchObject({ code: "42501" });
  });
});

describe("whether the caller is still an organizer", () => {
  it("asks the database's is_organizer(), whatever the app's copy of the role says", async () => {
    const calls: string[] = [];
    const answering = (data: boolean) =>
      ({
        rpc: (name: string) => {
          calls.push(name);
          return Promise.resolve({ data, error: null });
        },
      }) as unknown as SupabaseClient<Database>;
    await expect(supabaseOrganize(answering(false)).stillOrganizer!()).resolves.toBe(false);
    await expect(supabaseOrganize(answering(true)).stillOrganizer!()).resolves.toBe(true);
    expect(calls).toEqual(["is_organizer", "is_organizer"]);
  });

  it("passes a failure to ask on", async () => {
    const client = { rpc: () => Promise.resolve({ data: null, error: { message: "offline" } }) } as unknown as SupabaseClient<Database>;
    await expect(supabaseOrganize(client).stillOrganizer!()).rejects.toMatchObject({ message: "offline" });
  });
});

describe("an organizer renames a player", () => {
  it("changes only that player's row, if it is no placeholder, with no look of its own first", async () => {
    const fake = fakeClient(() => ({ data: [{ id: "u5" }], error: null }));
    await supabaseOrganize(fake.client).renamePlayer!("u5", "Bo 100%_Li");
    // The database tells names apart by name_key(), which no filter here can match.
    expect(fake.calls).toEqual([
      { table: "profiles", steps: [["update", { display_name: "Bo 100%_Li" }], ["eq", "id", "u5"], ["is", "removed_at", null], ["select", "id"]] },
    ]);
  });

  it("throws NameTakenError when the database finds a member on it, and StaleError when no row changed", async () => {
    const taken = fakeClient(() => ({ data: null, error: { code: "23505", message: "Someone else here already goes by that name." } }));
    await expect(supabaseOrganize(taken.client).renamePlayer!("u5", "Ada Silva")).rejects.toBeInstanceOf(NameTakenError);
    expect(taken.calls).toHaveLength(1);
    const gone = fakeClient(() => ({ data: [], error: null }));
    await expect(supabaseOrganize(gone.client).renamePlayer!("u5", "Ada Silva")).rejects.toBeInstanceOf(StaleError);
  });
});

describe("a casual night and the next round by itself", () => {
  const casual: NightFields = { ...fields, format: "casual", seasonId: null };

  it("saves a new casual night with no rounds in its settings", async () => {
    const fake = fakeClient(() => ({ data: { eventId: "e7", changed: true }, error: null }));
    expect(await supabaseOrganize(fake.client).createNight(casual)).toBe("e7");
    expect((has(fake.calls[0]!.steps, "invoke")?.[1] as { night: object }).night).toMatchObject({ format: "casual", settings: {}, season_id: null, auto_rounds: true });
  });

  it("takes the rounds out of a night's settings when it becomes casual, and keeps the rest", async () => {
    const fake = fakeClient((table) => (table === "fn:save-night" ? changed() : { data: { settings: { rounds: 5, note: "kept" } }, error: null }));
    await supabaseOrganize(fake.client).updateNight("e1", casual);
    const update = fake.calls.find((call) => call.table === "fn:save-night");
    const changes = (has(update!.steps, "invoke")?.[1] as { changes: { settings: object } }).changes;
    expect(changes).toMatchObject({ format: "casual", settings: { note: "kept" } });
    expect(changes.settings).not.toHaveProperty("rounds");
  });

  it("saves a Swiss night's setting to pair rounds by hand", async () => {
    const fake = fakeClient(() => ({ data: { eventId: "e8", changed: true }, error: null }));
    await supabaseOrganize(fake.client).createNight({ ...fields, autoRounds: false });
    expect((has(fake.calls[0]!.steps, "invoke")?.[1] as { night: object }).night).toMatchObject({ format: "swiss", auto_rounds: false });
  });

  const rpcClient = (answer: { data: unknown; error: unknown }) => {
    const calls: { name: string; args: unknown }[] = [];
    const client = {
      rpc: (name: string, args: unknown) => {
        calls.push({ name, args });
        return Promise.resolve(answer);
      },
    } as unknown as SupabaseClient<Database>;
    return { client, calls };
  };

  // Through the casual-night function, which writes as the organizer.
  it("pairs and closes a casual night through the casual-night function", async () => {
    const fake = fakeClient(() => ({ data: { eventId: "e1", changed: true }, error: null }));
    const store = supabaseOrganize(fake.client);
    await store.pairCasualNight!("e1");
    await store.closeCasualNight!("e1");
    expect(fake.calls).toEqual([
      { table: "fn:casual-night", steps: [["invoke", { eventId: "e1", action: "pair" }]] },
      { table: "fn:casual-night", steps: [["invoke", { eventId: "e1", action: "close" }]] },
    ]);
  });

  // An organizer's taps at a meetup that keeps finding games go to the meetup's room.
  /** A Worker that answers `tap`, or refuses with `refuse`, and keeps what it was asked. */
  function fakeRooms(tap: string | null = "e1.t1", refuse?: Error) {
    const asked: unknown[] = [];
    const answer = <T,>(value: T) => (refuse ? Promise.reject(refuse) : Promise.resolve(value));
    const rooms: RoomClient = {
      read: () => answer(null),
      tap: (eventId, call) => {
        asked.push({ tap: eventId, ...call });
        return answer(tap);
      },
      undo: (tapId) => {
        asked.push({ undo: tapId });
        return answer(undefined);
      },
      sync: (eventId) => {
        asked.push({ sync: eventId });
        return answer(undefined);
      },
      watch: () => () => undefined,
    };
    return { rooms, asked };
  }

  it("sends each of an organizer's taps to the room, and answers the tap's id", async () => {
    const worker = fakeRooms();
    const store = supabaseOrganize(fakeClient(() => ({ data: null, error: null })).client, worker.rooms);
    expect(await store.roomTap!("e1", { kind: "seat", board: 7, playerId: "u2", withId: "u5" })).toBe("e1.t1");
    await store.roomTap!("e1", { kind: "end", gameId: "g3" });
    await store.roomTap!("e1", { kind: "find_for", playerId: "u4" });
    await store.roomTap!("e1", { kind: "mark", board: 14 });
    await store.takeBackRoomTap!("e1", "e1.t1");
    expect(worker.asked).toEqual([
      { tap: "e1", kind: "seat", board: 7, playerId: "u2", withId: "u5" },
      { tap: "e1", kind: "end", gameId: "g3" },
      { tap: "e1", kind: "find_for", playerId: "u4" },
      { tap: "e1", kind: "mark", board: 14 },
      { undo: "e1.t1" },
    ]);
  });

  it("answers null for a tap that changed nothing", async () => {
    const store = supabaseOrganize(fakeClient(() => ({ data: null, error: null })).client, fakeRooms(null).rooms);
    expect(await store.roomTap!("e1", { kind: "drop", playerId: "u2" })).toBeNull();
  });

  it("says the room moved when the room refuses a tap or its Undo for that, and passes anything else on", async () => {
    const client = fakeClient(() => ({ data: null, error: null })).client;
    for (const code of ["FSK03", "FSK04", "FSK05", "FSK07"]) {
      const store = supabaseOrganize(client, fakeRooms(null, new RoomRefusedError(code)).rooms);
      await expect(store.roomTap!("e1", { kind: "free", board: 3 })).rejects.toBeInstanceOf(StaleError);
      await expect(store.takeBackRoomTap!("e1", "e1.t1")).rejects.toBeInstanceOf(StaleError);
    }
    const refused = new RoomRefusedError("42501");
    await expect(supabaseOrganize(client, fakeRooms(null, refused).rooms).roomTap!("e1", { kind: "free", board: 3 })).rejects.toBe(refused);
  });

  it("has no taps where the club runs no meetup rooms", () => {
    const store = supabaseOrganize(fakeClient(() => ({ data: null, error: null })).client);
    expect("roomTap" in store).toBe(false);
    expect("takeBackRoomTap" in store).toBe(false);
  });

  it("tells the room when a social meetup is paired or closed, whether or not the room answers", async () => {
    const worker = fakeRooms();
    const store = supabaseOrganize(fakeClient(() => ({ data: { eventId: "e1", changed: true }, error: null })).client, worker.rooms);
    await store.pairCasualNight!("e1");
    await store.closeCasualNight!("e1");
    expect(worker.asked).toEqual([{ sync: "e1" }, { sync: "e1" }]);
    const down = supabaseOrganize(fakeClient(() => ({ data: { eventId: "e1", changed: true }, error: null })).client, fakeRooms(null, new Error("offline")).rooms);
    await expect(down.pairCasualNight!("e1")).resolves.toBeUndefined();
  });

  it("passes the database's refusal on, with its code", async () => {
    const refused = { code: "FSK02", message: "a casual meetup needs two players checked in to pair (it has 1)" };
    const fake = fakeClient(() => ({ data: null, error: refused }));
    await expect(supabaseOrganize(fake.client).pairCasualNight!("e1")).rejects.toMatchObject(refused);
    await expect(supabaseOrganize(fake.client).closeCasualNight!("e1")).rejects.toMatchObject(refused);
  });

  it("holds one section's next round through hold_section_round(), which answers false when it changed nothing", async () => {
    const { client, calls } = rpcClient({ data: true, error: null });
    await supabaseOrganize(client).holdNextRound!("e1", true, 2);
    expect(calls).toEqual([{ name: "hold_section_round", args: { p_event: "e1", p_section: 2, p_held: true } }]);
    const kept = rpcClient({ data: false, error: null });
    await expect(supabaseOrganize(kept.client).holdNextRound!("e1", false, 1)).rejects.toBeInstanceOf(StaleError);
    const refused = { code: "22023", message: "name section 1 or 2, and whether to hold it" };
    await expect(supabaseOrganize(rpcClient({ data: null, error: refused }).client).holdNextRound!("e1", true, 1)).rejects.toEqual(refused);
  });

  it("holds the next round, and lets it go, on an open night only", async () => {
    const fake = fakeClient(() => ({ data: [{ id: "e1" }], error: null }));
    await supabaseOrganize(fake.client).holdNextRound!("e1", true);
    await supabaseOrganize(fake.client).holdNextRound!("e1", false);
    expect(fake.calls.map((call) => has(call.steps, "update")?.[1])).toEqual([{ next_round_held: true }, { next_round_held: false }]);
    expect(fake.calls[0]!.steps.filter(([step]) => step === "eq")).toEqual([
      ["eq", "id", "e1"],
      ["eq", "status", "open"],
    ]);
    const gone = fakeClient(() => ({ data: [], error: null }));
    await expect(supabaseOrganize(gone.client).holdNextRound!("e1", true)).rejects.toBeInstanceOf(StaleError);
  });
});
