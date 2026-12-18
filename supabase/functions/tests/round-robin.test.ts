// A small room paired as a round robin, against the local stack: what
// night-status offers and when, whole nights of 3 to 7 players paired round by round through
// pair-round and closed, a late arrival and a leaver, the choice being made with round 1, taking a
// round back, and two organizers choosing differently at the same moment. Needs `supabase start`.
import { assert, assertEquals } from "@std/assert";
import { swissNightResults, type SwissResult, type SwissRound } from "../../../packages/rules/src/index.ts";
import { call, checkIn, member, type Person, person, reportRound, room, serviceRole, withCleanup } from "./local.ts";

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
  round: { id: string; number: number; pairing: "swiss" | "round_robin"; boards: Board[] };
}
interface Status {
  canPair: boolean;
  nextRound: number | null;
  checkedIn: number;
  nextBye: string | null;
  roundRobin: Record<string, unknown> | null;
}

const pair = (organizer: Person, eventId: string, round: number, roundRobin?: unknown) =>
  call("pair-round", {
    token: organizer.token,
    body: roundRobin === undefined ? { eventId, round } : { eventId, round, roundRobin },
  });

async function pairOk(organizer: Person, eventId: string, round: number, roundRobin?: boolean): Promise<Paired> {
  const { status, body } = await pair(organizer, eventId, round, roundRobin);
  assertEquals(status, 200, JSON.stringify(body));
  return body as Paired;
}

async function statusOf(organizer: Person, eventId: string): Promise<Status> {
  const { status, body } = await call("night-status", { token: organizer.token, body: { eventId } });
  assertEquals(status, 200, JSON.stringify(body));
  return body as Status;
}

const unpair = (organizer: Person, eventId: string, round: number) =>
  call("unpair-round", { token: organizer.token, body: { eventId, round } });

const leave = async (eventId: string, userId: string) => {
  const { error } = await admin.from("event_checkins").delete().eq("event_id", eventId).eq("user_id", userId);
  if (error) throw error;
};

/** Checks a round's boards: everyone playing exactly once, a bye exactly when the room is odd, last. */
function assertValidRound(paired: Paired, playing: readonly string[]) {
  const seated = paired.round.boards.flatMap((board) => [board.whiteId, board.blackId]).filter((id) => id !== null);
  assertEquals([...seated].sort(), [...playing].sort(), "everyone playing is on exactly one board");
  assertEquals(paired.round.boards.map((board) => board.board), paired.round.boards.map((_, i) => i + 1));
  const byes = paired.round.boards.filter((board) => board.bye);
  assertEquals(byes.length, playing.length % 2, "a bye exactly when the room is odd");
  if (byes.length === 1) assertEquals(byes[0]!.board, paired.round.boards.length, "the bye is the last board");
}

const meeting = (board: Board) => [board.whiteId, board.blackId].sort().join("|");

/** What packages/rules says the night's results are, straight from the games as the database holds them. */
async function expectedResults(eventId: string) {
  const { data, error } = await admin
    .from("games")
    .select("white_id, black_id, result, rounds!inner(number, event_id)")
    .eq("rounds.event_id", eventId);
  if (error) throw error;
  const rounds = new Map<number, { games: SwissRound["games"][number][]; byes: string[] }>();
  for (const game of data) {
    const number = (game.rounds as unknown as { number: number }).number;
    const round = rounds.get(number) ?? { games: [], byes: [] };
    if (game.black_id === null) round.byes.push(game.white_id);
    else round.games.push({ white: game.white_id, black: game.black_id, result: game.result as SwissResult | null });
    rounds.set(number, round);
  }
  const history = [...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([, round]) => round);
  const ids = [...new Set(data.flatMap((game) => [game.white_id, game.black_id]).filter((id) => id !== null))];
  return new Map(swissNightResults(ids.map((id) => ({ id: id!, rating: 0 })), history).map((r) => [r.id, r]));
}

