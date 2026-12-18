// A Ladder season through the API: seat-quads seats the first night by club
// rating, players report their games as on any night, close-night ranks each quad with
// packages/rules, moves the ladder and writes the season; the second night seats from the ladder,
// with a newcomer and a player missing, is seated and taken back and seated again, needs an
// armageddon winner in each quad, and closes with them. Who may call seat-quads, and what it and
// close-night refuse.
import { assert, assertEquals } from "@std/assert";
import {
  closeLadderNight,
  type CloseLadderNightAnswer,
  type LadderNightGame,
  type NightStatusAnswer,
  perGamePointsFor,
  type SeatQuadsAnswer,
  type SwissResult,
} from "../../../packages/rules/src/index.ts";
import {
  call,
  checkIn,
  type Made,
  makeNight,
  makeSeason,
  member,
  type Person,
  person,
  serviceRole,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

const seat = (who: Person, eventId: string, undo = false) =>
  call("seat-quads", { token: who.token, body: undo ? { eventId, undo } : { eventId } });
const close = (who: Person, eventId: string, armageddon?: { quad: number; winner: string }[]) =>
  call("close-night", { token: who.token, body: armageddon ? { eventId, armageddon } : { eventId } });
const status = async (who: Person, eventId: string) => {
  const response = await call("night-status", { token: who.token, body: { eventId } });
  assertEquals(response.status, 200, JSON.stringify(response.body));
  return response.body as NightStatusAnswer;
};

async function ladderNight(made: Made, seasonId: string, name: string): Promise<string> {
  const night = await makeNight(admin, name, { format: "ladder", seasonId });
  made.nights.push(night);
  return night;
}

/** Every game of the night as the database holds it, with its quad's number. */
async function gamesOf(eventId: string): Promise<(LadderNightGame & { id: string })[]> {
  const sections = await admin.from("event_sections").select("id, number").eq("event_id", eventId);
  if (sections.error) throw sections.error;
  const numberOf = new Map(sections.data.map((section) => [section.id, section.number]));
  const games = await admin
    .from("games")
    .select("id, board, white_id, black_id, result, section_id, rounds!inner(number, event_id)")
    .eq("rounds.event_id", eventId);
  if (games.error) throw games.error;
  return games.data.map((game) => ({
    id: game.id,
    quad: numberOf.get(game.section_id!)!,
    round: (game.rounds as unknown as { number: number }).number,
    board: game.board,
    white: game.white_id,
    black: game.black_id!,
    result: game.result,
  }));
}

/** Quads as the database holds them, top first, players in seat order. */
async function seatsOf(eventId: string) {
  const members = await admin
    .from("event_section_members")
    .select("user_id, seat, won_armageddon, event_sections!inner(number)")
    .eq("event_id", eventId);
  if (members.error) throw members.error;
  const quads: { ids: string[]; pick: string | null }[] = [];
  for (const row of members.data.sort((a, b) => a.seat! - b.seat!)) {
    const number = (row.event_sections as unknown as { number: number }).number;
    quads[number - 1] ??= { ids: [], pick: null };
    quads[number - 1]!.ids.push(row.user_id);
    if (row.won_armageddon) quads[number - 1]!.pick = row.user_id;
  }
  return quads;
}

async function ladderOf(seasonId: string) {
  const rows = await admin
    .from("ladder_positions")
    .select("user_id, rank, quad, missed_weeks, as_of_event_id")
    .eq("season_id", seasonId)
    .order("rank");
  if (rows.error) throw rows.error;
  return rows.data;
}

/** Sets a result on every game of the night that has none, as the players would have reported it. */
async function reportAll(eventId: string, result: (game: LadderNightGame) => SwissResult) {
  for (const game of await gamesOf(eventId)) {
    if (game.result !== null) continue;
    const { error } = await admin
      .from("games")
      .update({ result: result(game), result_status: "submitted", result_submitted_at: new Date().toISOString() })
      .eq("id", game.id);
    if (error) throw error;
  }
}

Deno.test("a Ladder season: the first night by rating, the second from the ladder, each closed", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const season = await makeSeason(admin, made);
    await admin.from("seasons").update({ format: "ladder" }).eq("id", season);

    // Nine players, the one who reports through the app among them, rated 1900 down to 1604.
    const reporter = await person(admin, "player", "Test Reporter");
    made.people.push(reporter);
    await admin.from("profiles").update({ external_rating: 1826, external_rating_source: "other" }).eq(
      "id",
      reporter.id,
    );
    const players: string[] = [];
    for (let i = 0; i < 9; i++) {
      if (i === 2) {
        players.push(reporter.id);
        continue;
      }
      const { id } = await member(admin, `Ladder ${i + 1}`, 1900 - i * 37);
      made.people.push({ id });
      players.push(id);
    }
    const ratings = await admin.from("ratings").select("user_id, rating").in("user_id", players);
    const byRating = [...ratings.data!].sort((a, b) => b.rating - a.rating).map((row) => row.user_id);

    // Week 1 ----------------------------------------------------------------------------------------
    const week1 = await ladderNight(made, season, "Ladder week 1");
    await checkIn(admin, week1, players);

    const before = await status(organizer, week1);
    assertEquals([before.format, before.canPair, before.ladder?.seated, before.ladder?.canSeat], [
      "ladder",
      false,
      false,
      true,
    ]);
    assertEquals(before.ladder!.ifSeatedNow, [byRating.slice(0, 4), byRating.slice(4)]);
    assertEquals(before.ladder!.closeBlockers, [{ kind: "not-seated" }]);

    // Only staff seat a night.
    assertEquals((await call("seat-quads", { body: { eventId: week1 } })).status, 401);
    const refused = await seat(reporter, week1);
    assertEquals([refused.status, (refused.body as { error: string }).error], [403, "not-staff"]);

    const seated = await seat(organizer, week1);
    assertEquals(seated.status, 200, JSON.stringify(seated.body));
    const quads = seated.body as SeatQuadsAnswer;
    assertEquals([quads.created, quads.rounds], [true, 5]);
    assertEquals(quads.quads.map((q) => [q.number, q.label, q.players, q.rounds]), [
      [1, "Quad 1", byRating.slice(0, 4), 3],
      [2, "Quad 2", byRating.slice(4), 5],
    ]);
    // Quad 1 at boards 1 and 2 every round, Quad 2 at boards 3 and 4.
    assertEquals(new Set(quads.quads[0]!.games.map((g) => g.board)), new Set([1, 2]));
    assertEquals(new Set(quads.quads[1]!.games.map((g) => g.board)), new Set([3, 4]));
    assertEquals(quads.quads.map((q) => q.games.length), [6, 10]);
    assertEquals(
      (await ladderOf(season)).map((row) => [row.user_id, row.rank, row.as_of_event_id]),
      byRating.map((id, i) => [id, i + 1, week1]),
    );

    const again = await seat(organizer, week1);
    assertEquals((again.body as SeatQuadsAnswer).created, false);
    assertEquals((again.body as SeatQuadsAnswer).quads, quads.quads);

    // A Ladder night is not paired or unpaired round by round.
    const paired = await call("pair-round", { token: organizer.token, body: { eventId: week1, round: 6 } });
    assertEquals(paired.status, 409);
    assertEquals((paired.body as { blockers: unknown[] }).blockers[0], { kind: "not-swiss", format: "ladder" });
    const unpaired = await call("unpair-round", { token: organizer.token, body: { eventId: week1, round: 5 } });
    assertEquals([unpaired.status, (unpaired.body as { error: string }).error], [409, "cannot-unpair"]);

    // The higher seat wins every game. The reporter reports their last game first, through the
    // app, as any player would: quads play at their own pace.
    const seatOf = new Map(byRating.map((id, i) => [id, i]));
    const higher = (
      white: string,
      black: string,
    ): SwissResult => (seatOf.get(white)! < seatOf.get(black)! ? "1-0" : "0-1");
    const theirs = quads.quads[0]!.games.filter((g) => g.whiteId === reporter.id || g.blackId === reporter.id);
    const last = theirs.at(-1)!;
    const reported = await through.report(reporter, last.gameId, higher(last.whiteId, last.blackId));
    assertEquals(reported.status, 200, JSON.stringify(reported.body));
    assertEquals((reported.body as { nextRound: unknown }).nextRound, null, "a Ladder night pairs no next round");
    const game = await admin.from("games").select("result_status").eq("id", last.gameId).single();
    assertEquals(game.data?.result_status, "final", "a reported ladder game stands at once");
    const kept = await seat(organizer, week1, true);
    assertEquals([kept.status, (kept.body as { error: string }).error], [409, "cannot-unseat"]);

    const early = await close(organizer, week1);
    assertEquals([early.status, (early.body as { error: string }).error], [409, "cannot-close"]);
    assert((early.body as { blockers: { kind: string }[] }).blockers.every((b) => b.kind === "unreported"));

    await reportAll(week1, (g) => higher(g.white, g.black));
    const ready = await status(organizer, week1);
    assertEquals([ready.ladder?.canClose, ready.ladder?.canUnseat], [true, false]);
    assert(ready.ladder!.quads.every((q) => q.table.done && !q.table.needsPick));

    const ladderBefore = (await ladderOf(season)).map((row) => row.user_id);
    const expected = closeLadderNight({
      date: "",
      finale: false,
      ladder: ladderBefore,
      missed: {},
      absence: 2,
      quads: await seatsOf(week1),
      games: await gamesOf(week1),
      points: perGamePointsFor("per_game")!,
    });
    const closed = await close(organizer, week1);
    assertEquals(closed.status, 200, JSON.stringify(closed.body));
    const table = closed.body as CloseLadderNightAnswer;
    assertEquals([table.closed, table.format], [true, "ladder"]);
    assertEquals(
      table.results.map((
        r,
      ) => [r.userId, r.section, r.place, r.gamePoints, r.seasonPoints, r.gamesPlayed, r.wins, r.losses]),
      expected.results.map((r) => [r.id, r.quad, r.place, r.points, r.seasonPoints, r.played, r.wins, r.losses]),
      "the results are the rules' for the games as the database holds them",
    );
    assertEquals(
      table.ladder.map((p) => [p.userId, p.rank, p.quad, p.missedWeeks]),
      expected.ladder.map((p) => [p.id, p.rank, p.quad, p.missed]),
    );
    // Quad 2's winner climbs into Quad 1, and Quad 1's last place drops to Quad 2.
    assertEquals(table.ladder[3]!.userId, table.results.find((r) => r.section === 2 && r.place === 1)!.userId);
    assertEquals(table.ladder[4]!.userId, table.results.find((r) => r.section === 1 && r.place === 4)!.userId);

    const standings = await admin.from("season_standings").select("user_id, points, quad_wins").eq("season_id", season);
    assertEquals(
      new Map(standings.data!.map((row) => [row.user_id, [Number(row.points), row.quad_wins]])),
      new Map(table.results.map((r) => [r.userId, [r.seasonPoints, r.place === 1 ? 1 : 0]])),
      "the season adds the night up, with the quads won",
    );
    const twice = await close(organizer, week1);
    assertEquals([(twice.body as CloseLadderNightAnswer).closed, (twice.body as CloseLadderNightAnswer).results], [
      false,
      table.results,
    ]);
    const recomputed = await call("recompute-standings", { token: organizer.token, body: { eventId: week1 } });
    assertEquals([recomputed.status, (recomputed.body as { error: string }).error], [409, "cannot-recompute"]);

    // Week 2: one regular away, one newcomer --------------------------------------------------------
    const ladderAfter1 = table.ladder.map((p) => p.userId);
    const away = ladderAfter1[0]!;
    const newcomer = await member(admin, "Ladder newcomer", 300);
    made.people.push(newcomer);
    const week2 = await ladderNight(made, season, "Ladder week 2");
    await checkIn(admin, week2, [...players.filter((id) => id !== away), newcomer.id]);

    // Rated 300, the newcomer is in the lowest band, so joins the ladder after everyone on it.
    const first = (await seat(organizer, week2)).body as SeatQuadsAnswer;
    const here = [...ladderAfter1.filter((id) => id !== away), newcomer.id];
    assertEquals(first.quads.map((q) => q.players), [here.slice(0, 4), here.slice(4)]);
    assertEquals((await ladderOf(season)).map((row) => row.user_id), [...ladderAfter1, newcomer.id]);
    // Taken back before anyone plays, the newcomer leaves the ladder; seated again, the same quads.
    const undone = await seat(organizer, week2, true);
    assertEquals([undone.status, (undone.body as { deleted: boolean }).deleted], [200, true]);
    assertEquals((await ladderOf(season)).map((row) => row.user_id), ladderAfter1);
    assertEquals(((await seat(organizer, week2, true)).body as { deleted: boolean }).deleted, false);
    const second = (await seat(organizer, week2)).body as SeatQuadsAnswer;
    assertEquals(second.quads.map((q) => q.players), first.quads.map((q) => q.players));

    // Every game a draw: each quad is tied for first, and closing asks for its armageddon winners.
    await reportAll(week2, () => "1/2-1/2");
    const tied = await close(organizer, week2);
    assertEquals(tied.status, 409, JSON.stringify(tied.body));
    assertEquals((tied.body as { blockers: unknown[] }).blockers, [
      { kind: "armageddon", quad: 1, tied: here.slice(0, 4) },
      { kind: "armageddon", quad: 2, tied: here.slice(4) },
    ]);
    const bad = await close(organizer, week2, [{ quad: 1, winner: "not a player" }]);
    assertEquals(bad.status, 400);
    const winners = [{ quad: 1, winner: here[2]! }, { quad: 2, winner: here[8]! }];
    const done = await close(organizer, week2, winners);
    assertEquals(done.status, 200, JSON.stringify(done.body));
    const night2 = done.body as CloseLadderNightAnswer;
    assertEquals(night2.results.filter((r) => r.place === 1).map((r) => r.userId), [here[2], here[8]]);
    assertEquals((await seatsOf(week2)).map((q) => q.pick), [here[2], here[8]], "the winners are kept");
    // The player away has missed a week; the newcomer is on the ladder for good.
    const missed = new Map(night2.ladder.map((p) => [p.userId, p.missedWeeks]));
    assertEquals([missed.get(away), missed.get(newcomer.id), night2.ladder.length], [1, 0, 10]);
    const nights = await admin.from("season_standings").select("user_id, nights_played").eq("season_id", season);
    assertEquals(new Map(nights.data!.map((row) => [row.user_id, row.nights_played])).get(away), 1);
  });
});

