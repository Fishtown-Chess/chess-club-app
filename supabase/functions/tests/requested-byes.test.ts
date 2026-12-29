// Requested byes, against the local stack: who can ask and take back through
// the API, whole nights of 4 to 9 players with byes asked for before round 1, mid-night, by two
// players for the same round and by the player the odd-room bye would have gone to, a round robin
// night, a bye taken back, asked too late, late in the night, for the last round and more than once,
// a round taken back with a bye in it, and requests racing the organizer's "Pair". A requested bye
// is a zero-point bye with no limits. Every night is checked
// as it goes and closed. Needs `supabase start`.
import { assert, assertEquals } from "@std/assert";
import { createClient } from "@supabase/supabase-js";
import { swissNightResults, type SwissResult, type SwissRound } from "../../../packages/rules/src/index.ts";
import type { Client } from "../_shared/auth.ts";
import {
  call,
  clientAs,
  localStack,
  type Made,
  type Person,
  person,
  reportRound,
  room,
  serviceRole,
  sqlStateOf,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

interface Board {
  board: number;
  gameId: string;
  whiteId: string;
  blackId: string | null;
  bye: boolean;
  requested: boolean;
  rematch: boolean;
}
interface Paired {
  eventId: string;
  created: boolean;
  round: { id: string; number: number; pairing: "swiss" | "round_robin"; boards: Board[] };
}
interface Status {
  canPair: boolean;
  nextRound: number | null;
  checkedIn: number;
  blockers: Record<string, unknown>[];
  nextBye: string | null;
  roundRobin: Record<string, unknown> | null;
  byeRequests: { player: string; round: number }[];
}

async function pairOk(organizer: Person, eventId: string, round: number, roundRobin?: boolean): Promise<Paired> {
  const body = roundRobin === undefined ? { eventId, round } : { eventId, round, roundRobin };
  const answer = await call("pair-round", { token: organizer.token, body });
  assertEquals(answer.status, 200, JSON.stringify(answer.body));
  return answer.body as Paired;
}

async function statusOf(organizer: Person, eventId: string): Promise<Status> {
  const { status, body } = await call("night-status", { token: organizer.token, body: { eventId } });
  assertEquals(status, 200, JSON.stringify(body));
  return body as Status;
}

/** The organizers this file made, by their client: a bye they give somebody else goes through round-taps. */
const organizers = new WeakMap<Client, Person>();

/** An organizer's bye for a player, or taking it back, through round-taps, answered in the shape of the database's own call. */
async function tap(organizer: Person, action: "bye" | "bye-back", eventId: string, round: number, userId: string) {
  const answer = await call("round-taps", { token: organizer.token, body: { action, eventId, userId, round } });
  if (answer.status !== 200) return { data: null, error: { code: sqlStateOf(answer) } };
  const { changed } = answer.body as { changed: boolean };
  return { data: action === "bye" ? { created: changed } : { deleted: changed }, error: null };
}

/**
 * A bye asked for as the app asks: a player's own through request_bye(), with their session, and an
 * organizer's for somebody else through the round-taps function.
 */
async function ask(client: Client, eventId: string, round: number, player?: string) {
  const organizer = organizers.get(client);
  if (organizer && player) return await tap(organizer, "bye", eventId, round, player);
  return await client.rpc("request_bye", { p_event: eventId, p_round: round, ...(player ? { p_player: player } : {}) });
}
async function takeBack(client: Client, eventId: string, round: number, player?: string) {
  const organizer = organizers.get(client);
  if (organizer && player) return await tap(organizer, "bye-back", eventId, round, player);
  return await client.rpc("withdraw_bye", {
    p_event: eventId,
    p_round: round,
    ...(player ? { p_player: player } : {}),
  });
}
async function askOk(client: Client, eventId: string, round: number, player?: string) {
  const { data, error } = await ask(client, eventId, round, player);
  assertEquals(error, null, `asking for round ${round}: ${JSON.stringify(error)}`);
  assertEquals((data as { created: boolean }).created, true);
}

/**
 * Checks a round's boards against who is checked in and who asked to sit it out: everyone playing
 * on exactly one board, nobody who asked on a board, each of them on a requested bye of their own,
 * nobody with both byes, and the odd-room bye exactly when those playing are odd.
 */
function assertRound(paired: Paired, here: readonly string[], sittingOut: readonly string[]) {
  const boards = paired.round.boards;
  const playing = here.filter((id) => !sittingOut.includes(id));
  const seated = boards.filter((b) => !b.requested).flatMap((b) => [b.whiteId, b.blackId]).filter((id) => id !== null);
  assertEquals(
    [...seated].sort(),
    [...playing].sort(),
    `round ${paired.round.number}: everyone playing is seated once`,
  );
  const requested = boards.filter((b) => b.requested);
  assertEquals(
    requested.map((b) => b.whiteId).sort(),
    [...sittingOut].sort(),
    "everyone who asked sits out, and only they",
  );
  assert(requested.every((b) => b.blackId === null && b.bye), "a requested bye has nobody across the board");
  const odd = boards.filter((b) => b.bye && !b.requested);
  assertEquals(odd.length, playing.length % 2, "the odd-room bye exactly when those playing are odd");
  assertEquals(new Set([...seated, ...requested.map((b) => b.whiteId)]).size, here.length, "nobody has two seats");
  assertEquals(boards.map((b) => b.board), boards.map((_, i) => i + 1), "boards are numbered from 1");
}

/** What packages/rules says the night's results are, straight from the games as the database holds them. */
async function expectedResults(eventId: string) {
  const { data, error } = await admin
    .from("games")
    .select("white_id, black_id, result, rounds!inner(number, event_id)")
    .eq("rounds.event_id", eventId);
  if (error) throw error;
  const rounds = new Map<number, Required<Omit<SwissRound, "section">>>();
  for (const game of data) {
    const number = (game.rounds as unknown as { number: number }).number;
    const round = rounds.get(number) ?? { games: [], byes: [], requestedByes: [] };
    if (game.black_id === null && game.result === "1/2-1/2") (round.requestedByes as string[]).push(game.white_id);
    else if (game.black_id === null) (round.byes as string[]).push(game.white_id);
    else {
      (round.games as SwissRound["games"][number][]).push({
        white: game.white_id,
        black: game.black_id,
        result: game.result as SwissResult | null,
      });
    }
    rounds.set(number, round);
  }
  const history = [...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([, round]) => round);
  const ids = [...new Set(data.flatMap((game) => [game.white_id, game.black_id]).filter((id) => id !== null))];
  return swissNightResults(ids.map((id) => ({ id: id!, rating: 0 })), history);
}

/** Closes the night and checks its table against the rules, and that no requested bye moved a rating. */
async function closeAndCheck(organizer: Person, eventId: string) {
  const closed = await call("close-night", { token: organizer.token, body: { eventId } });
  assertEquals(closed.status, 200, JSON.stringify(closed.body));
  const results = (closed.body as { results: Record<string, number | string>[] }).results;
  const expected = await expectedResults(eventId);
  assertEquals(results.length, expected.length, "a line for everyone who took part, and nobody else");
  for (const want of expected) {
    const got = results.find((result) => result.userId === want.id)!;
    assertEquals(
      [got.place, got.gamePoints, got.seasonPoints, got.gamesPlayed, got.byes],
      [want.place, want.points, want.seasonPoints, want.played, want.byes],
      `the table's line for ${want.id}`,
    );
  }
  const games = await admin.from("games").select("id, black_id, result, rounds!inner(event_id)").eq(
    "rounds.event_id",
    eventId,
  );
  if (games.error) throw games.error;
  const requested = games.data.filter((game) => game.black_id === null && game.result === "1/2-1/2");
  const played = games.data.filter((game) => game.black_id !== null);
  const rated = await admin.from("rating_history").select("game_id").in("game_id", games.data.map((game) => game.id));
  if (rated.error) throw rated.error;
  assert(
    rated.data.every((row) => !requested.some((game) => game.id === row.game_id)),
    "a requested bye moves no rating",
  );
  assertEquals(rated.data.length, played.length * 2, "every game played moved both players' ratings");
  return { results, requested: requested.length };
}

/** The rows of bye_requests for one round. */
async function requestsFor(eventId: string, round: number): Promise<string[]> {
  const { data, error } = await admin.from("bye_requests").select("user_id").eq("event_id", eventId).eq("round", round);
  if (error) throw error;
  return data.map((row) => row.user_id).sort();
}

async function organizerOf(made: Made): Promise<{ organizer: Person; client: Client }> {
  const organizer = await person(admin, "organizer", "Test Organizer");
  made.people.push(organizer);
  const client = await clientAs(organizer);
  organizers.set(client, organizer);
  return { organizer, client };
}

Deno.test("who can ask for a bye and take it back, through the API", async () => {
  await withCleanup(admin, async (made) => {
    const { organizer, client: staff } = await organizerOf(made);
    const ana = await person(admin, "player", "Ana Asks");
    const bo = await person(admin, "player", "Bo Other");
    made.people.push(ana, bo);
    const { night } = await room(admin, made, 4, { players: [ana.id, bo.id] });
    const asAna = await clientAs(ana);
    const asBo = await clientAs(bo);

    await askOk(asAna, night, 2);
    const again = await ask(asAna, night, 2);
    assertEquals(again.data, { created: false }, "asking twice is one request");
    const forAna = await ask(asBo, night, 3, ana.id);
    assertEquals(forAna.error?.code, "42501", "a player cannot ask for someone else");
    const backForAna = await takeBack(asBo, night, 2, ana.id);
    assertEquals(backForAna.error?.code, "42501", "or take someone else's back");
    const direct = await asAna.from("bye_requests").insert({ event_id: night, user_id: ana.id, round: 3 });
    assert(direct.error !== null, "nobody writes the table directly");
    assertEquals((await asBo.from("bye_requests").select("user_id").eq("event_id", night)).data, [{ user_id: ana.id }]);

    // Signed out: the public key alone.
    const stack = await localStack();
    const anon = createClient(stack.url, stack.anonKey, { auth: { persistSession: false } });
    const signedOut = await anon.rpc("request_bye", { p_event: night, p_round: 3 });
    assert(signedOut.error !== null, "an anonymous visitor cannot ask");
    const readOut = await anon.from("bye_requests").select("user_id");
    assert(readOut.error !== null, "or read who has asked");

    // An organizer for anyone checked in, and night-status names them.
    await askOk(staff, night, 3, bo.id);
    const status = await statusOf(organizer, night);
    assertEquals(status.byeRequests, [
      { player: ana.id, round: 2 },
      { player: bo.id, round: 3 },
    ]);
    assertEquals((await takeBack(asAna, night, 2)).data, { deleted: true });
    assertEquals((await takeBack(staff, night, 3, bo.id)).data, { deleted: true });
    assertEquals((await statusOf(organizer, night)).byeRequests, []);
  });
});

Deno.test("a player asks at any time of the night, for any round not yet paired, the last included, as many as they like", async () => {
  await withCleanup(admin, async (made) => {
    const { organizer, client: staff } = await organizerOf(made);
    const ana = await person(admin, "player", "Ana Early");
    const bo = await person(admin, "player", "Bo Midway");
    made.people.push(ana, bo);
    const { night, players } = await room(admin, made, 7, { rounds: 5, players: [ana.id, bo.id] });
    const [asAna, asBo] = await Promise.all([clientAs(ana), clientAs(bo)]);
    for (let number = 1; number <= 3; number++) {
      const paired = await pairOk(organizer, night, number);
      assertRound(paired, players, []);
      await reportRound(admin, paired.round.id);
    }
    // Round 3 of five is paired: Ana asks for rounds 4 and 5 herself; Bo is given round 5.
    await askOk(asAna, night, 4);
    await askOk(asAna, night, 5);
    await askOk(staff, night, 5, bo.id);
    assertEquals((await ask(asBo, night, 3)).error?.code, "FSC03", "a round paired is still too late");
    assertEquals(await requestsFor(night, 5), [ana.id, bo.id].sort());

    const round4 = await pairOk(organizer, night, 4);
    assertRound(round4, players, [ana.id]);
    await reportRound(admin, round4.round.id);
    const round5 = await pairOk(organizer, night, 5);
    assertRound(round5, players, [ana.id, bo.id]);
    await reportRound(admin, round5.round.id);

    const { requested } = await closeAndCheck(organizer, night);
    assertEquals(requested, 3, "Ana's two and Bo's");
  });
});

// Whole nights of five rounds: rooms of 4 to 9.
for (let size = 4; size <= 9; size++) {
  Deno.test(`a night of ${size} with byes asked for before round 1, mid-night and two for one round`, async () => {
    await withCleanup(admin, async (made) => {
      const { organizer, client: staff } = await organizerOf(made);
      const { night, players } = await room(admin, made, size, { rounds: 5 });
      const lowest = players[size - 1]!;

      // Round 1. In an odd room the odd-room bye would go to the lowest seed; they ask to sit it out
      // instead, for no points. In an even room the second seed asks.
      const before = await statusOf(organizer, night);
      if (size % 2 === 1) assertEquals(before.nextBye, lowest, "night-status names who the odd-room bye would go to");
      const first = size % 2 === 1 ? lowest : players[1]!;
      await askOk(staff, night, 1, first);
      // And one asked well ahead, for round 3, by the top seed.
      await askOk(staff, night, 3, players[0]!);
      const ready = await statusOf(organizer, night);
      assertEquals(ready.byeRequests, [
        { player: first, round: 1 },
        { player: players[0]!, round: 3 },
      ]);
      // With one sitting out the room's parity turns over, and night-status says who would have the bye.
      assertEquals(ready.nextBye === null, (size - 1) % 2 === 0);
      const round1 = await pairOk(organizer, night, 1);
      assertRound(round1, players, [first]);
      assertEquals(round1.round.boards.find((b) => b.bye && !b.requested)?.whiteId ?? null, ready.nextBye);
      // Too late for round 1 now; another round is fine, and taken back again.
      assertEquals((await ask(staff, night, 1, players[2]!)).error?.code, "FSC03", "too late once the round is paired");
      assertEquals((await takeBack(staff, night, 1, first)).error?.code, "FSC03", "and too late to take it back");
      await askOk(staff, night, 4, first);
      assertEquals((await takeBack(staff, night, 4, first)).data, { deleted: true });
      await reportRound(admin, round1.round.id);

      // Round 2: nobody sitting out.
      const round2 = await pairOk(organizer, night, 2);
      assertRound(round2, players, []);
      // Mid-night, after round 2 is paired: one more for round 3 (now two for round 3), and one
      // for round 4 taken back.
      const third = players[size - 2]!;
      await askOk(staff, night, 3, third);
      const free = players.find((id) => ![first, players[0], third].includes(id))!;
      await askOk(staff, night, 4, free);
      assertEquals((await takeBack(staff, night, 4, free)).data, { deleted: true });
      await reportRound(admin, round2.round.id);

      // Round 3: two sitting out, one who asked before the night began and one who asked mid-night.
      const sitting3 = [players[0]!, third];
      assertEquals(
        (await statusOf(organizer, night)).byeRequests,
        [
          { player: players[0]!, round: 3 },
          { player: third, round: 3 },
        ].sort((x, y) => (x.player < y.player ? -1 : 1)),
      );
      const round3 = await pairOk(organizer, night, 3);
      assertRound(round3, players, sitting3);
      await reportRound(admin, round3.round.id);

      // The last round can be asked for too, and is honoured.
      const last = players[3]!;
      await askOk(staff, night, 5, last);
      for (let number = 4; number <= 5; number++) {
        const paired = await pairOk(organizer, night, number);
        assertRound(paired, players, number === 5 ? [last] : []);
        await reportRound(admin, paired.round.id);
      }

      const { results, requested } = await closeAndCheck(organizer, night);
      assertEquals(requested, 4, "four rounds were sat out by request");
      // Each who sat out is on the table, for the games they played.
      for (const id of [first, ...sitting3, last]) assert(results.some((result) => result.userId === id));
    });
  });
}

Deno.test("a round robin night: not offered while a bye is standing, then ended at the round someone sits out", async () => {
  await withCleanup(admin, async (made) => {
    const { organizer, client: staff } = await organizerOf(made);
    const { night, players } = await room(admin, made, 5, { rounds: 5 });

    assertEquals((await statusOf(organizer, night)).roundRobin, {
      state: "offered",
      players: 5,
      rounds: 5,
      bye: players[0],
    });
    await askOk(staff, night, 4, players[2]!);
    const held = await statusOf(organizer, night);
    assertEquals(held.roundRobin, { state: "not-offered", reason: "bye-requested", requested: [players[2]] });
    const refused = await call("pair-round", {
      token: organizer.token,
      body: { eventId: night, round: 1, roundRobin: true },
    });
    assertEquals(refused.status, 409);
    assertEquals((refused.body as { error: string; problem: string }).problem, "round-robin-bye-requested");
    assertEquals((await admin.from("rounds").select("id").eq("event_id", night)).data, [], "and nothing was paired");

    // Taken back, the offer is there again and round 1 is a round robin.
    await takeBack(staff, night, 4, players[2]!);
    assertEquals((await statusOf(organizer, night)).roundRobin?.state, "offered");
    const round1 = await pairOk(organizer, night, 1, true);
    assertEquals(round1.round.pairing, "round_robin");
    await reportRound(admin, round1.round.id);
    const round2 = await pairOk(organizer, night, 2);
    assertEquals(round2.round.pairing, "round_robin");
    await reportRound(admin, round2.round.id);

    // A bye for round 3: the schedule ends there, and the rest of the night is Swiss.
    await askOk(staff, night, 3, players[1]!);
    const ending = await statusOf(organizer, night);
    assertEquals(ending.roundRobin, { state: "ended", reason: "bye-requested", requested: [players[1]] });
    const round3 = await pairOk(organizer, night, 3);
    assertEquals(round3.round.pairing, "swiss");
    assertRound(round3, players, [players[1]!]);
    await reportRound(admin, round3.round.id);
    assertEquals((await statusOf(organizer, night)).roundRobin, {
      state: "ended",
      reason: "paired-as-swiss",
      since: 3,
    });
    for (let number = 4; number <= 5; number++) {
      const paired = await pairOk(organizer, night, number);
      assertEquals(paired.round.pairing, "swiss");
      assertRound(paired, players, []);
      await reportRound(admin, paired.round.id);
    }
    await closeAndCheck(organizer, night);
  });
});

Deno.test("a round taken back keeps its byes, and a player whose only round was a requested bye has no line", async () => {
  await withCleanup(admin, async (made) => {
    const { organizer, client: staff } = await organizerOf(made);
    const { night, players } = await room(admin, made, 6, { rounds: 3 });
    const [, , , , gone, sitter] = players as [string, string, string, string, string, string];

    await askOk(staff, night, 1, sitter);
    await askOk(staff, night, 1, gone);
    const once = await pairOk(organizer, night, 1);
    assertRound(once, players, [sitter, gone]);
    const unpaired = await call("unpair-round", { token: organizer.token, body: { eventId: night, round: 1 } });
    assertEquals(unpaired.status, 200, JSON.stringify(unpaired.body));
    assertEquals(await requestsFor(night, 1), [gone, sitter].sort(), "the requests stand");
    const again = await pairOk(organizer, night, 1);
    assertRound(again, players, [sitter, gone]);
    assertEquals(
      again.round.boards.map((b) => [b.whiteId, b.blackId]),
      once.round.boards.map((b) => [b.whiteId, b.blackId]),
      "and the round pairs the same again",
    );
    await reportRound(admin, again.round.id);

    // One of them goes home before playing: the request went with the check-in, and the night's
    // table has no line for them.
    const left = await admin.from("event_checkins").delete().eq("event_id", night).eq("user_id", gone);
    if (left.error) throw left.error;
    assertEquals(await requestsFor(night, 1), [sitter]);
    const here = players.filter((id) => id !== gone);
    for (let number = 2; number <= 3; number++) {
      const paired = await pairOk(organizer, night, number);
      assertRound(paired, here, []);
      await reportRound(admin, paired.round.id);
    }
    const { results } = await closeAndCheck(organizer, night);
    assertEquals(
      results.some((result) => result.userId === gone),
      false,
      "no line for a night of only a requested bye",
    );
    // On the table for the games played; closeAndCheck() held the line to the rules, a requested bye at nothing.
    assert(results.some((result) => result.userId === sitter), "on the table");
  });
});

Deno.test("too few left to play: night-status says so, and pair-round refuses until a bye is taken back", async () => {
  await withCleanup(admin, async (made) => {
    const { organizer, client: staff } = await organizerOf(made);
    const { night, players } = await room(admin, made, 3, { rounds: 3 });
    await askOk(staff, night, 1, players[0]!);
    await askOk(staff, night, 1, players[1]!);
    const status = await statusOf(organizer, night);
    assertEquals(status.canPair, false);
    assertEquals(status.blockers, [{ kind: "too-few-players", checkedIn: 3, sittingOut: 2 }]);
    const refused = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 1 } });
    assertEquals(refused.status, 409);
    assertEquals((refused.body as { error: string }).error, "cannot-pair");
    await takeBack(staff, night, 1, players[1]!);
    const paired = await pairOk(organizer, night, 1);
    assertRound(paired, players, [players[0]!]);
  });
});

