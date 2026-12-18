import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { FunctionError, type NightStatus } from "./functions";
import { supabaseFunctions } from "./supabase-functions";

const EVENT = "c0000000-0000-4000-8000-000000000002";

const status: NightStatus = {
  eventId: EVENT,
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  rounds: 5,
  roundsPaired: 1,
  nextRound: 2,
  checkedIn: 12,
  canPair: false,
  blockers: [{ kind: "unreported", boards: [4] }],
  nextBye: null,
};

/** A stand-in for the Supabase client: just `functions.invoke`, recorded, with one answer. */
function fakeClient(answer: { data: unknown; error: unknown }) {
  const calls: unknown[] = [];
  const client = {
    functions: {
      invoke: (name: string, options: unknown) => {
        calls.push({ name, options });
        return Promise.resolve(answer);
      },
    },
  } as unknown as SupabaseClient<Database>;
  return { client, calls };
}

const httpError = (status: number, body: string) =>
  new FunctionsHttpError(new Response(body, { status, headers: { "Content-Type": "application/json" } }));

async function caught(promise: Promise<unknown>): Promise<FunctionError> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(FunctionError);
  return error as FunctionError;
}

describe("supabaseFunctions", () => {
  it("calls night-status with the night's id and returns its answer", async () => {
    const { client, calls } = fakeClient({ data: status, error: null });
    await expect(supabaseFunctions(client).nightStatus(EVENT)).resolves.toEqual(status);
    expect(calls).toEqual([{ name: "night-status", options: { body: { eventId: EVENT } } }]);
  });

  it("turns a refusal into a FunctionError with the function's code and message", async () => {
    for (const [code, http] of [
      ["not-signed-in", 401],
      ["not-staff", 403],
      ["not-found", 404],
      ["bad-request", 400],
    ] as const) {
      const { client } = fakeClient({ data: null, error: httpError(http, JSON.stringify({ error: code, message: "Why." })) });
      const error = await caught(supabaseFunctions(client).nightStatus(EVENT));
      expect(error.code).toBe(code);
      expect(error.message).toBe("Why.");
    }
  });

  it("calls an answer it does not understand a server error", async () => {
    const odd = fakeClient({ data: null, error: httpError(502, JSON.stringify({ error: "teapot" })) });
    const error = await caught(supabaseFunctions(odd.client).nightStatus(EVENT));
    expect(error.code).toBe("server-error");
    expect(error.message).toBe("The server answered 502.");

    const notJson = fakeClient({ data: null, error: httpError(500, "<html>") });
    const second = await caught(supabaseFunctions(notJson.client).nightStatus(EVENT));
    expect(second.code).toBe("server-error");
    expect(second.message).toBe("The server answered 500.");
  });

  it("says the server could not be reached when no answer came back", async () => {
    const { client } = fakeClient({ data: null, error: new FunctionsFetchError(new TypeError("Failed to fetch")) });
    const error = await caught(supabaseFunctions(client).nightStatus(EVENT));
    expect(error.code).toBe("unreachable");
    expect(error.message).toBe("Could not reach the server. Check the connection and try again.");
  });

  it("pairs and unpairs a round with the night's id and the round's number", async () => {
    const paired = {
      eventId: EVENT,
      created: true,
      round: { id: "r2", number: 2, boards: [{ board: 1, gameId: "g", whiteId: "a", blackId: "b", bye: false, rematch: false }] },
    };
    const pairing = fakeClient({ data: paired, error: null });
    await expect(supabaseFunctions(pairing.client).pairRound(EVENT, 2)).resolves.toEqual(paired);
    expect(pairing.calls).toEqual([{ name: "pair-round", options: { body: { eventId: EVENT, round: 2 } } }]);

    const unpairing = fakeClient({ data: { eventId: EVENT, round: 2, deleted: true }, error: null });
    await expect(supabaseFunctions(unpairing.client).unpairRound(EVENT, 2)).resolves.toEqual({
      eventId: EVENT,
      round: 2,
      deleted: true,
    });
    expect(unpairing.calls).toEqual([{ name: "unpair-round", options: { body: { eventId: EVENT, round: 2 } } }]);
  });

  it("names the section on a night whose sections pair their own rounds", async () => {
    const paired = { eventId: EVENT, created: true, round: { id: "r3", number: 3, section: 2, boards: [] } };
    const pairing = fakeClient({ data: paired, error: null });
    await expect(supabaseFunctions(pairing.client).pairRound(EVENT, 3, { section: 2 })).resolves.toEqual(paired);
    expect(pairing.calls).toEqual([{ name: "pair-round", options: { body: { eventId: EVENT, round: 3, section: 2 } } }]);
    const unpairing = fakeClient({ data: { eventId: EVENT, round: 3, deleted: true, section: 2 }, error: null });
    await expect(supabaseFunctions(unpairing.client).unpairRound(EVENT, 3, 2)).resolves.toEqual({ eventId: EVENT, round: 3, deleted: true, section: 2 });
    expect(unpairing.calls).toEqual([{ name: "unpair-round", options: { body: { eventId: EVENT, round: 3, section: 2 } } }]);
  });

  it("asks pair-round for a round robin only when the organizer chose one", async () => {
    const paired = { eventId: EVENT, created: true, round: { id: "r1", number: 1, pairing: "round_robin", boards: [] } };
    const robin = fakeClient({ data: paired, error: null });
    await expect(supabaseFunctions(robin.client).pairRound(EVENT, 1, { roundRobin: true })).resolves.toEqual(paired);
    expect(robin.calls).toEqual([{ name: "pair-round", options: { body: { eventId: EVENT, round: 1, roundRobin: true } } }]);

    // Not chosen, however that is said: the body is the one a pairing always sent.
    for (const options of [undefined, {}, { roundRobin: false }]) {
      const swiss = fakeClient({ data: paired, error: null });
      await supabaseFunctions(swiss.client).pairRound(EVENT, 1, options);
      expect(swiss.calls).toEqual([{ name: "pair-round", options: { body: { eventId: EVENT, round: 1 } } }]);
    }
  });

  it("hands on what night-status says about a round robin", async () => {
    const offered = { ...status, roundRobin: { state: "offered", players: 6, rounds: 5, bye: null } };
    const { client } = fakeClient({ data: offered, error: null });
    await expect(supabaseFunctions(client).nightStatus(EVENT)).resolves.toEqual(offered);
  });

  it("keeps what a refusal says beyond its message: the blockers, the next round, the boards", async () => {
    const blockers = [{ kind: "unreported", boards: [4] }];
    const { client } = fakeClient({
      data: null,
      error: httpError(409, JSON.stringify({ error: "cannot-pair", message: "Not yet.", blockers, nextRound: 2 })),
    });
    const error = await caught(supabaseFunctions(client).pairRound(EVENT, 2));
    expect(error.code).toBe("cannot-pair");
    expect(error.message).toBe("Not yet.");
    expect(error.details).toEqual({ blockers, nextRound: 2 });

    // Pairing held up by an earlier round's game: the latest round's blockers by board alone, then
    // the earlier round's with its number. And the refusal for a pairing the rules would not make,
    // which has no blockers and a field the screens do not read.
    const withEarlier = [
      { kind: "disputed", boards: [1] },
      { kind: "unreported", round: 1, boards: [3] },
      { kind: "no-show-claim", round: 2, boards: [1, 2] },
    ];
    const held = fakeClient({
      data: null,
      error: httpError(409, JSON.stringify({ error: "cannot-pair", message: "Not yet.", blockers: withEarlier, nextRound: 4 })),
    });
    expect((await caught(supabaseFunctions(held.client).pairRound(EVENT, 4))).details).toEqual({ blockers: withEarlier, nextRound: 4 });
    const refusedByRules = fakeClient({
      data: null,
      error: httpError(
        409,
        JSON.stringify({ error: "cannot-pair", message: "Round 3 cannot be paired: why.", blockers: [], nextRound: 3, problem: "round-unfinished" }),
      ),
    });
    const byRules = await caught(supabaseFunctions(refusedByRules.client).pairRound(EVENT, 3));
    expect([byRules.code, byRules.message, byRules.details]).toEqual(["cannot-pair", "Round 3 cannot be paired: why.", { blockers: [], nextRound: 3 }]);

    for (const code of ["wrong-round", "cannot-unpair", "busy"] as const) {
      const refused = fakeClient({ data: null, error: httpError(409, JSON.stringify({ error: code, message: "No." })) });
      const second = await caught(supabaseFunctions(refused.client).unpairRound(EVENT, 1));
      expect(second.code).toBe(code);
      expect(second.details).toEqual({});
    }
  });

  it("drops what a refusal says when it is not in the shape the screens read, and keeps the rest", async () => {
    const refusing = (extra: Record<string, unknown>) =>
      fakeClient({
        data: null,
        error: httpError(409, JSON.stringify({ error: "cannot-close", message: "Not yet.", ...extra })),
      }).client;
    const malformed = [
      { blockers: "board 2" },
      { blockers: [{ kind: "unreported", round: 1 }] },
      { blockers: [{ kind: "disputed", round: 1, boards: "2" }] },
      { blockers: [{ kind: "disputed", round: "1", boards: [2] }] },
      { blockers: [{ kind: "unreported", round: 0, boards: [2] }] },
      { blockers: [{ kind: "unreported", round: 1.5, boards: [2] }] },
      { blockers: [{ kind: "unreported", round: null, boards: [2] }] },
      { blockers: [{ kind: "unreported", boards: [1] }, { kind: "unreported", round: -1, boards: [3] }] },
      { blockers: [{ kind: "no-show-claim", boards: [2, "3"] }] },
      { blockers: [{ kind: "not-open", status: "gone" }] },
      { blockers: [{ kind: "not-swiss" }] },
      { blockers: [{ kind: "all-rounds-paired" }] },
      { blockers: [{ kind: "too-few-players", checkedIn: "1" }] },
      { blockers: [{ kind: "teapot" }] },
      { blockers: [null] },
      { blockers: [{ kind: "no-rounds" }, { kind: "disputed", round: 1 }] },
      { nextRound: "2", latestRound: null, boards: [1, null], status: 3, scoringRule: {} },
    ];
    for (const extra of malformed) {
      const error = await caught(supabaseFunctions(refusing(extra)).closeNight(EVENT));
      expect([error.code, error.message, error.details]).toEqual(["cannot-close", "Not yet.", {}]);
    }

    const blockers = [
      { kind: "no-rounds" },
      { kind: "not-open", status: "draft" },
      { kind: "not-swiss", format: "ladder" },
      { kind: "all-rounds-paired", rounds: 5 },
      { kind: "too-few-players", checkedIn: 1 },
      { kind: "unreported", boards: [4] },
      { kind: "disputed", round: 2, boards: [1, 3] },
    ];
    const kept = await caught(
      supabaseFunctions(refusing({ blockers, nextRound: null, latestRound: 3, boards: [2], extra: "x" })).closeNight(EVENT),
    );
    expect(kept.details).toEqual({ blockers, nextRound: null, latestRound: 3, boards: [2] });

    const notAnObject = fakeClient({ data: null, error: httpError(409, JSON.stringify(["cannot-close"])) });
    const odd = await caught(supabaseFunctions(notAnObject.client).closeNight(EVENT));
    expect([odd.code, odd.message, odd.details]).toEqual(["server-error", "The server answered 409.", {}]);
  });

  it("closes a night and works its table out again, with the night's id", async () => {
    const closed = { eventId: EVENT, closed: true, rounds: 5, results: [] };
    const closing = fakeClient({ data: closed, error: null });
    await expect(supabaseFunctions(closing.client).closeNight(EVENT)).resolves.toEqual(closed);
    expect(closing.calls).toEqual([{ name: "close-night", options: { body: { eventId: EVENT } } }]);

    const recomputed = { eventId: EVENT, changed: false, rounds: 5, results: [] };
    const recomputing = fakeClient({ data: recomputed, error: null });
    await expect(supabaseFunctions(recomputing.client).recomputeStandings(EVENT)).resolves.toEqual(recomputed);
    expect(recomputing.calls).toEqual([{ name: "recompute-standings", options: { body: { eventId: EVENT } } }]);
  });

  it("keeps what holds a night up, and the scoring rule it does not know", async () => {
    const blockers = [{ kind: "disputed", round: 3, boards: [2] }];
    const held = fakeClient({
      data: null,
      error: httpError(409, JSON.stringify({ error: "cannot-close", message: "Not yet.", blockers })),
    });
    const error = await caught(supabaseFunctions(held.client).closeNight(EVENT));
    expect([error.code, error.details]).toEqual(["cannot-close", { blockers }]);

    const odd = fakeClient({
      data: null,
      error: httpError(409, JSON.stringify({ error: "cannot-close", message: "Unknown.", scoringRule: "ladder_v1" })),
    });
    expect((await caught(supabaseFunctions(odd.client).closeNight(EVENT))).details).toEqual({ scoringRule: "ladder_v1" });

    const open = fakeClient({
      data: null,
      error: httpError(409, JSON.stringify({ error: "cannot-recompute", message: "Open.", status: "open" })),
    });
    const refused = await caught(supabaseFunctions(open.client).recomputeStandings(EVENT));
    expect([refused.code, refused.details]).toEqual(["cannot-recompute", { status: "open" }]);
  });

  it("seats a Ladder night, takes the seating back, and closes it with the armageddon winners", async () => {
    const seated = { eventId: EVENT, created: true, rounds: 3, quads: [] };
    const seat = fakeClient({ data: seated, error: null });
    await expect(supabaseFunctions(seat.client).seatQuads!(EVENT)).resolves.toEqual(seated);
    expect(seat.calls).toEqual([{ name: "seat-quads", options: { body: { eventId: EVENT } } }]);

    const unseat = fakeClient({ data: { eventId: EVENT, deleted: true }, error: null });
    await supabaseFunctions(unseat.client).unseatQuads!(EVENT);
    expect(unseat.calls).toEqual([{ name: "seat-quads", options: { body: { eventId: EVENT, undo: true } } }]);

    const closed = { eventId: EVENT, format: "ladder", closed: true, results: [], ladder: [] };
    const close = fakeClient({ data: closed, error: null });
    const winner = "a0000000-0000-4000-8000-000000000001";
    await expect(supabaseFunctions(close.client).closeLadderNight!(EVENT, [{ quad: 2, winner }])).resolves.toEqual(closed);
    expect(close.calls).toEqual([{ name: "close-night", options: { body: { eventId: EVENT, armageddon: [{ quad: 2, winner }] } } }]);
    // No winners to give: the close asks as a Swiss close does.
    const plain = fakeClient({ data: closed, error: null });
    await supabaseFunctions(plain.client).closeLadderNight!(EVENT, []);
    expect(plain.calls).toEqual([{ name: "close-night", options: { body: { eventId: EVENT } } }]);
  });

  it("keeps a Ladder refusal's blockers and started games, and drops what it doesn't know", async () => {
    const blockers = [
      { kind: "too-few-players", checkedIn: 1 },
      { kind: "another-night-seated", eventId: "e9", name: "Ladder night 1" },
      { kind: "seated" },
      { kind: "not-ladder", format: "swiss" },
    ];
    const seat = fakeClient({ data: null, error: httpError(409, JSON.stringify({ error: "cannot-seat", message: "The quads cannot be seated.", blockers })) });
    const refused = await caught(supabaseFunctions(seat.client).seatQuads!(EVENT));
    expect([refused.code, refused.details]).toEqual(["cannot-seat", { blockers }]);

    const games = [{ round: 1, board: 2 }];
    const unseat = fakeClient({ data: null, error: httpError(409, JSON.stringify({ error: "cannot-unseat", message: "Started.", games })) });
    expect((await caught(supabaseFunctions(unseat.client).unseatQuads!(EVENT))).details).toEqual({ games });

    const tie = [{ kind: "armageddon", quad: 1, tied: ["u1", "u2"] }, { kind: "not-seated" }];
    const close = fakeClient({ data: null, error: httpError(409, JSON.stringify({ error: "cannot-close", message: "Not yet.", blockers: tie })) });
    expect((await caught(supabaseFunctions(close.client).closeLadderNight!(EVENT, []))).details).toEqual({ blockers: tie });

    const odd = fakeClient({
      data: null,
      error: httpError(409, JSON.stringify({ error: "cannot-close", message: "Not yet.", blockers: [{ kind: "armageddon", quad: 0, tied: "u1" }], games: [{ round: "1" }] })),
    });
    expect((await caught(supabaseFunctions(odd.client).closeLadderNight!(EVENT, []))).details).toEqual({});
  });
});
