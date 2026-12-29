import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { TurnTakenError } from "./feedback";
import { supabaseFeedback } from "./supabase-feedback";

type Step = [string, ...unknown[]];
type Answer = { data: unknown; error: unknown };

/**
 * A stand-in for the Supabase client, as in supabase-people.test.ts: each awaited chain is recorded
 * and answered. A call to a database function is recorded under "rpc:" and its name.
 */
function fakeClient(answer: (what: string, steps: Step[]) => Answer = () => ({ data: [], error: null })) {
  const calls: { what: string; steps: Step[] }[] = [];
  const chain = (what: string, steps: Step[]): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            calls.push({ what, steps });
            const result = answer(what, steps);
            return (resolve: (value: Answer) => void) => resolve(result);
          }
          return (...args: unknown[]) => chain(what, [...steps, [String(prop), ...args]]);
        },
      },
    );
  const client = {
    from: (table: string) => chain(table, []),
    rpc: (name: string, args?: unknown) => chain(`rpc:${name}`, args === undefined ? [] : [["args", args]]),
  } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const ELLIE = "a0000000-0000-4000-8000-000000000020";
const NIGHT = "c0000000-0000-4000-8000-000000000004";
const refusal = (code: string) => ({ data: null, error: { code, message: "refused" } });

describe("supabaseFeedback, for a player", () => {
  it("asks the database which night is due, and nothing else: the club's note is not read any more", async () => {
    const fake = fakeClient(() => ({ data: [{ event_id: NIGHT, name: "Swiss night 4", starts_at: "2026-11-15T21:00:00Z" }], error: null }));
    await expect(supabaseFeedback(fake.client).loadHome(ELLIE)).resolves.toEqual({
      ask: { eventId: NIGHT, name: "Swiss night 4", startsAt: "2026-11-15T21:00:00Z" },
    });
    expect(fake.calls.map((call) => call.what)).toEqual(["rpc:night_feedback_due"]);
  });

  it("has nothing to ask when no night is due", async () => {
    const fake = fakeClient(() => ({ data: [], error: null }));
    await expect(supabaseFeedback(fake.client).loadHome(ELLIE)).resolves.toEqual({ ask: null });
  });

  it("passes on a failure to read it", async () => {
    const fake = fakeClient(() => ({ data: null, error: new Error("offline") }));
    await expect(supabaseFeedback(fake.client).loadHome(ELLIE)).rejects.toThrow("offline");
  });

  it("answers through the database's function, which stores no player, and hands back the key for the line", async () => {
    const fake = fakeClient(() => ({ data: "answer-key", error: null }));
    await expect(supabaseFeedback(fake.client).answer(NIGHT, "not_great")).resolves.toBe("answer-key");
    expect(fake.calls).toEqual([{ what: "rpc:answer_night_feedback", steps: [["args", { p_event: NIGHT, p_choice: "not_great" }]] }]);
  });

  it("reads a second turn as the turn being taken, not as a failure", async () => {
    const fake = fakeClient(() => refusal("23505"));
    await expect(supabaseFeedback(fake.client).answer(NIGHT, "great")).rejects.toBeInstanceOf(TurnTakenError);
    await expect(supabaseFeedback(fake.client).skip(NIGHT)).rejects.toBeInstanceOf(TurnTakenError);
  });

  it("passes on any other refusal: a night the player was not in, or no connection", async () => {
    const fake = fakeClient(() => refusal("42501"));
    await expect(supabaseFeedback(fake.client).answer(NIGHT, "great")).rejects.toMatchObject({ code: "42501" });
    await expect(supabaseFeedback(fake.client).skip(NIGHT)).rejects.toMatchObject({ code: "42501" });
  });

  it("adds the line with the key, and skips through the function", async () => {
    const fake = fakeClient(() => ({ data: null, error: null }));
    const store = supabaseFeedback(fake.client);
    await store.addLine("answer-key", "More clocks.");
    await store.skip(NIGHT);
    expect(fake.calls).toEqual([
      { what: "rpc:add_night_feedback_line", steps: [["args", { p_answer: "answer-key", p_line: "More clocks." }]] },
      { what: "rpc:skip_night_feedback", steps: [["args", { p_event: NIGHT }]] },
    ]);
  });

  it("passes on a refused line", async () => {
    const fake = fakeClient(() => refusal("P0002"));
    await expect(supabaseFeedback(fake.client).addLine("answer-key", "More clocks.")).rejects.toMatchObject({ code: "P0002" });
  });

});