Deno.test("night-status offers a round robin when everyone can play everyone within the night's rounds", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);

    // room() gives its players ratings from the top down, so players[0] is the top seed.
    const six = await room(admin, made, 6);
    const forSix = await statusOf(organizer, six.night);
    assertEquals(forSix.roundRobin, { state: "offered", players: 6, rounds: 5, bye: null });
    assertEquals(forSix.nextBye, null);

    // An odd room: under Swiss pairing the lowest seed sits out round 1, in a round robin the top seed.
    const five = await room(admin, made, 5);
    const forFive = await statusOf(organizer, five.night);
    assertEquals(forFive.roundRobin, { state: "offered", players: 5, rounds: 5, bye: five.players[0] });
    assertEquals(forFive.nextBye, five.players[4]);

    const four = await room(admin, made, 4);
    assertEquals((await statusOf(organizer, four.night)).roundRobin, {
      state: "offered",
      players: 4,
      rounds: 3,
      bye: null,
    });
    const three = await room(admin, made, 3, { rounds: 3 });
    assertEquals((await statusOf(organizer, three.night)).roundRobin, {
      state: "offered",
      players: 3,
      rounds: 3,
      bye: three.players[0],
    });

    // Not when it would take more rounds than the night has, and never for two.
    const seven = await room(admin, made, 7);
    assertEquals((await statusOf(organizer, seven.night)).roundRobin, null);
    const fourShort = await room(admin, made, 4, { rounds: 2 });
    assertEquals((await statusOf(organizer, fourShort.night)).roundRobin, null);
    const two = await room(admin, made, 2);
    assertEquals((await statusOf(organizer, two.night)).roundRobin, null);
    // Seven fit a seven-round night.
    const sevenLong = await room(admin, made, 7, { rounds: 7 });
    assertEquals((await statusOf(organizer, sevenLong.night)).roundRobin, {
      state: "offered",
      players: 7,
      rounds: 7,
      bye: sevenLong.players[0],
    });

    // One more checks in and it no longer fits: the offer goes.
    const late = await member(admin, "Seventh", 1000);
    made.people.push(late);
    await checkIn(admin, six.night, [late.id]);
    assertEquals((await statusOf(organizer, six.night)).roundRobin, null);
  });
});

