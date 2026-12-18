// night-status against the local stack: the permission check end to end, and the answer for a
// night with games in every state. Needs `supabase start`; see supabase/README.md.
import { assertEquals, assertExists } from "@std/assert";
import {
  call,
  checkIn,
  localStack,
  makeNight,
  member,
  type Person,
  person,
  removeNight,
  removePeople,
  reportRound,
  room,
  serviceRole,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

Deno.test("night-status", async (t) => {
  const people: Person[] = [];
  const nights: string[] = [];
  const failures: unknown[] = [];
  try {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const boss = await person(admin, "admin", "Test Admin");
    const player = await person(admin, "player", "Test Player");
    people.push(organizer, boss, player);
    const night = await makeNight(admin, "Function test night");
    nights.push(night);

    await t.step("a call with no token is a 401", async () => {
      const { status, body } = await call("night-status", { body: { eventId: night } });
      assertEquals(status, 401);
      assertEquals(body, { error: "not-signed-in", message: "Sign in first." });
    });

    await t.step("a token that is not a live session is a 401, including the public key itself", async () => {
      for (const token of ["not-a-token", (await localStack()).anonKey]) {
        const { status, body } = await call("night-status", { token, body: { eventId: night } });
        assertEquals(status, 401);
        assertEquals(body, { error: "not-signed-in", message: "Sign in first." });
      }
    });

    await t.step("a signed-in player is a 403", async () => {
      const { status, body } = await call("night-status", { token: player.token, body: { eventId: night } });
      assertEquals(status, 403);
      assertEquals(body, { error: "not-staff", message: "Only an organizer or an admin can do this." });
    });

    await t.step("an organizer and an admin get the night's status", async () => {
      for (const staff of [organizer, boss]) {
        const { status, body } = await call("night-status", { token: staff.token, body: { eventId: night } });
        assertEquals(status, 200);
        assertEquals(body, {
          eventId: night,
          name: "Function test night",
          status: "open",
          format: "swiss",
          rounds: 3,
          roundsPaired: 0,
          nextRound: 1,
          checkedIn: 0,
          canPair: false,
          blockers: [{ kind: "too-few-players", checkedIn: 0 }],
          nextBye: null,
          // Nobody is checked in, so no round robin is on offer.
          roundRobin: null,
          // And nobody has asked to sit a round out.
          byeRequests: [],
        });
      }
    });

    await t.step("a bad body is a 400, an unknown night a 404, a GET a 405", async () => {
      const bad = await call("night-status", { token: organizer.token, body: { eventId: "tonight" } });
      assertEquals(bad.status, 400);
      assertEquals(bad.body, { error: "bad-request", message: "eventId must be a uuid." });
      const notJson = await call("night-status", { token: organizer.token, rawBody: "{" });
      assertEquals(notJson.status, 400);
      const missing = await call("night-status", {
        token: organizer.token,
        body: { eventId: crypto.randomUUID() },
      });
      assertEquals(missing.status, 404);
      assertEquals(missing.body, { error: "not-found", message: "No meetup with that id." });
      const get = await call("night-status", { token: organizer.token, method: "GET" });
      assertEquals(get.status, 405);
    });

    await t.step("the browser's preflight is answered", async () => {
      const { status, headers } = await call("night-status", { method: "OPTIONS" });
      assertEquals(status, 204);
      assertEquals(headers.get("Access-Control-Allow-Origin"), "*");
    });

    await t.step("a round with games in every state names what holds the next one up", async () => {
      // Eight players in the room, four boards in round 1, one in each state.
      const room = [organizer, boss, player];
      for (let i = 0; i < 5; i++) room.push(await person(admin, "player", `Test Player ${i + 2}`));
      people.push(...room.slice(3));
      const checkins = await admin.from("event_checkins").insert(
        room.map(({ id }) => ({ event_id: night, user_id: id })),
      );
      if (checkins.error) throw checkins.error;

      const round = await admin.from("rounds").insert({ event_id: night, number: 1 }).select("id").single();
      if (round.error) throw round.error;
      const at = (i: number) => room[i]!.id;
      const games = await admin.from("games").insert([
        {
          round_id: round.data.id,
          board: 1,
          white_id: at(0),
          black_id: at(1),
          result: "1-0",
          result_status: "final",
        },
        {
          round_id: round.data.id,
          board: 2,
          white_id: at(2),
          black_id: at(3),
          result: "0-1",
          result_status: "submitted",
        },
        {
          round_id: round.data.id,
          board: 3,
          white_id: at(4),
          black_id: at(5),
          result: "1-0",
          result_status: "flagged",
        },
        // A multi-row insert sends every column for every row, so the defaults are spelled out.
        { round_id: round.data.id, board: 4, white_id: at(6), black_id: at(7), result: null, result_status: "pending" },
      ]).select("id, board");
      if (games.error) throw games.error;
      const board4 = games.data.find((game) => game.board === 4);
      assertExists(board4);

      const before = await call("night-status", { token: organizer.token, body: { eventId: night } });
      assertEquals(before.status, 200);
      const status = before.body as Record<string, unknown>;
      assertEquals(status.roundsPaired, 1);
      assertEquals(status.nextRound, 2);
      assertEquals(status.checkedIn, 8);
      assertEquals(status.canPair, false);
      assertEquals(status.nextBye, null, "no bye is named while the round cannot be paired");
      assertEquals(status.blockers, [
        { kind: "unreported", boards: [4] },
        { kind: "disputed", boards: [3] },
      ]);

      const claim = await admin.from("no_show_claims").insert({
        game_id: board4.id,
        claimed_by: at(6),
        absent_user_id: at(7),
      });
      if (claim.error) throw claim.error;
      const after = await call("night-status", { token: organizer.token, body: { eventId: night } });
      assertEquals((after.body as Record<string, unknown>).blockers, [
        { kind: "disputed", boards: [3] },
        { kind: "no-show-claim", boards: [4] },
      ]);
    });

    await t.step("night-status writes no audit row", async () => {
      const { count, error } = await admin
        .from("audit_log")
        .select("id", { count: "exact", head: true })
        .in("actor_id", [organizer.id, boss.id]);
      if (error) throw error;
      assertEquals(count, 0);
    });
  } catch (error) {
    failures.push(error);
  }
  // Each part of the clean-up runs even if another fails. The first failure, in the test or the
  // clean-up, is the one reported.
  const cleanups = [...nights.map((night) => () => removeNight(admin, night)), () => removePeople(admin, people)];
  for (const cleanup of cleanups) await cleanup().catch((error: unknown) => failures.push(error));
  if (failures.length > 0) throw failures[0];
});

// The organizer's screen says who gets the bye before anyone taps "Pair round N". That is only
// worth saying if pair-round then does the same, so: preview, pair, compare, round after round, as
// people arrive late and leave early.
Deno.test("the bye night-status names is the bye pair-round gives", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const { night, players } = await room(admin, made, 9);
    const preview = async () => {
      const { status, body } = await call("night-status", { token: organizer.token, body: { eventId: night } });
      assertEquals(status, 200, JSON.stringify(body));
      return body as { checkedIn: number; canPair: boolean; nextRound: number; nextBye: string | null };
    };

    const late = await member(admin, "Late Arrival", 1500);
    const later = await member(admin, "Later Arrival", 1650);
    made.people.push(late, later);
    const byes: string[] = [];
    for (let number = 1; number <= 5; number++) {
      // Round 3: someone arrives, so the room is even. Round 4: someone leaves, so it is odd
      // again. Round 5: one more arrives and another leaves, so it is odd with a different crowd.
      if (number === 3) await checkIn(admin, night, [late.id]);
      if (number >= 4) {
        await admin.from("event_checkins").delete().eq("event_id", night).eq("user_id", players[number - 4]!);
      }
      if (number === 5) await checkIn(admin, night, [later.id]);
      const before = await preview();
      assertEquals(before.canPair, true);
      assertEquals(before.nextRound, number);
      // Asking twice changes nothing: the preview reads, and the same night gives the same answer.
      assertEquals((await preview()).nextBye, before.nextBye);

      const paired = await call("pair-round", { token: organizer.token, body: { eventId: night, round: number } });
      assertEquals(paired.status, 200, JSON.stringify(paired.body));
      const boards = (paired.body as { round: { id: string; boards: { whiteId: string; bye: boolean }[] } }).round;
      const bye = boards.boards.find((board) => board.bye)?.whiteId ?? null;
      assertEquals(before.nextBye, bye, `round ${number}: the preview named the bye pair-round gave`);
      assertEquals(bye === null, before.checkedIn % 2 === 0, `round ${number}: a bye exactly when the room is odd`);
      if (bye !== null) byes.push(bye);

      // While the round is being played, there is nothing to preview.
      assertEquals((await preview()).nextBye, null);
      await reportRound(admin, boards.id);
    }
    assertEquals(byes.length, 4, "rounds 1, 2, 4 and 5 had an odd room");
    assertEquals(new Set(byes).size, 4, "nobody had the bye twice");
  });
});