Deno.test("two requests racing the organizer's Pair: each is either in the round or refused as too late", async () => {
  await withCleanup(admin, async (made) => {
    const { organizer, client: staff } = await organizerOf(made);
    let inTime = 0;
    let tooLate = 0;
    for (let attempt = 0; attempt < 6; attempt++) {
      const { night, players } = await room(admin, made, 7, { rounds: 5 });
      // The requests set off a little later each time, so some land before the pairing is
      // written, and some after.
      const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const [pairing, a, b] = await Promise.all([
        call("pair-round", { token: organizer.token, body: { eventId: night, round: 1 } }),
        later(attempt * 60).then(() => ask(staff, night, 1, players[2]!)),
        later(attempt * 60 + 30).then(() => ask(staff, night, 1, players[5]!)),
      ]);
      assertEquals(pairing.status, 200, JSON.stringify(pairing.body));
      const paired = pairing.body as Paired;
      const asked = [a, b];
      const honoured = [players[2]!, players[5]!].filter((_, i) => asked[i]!.error === null);
      for (const answer of asked) {
        if (answer.error === null) inTime++;
        else {
          assertEquals(answer.error.code, "FSC03", JSON.stringify(answer.error));
          tooLate++;
        }
      }
      // A request that went through before the round was paired is in it; one that did not is not.
      assertRound(paired, players, honoured);
      assertEquals(await requestsFor(night, 1), [...honoured].sort());
    }
    // Both outcomes are allowed; the round and the requests always agree. Said for the report.
    console.log(`racing requests: ${inTime} in time, ${tooLate} too late`);
  });
});
