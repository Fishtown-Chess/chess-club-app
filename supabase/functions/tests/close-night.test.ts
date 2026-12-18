// close-night and recompute-standings against the local stack: a five-round night played with
// pair-round and closed with the places and points packages/rules gives, who may call them, what
// holds a night up, a correction after closing, and a season adding up its nights.
import { assert, assertEquals } from "@std/assert";
import { swissNightResults, type SwissResult, type SwissRound } from "../../../packages/rules/src/index.ts";
import {
  call,
  makeSeason,
  type Person,
  person,
  reportRound,
  room,
  serviceRole,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

interface Result {
  userId: string;
  place: number;
  gamesPlayed: number;
  gamePoints: number;
  seasonPoints: number;
  wins: number;
  draws: number;
  losses: number;
  byes: number;
  forfeitWins: number;
  forfeitLosses: number;
}
interface Closed {
  eventId: string;
  closed: boolean;
  rounds: number;
  results: Result[];
}

async function pairAndReport(organizer: Person, eventId: string, round: number) {
  const { status, body } = await call("pair-round", { token: organizer.token, body: { eventId, round } });
  assertEquals(status, 200, JSON.stringify(body));
  await reportRound(admin, (body as { round: { id: string } }).round.id);
}

const close = (organizer: Person, eventId: string) =>
  call("close-night", { token: organizer.token, body: { eventId } });
const recompute = (organizer: Person, eventId: string) =>
  call("recompute-standings", { token: organizer.token, body: { eventId } });

/**
 * What packages/rules says the night's results are, worked out here straight from the games as
 * the database holds them, without the function's own reading of the night.
 */
async function expectedResults(eventId: string) {
  const { data, error } = await admin
    .from("games")
    .select("white_id, black_id, result, rounds!inner(number, event_id)")
    .eq("rounds.event_id", eventId);
  if (error) throw error;
  const rounds = new Map<number, SwissRound>();
  for (const game of data) {
    const number = (game.rounds as unknown as { number: number }).number;
    const round = rounds.get(number) ?? { games: [], byes: [] };
    if (game.black_id === null) (round.byes as string[]).push(game.white_id);
    else {
      (round.games as { white: string; black: string; result: SwissResult | null }[]).push({
        white: game.white_id,
        black: game.black_id,
        result: game.result,
      });
    }
    rounds.set(number, round);
  }
  const history = [...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([, round]) => round);
  const ids = [...new Set(data.flatMap((game) => [game.white_id, game.black_id]).filter((id) => id !== null))];
  // Ratings only decide the order among players who share a place, so any will do here.
  const results = swissNightResults(ids.map((id) => ({ id: id!, rating: 0 })), history);
  return new Map(results.map((result) => [result.id, result]));
}

/** Results keyed by player, in the shape the functions answer with. */
const byPlayer = (results: readonly Result[]) => new Map(results.map((result) => [result.userId, result]));

function assertMatchesRules(results: readonly Result[], expected: Awaited<ReturnType<typeof expectedResults>>) {
  assertEquals(results.length, expected.size, "a result for everyone who took part");
  for (const result of results) {
    const rules = expected.get(result.userId);
    assert(rules, `no expected result for ${result.userId}`);
    assertEquals(
      [
        result.place,
        result.gamePoints,
        result.seasonPoints,
        result.gamesPlayed,
        result.wins,
        result.draws,
        result.losses,
        result.byes,
      ],
      [rules.place, rules.points, rules.seasonPoints, rules.played, rules.wins, rules.draws, rules.losses, rules.byes],
      `results for ${result.userId}`,
    );
  }
}

Deno.test("a five-round night closes with the places and points the rules give, and can be worked out again", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const season = await makeSeason(admin, made);
    const { night, players } = await room(admin, made, 9, { seasonId: season });
    for (let round = 1; round <= 5; round++) await pairAndReport(organizer, night, round);

    const response = await close(organizer, night);
    assertEquals(response.status, 200, JSON.stringify(response.body));
    const closed = response.body as Closed;
    assertEquals([closed.eventId, closed.closed, closed.rounds], [night, true, 5]);
    assertEquals(closed.results.length, players.length);
    assertMatchesRules(closed.results, await expectedResults(night));
    assertEquals(
      closed.results.map((result) => result.place),
      [...closed.results.map((r) => r.place)].sort((a, b) => a - b),
    );

    // The night is closed, every result is final, and the season is this night.
    const event = await admin.from("events").select("status").eq("id", night).single();
    assertEquals(event.data?.status, "closed");
    const unsettled = await admin
      .from("games")
      .select("id, rounds!inner(event_id)", { count: "exact", head: true })
      .eq("rounds.event_id", night)
      .neq("result_status", "final");
    assertEquals(unsettled.count, 0);
    const standings = await admin.from("season_standings").select("user_id, points, nights_played").eq(
      "season_id",
      season,
    );
    assertEquals(
      new Map(standings.data!.map((row) => [row.user_id, [Number(row.points), row.nights_played]])),
      new Map(closed.results.map((result) => [result.userId, [result.seasonPoints, 1]])),
    );

    // Closing again changes nothing and answers with the same table.
    const again = await close(organizer, night);
    assertEquals(again.status, 200);
    assertEquals((again.body as Closed).closed, false);
    assertEquals((again.body as Closed).results, closed.results);

    // Nothing to correct: working it out again changes nothing.
    const same = await recompute(organizer, night);
    assertEquals(same.status, 200, JSON.stringify(same.body));
    assertEquals((same.body as { changed: boolean }).changed, false);

    // The organizer corrects round 5's top board the other way, through settle-result as the app does.
    const top = await admin
      .from("games")
      .select("id, result, rounds!inner(number, event_id)")
      .eq("rounds.event_id", night)
      .eq("rounds.number", 5)
      .eq("board", 1)
      .single();
    if (top.error) throw top.error;
    const flipped = top.data.result === "1-0" ? "0-1" : "1-0";
    const corrected = await through.settle(organizer, {
      action: "set",
      gameId: top.data.id,
      result: flipped,
      seen: { status: "final", result: top.data.result },
    });
    assertEquals(corrected.status, 200, JSON.stringify(corrected.body));
    assertEquals((corrected.body as { changed: boolean }).changed, true);

    const recomputed = await recompute(organizer, night);
    assertEquals(recomputed.status, 200, JSON.stringify(recomputed.body));
    const after = recomputed.body as { changed: boolean; results: Result[] };
    assertEquals(after.changed, true);
    assertMatchesRules(after.results, await expectedResults(night));
    const before = byPlayer(closed.results);
    assert(
      after.results.some((result) => result.gamePoints !== before.get(result.userId)!.gamePoints),
      "the correction moved someone's points",
    );
    const season2 = await admin.from("season_standings").select("user_id, points").eq("season_id", season);
    assertEquals(
      new Map(season2.data!.map((row) => [row.user_id, Number(row.points)])),
      new Map(after.results.map((result) => [result.userId, result.seasonPoints])),
      "the season follows the correction",
    );

    const audited = await admin
      .from("audit_log")
      .select("table_name, action")
      .eq("actor_id", organizer.id)
      .in("table_name", ["events", "event_results"]);
    assertEquals(
      audited.data!.map((row) => `${row.table_name} ${row.action}`).sort(),
      ["event_results INSERT", "event_results UPDATE", "events UPDATE"],
      "closing and the rewrite are audited against the organizer",
    );
  });
});

