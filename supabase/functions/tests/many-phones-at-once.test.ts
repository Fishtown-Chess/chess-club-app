// Writes that arrive at the same moment, through the API as the app makes them.
//
// The pgTAP suite is one session, so it cannot have two requests in flight at once. These can:
// two organizers each correcting a final game used to leave every row of rating_history there
// twice, and an opponent's dispute and confirmation of the same result used to both stand. See the
// migration one_writer_for_ratings_and_settling_skips_what_changed and the pgTAP file of the same name.
// A player's report landing as an organizer made the game final used to turn it back into a report
// of the player's result (migration hold_a_game_or_a_night_before_reading_it).
//
// A race is not certain to happen on any one run. Before the fix both tests failed on each of the
// three runs tried; what they assert must hold on every run.
import { assert, assertEquals } from "@std/assert";
import {
  clientAs,
  makeNight,
  member,
  type Person,
  person,
  serviceRole,
  sqlStateOf,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

/** The rating history of these games: who, which game, and the rating before and after. */
async function historyOf(gameIds: readonly string[]) {
  const { data, error } = await admin
    .from("rating_history")
    .select("user_id, game_id, rating_before, rating_after")
    .in("game_id", gameIds)
    .order("game_id")
    .order("user_id");
  if (error) throw error;
  return data;
}

/** Each player's rating as the formula carries it, for comparing with a replay. */
async function ratingsOf(userIds: readonly string[]) {
  const { data, error } = await admin
    .from("ratings")
    .select("user_id, rating, rating_exact, deviation, volatility, games_played")
    .in("user_id", userIds)
    .order("user_id");
  if (error) throw error;
  return data;
}

/** Fails unless each of these games has exactly one row for each of its two players. */
function assertOneRowPerPlayer(
  history: Awaited<ReturnType<typeof historyOf>>,
  games: readonly { id: string; white_id: string; black_id: string | null }[],
  when: string,
) {
  for (const game of games) {
    const players = history.filter((row) => row.game_id === game.id).map((row) => row.user_id).sort();
    assertEquals(players, [game.white_id, game.black_id!].sort(), `${when}: one row for each player of the game`);
  }
}

/** Fails unless a full replay leaves these ratings and this history exactly as they are. */
async function assertAReplayChangesNothing(userIds: readonly string[], gameIds: readonly string[]) {
  const before = { ratings: await ratingsOf(userIds), history: await historyOf(gameIds) };
  const replay = await admin.rpc("recompute_ratings");
  if (replay.error) throw replay.error;
  assertEquals({ ratings: await ratingsOf(userIds), history: await historyOf(gameIds) }, before);
}

Deno.test("two organizers correct two final games at the same moment", async () => {
  await withCleanup(admin, async (made) => {
    const first = await person(admin, "organizer", "Test Organizer One");
    const second = await person(admin, "organizer", "Test Organizer Two");
    made.people.push(first, second);
    const players: string[] = [];
    for (let i = 0; i < 4; i++) {
      const { id } = await member(admin, `Player ${i + 1}`, 1500 - i * 100);
      made.people.push({ id });
      players.push(id);
    }
    const night = await makeNight(admin, "Two corrections at once");
    made.nights.push(night);
    const round = await admin.from("rounds").insert({ event_id: night, number: 1 }).select("id").single();
    if (round.error) throw round.error;
    const inserted = await admin
      .from("games")
      .insert([
        {
          round_id: round.data.id,
          board: 1,
          white_id: players[0]!,
          black_id: players[1]!,
          result: "1-0",
          result_status: "final",
        },
        {
          round_id: round.data.id,
          board: 2,
          white_id: players[2]!,
          black_id: players[3]!,
          result: "1-0",
          result_status: "final",
        },
      ])
      .select("id, board, white_id, black_id")
      .order("board");
    if (inserted.error) throw inserted.error;
    const games = inserted.data;
    const ids = games.map((game) => game.id);
    assertOneRowPerPlayer(await historyOf(ids), games, "before any correction");

    // Each correction replays every rating. Five times over, so the two replays overlap. Each goes
    // through settle-result as the app sends it, naming the result the screen saw.
    const results = ["0-1", "1/2-1/2", "1-0"] as const;
    const seen: string[] = ["1-0", "1-0"];
    const correct = (organizer: Person, game: number, result: string) =>
      through.settle(organizer, {
        action: "set",
        gameId: ids[game]!,
        result,
        seen: { status: "final", result: seen[game] },
      });
    for (let turn = 0; turn < 5; turn++) {
      const [one, two] = await Promise.all([
        correct(first, 0, results[turn % 3]!),
        correct(second, 1, results[(turn + 1) % 3]!),
      ]);
      assertEquals([one.status, two.status], [200, 200], "both corrections are saved");
      assertEquals([one.body, two.body], [{ changed: true, nextRound: null }, { changed: true, nextRound: null }]);
      seen[0] = results[turn % 3]!;
      seen[1] = results[(turn + 1) % 3]!;
      assertOneRowPerPlayer(await historyOf(ids), games, `after corrections ${turn + 1}`);
    }
    await assertAReplayChangesNothing(players, ids);
  });
});

// Every White's report is final the moment it is saved, so the opponent's
// confirmation, which only a report still waiting took, is always refused; the dispute is always
// taken, and leaves the result counting. Eight reports rated at once, then sixteen taps together.
Deno.test("an opponent disputes and confirms the same result at the same moment", async () => {
  await withCleanup(admin, async (made) => {
    const opponent = await person(admin, "player", "Test Opponent");
    made.people.push(opponent);
    // Eight games, one a round, with the opponent as Black in each: a player is on one board a round.
    const rounds = 8;
    const night = await makeNight(admin, "A dispute and a confirmation at once", { rounds });
    made.nights.push(night);
    const roundRows = await admin
      .from("rounds")
      .insert(Array.from({ length: rounds }, (_, i) => ({ event_id: night, number: i + 1 })))
      .select("id, number")
      .order("number");
    if (roundRows.error) throw roundRows.error;
    const whites: string[] = [];
    for (let i = 0; i < rounds; i++) {
      const { id } = await member(admin, `White ${i + 1}`, 1400 + i * 25);
      made.people.push({ id });
      whites.push(id);
    }
    const inserted = await admin
      .from("games")
      .insert(
        roundRows.data.map((round, i) => ({
          round_id: round.id,
          board: 1,
          white_id: whites[i]!,
          black_id: opponent.id,
        })),
      )
      .select("id, white_id, black_id");
    if (inserted.error) throw inserted.error;
    const games = inserted.data;
    const ids = games.map((game) => game.id);
    // Every White reports a win.
    const reported = await admin
      .from("result_submissions")
      .insert(games.map((game) => ({ game_id: game.id, submitted_by: game.white_id, result: "1-0" as const })));
    if (reported.error) throw reported.error;

    // The opponent taps both buttons on every game, all sixteen requests together.
    const asOpponent = await clientAs(opponent);
    const answers = await Promise.all(games.map(async (game) => {
      const [dispute, confirmation] = await Promise.all([
        asOpponent.from("result_flags").insert({
          game_id: game.id,
          flagged_by: opponent.id,
          reason: "Not what happened",
        }),
        asOpponent.from("result_confirmations").insert({ game_id: game.id, confirmed_by: opponent.id }),
      ]);
      return { game: game.id, dispute: dispute.error, confirmation: confirmation.error };
    }));

    const [now, flags, confirmations] = await Promise.all([
      admin.from("games").select("id, result_status").in("id", ids),
      admin.from("result_flags").select("game_id").in("game_id", ids).is("superseded_at", null),
      admin.from("result_confirmations").select("game_id").in("game_id", ids).is("superseded_at", null),
    ]);
    if (now.error) throw now.error;
    if (flags.error) throw flags.error;
    if (confirmations.error) throw confirmations.error;
    for (const answer of answers) {
      assertEquals(answer.dispute, null, "the dispute is taken");
      // The codes the app reads as "the game changed": refused by the policy, or by the trigger.
      assert(answer.confirmation !== null, `nothing is left to confirm: ${JSON.stringify(answer)}`);
      assert(
        ["42501", "23514", "23505"].includes(answer.confirmation.code),
        `refused as moved on: ${answer.confirmation.code}`,
      );
      assertEquals(
        {
          status: now.data.find((game) => game.id === answer.game)?.result_status,
          flags: flags.data.filter((flag) => flag.game_id === answer.game).length,
          confirmations: confirmations.data.filter((row) => row.game_id === answer.game).length,
        },
        { status: "final", flags: 1, confirmations: 0 },
      );
    }

    // Every report was rated as it landed, and the disputes changed nothing.
    const history = await historyOf(ids);
    assertOneRowPerPlayer(history, games, "after the reports and disputes");
    assertEquals(history.length, games.length * 2, "every game moved both ratings, disputed or not");
    await assertAReplayChangesNothing([opponent.id, ...whites], ids);
  });
});

Deno.test("a player reports as an organizer makes the same game final", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const reporter = await person(admin, "player", "Test Reporter");
    made.people.push(organizer, reporter);
    // Eight games, one a round, with the reporter as White in each: a player is on one board a round.
    const rounds = 8;
    const night = await makeNight(admin, "A report and a final result at once", { rounds });
    made.nights.push(night);
    const roundRows = await admin
      .from("rounds")
      .insert(Array.from({ length: rounds }, (_, i) => ({ event_id: night, number: i + 1 })))
      .select("id, number")
      .order("number");
    if (roundRows.error) throw roundRows.error;
    const blacks: string[] = [];
    for (let i = 0; i < rounds; i++) {
      const { id } = await member(admin, `Black ${i + 1}`, 1400 + i * 25);
      made.people.push({ id });
      blacks.push(id);
    }
    const inserted = await admin
      .from("games")
      .insert(
        roundRows.data.map((round, i) => ({
          round_id: round.id,
          board: 1,
          white_id: reporter.id,
          black_id: blacks[i]!,
        })),
      )
      .select("id, white_id, black_id");
    if (inserted.error) throw inserted.error;
    const games = inserted.data;
    const ids = games.map((game) => game.id);

    // On every game the organizer taps "Black won 0-1" as the reporter reports a win, all sixteen
    // requests together, each through its function as the app sends it. Each final
    // result applies a rating, one at a time, so most of them hold their game for a moment while the
    // other is on its way to it. The organizer's screen saw the game with no result, so whichever
    // lands second finds it moved on and changes nothing.
    const answers = await Promise.all(games.map(async (game) => {
      const [final, report] = await Promise.all([
        through.settle(organizer, {
          action: "set",
          gameId: game.id,
          result: "0-1",
          seen: { status: "pending", result: null },
        }),
        through.report(reporter, game.id, "1-0"),
      ]);
      return { game: game.id, final, report };
    }));

    const now = await admin.from("games").select("id, result, result_status").in("id", ids);
    if (now.error) throw now.error;
    let refused = 0;
    for (const answer of answers) {
      assertEquals(answer.final.status, 200, JSON.stringify(answer.final.body));
      const organizerFirst = (answer.final.body as { changed: boolean }).changed;
      // A report that came second, or while the result was being saved, is refused with a code the
      // app reads as the game moving on; one that came first stands, and the organizer's changes nothing.
      if (answer.report.status !== 200) {
        assert(
          ["42501", "23505"].includes(sqlStateOf(answer.report) ?? ""),
          `the report is refused as moved on: ${JSON.stringify(answer.report.body)}`,
        );
        refused++;
      }
      assertEquals(organizerFirst, answer.report.status !== 200, "exactly one of the two is saved");
      assertEquals(
        now.data.find((game) => game.id === answer.game),
        { id: answer.game, result: organizerFirst ? "0-1" : "1-0", result_status: "final" },
        "the game is final with the result that landed first, never a report waiting",
      );
    }
    const history = await historyOf(ids);
    assertOneRowPerPlayer(history, games, "after the final results");
    await assertAReplayChangesNothing([reporter.id, ...blacks], ids);
    console.log(`reports racing a final result: ${refused} of ${games.length} refused`);
  });
});
