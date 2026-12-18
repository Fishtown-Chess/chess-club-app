// pair-round and unpair-round against the local stack: who may call them, whole nights of five
// rounds for an odd and an even room, what holds a round up, calling twice, two organizers at once,
// late arrivals and early leavers, a player leaving between the read and the write, taking a round
// back, and an earlier round's game sent back to no result. Needs `supabase start`.
import { assert, assertEquals, assertExists } from "@std/assert";
import type { Client } from "../_shared/auth.ts";
import type { RpcAnswer } from "../_shared/retry.ts";
import { pairRound } from "../pair-round/pair.ts";
import {
  call,
  checkIn,
  makeNight,
  member,
  type Person,
  person,
  reportRound,
  room,
  serviceRole,
  sqlStateOf,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

interface Board {
  board: number;
  gameId: string;
  whiteId: string;
  blackId: string | null;
  bye: boolean;
  rematch: boolean;
}
interface Paired {
  eventId: string;
  created: boolean;
  round: { id: string; number: number; boards: Board[] };
}

async function pair(organizer: Person, eventId: string, round: number) {
  return await call("pair-round", { token: organizer.token, body: { eventId, round } });
}

async function pairOk(organizer: Person, eventId: string, round: number): Promise<Paired> {
  const { status, body } = await pair(organizer, eventId, round);
  assertEquals(status, 200, JSON.stringify(body));
  return body as Paired;
}

/** Checks a round's boards: everyone playing exactly once, a bye only when the room is odd. */
function assertValidRound(paired: Paired, playing: readonly string[]) {
  const seated = paired.round.boards.flatMap((board) => [board.whiteId, board.blackId]).filter((id) => id !== null);
  assertEquals([...seated].sort(), [...playing].sort(), "everyone playing is on exactly one board");
  assertEquals(paired.round.boards.map((board) => board.board), paired.round.boards.map((_, i) => i + 1));
  const byes = paired.round.boards.filter((board) => board.bye);
  assertEquals(byes.length, playing.length % 2, "a bye exactly when the room is odd");
  if (byes.length === 1) assertEquals(byes[0]!.board, paired.round.boards.length, "the bye is the last board");
}

/** Every game of a night, by round. */
async function gamesOf(eventId: string) {
  const { data, error } = await admin
    .from("games")
    .select("id, board, white_id, black_id, result, result_status, rounds!inner(number, event_id)")
    .eq("rounds.event_id", eventId);
  if (error) throw error;
  return data;
}

for (const size of [9, 24]) {
  Deno.test(`a five-round night for ${size} players`, async () => {
    await withCleanup(admin, async (made) => {
      const organizer = await person(admin, "organizer", "Test Organizer");
      made.people.push(organizer);
      const { night, players } = await room(admin, made, size);

      const met = new Set<string>();
      const byes = new Map<string, number>();
      for (let number = 1; number <= 5; number++) {
        const paired = await pairOk(organizer, night, number);
        assertEquals(paired.created, true);
        assertEquals(paired.round.number, number);
        assertValidRound(paired, players);
        for (const board of paired.round.boards) {
          if (board.blackId === null) {
            byes.set(board.whiteId, (byes.get(board.whiteId) ?? 0) + 1);
            continue;
          }
          const key = [board.whiteId, board.blackId].sort().join("|");
          assertEquals(met.has(key), false, `round ${number}: a repeat pairing on board ${board.board}`);
          assertEquals(board.rematch, false);
          met.add(key);
        }
        // Nobody confirms anything: pairing the next round makes these results final.
        await reportRound(admin, paired.round.id);
      }
      assert([...byes.values()].every((n) => n === 1), "nobody has the bye twice");
      assertEquals(byes.size, size % 2 === 1 ? 5 : 0);

      // Rounds 1 to 4 were made final by pairing; round 5 waits for close-night.
      const games = await gamesOf(night);
      for (const game of games) {
        const round = (game.rounds as unknown as { number: number }).number;
        assertEquals(game.result_status, round < 5 || game.black_id === null ? "final" : "submitted");
      }
      const { count } = await admin
        .from("rating_history")
        .select("id", { count: "exact", head: true })
        .in("game_id", games.filter((g) => g.result_status === "final" && g.black_id !== null).map((g) => g.id));
      assertEquals(count, 4 * Math.floor(size / 2) * 2, "every final game moved both players' ratings");

      // A sixth round is not on the cards.
      const sixth = await pair(organizer, night, 6);
      assertEquals(sixth.status, 409);
      assertEquals((sixth.body as { blockers: unknown }).blockers, [{ kind: "all-rounds-paired", rounds: 5 }]);

      // Every round written is audited against the organizer.
      const audited = await admin
        .from("audit_log")
        .select("id", { count: "exact", head: true })
        .eq("actor_id", organizer.id)
        .eq("table_name", "rounds")
        .eq("action", "INSERT");
      assertEquals(audited.count, 5);
    });
  });
}

Deno.test("pair-round and unpair-round refuse who they should", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const player = await person(admin, "player", "Test Player");
    made.people.push(organizer, player);
    const { night } = await room(admin, made, 4);
    for (const name of ["pair-round", "unpair-round"]) {
      const anonymous = await call(name, { body: { eventId: night, round: 1 } });
      assertEquals(anonymous.status, 401);
      const asPlayer = await call(name, { token: player.token, body: { eventId: night, round: 1 } });
      assertEquals(asPlayer.status, 403);
      assertEquals((asPlayer.body as { error: string }).error, "not-staff");
      const noRound = await call(name, { token: organizer.token, body: { eventId: night } });
      assertEquals(noRound.status, 400);
      assertEquals(noRound.body, { error: "bad-request", message: "round must be a whole number from 1 to 9." });
      const unknown = await call(name, { token: organizer.token, body: { eventId: crypto.randomUUID(), round: 1 } });
      assertEquals(unknown.status, 404);
    }
    const { count } = await admin.from("rounds").select("id", { count: "exact", head: true }).eq("event_id", night);
    assertEquals(count, 0, "nothing was paired");
  });
});