Deno.test("close-night and recompute-standings refuse who they should", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const player = await person(admin, "player", "Test Player");
    made.people.push(organizer, player);
    const { night } = await room(admin, made, 4);
    for (const name of ["close-night", "recompute-standings"]) {
      assertEquals((await call(name, { body: { eventId: night } })).status, 401);
      const asPlayer = await call(name, { token: player.token, body: { eventId: night } });
      assertEquals(asPlayer.status, 403);
      assertEquals((asPlayer.body as { error: string }).error, "not-staff");
      assertEquals((await call(name, { token: organizer.token, body: { eventId: "tonight" } })).status, 400);
      assertEquals((await call(name, { token: organizer.token, body: { eventId: crypto.randomUUID() } })).status, 404);
    }
    const event = await admin.from("events").select("status").eq("id", night).single();
    assertEquals(event.data?.status, "open", "nothing was closed");
  });
});

Deno.test("what holds a night up, and recomputing an open night", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const { night } = await room(admin, made, 4);

    const nothing = await close(organizer, night);
    assertEquals(nothing.status, 409);
    assertEquals(nothing.body, {
      error: "cannot-close",
      message: "The meetup cannot be closed yet.",
      blockers: [{ kind: "no-rounds" }],
    });

    const paired = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 1 } });
    const { id: roundId, boards } = (paired.body as { round: { id: string; boards: { gameId: string }[] } }).round;
    const unreported = await close(organizer, night);
    assertEquals((unreported.body as { blockers: unknown }).blockers, [{
      kind: "unreported",
      round: 1,
      boards: [1, 2],
    }]);

    await reportRound(admin, roundId);
    await admin.from("games").update({ result_status: "flagged" }).eq("id", boards[1]!.gameId);
    const disputed = await close(organizer, night);
    assertEquals(disputed.status, 409);
    assertEquals((disputed.body as { blockers: unknown }).blockers, [{ kind: "disputed", round: 1, boards: [2] }]);

    const open = await recompute(organizer, night);
    assertEquals(open.status, 409);
    assertEquals(open.body, {
      error: "cannot-recompute",
      message: "Only a closed meetup's table is worked out again.",
      status: "open",
    });

    // Settled, it closes after one round of five.
    await admin.from("games").update({ result_status: "submitted" }).eq("id", boards[1]!.gameId);
    const closed = await close(organizer, night);
    assertEquals(closed.status, 200, JSON.stringify(closed.body));
    assertEquals([(closed.body as Closed).closed, (closed.body as Closed).rounds], [true, 1]);
  });
});

Deno.test("a season adds up its closed nights, and a season scored by an unknown rule is not closed", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const season = await makeSeason(admin, made);
    const first = await room(admin, made, 4, { seasonId: season, rounds: 1 });
    const second = await room(admin, made, 4, { seasonId: season, rounds: 1, players: first.players });
    const totals = new Map<string, number>();
    for (const night of [first.night, second.night]) {
      await pairAndReport(organizer, night, 1);
      const closed = await close(organizer, night);
      assertEquals(closed.status, 200, JSON.stringify(closed.body));
      for (const result of (closed.body as Closed).results) {
        totals.set(result.userId, (totals.get(result.userId) ?? 0) + result.seasonPoints);
      }
    }
    const standings = await admin.from("season_standings").select("user_id, points, nights_played").eq(
      "season_id",
      season,
    );
    assertEquals(
      new Map(standings.data!.map((row) => [row.user_id, [Number(row.points), row.nights_played]])),
      new Map([...totals].map(([id, points]) => [id, [points, 2]])),
    );

    const odd = await makeSeason(admin, made, "ladder_v1");
    const third = await room(admin, made, 2, { seasonId: odd, rounds: 1, players: first.players.slice(0, 2) });
    await pairAndReport(organizer, third.night, 1);
    const refused = await close(organizer, third.night);
    assertEquals(refused.status, 409);
    assertEquals(refused.body, {
      error: "cannot-close",
      message: `The meetup's season scores by "ladder_v1", which the app does not know.`,
      scoringRule: "ladder_v1",
    });
  });
});