for (const size of [3, 4, 5, 6, 7]) {
  // Five rounds, as a standard night has, and seven for seven players, who need them.
  const rounds = size === 7 ? 7 : 5;
  const cycle = size % 2 === 0 ? size - 1 : size;
  Deno.test(`a round robin night for ${size} players, paired round by round and closed`, async () => {
    await withCleanup(admin, async (made) => {
      const organizer = await person(admin, "organizer", "Test Organizer");
      made.people.push(organizer);
      const { night, players } = await room(admin, made, size, { rounds });

      const met = new Set<string>();
      const byes: string[] = [];
      const colours = new Map<string, string>(players.map((id) => [id, ""]));
      for (let number = 1; number <= cycle; number++) {
        const before = await statusOf(organizer, night);
        assertEquals(before.canPair, true);
        assertEquals(
          before.roundRobin,
          number === 1
            ? { state: "offered", players: size, rounds: cycle, bye: size % 2 === 1 ? players[0] : null }
            : { state: "scheduled", players: size, round: number, rounds: cycle },
        );

        // Round 1 is the organizer's choice. Every later round follows the night without asking.
        const paired = await pairOk(organizer, night, number, number === 1 ? true : undefined);
        assertEquals(paired.created, true);
        assertEquals(paired.round.pairing, "round_robin", `round ${number} comes from the schedule`);
        assertValidRound(paired, players);
        for (const board of paired.round.boards) {
          if (board.blackId === null) {
            byes.push(board.whiteId);
            continue;
          }
          assertEquals(met.has(meeting(board)), false, `round ${number}: board ${board.board} is a repeat pairing`);
          assertEquals(board.rematch, false);
          met.add(meeting(board));
          colours.set(board.whiteId, colours.get(board.whiteId) + "W");
          colours.set(board.blackId, colours.get(board.blackId) + "B");
        }
        // From round 2 the bye night-status named is the schedule's, and the one given.
        if (number > 1) {
          assertEquals(before.nextBye, paired.round.boards.find((board) => board.bye)?.whiteId ?? null);
        }
        await reportRound(admin, paired.round.id);
      }

      // Everyone has met everyone once, sat out once in an odd room and never in an even one, and
      // had White and Black as evenly as the count allows, never the same colour three times running.
      assertEquals(met.size, (size * (size - 1)) / 2, "everyone met everyone exactly once");
      assertEquals(
        [...byes].sort(),
        size % 2 === 1 ? [...players].sort() : [],
        "a bye each in an odd room, none in an even one",
      );
      if (size % 2 === 1) assertEquals(byes, players, "the top seed sits out first, then down the seeding");
      for (const [id, had] of colours) {
        const whites = had.split("W").length - 1;
        assert(Math.abs(whites * 2 - had.length) <= 1, `${id} had ${had}`);
        assert(!/WWW|BBB/.test(had), `${id} had ${had}`);
      }
      const stored = await admin.from("rounds").select("number, pairing").eq("event_id", night).order("number");
      assertEquals(stored.data?.map((round) => round.pairing), Array(cycle).fill("round_robin"));

      // Rounds the night has left after the schedule are paired as a Swiss: rematches, marked as such.
      for (let number = cycle + 1; number <= rounds; number++) {
        assertEquals((await statusOf(organizer, night)).roundRobin, {
          state: "ended",
          reason: "complete",
          rounds: cycle,
        });
        const paired = await pairOk(organizer, night, number);
        assertEquals(paired.round.pairing, "swiss", `round ${number} is past the schedule`);
        assertValidRound(paired, players);
        assert(
          paired.round.boards.every((board) => board.bye || board.rematch),
          "everyone has met, so every board is a rematch",
        );
        await reportRound(admin, paired.round.id);
      }
      const done = await statusOf(organizer, night);
      assertEquals([done.canPair, done.nextRound, done.roundRobin], [false, null, null]);

      // Closed as any Swiss night is: the table and the season points packages/rules gives, and a
      // rating change for both players of every game that was played.
      const closed = await call("close-night", { token: organizer.token, body: { eventId: night } });
      assertEquals(closed.status, 200, JSON.stringify(closed.body));
      const results = (closed.body as { rounds: number; results: Record<string, number | string>[] }).results;
      const expected = await expectedResults(night);
      assertEquals(results.length, size);
      for (const result of results) {
        const want = expected.get(result.userId as string)!;
        assertEquals(
          [result.place, result.gamePoints, result.seasonPoints, result.gamesPlayed, result.byes],
          [want.place, want.points, want.seasonPoints, want.played, want.byes],
        );
      }
      const played = (rounds * (size - (size % 2))) / 2;
      const games = await admin.from("games").select("id, result_status, black_id, rounds!inner(event_id)").eq(
        "rounds.event_id",
        night,
      );
      assertEquals(games.data?.filter((game) => game.black_id !== null).length, played);
      assert(games.data?.every((game) => game.result_status === "final"));
      const rated = await admin
        .from("rating_history")
        .select("id", { count: "exact", head: true })
        .in("game_id", games.data!.filter((game) => game.black_id !== null).map((game) => game.id));
      assertEquals(rated.count, played * 2, "every game played moved both players' ratings");
    });
  });
}

