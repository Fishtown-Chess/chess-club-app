// Requested byes as the app reads them: the board, the player's own round, the
// table, what a player may ask for, and the Supabase store's two calls.
import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { tableIsBehind } from "../organize/organize";
import { outcomeOf, outcomeWords } from "../profile/history";
import {
  ByeRefusedError,
  byeChoices,
  byeRefusedNote,
  isRequestedBye,
  nightStandings,
  resultLabel,
  tableHasStarted,
  waitingByes,
  yourRound,
  type Attendee,
  type Board,
  type Night,
  type Round,
  type Tonight,
} from "./events";
import { supabaseEvents } from "./supabase-events";

const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: null,
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
};
const person = (userId: string): Attendee => ({ userId, displayName: userId.toUpperCase(), rating: null, signedUp: true, checkedIn: true });
const board = (n: number, white: string, black: string | null, result: Board["result"]): Board => ({
  board: n,
  gameId: `g${n}-${white}`,
  white: { userId: white, displayName: white.toUpperCase(), rating: null },
  black: black === null ? null : { userId: black, displayName: black.toUpperCase(), rating: null },
  result,
  status: "final",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
// Round 1 of five players: a beat b, c drew d, e sat out by request. Nobody had the odd-room bye.
const round1: Round = { number: 1, boards: [board(1, "a", "b", "1-0"), board(2, "c", "d", "1/2-1/2"), board(3, "e", null, "1/2-1/2")] };
const tonight = (rounds: Round[], byeRequests = [{ userId: "e", round: 1 }], more: Partial<Tonight> = {}): Tonight => ({
  night,
  attendees: ["a", "b", "c", "d", "e"].map(person),
  rounds,
  final: null,
  byeRequests,
  ...more,
});
/** A night read by a store that does not read requested byes. */
const unread: Tonight = { night, attendees: ["a", "b", "c", "d", "e"].map(person), rounds: [], final: null };

describe("a requested bye on a board", () => {
  it("is a board with no Black worth nothing; the odd-room bye is a full point", () => {
    expect(isRequestedBye(round1.boards[2]!)).toBe(true);
    expect(isRequestedBye(board(3, "e", null, "+/-"))).toBe(false);
    expect(isRequestedBye(round1.boards[1]!)).toBe(false);
    expect(resultLabel(round1.boards[2]!)).toBe("Sat out");
    expect(resultLabel(board(3, "e", null, "+/-"))).toBe("Bye");
  });

  it("is the player's own round as a requested bye, not the odd-room one", () => {
    expect(yourRound(tonight([round1]), "e")).toEqual({ kind: "requested-bye", round: 1, board: 3 });
    const odd: Round = { number: 1, boards: [board(1, "a", "b", "1-0"), board(2, "e", null, "+/-")] };
    expect(yourRound(tonight([odd]), "e")).toEqual({ kind: "bye", round: 1, board: 2 });
  });

  it("counts nothing in the night's table, marks the round, and does not start the table by itself", () => {
    const rows = nightStandings(tonight([round1]));
    const e = rows.find((row) => row.userId === "e")!;
    expect([e.points, e.rounds]).toEqual([0, ["requested-bye"]]);
    // A table with only byes in it says nothing yet.
    const onlyByes: Round = { number: 1, boards: [board(1, "a", "b", null), board(2, "e", null, "1/2-1/2"), board(3, "c", null, "+/-")] };
    expect(tableHasStarted(nightStandings(tonight([{ ...onlyByes, boards: onlyByes.boards.map((b) => (b.black ? { ...b, status: "pending" } : b)) }])))).toBe(false);
    expect(tableHasStarted(rows)).toBe(true);
  });

  it("adds nothing to a closed night's table, so the check that the table is behind its games still holds", () => {
    const written = [
      { userId: "a", place: 1, gamePoints: 1, seasonPoints: 10 },
      { userId: "c", place: 2, gamePoints: 0.5, seasonPoints: 6 },
      { userId: "d", place: 2, gamePoints: 0.5, seasonPoints: 6 },
      { userId: "e", place: 4, gamePoints: 0, seasonPoints: 0 },
      { userId: "b", place: 5, gamePoints: 0, seasonPoints: 2 },
    ];
    const closed = { ...tonight([round1]), night: { ...night, status: "closed" as const }, final: written };
    expect(tableIsBehind(closed)).toBe(false);
    // Had it been read as the half point it once was, the table would look behind.
    expect(tableIsBehind({ ...closed, final: written.map((row) => (row.userId === "e" ? { ...row, gamePoints: 0.5 } : row)) })).toBe(true);
  });

  it("reads in a player's game history as a bye they asked for", () => {
    const game = { result: "1/2-1/2" as const, colour: "white" as const, opponent: null, kind: "regular" as const };
    expect(outcomeOf(game)).toBe("requested-bye");
    expect(outcomeWords(game)).toBe("Bye, by request");
    expect(outcomeOf({ ...game, result: "+/-" })).toBe("bye");
  });
});

describe("what a player may ask for (no limits)", () => {
  it("lists every round not yet paired, the last included, and the requests waiting", () => {
    const before = tonight([], []);
    expect(byeChoices(before, "a")).toEqual({ waiting: [], open: [1, 2, 3, 4, 5] });
    const asked = tonight([], [{ userId: "a", round: 3 }]);
    expect(byeChoices(asked, "a")).toEqual({ waiting: [{ userId: "a", round: 3 }], open: [1, 2, 4, 5] });
    expect(byeChoices(asked, "b").open).toEqual([1, 2, 3, 4, 5]);
    // As many as the player likes.
    const two = tonight([], [{ userId: "a", round: 3 }, { userId: "a", round: 5 }]);
    expect(byeChoices(two, "a")).toEqual({ waiting: [{ userId: "a", round: 3 }, { userId: "a", round: 5 }], open: [1, 2, 4] });
  });

  it("does not let a bye already sat out, or the odd-room bye, stop another", () => {
    expect(byeChoices(tonight([round1]), "e")).toEqual({ waiting: [], open: [2, 3, 4, 5] });
    const odd: Round = { number: 1, boards: [board(1, "a", "b", "1-0"), board(2, "e", null, "+/-")] };
    expect(byeChoices(tonight([odd], []), "e").open).toEqual([2, 3, 4, 5]);
  });

  it("offers nothing to someone not checked in, on a night that is not open, or on one whose rounds are not known", () => {
    const left = tonight([], [], { attendees: [{ ...person("a"), checkedIn: false }] });
    expect(byeChoices(left, "a").open).toEqual([]);
    expect(byeChoices(tonight([], [], { night: { ...night, status: "closed" } }), "a").open).toEqual([]);
    expect(byeChoices(tonight([], [], { night: { ...night, rounds: null } }), "a").open).toEqual([]);
    expect(byeChoices(unread, "a").open).toEqual([1, 2, 3, 4, 5]);
  });

  it("offers the rounds left late in the night too: there is no first-half line", () => {
    const later = (number: number): Round => ({ number, boards: [board(1, "a", "b", "1-0"), board(2, "c", "d", "1-0")] });
    const three = tonight([round1, later(2), later(3)], []);
    expect(byeChoices(three, "a")).toEqual({ waiting: [], open: [4, 5] });
    expect(byeChoices(tonight([round1, later(2), later(3)], [{ userId: "a", round: 4 }]), "a")).toEqual({ waiting: [{ userId: "a", round: 4 }], open: [5] });
  });

  it("keeps the requests still waiting, by round, and leaves those whose round is paired", () => {
    const requests = [
      { userId: "b", round: 4 },
      { userId: "e", round: 1 },
      { userId: "a", round: 2 },
    ];
    expect(waitingByes(tonight([round1], requests))).toEqual([
      { userId: "a", round: 2 },
      { userId: "b", round: 4 },
    ]);
    expect(waitingByes(unread)).toEqual([]);
  });

  it("says what each refusal means", () => {
    expect(byeRefusedNote("round-paired", 3)).toBe("Round 3 was paired before that got there, so it stands as paired.");
    expect(byeRefusedNote("not-a-bye-round", 6)).toBe("Round 6 isn't one of today's rounds.");
    expect(byeRefusedNote("not-checked-in", 2)).toBe("A bye is for someone checked in. Check in first.");
    expect(byeRefusedNote("not-open", 2)).toBe("The meetup isn't open, so nobody can ask for a bye.");
    const refused = new ByeRefusedError("round-paired", 3);
    expect([refused.name, refused.reason, refused.round, refused.message]).toEqual(["ByeRefusedError", "round-paired", 3, "The bye was refused."]);
  });
});

describe("the Supabase store's requested byes", () => {
  // The signed-in person is u1: their own bye is the browser's call, and anyone else's is an
  // organizer's tap, through the round-taps function.
  function client(answer: { error: { code: string; message: string } | null }) {
    const rpc = vi.fn(() => Promise.resolve({ data: null, ...answer }));
    const invoke = vi.fn<(name: string, options: { body: unknown }) => Promise<{ data: unknown; error: unknown }>>(() => {
      if (!answer.error) return Promise.resolve({ data: { changed: true }, error: null });
      if (answer.error.code === "") return Promise.resolve({ data: null, error: new FunctionsFetchError(answer.error.message) });
      const body = JSON.stringify({ error: "refused", sqlState: answer.error.code, message: answer.error.message });
      return Promise.resolve({ data: null, error: new FunctionsHttpError(new Response(body, { status: 409 })) });
    });
    const auth = { getSession: () => Promise.resolve({ data: { session: { user: { id: "u1" } } }, error: null }) };
    return { rpc, invoke, events: supabaseEvents({ rpc, auth, functions: { invoke } } as unknown as SupabaseClient<Database>) };
  }

  it("asks and takes back the player's own through the two database functions, naming the player", async () => {
    const { rpc, invoke, events } = client({ error: null });
    await events.requestBye!("n1", "u1", 3);
    await events.withdrawBye!("n1", "u1", 3);
    expect(rpc.mock.calls).toEqual([
      ["request_bye", { p_event: "n1", p_round: 3, p_player: "u1" }],
      ["withdraw_bye", { p_event: "n1", p_round: 3, p_player: "u1" }],
    ]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("asks and takes back somebody else's, an organizer's tap, through the round-taps function", async () => {
    const { rpc, invoke, events } = client({ error: null });
    await events.requestBye!("n1", "u2", 3);
    await events.withdrawBye!("n1", "u2", 3);
    expect(invoke.mock.calls).toEqual([
      ["round-taps", { body: { action: "bye", eventId: "n1", userId: "u2", round: 3 } }],
      ["round-taps", { body: { action: "bye-back", eventId: "n1", userId: "u2", round: 3 } }],
    ]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("turns the database's refusals into what they mean, with the round, whoever the bye is for", async () => {
    for (const player of ["u1", "u2"]) {
      for (const [code, reason] of [
        ["FSC03", "round-paired"],
        ["FSC04", "not-open"],
        ["FSC08", "not-checked-in"],
      ] as const) {
        const { events } = client({ error: { code, message: "no" } });
        const refused = await events.requestBye!("n1", player, 2).catch((error: unknown) => error);
        expect(refused).toBeInstanceOf(ByeRefusedError);
        expect([(refused as ByeRefusedError).reason, (refused as ByeRefusedError).round]).toEqual([reason, 2]);
      }
      const { events } = client({ error: { code: "FSC03", message: "round 2 is paired already" } });
      await expect(events.withdrawBye!("n1", player, 2)).rejects.toBeInstanceOf(ByeRefusedError);
    }
  });

  it("passes anything else on as it is: not allowed, or no answer", async () => {
    const { events } = client({ error: { code: "42501", message: "only an organizer" } });
    const error = await events.requestBye!("n1", "u2", 2).catch((thrown: unknown) => thrown);
    expect(error).not.toBeInstanceOf(ByeRefusedError);
    expect(error).toMatchObject({ code: "42501" });
    const offline = client({ error: { code: "", message: "Failed to fetch" } });
    await expect(offline.events.withdrawBye!("n1", "u1", 2)).rejects.toMatchObject({ message: "Failed to fetch" });
    // Through the function, no answer is said as the functions say it.
    await expect(offline.events.withdrawBye!("n1", "u2", 2)).rejects.toMatchObject({ code: "unreachable" });
  });
});