Deno.test("what holds a round up, a wrong round, and asking twice", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const { night, players } = await room(admin, made, 6);

    const first = await pairOk(organizer, night, 1);
    // Asked again, on another phone: the same round, nothing new.
    const again = await pairOk(organizer, night, 1);
    assertEquals(again.created, false);
    assertEquals(again.round, first.round);

    const blocked = await pair(organizer, night, 2);
    assertEquals(blocked.status, 409);
    assertEquals(blocked.body, {
      error: "cannot-pair",
      message: "Round 2 cannot be paired yet.",
      blockers: [{ kind: "unreported", boards: [1, 2, 3] }],
      nextRound: 2,
    });

    await reportRound(admin, first.round.id);
    const board1 = first.round.boards[0]!;
    await admin.from("games").update({ result_status: "flagged" }).eq("id", board1.gameId);
    const disputed = await pair(organizer, night, 2);
    assertEquals((disputed.body as { blockers: unknown }).blockers, [{ kind: "disputed", boards: [1] }]);
    await admin.from("games").update({ result_status: "submitted" }).eq("id", board1.gameId);

    const wrong = await pair(organizer, night, 3);
    assertEquals(wrong.status, 409);
    assertEquals(wrong.body, { error: "wrong-round", message: "The next round to pair is round 2.", nextRound: 2 });

    // Two organizers tap "Pair round 2" at the same moment: one round, written once.
    const [a, b] = await Promise.all([pairOk(organizer, night, 2), pairOk(organizer, night, 2)]);
    assertEquals([a.created, b.created].sort(), [false, true]);
    assertEquals(a.round, b.round);
    assertValidRound(a, players);
    const { count } = await admin
      .from("rounds")
      .select("id", { count: "exact", head: true })
      .eq("event_id", night)
      .eq("number", 2);
    assertEquals(count, 1);
  });
});