Deno.test("a late arrival ends the round robin: the rounds left are paired as a Swiss", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const { night, players } = await room(admin, made, 6);
    const met = new Set<string>();
    const note = (paired: Paired) =>
      paired.round.boards.filter((board) => !board.bye).forEach((board) => met.add(meeting(board)));

    for (const number of [1, 2]) {
      const paired = await pairOk(organizer, night, number, number === 1 ? true : undefined);
      assertEquals(paired.round.pairing, "round_robin");
      note(paired);
      await reportRound(admin, paired.round.id);
    }

    const late = await member(admin, "Late Arrival", 1500);
    made.people.push(late);
    await checkIn(admin, night, [late.id]);
    const changed = await statusOf(organizer, night);
    assertEquals(changed.roundRobin, { state: "ended", reason: "room-changed", arrived: [late.id], left: [] });
    assertEquals(changed.canPair, true);

    // Round 3: a Swiss round for seven, the late arrival in it or on the bye, and nobody meeting twice.
    const third = await pairOk(organizer, night, 3);
    assertEquals(third.round.pairing, "swiss");
    assertValidRound(third, [...players, late.id]);
    assertEquals(third.round.boards.find((board) => board.bye)?.whiteId, changed.nextBye, "the bye night-status named");
    for (const board of third.round.boards.filter((b) => !b.bye)) {
      assertEquals(met.has(meeting(board)), false, `board ${board.board} is a repeat pairing`);
      assertEquals(board.rematch, false);
    }
    note(third);
    await reportRound(admin, third.round.id);

    // The late arrival goes home again. The room is the one round 1 was paired for, and the night
    // stays with Swiss pairing all the same: the schedule's rounds could repeat round 3's games.
    await leave(night, late.id);
    assertEquals((await statusOf(organizer, night)).roundRobin, {
      state: "ended",
      reason: "paired-as-swiss",
      since: 3,
    });
    const fourth = await pairOk(organizer, night, 4);
    assertEquals(fourth.round.pairing, "swiss");
    assertValidRound(fourth, players);
    for (const board of fourth.round.boards) assertEquals(met.has(meeting(board)), board.rematch);

    const stored = await admin.from("rounds").select("pairing").eq("event_id", night).order("number");
    assertEquals(stored.data?.map((round) => round.pairing), ["round_robin", "round_robin", "swiss", "swiss"]);
    // The late arrival's one game stands, and they scored nothing for the rounds they missed.
    const theirs = third.round.boards.find((board) => board.whiteId === late.id || board.blackId === late.id)!;
    const game = await admin.from("games").select("result_status").eq("id", theirs.gameId).single();
    assertEquals(game.data?.result_status, "final");
  });
});

Deno.test("a leaver ends the round robin, unless they are back before the next round is paired", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const { night, players } = await room(admin, made, 5);
    const first = await pairOk(organizer, night, 1, true);
    assertEquals(first.round.pairing, "round_robin");
    assertEquals(first.round.boards.find((board) => board.bye)?.whiteId, players[0], "the top seed sits out round 1");
    await reportRound(admin, first.round.id);

    // Someone is marked as gone by mistake, and put back in: nothing is lost.
    const leaver = players[2]!;
    await leave(night, leaver);
    assertEquals((await statusOf(organizer, night)).roundRobin, {
      state: "ended",
      reason: "room-changed",
      arrived: [],
      left: [leaver],
    });
    await checkIn(admin, night, [leaver]);
    assertEquals((await statusOf(organizer, night)).roundRobin, {
      state: "scheduled",
      players: 5,
      round: 2,
      rounds: 5,
    });
    const second = await pairOk(organizer, night, 2);
    assertEquals(second.round.pairing, "round_robin");
    assertEquals(
      second.round.boards.find((board) => board.bye)?.whiteId,
      players[1],
      "the second seed sits out round 2",
    );
    await reportRound(admin, second.round.id);

    // Then they really leave. Four are left, so nobody sits out, and nobody is paired with the leaver.
    await leave(night, leaver);
    const staying = players.filter((id) => id !== leaver);
    const met = new Set([...first.round.boards, ...second.round.boards].filter((board) => !board.bye).map(meeting));
    for (const number of [3, 4, 5]) {
      const before = await statusOf(organizer, night);
      assertEquals(
        before.roundRobin,
        number === 3
          ? { state: "ended", reason: "room-changed", arrived: [], left: [leaver] }
          : { state: "ended", reason: "paired-as-swiss", since: 3 },
      );
      const paired = await pairOk(organizer, night, number);
      assertEquals(paired.round.pairing, "swiss");
      assertValidRound(paired, staying);
      for (const board of paired.round.boards) {
        assertEquals(board.rematch, met.has(meeting(board)), `round ${number}, board ${board.board}`);
        met.add(meeting(board));
      }
      await reportRound(admin, paired.round.id);
    }

    // The leaver's games stand, and closing the night counts them.
    const closed = await call("close-night", { token: organizer.token, body: { eventId: night } });
    assertEquals(closed.status, 200, JSON.stringify(closed.body));
    const results = (closed.body as { results: { userId: string; gamesPlayed: number; byes: number }[] }).results;
    const theirs = results.find((result) => result.userId === leaver);
    // Seat 3 of 5 plays in rounds 1 and 2: one game each.
    assertEquals([theirs?.gamesPlayed, theirs?.byes], [2, 0]);
    assertEquals(results.length, 5);
  });
});

