// The next round is paired by the write that makes the last result of a round count,
// against the local stack: report-result and settle-result write as the person, refuse whom
// the database refuses, and, when the write finished a round, pair the next one in the same request
// as the night's organizer, or the club's first admin when its maker no longer runs it. Not for the
// first result of a round, nor a room that cannot be paired, which says why. The
// browser can no longer make those writes itself. A no-show claim waits five minutes after pairing.
// pgTAP 79 and 80 have the database's half; a night in sections is in sections.test.ts. Needs
// `supabase start`.
import { assert, assertEquals } from "@std/assert";
import {
  call,
  clientAs,
  type Made,
  type Person,
  person,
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
}
interface Paired {
  round: { id: string; number: number; boards: Board[] };
}

/** A night of four players who each have a session, its maker the organizer, with round 1 paired. */
async function nightOfFour(made: Made, organizer: Person, rounds = 3) {
  const players: Person[] = [];
  for (let i = 0; i < 4; i++) players.push(await person(admin, "player", `Next Round ${i + 1}`));
  made.people.push(...players);
  const { night } = await room(admin, made, 4, { rounds, players: players.map((p) => p.id) });
  const madeBy = await admin.from("events").update({ created_by: organizer.id }).eq("id", night);
  if (madeBy.error) throw madeBy.error;
  const paired = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 1 } });
  assertEquals(paired.status, 200, JSON.stringify(paired.body));
  const round = (paired.body as Paired).round;
  const playerOf = (id: string) => players.find((p) => p.id === id)!;
  return { night, players, round, playerOf };
}

async function roundsOf(night: string) {
  const { data, error } = await admin.from("rounds").select("id, number").eq("event_id", night).order("number");
  if (error) throw error;
  return data;
}

Deno.test("the last report of a round pairs the next, as the night's organizer", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Next Round Organizer");
    made.people.push(organizer);
    const { night, round, playerOf } = await nightOfFour(made, organizer);
    const [first, second] = round.boards;

    const none = await call("report-result", { body: { gameId: first!.gameId, result: "1-0" } });
    assertEquals(none.status, 401);
    const notTheirs = await through.report(playerOf(second!.whiteId), first!.gameId, "1-0");
    assertEquals(sqlStateOf(notTheirs), "42501", "a player reports only their own game, as the policy has it");
    const direct = await (await clientAs(playerOf(first!.whiteId))).from("result_submissions").insert({
      game_id: first!.gameId,
      submitted_by: first!.whiteId,
      result: "1-0",
    });
    assertEquals(direct.error?.code, "42501", "nor from the browser by itself");

    const one = await through.report(playerOf(first!.whiteId), first!.gameId, "1-0");
    assertEquals(one.body, { gameId: first!.gameId, nextRound: null }, "the first result pairs nothing");
    assertEquals((await roundsOf(night)).length, 1);

    const two = await through.report(playerOf(second!.blackId!), second!.gameId, "1/2-1/2");
    assertEquals(two.status, 200, JSON.stringify(two.body));
    assertEquals(two.body, { gameId: second!.gameId, nextRound: { paired: true, round: 2 } }, "the last pairs round 2");
    const rounds = await roundsOf(night);
    assertEquals(rounds.map((r) => r.number), [1, 2]);
    const audited = await admin.from("audit_log").select("actor_id").eq("table_name", "rounds").eq("action", "INSERT")
      .eq("row_id", rounds[1]!.id);
    assertEquals(audited.data?.map((row) => row.actor_id), [organizer.id], "paired in the night's organizer's name");
    const report = await admin.from("games").select("result_status, finalized_by").eq("id", second!.gameId).single();
    assertEquals(report.data, { result_status: "final", finalized_by: second!.blackId }, "and the report is theirs");
  });
});