// Through the API a game goes back to no result only while no later round is paired on it,
// but the owner in the SQL editor and the service role
// can still send an earlier round's game back. That leaves a game with no result behind rounds that
// are already paired, and the pairing reads every round. Both functions must say so, by round and
// board, in an even room and in an odd one, where night-status also runs the pairing for its bye
// preview.
for (const size of [6, 5]) {
  Deno.test(`an earlier round's game sent back holds the next round up, in a room of ${size}`, async () => {
    await withCleanup(admin, async (made) => {
      const organizer = await person(admin, "organizer", "Test Organizer");
      made.people.push(organizer);
      const { night } = await room(admin, made, size);
      const status = async () => {
        const answer = await call("night-status", { token: organizer.token, body: { eventId: night } });
        assertEquals(answer.status, 200, JSON.stringify(answer.body));
        return answer.body as { canPair: boolean; nextRound: number; blockers: unknown[]; nextBye: string | null };
      };

      const first = await pairOk(organizer, night, 1);
      await reportRound(admin, first.round.id);
      const second = await pairOk(organizer, night, 2);
      await reportRound(admin, second.round.id);
      assertEquals((await status()).canPair, true);

      // As the page would: through settle-result as the organizer, the game as the
      // screen saw it. Round 2 has been paired on its result, so the database refuses, and the game
      // keeps it.
      const sentBack = first.round.boards[1]!;
      const seenResult = await admin.from("games").select("result").eq("id", sentBack.gameId).single();
      if (seenResult.error) throw seenResult.error;
      const refusedBack = await through.settle(organizer, {
        action: "reopen",
        gameId: sentBack.gameId,
        seen: { status: "final", result: seenResult.data.result },
      });
      assertEquals(sqlStateOf(refusedBack), "FSR01", JSON.stringify(refusedBack.body));
      // The service role still can, as the owner can in the SQL editor.
      const sent = await admin
        .from("games")
        .update({ result_status: "pending" })
        .eq("id", sentBack.gameId)
        .eq("result_status", "final")
        .select("id, result");
      assertEquals(sent.data, [{ id: sentBack.gameId, result: null }], sent.error?.message);

      const held = await status();
      assertEquals(held.canPair, false);
      assertEquals(held.nextRound, 3);
      assertEquals(held.blockers, [{ kind: "unreported", round: 1, boards: [2] }]);
      assertEquals(held.nextBye, null, "no bye is named while the round cannot be paired");
      const refused = await pair(organizer, night, 3);
      assertEquals(refused.status, 409);
      assertEquals(refused.body, {
        error: "cannot-pair",
        message: "Round 3 cannot be paired yet.",
        blockers: [{ kind: "unreported", round: 1, boards: [2] }],
        nextRound: 3,
      });

      // A dispute in the latest round as well: the latest round first, by board alone, then round 1.
      const latest = second.round.boards[0]!;
      await admin.from("games").update({ result_status: "flagged" }).eq("id", latest.gameId);
      const both = await pair(organizer, night, 3);
      assertEquals((both.body as { blockers: unknown }).blockers, [
        { kind: "disputed", boards: [1] },
        { kind: "unreported", round: 1, boards: [2] },
      ]);
      assertEquals((await status()).blockers, (both.body as { blockers: unknown[] }).blockers);
      await admin.from("games").update({ result_status: "submitted" }).eq("id", latest.gameId);

      const { count } = await admin.from("rounds").select("id", { count: "exact", head: true }).eq("event_id", night);
      assertEquals(count, 2, "nothing was paired meanwhile");

      // The way out: the organizer sets that result again, and round 3 is paired. With rounds
      // started by hand, so the setting leaves it for the button.
      const byHand = await admin.from("events").update({ auto_rounds: false }).eq("id", night);
      if (byHand.error) throw byHand.error;
      const set = await through.settle(organizer, {
        action: "set",
        gameId: sentBack.gameId,
        result: "0-1",
        seen: { status: "pending", result: null },
      });
      assertEquals(set.body, { changed: true, nextRound: null });
      const ready = await status();
      assertEquals(ready.canPair, true);
      assertEquals(ready.blockers, []);
      const third = await pairOk(organizer, night, 3);
      assertEquals(third.created, true);
      const bye = third.round.boards.find((board) => board.bye)?.whiteId ?? null;
      assertEquals(ready.nextBye, bye, "the preview named the bye pair-round gave");
    });
  });
}