describe("supabaseFeedback, for an organizer", () => {
  it("reads the closed nights, newest first, with each night's answers and how many played", async () => {
    const fake = fakeClient((what) => {
      if (what === "events") {
        return {
          data: [
            { id: "n3", name: "Social meetup", starts_at: "2026-11-29T00:00:00Z", format: "casual" },
            { id: "n2", name: "Swiss night 2", starts_at: "2026-11-22T00:00:00Z", format: "swiss" },
            { id: "n1", name: "Swiss night 1", starts_at: "2026-11-15T00:00:00Z", format: "swiss" },
          ],
          error: null,
        };
      }
      if (what === "night_feedback") {
        return {
          data: [
            { event_id: "n1", choice: "great", comment: null },
            { event_id: "n1", choice: "fine", comment: "More clocks." },
          ],
          error: null,
        };
      }
      if (what === "rounds") {
        // Ana had two games and Cy waits alone on a board: three players were given a game.
        const games = [
          { white_id: "ana", black_id: "bo" },
          { white_id: "dee", black_id: "ana" },
          { white_id: "cy", black_id: null },
        ];
        return { data: [{ event_id: "n3", games }], error: null };
      }
      return { data: [{ event_id: "n1" }, { event_id: "n1" }, { event_id: "n1" }, { event_id: "n2" }], error: null };
    });
    await expect(supabaseFeedback(fake.client).loadAnswers()).resolves.toEqual([
      { night: { id: "n3", name: "Social meetup", startsAt: "2026-11-29T00:00:00Z" }, played: 3, answers: [] },
      { night: { id: "n2", name: "Swiss night 2", startsAt: "2026-11-22T00:00:00Z" }, played: 1, answers: [] },
      {
        night: { id: "n1", name: "Swiss night 1", startsAt: "2026-11-15T00:00:00Z" },
        played: 3,
        answers: [
          { choice: "great", comment: null },
          { choice: "fine", comment: "More clocks." },
        ],
      },
    ]);
    expect(fake.calls.find((call) => call.what === "events")?.steps).toEqual([
      ["select", "id, name, starts_at, format"],
      ["eq", "status", "closed"],
      ["order", "starts_at", { ascending: false }],
      ["limit", 12],
    ]);
    // The three columns an organizer may read. Asking for the row's id, or for every column, is refused.
    expect(fake.calls.find((call) => call.what === "night_feedback")?.steps).toEqual([
      ["select", "event_id, choice, comment"],
      ["in", "event_id", ["n3", "n2", "n1"]],
    ]);
    // A social meetup has no results, so its players are read from its boards, and only its.
    expect(fake.calls.find((call) => call.what === "rounds")?.steps).toEqual([
      ["select", "event_id, games(white_id, black_id)"],
      ["in", "event_id", ["n3"]],
    ]);
  });

  it("asks for no answers when no night has closed", async () => {
    const fake = fakeClient(() => ({ data: [], error: null }));
    await expect(supabaseFeedback(fake.client).loadAnswers()).resolves.toEqual([]);
    expect(fake.calls).toHaveLength(1);
  });

  it("passes on a failure to read the answers", async () => {
    const fake = fakeClient((what) =>
      what === "events" ? { data: [{ id: "n1", name: "Swiss night 1", starts_at: "2026-11-15T00:00:00Z" }], error: null } : refusal("42501"),
    );
    await expect(supabaseFeedback(fake.client).loadAnswers()).rejects.toMatchObject({ code: "42501" });
  });

});