Deno.test("a round robin is chosen with round 1: it is refused when it does not fit, and for any later round", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const player = await person(admin, "player", "Test Player");
    made.people.push(organizer, player);
    const rounds = async (night: string) => {
      const { data, error } = await admin.from("rounds").select("number, pairing").eq("event_id", night).order(
        "number",
      );
      if (error) throw error;
      return data;
    };

    // Seven on a five-round night: refused in words, and nothing is paired as a Swiss instead.
    const seven = await room(admin, made, 7);
    const tooMany = await pair(organizer, seven.night, 1, true);
    assertEquals(tooMany.status, 409);
    assertEquals(tooMany.body, {
      error: "cannot-pair",
      message:
        "Round 1 cannot be paired: a round robin needs three or more players, and few enough that everyone can play everyone within the meetup's rounds.",
      blockers: [],
      nextRound: 1,
      problem: "round-robin-does-not-fit",
    });
    assertEquals(await rounds(seven.night), []);

    // Not a yes or a no.
    const six = await room(admin, made, 6);
    const bad = await pair(organizer, six.night, 1, "yes");
    assertEquals(bad.status, 400);
    assertEquals(bad.body, { error: "bad-request", message: "roundRobin must be true or false." });
    // Not from a player.
    const asPlayer = await call("pair-round", {
      token: player.token,
      body: { eventId: six.night, round: 1, roundRobin: true },
    });
    assertEquals(asPlayer.status, 403);
    assertEquals(await rounds(six.night), []);

    // Saying no is the same as saying nothing: a Swiss round.
    const swiss = await pairOk(organizer, six.night, 1, false);
    assertEquals(swiss.round.pairing, "swiss");
    assertEquals(
      (await statusOf(organizer, six.night)).roundRobin,
      null,
      "a Swiss night has nothing to say about a round robin",
    );
    // Asked for again as a round robin, on another phone: the round that is there, unchanged.
    const again = await pairOk(organizer, six.night, 1, true);
    assertEquals([again.created, again.round.pairing], [false, "swiss"]);
    assertEquals(again.round, swiss.round);

    // A round robin for round 2 of a Swiss night, and for round 2 of a round robin night.
    await reportRound(admin, swiss.round.id);
    const late = await pair(organizer, six.night, 2, true);
    assertEquals(late.status, 409);
    assertEquals(late.body, {
      error: "cannot-pair",
      message: "Round 2 cannot be paired: a round robin is chosen when round 1 is paired.",
      blockers: [],
      nextRound: 2,
      problem: "round-robin-not-first-round",
    });
    assertEquals(await rounds(six.night), [{ number: 1, pairing: "swiss" }]);

    const robin = await room(admin, made, 4);
    const first = await pairOk(organizer, robin.night, 1, true);
    await reportRound(admin, first.round.id);
    assertEquals((await pair(organizer, robin.night, 2, true)).status, 409);
    assertEquals((await pairOk(organizer, robin.night, 2)).round.pairing, "round_robin");
  });
});