// The checks before pairing are meant to catch everything the rules refuse. If a night gets past
// them anyway, here one with a player on two boards of a round, which only the service role can
// write, neither function may answer 500: the organizer's page reads that as a lost connection.
Deno.test("a night the rules will not pair is refused in words, and its status is still answered", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    // An odd room, so night-status runs the pairing for its bye preview.
    const { night, players } = await room(admin, made, 5);
    const round = await admin.from("rounds").insert({ event_id: night, number: 1 }).select("id").single();
    if (round.error) throw round.error;
    const at = (i: number) => players[i]!;
    const games = await admin.from("games").insert([
      { round_id: round.data.id, board: 1, white_id: at(0), black_id: at(1), result: "1-0", result_status: "final" },
      { round_id: round.data.id, board: 2, white_id: at(0), black_id: at(2), result: "0-1", result_status: "final" },
      { round_id: round.data.id, board: 3, white_id: at(3), black_id: at(4), result: "1-0", result_status: "final" },
    ]);
    if (games.error) throw games.error;

    const status = await call("night-status", { token: organizer.token, body: { eventId: night } });
    assertEquals(status.status, 200, JSON.stringify(status.body));
    const answer = status.body as { canPair: boolean; nextRound: number; nextBye: string | null };
    assertEquals(answer.canPair, true, "every game has a result, so the checks see nothing wrong");
    assertEquals(answer.nextRound, 2);
    assertEquals(answer.nextBye, null, "the bye could not be worked out, and the status is answered all the same");

    const refused = await pair(organizer, night, 2);
    assertEquals(refused.status, 409);
    assertEquals(refused.body, {
      error: "cannot-pair",
      message: "Round 2 cannot be paired: a player is on two boards in an earlier round.",
      blockers: [],
      nextRound: 2,
      problem: "player-twice-in-round",
    });
    const { count } = await admin.from("rounds").select("id", { count: "exact", head: true }).eq("event_id", night);
    assertEquals(count, 1, "nothing was paired");
  });
});

Deno.test("late arrivals are paired from the next round, and whoever leaves is not", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const { night, players } = await room(admin, made, 6);
    const first = await pairOk(organizer, night, 1);
    await reportRound(admin, first.round.id);

    const late = await member(admin, "Late Arrival", 1500);
    made.people.push(late);
    await checkIn(admin, night, [late.id]);
    const leaver = players[0]!;
    await admin.from("event_checkins").delete().eq("event_id", night).eq("user_id", leaver);

    const second = await pairOk(organizer, night, 2);
    assertValidRound(second, [...players.slice(1), late.id]);
    // The leaver's round-1 game still counts.
    const theirs = first.round.boards.find((board) => board.whiteId === leaver || board.blackId === leaver);
    assertExists(theirs);
    const { data } = await admin.from("games").select("result_status").eq("id", theirs.gameId).single();
    assertEquals(data?.result_status, "final");
  });
});

Deno.test("a round can be taken back until someone plays on it", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const { night } = await room(admin, made, 5);
    const unpair = (round: number) => call("unpair-round", { token: organizer.token, body: { eventId: night, round } });

    const first = await pairOk(organizer, night, 1);
    const taken = await unpair(1);
    assertEquals(taken.status, 200);
    assertEquals(taken.body, { eventId: night, round: 1, deleted: true });
    assertEquals((await gamesOf(night)).length, 0, "the round and its bye are gone");
    const again = await unpair(1);
    assertEquals(again.body, { eventId: night, round: 1, deleted: false });

    // A late arrival checks in, and round 1 is paired again with them in it.
    const late = await member(admin, "Late Arrival", 1500);
    made.people.push(late);
    await checkIn(admin, night, [late.id]);
    const repaired = await pairOk(organizer, night, 1);
    assertEquals(repaired.created, true);
    assert(repaired.round.id !== first.round.id);
    assertEquals(repaired.round.boards.length, 3, "six players: three boards and no bye");

    const board2 = repaired.round.boards[1]!;
    await admin
      .from("games")
      .update({ result: "0-1", result_status: "submitted", result_submitted_at: new Date().toISOString() })
      .eq("id", board2.gameId);
    const started = await unpair(1);
    assertEquals(started.status, 409);
    assertEquals(started.body, { error: "cannot-unpair", message: "Round 1 has started: board 2.", boards: [2] });

    await reportRound(admin, repaired.round.id);
    await pairOk(organizer, night, 2);
    const earlier = await unpair(1);
    assertEquals(earlier.status, 409);
    assertEquals(earlier.body, {
      error: "wrong-round",
      message: "Only the latest round, round 2, can be unpaired.",
      latestRound: 2,
    });
    // Unpairing round 2 puts round 1 back in progress, with its results kept.
    assertEquals((await unpair(2)).status, 200);
    const { data } = await admin.from("rounds").select("status").eq("event_id", night).eq("number", 1).single();
    assertEquals(data?.status, "in_progress");
    const deletes = await admin
      .from("audit_log")
      .select("table_name")
      .eq("actor_id", organizer.id)
      .eq("action", "DELETE")
      .eq("table_name", "rounds");
    assertEquals(deletes.data?.length, 2, "both unpairings are audited");
  });
});