Deno.test("an organizer's result, a claim, and a room too small to pair", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Next Round Organizer");
    const unlisted = await person(admin, "organizer", "Next Round Unlisted", { listed: false });
    made.people.push(organizer, unlisted);
    const { night, round, players, playerOf } = await nightOfFour(made, organizer);
    const [first, second] = round.boards;
    const set = (who: Person, gameId: string, result: string, seen: { status: string; result: string | null }) =>
      through.settle(who, { action: "set", gameId, result, seen });

    const player = await set(playerOf(first!.whiteId), first!.gameId, "1-0", { status: "pending", result: null });
    assertEquals(player.status, 403, "a player has no organizer's results");
    const notTheirs = await set(unlisted, first!.gameId, "1-0", { status: "pending", result: null });
    assertEquals(notTheirs.status, 403, "nor an organizer who does not run the night");
    const missing = await set(organizer, crypto.randomUUID(), "1-0", { status: "pending", result: null });
    assertEquals(missing.status, 404);
    const direct = await (await clientAs(organizer)).from("games").update({ result: "1-0", result_status: "final" })
      .eq("id", first!.gameId);
    assertEquals(direct.error?.code, "42501", "and not from the browser by itself");

    // The first result of the round pairs nothing.
    assertEquals((await set(organizer, first!.gameId, "1-0", { status: "pending", result: null })).body, {
      changed: true,
      nextRound: null,
    });
    const stale = await set(organizer, second!.gameId, "0-1", { status: "final", result: "1-0" });
    assertEquals(stale.body, { changed: false, nextRound: null }, "a game not as the screen saw it is left alone");

    // A claim: refused for five minutes after pairing, then held up the round until settled.
    const asWhite = await clientAs(playerOf(second!.whiteId));
    const early = await asWhite.from("no_show_claims").insert({
      game_id: second!.gameId,
      claimed_by: second!.whiteId,
      absent_user_id: second!.blackId!,
    });
    assertEquals(early.error?.code, "FSR02", "a no-show claim opens five minutes after the round is paired");
    const ago = await admin.from("rounds").update({ created_at: new Date(Date.now() - 600_000).toISOString() })
      .eq("id", round.id);
    if (ago.error) throw ago.error;
    const claimed = await asWhite.from("no_show_claims").insert({
      game_id: second!.gameId,
      claimed_by: second!.whiteId,
      absent_user_id: second!.blackId!,
    }).select("id").single();
    if (claimed.error) throw claimed.error;

    // Leave only two in the room, one of them the absent player. Upholding the claim finishes the
    // round and checks them out, so round 2 cannot be paired: it says why and leaves it to the
    // organizer. (A held night pairs nothing either: pgTAP 79.)
    const gone = await admin.from("event_checkins").delete().eq("event_id", night).in(
      "user_id",
      players.filter((p) => p.id !== first!.whiteId && p.id !== second!.blackId).map((p) => p.id),
    );
    if (gone.error) throw gone.error;
    const upheld = await through.settle(organizer, { action: "claim", claimId: claimed.data.id, upheld: true });
    assertEquals(upheld.status, 200, JSON.stringify(upheld.body));
    assertEquals(upheld.body, { changed: true, nextRound: { paired: false, round: 2, reason: "cannot-pair" } });
    assertEquals((await roundsOf(night)).length, 1, "nothing paired; the organizer pairs it when they can");
  });
});

Deno.test("a round that starts by itself is paired as the club's first admin when the night's maker no longer runs it", async () => {
  await withCleanup(admin, async (made) => {
    const maker = await person(admin, "organizer", "Next Round Maker", { listed: false });
    const boss = await person(admin, "admin", "Next Round Admin");
    made.people.push(maker, boss);
    const { night, round } = await nightOfFour(made, boss);
    const madeBy = await admin.from("events").update({ created_by: maker.id }).eq("id", night);
    if (madeBy.error) throw madeBy.error;
    for (const board of round.boards) {
      const answer = await through.settle(boss, {
        action: "set",
        gameId: board.gameId,
        result: "1-0",
        seen: { status: "pending", result: null },
      });
      assertEquals(answer.status, 200, JSON.stringify(answer.body));
    }
    const rounds = await roundsOf(night);
    assertEquals(rounds.length, 2);
    const first = await admin.from("roles").select("user_id").eq("role", "admin").order("created_at").limit(1).single();
    if (first.error) throw first.error;
    const audited = await admin.from("audit_log").select("actor_id").eq("table_name", "rounds").eq("action", "INSERT")
      .eq("row_id", rounds[1]!.id);
    assertEquals(audited.data?.map((row) => row.actor_id), [first.data.user_id]);
    assert(first.data.user_id !== maker.id);
  });
});