Deno.test("a round robin round can be taken back: round 1 gives the choice back, a later round pairs the same again", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const { night, players } = await room(admin, made, 5);
    const boardsOf = (paired: Paired) =>
      paired.round.boards.map((board) => [board.board, board.whiteId, board.blackId]);

    // Round 1 as a round robin, taken back before anyone plays: both ways are on offer again.
    const first = await pairOk(organizer, night, 1, true);
    assertEquals(first.round.pairing, "round_robin");
    assertEquals((await statusOf(organizer, night)).roundRobin, {
      state: "scheduled",
      players: 5,
      round: 2,
      rounds: 5,
    });
    const taken = await unpair(organizer, night, 1);
    assertEquals(taken.body, { eventId: night, round: 1, deleted: true });
    assertEquals((await statusOf(organizer, night)).roundRobin, {
      state: "offered",
      players: 5,
      rounds: 5,
      bye: players[0],
    });
    const { count } = await admin.from("rounds").select("id", { count: "exact", head: true }).eq("event_id", night);
    assertEquals(count, 0);

    // Chosen again, it is the same round.
    const again = await pairOk(organizer, night, 1, true);
    assertEquals([again.created, again.round.pairing], [true, "round_robin"]);
    assertEquals(boardsOf(again), boardsOf(first));
    await reportRound(admin, again.round.id);

    // Round 2, taken back while untouched and paired again: the schedule's round 2 both times.
    const second = await pairOk(organizer, night, 2);
    assertEquals((await unpair(organizer, night, 2)).body, { eventId: night, round: 2, deleted: true });
    assertEquals((await statusOf(organizer, night)).roundRobin, {
      state: "scheduled",
      players: 5,
      round: 2,
      rounds: 5,
    });
    const secondAgain = await pairOk(organizer, night, 2);
    assertEquals(secondAgain.round.pairing, "round_robin");
    assertEquals(boardsOf(secondAgain), boardsOf(second));

    // Once someone has played on it, it stays, as on any night.
    await admin
      .from("games")
      .update({ result: "1-0", result_status: "submitted", result_submitted_at: new Date().toISOString() })
      .eq("id", secondAgain.round.boards[0]!.gameId);
    const started = await unpair(organizer, night, 2);
    assertEquals(started.status, 409);
    assertEquals(started.body, { error: "cannot-unpair", message: "Round 2 has started: board 1.", boards: [1] });

    // A second night: round 1 as a round robin, taken back, and paired as a Swiss instead.
    const other = await room(admin, made, 6);
    await pairOk(organizer, other.night, 1, true);
    assertEquals((await unpair(organizer, other.night, 1)).status, 200);
    const swiss = await pairOk(organizer, other.night, 1);
    assertEquals(swiss.round.pairing, "swiss");
    assertEquals((await statusOf(organizer, other.night)).roundRobin, null);

    // A third: round 2 taken back for a late arrival, who ends the round robin.
    const third = await room(admin, made, 4);
    const one = await pairOk(organizer, third.night, 1, true);
    await reportRound(admin, one.round.id);
    assertEquals((await pairOk(organizer, third.night, 2)).round.pairing, "round_robin");
    assertEquals((await unpair(organizer, third.night, 2)).status, 200);
    const late = await member(admin, "Late Arrival", 1500);
    made.people.push(late);
    await checkIn(admin, third.night, [late.id]);
    const withLate = await pairOk(organizer, third.night, 2);
    assertEquals(withLate.round.pairing, "swiss");
    assertValidRound(withLate, [...third.players, late.id]);
  });
});

Deno.test("two organizers choose differently at the same moment: one round, one way of pairing it", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const other = await person(admin, "organizer", "Other Organizer");
    made.people.push(organizer, other);
    for (let attempt = 0; attempt < 3; attempt++) {
      const { night, players } = await room(admin, made, 6);
      const [robin, swiss] = await Promise.all([pairOk(organizer, night, 1, true), pairOk(other, night, 1)]);
      assertEquals([robin.created, swiss.created].sort(), [false, true]);
      assertEquals(robin.round, swiss.round, "both are told the same round");
      assertValidRound(robin, players);
      const stored = await admin.from("rounds").select("pairing").eq("event_id", night);
      assertEquals(stored.data?.length, 1);
      assertEquals(stored.data?.[0]?.pairing, robin.round.pairing);
      // Whichever got there first decided how the night is paired.
      assertEquals(robin.round.pairing, robin.created ? "round_robin" : "swiss");
    }
  });
});