Deno.test("only an open Swiss night is paired", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const ladder = await makeNight(admin, "A Ladder night", { format: "ladder" });
    made.nights.push(ladder);
    const { night } = await room(admin, made, 4);
    await admin.from("events").update({ status: "closed" }).eq("id", night);
    const a = await pair(organizer, ladder, 1);
    assertEquals(a.status, 409);
    assertEquals((a.body as { blockers: unknown[] }).blockers[0], { kind: "not-swiss", format: "ladder" });
    const b = await pair(organizer, night, 1);
    assertEquals((b.body as { blockers: unknown[] }).blockers, [{ kind: "not-open", status: "closed" }]);
  });
});

// A casual night is paired once by pair_casual_night(), not by pair-round, and
// closed by close_casual_night(): the Swiss functions say so rather than pair or close it.
Deno.test("a casual night is not paired or closed by the Swiss functions", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const casual = await makeNight(admin, "A casual night", { format: "casual" });
    made.nights.push(casual);
    const paired = await pair(organizer, casual, 1);
    assertEquals(paired.status, 409);
    assertEquals((paired.body as { blockers: unknown[] }).blockers[0], { kind: "not-swiss", format: "casual" });
    const status = await call("night-status", { token: organizer.token, body: { eventId: casual } });
    assertEquals(status.status, 200);
    assertEquals((status.body as { canPair: boolean }).canPair, false);
    const closed = await call("close-night", { token: organizer.token, body: { eventId: casual } });
    assertEquals(closed.status, 409);
    assertEquals((closed.body as { blockers: unknown[] }).blockers[0], { kind: "not-swiss", format: "casual" });
  });
});

Deno.test("a player who leaves between pair-round's read and its write is not paired", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const { night, players } = await room(admin, made, 6);
    const leaver = players[5]!;

    // pair-round's own code, with the database as it is, except that the leaver takes their
    // check-in back after the night has been read and before the round is written, the first time.
    const writes: (string | null)[] = [];
    const rpc = admin.rpc.bind(admin) as unknown as (fn: string, args: unknown) => PromiseLike<RpcAnswer>;
    const between = new Proxy(admin, {
      get(target, key, receiver) {
        if (key !== "rpc") return Reflect.get(target, key, receiver);
        return async (fn: string, args: unknown) => {
          if (fn === "write_paired_round" && writes.length === 0) {
            const { error } = await admin.from("event_checkins").delete().eq("event_id", night).eq("user_id", leaver);
            if (error) throw error;
          }
          const answer = await rpc(fn, args);
          if (fn === "write_paired_round") writes.push(answer.error?.code ?? null);
          return answer;
        };
      },
    }) as Client;

    const paired = await pairRound(between, { userId: organizer.id, role: "organizer" }, night, 1);
    assertEquals(writes, ["FSC01", null], "the write from the old room is refused, and the night is read again");
    assertEquals(paired.created, true);
    assertValidRound(paired, players.slice(0, 5));
    const seated = await gamesOf(night);
    assert(
      seated.every((game) => game.white_id !== leaver && game.black_id !== leaver),
      "the player who left is on no board",
    );
  });
});