Deno.test("seat-quads and close-night refuse what they should", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    made.people.push(organizer);
    const lonely = await makeNight(admin, "A ladder night of one", { format: "ladder" });
    made.nights.push(lonely);
    const one = await member(admin, "Only one", 1200);
    made.people.push(one);
    await checkIn(admin, lonely, [one.id]);
    const swiss = await makeNight(admin, "A Swiss night", { rounds: 3 });
    made.nights.push(swiss);

    const few = await seat(organizer, lonely);
    assertEquals([few.status, (few.body as { error: string }).error], [409, "cannot-seat"]);
    assertEquals((few.body as { blockers: unknown[] }).blockers, [{ kind: "too-few-players", checkedIn: 1 }]);
    const notLadder = await seat(organizer, swiss);
    assertEquals((notLadder.body as { blockers: unknown[] }).blockers, [
      { kind: "not-ladder", format: "swiss" },
      { kind: "too-few-players", checkedIn: 0 },
    ]);
    assertEquals(((await seat(organizer, lonely, true)).body as { deleted: boolean }).deleted, false);
    const unseated = await close(organizer, lonely);
    assertEquals([unseated.status, (unseated.body as { blockers: unknown[] }).blockers], [409, [{
      kind: "not-seated",
    }]]);
    const missing = await seat(organizer, crypto.randomUUID());
    assertEquals(missing.status, 404);
    assertEquals((await call("seat-quads", { token: organizer.token, body: { eventId: "nope" } })).status, 400);

    // A night of no season is seated by rating and closed without a ladder.
    const two = await member(admin, "Second one", 1300);
    made.people.push(two);
    await checkIn(admin, lonely, [two.id]);
    const pair = (await seat(organizer, lonely)).body as SeatQuadsAnswer;
    assertEquals(pair.quads.map((q) => [q.players, q.rounds]), [[[two.id, one.id], 2]]);
    await reportAll(lonely, (g) => (g.white === two.id ? "1-0" : "0-1"));
    const closed = (await close(organizer, lonely)).body as CloseLadderNightAnswer;
    assertEquals([closed.closed, closed.ladder, closed.results.map((r) => [r.userId, r.gamePoints])], [true, [], [
      [two.id, 2],
      [one.id, 0],
    ]]);
  });
});
