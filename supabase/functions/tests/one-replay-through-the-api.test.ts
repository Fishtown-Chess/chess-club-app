// Removing a player, deleting a played night and deleting a night's rounds, through the API, each
// with one replay of the ratings however many games it touches.
//
// Each of these used to replay every rating once for each final game: a night of 60 games in a
// database of 1,560 was stopped by the API's eight second statement timeout every time. See the
// migration one_replay_for_a_deleted_night_or_a_removed_player and the pgTAP file of the same name,
// which counts the replays inside the database. This calls each one the way a signed-in admin or
// organizer would, under the API's own rules (row-level security, `safeupdate`, the timeout), and
// counts the replay from outside. A replay writes rating_history again from the first game the
// change can have moved, with the next ids in the table's sequence, so the lines
// written since a mark are the ones with higher ids, and the ids used by one request against those
// lines say how many times that happened.
import { assert, assertEquals } from "@std/assert";
import { clientAs, makeNight, member, type Person, person, removeNight, removePeople, serviceRole } from "./local.ts";

const admin = await serviceRole();

/** The highest id rating_history has given out, and how many rows it holds now. */
async function history(): Promise<{ lastId: number; rows: number }> {
  const last = await admin.from("rating_history").select("id").order("id", { ascending: false }).limit(1);
  if (last.error) throw last.error;
  const count = await admin.from("rating_history").select("id", { count: "exact", head: true });
  if (count.error) throw count.error;
  return { lastId: last.data[0]?.id ?? 0, rows: count.count ?? 0 };
}

/**
 * Fails unless the history was written again once since `before`, from where the change was: one
 * replay, not none and not two. A replay uses one id for each line it writes, and every line it
 * writes is still there afterwards, so the ids used are the lines with an id above the mark; a
 * second replay from the same place would use as many again. `atLeast` is how many lines the games
 * after the change must have been given. The check leaves room for a game that something else
 * settled in the same moment.
 */
async function assertOneReplaySince(before: { lastId: number }, what: string, atLeast: number) {
  const after = await history();
  assert(after.rows > 0, "there are rated games left to replay");
  const fresh = await admin.from("rating_history").select("id", { count: "exact", head: true }).gt("id", before.lastId);
  if (fresh.error) throw fresh.error;
  const written = fresh.count ?? 0;
  const used = after.lastId - before.lastId;
  assert(written >= atLeast, `${what}: ${written} lines were written again, but the games after it have ${atLeast}`);
  assert(
    used >= written && used < 2 * written,
    `${what}: ${written} lines were written again once, but ${used} ids were used`,
  );
}

/** Each player's whole rating, and every line of history for these players. */
async function ratingsOf(userIds: readonly string[]) {
  const ratings = await admin
    .from("ratings")
    .select("user_id, rating, rating_exact, deviation, volatility, games_played")
    .in("user_id", userIds)
    .order("user_id");
  if (ratings.error) throw ratings.error;
  const lines = await admin
    .from("rating_history")
    .select("user_id, game_id, rating_before, rating_after")
    .in("user_id", userIds)
    .order("game_id")
    .order("user_id");
  if (lines.error) throw lines.error;
  return { ratings: ratings.data, history: lines.data };
}

/** Fails unless a full replay leaves these players' ratings and history exactly as they are. */
async function assertAReplayChangesNothing(userIds: readonly string[]) {
  const before = await ratingsOf(userIds);
  const replay = await admin.rpc("recompute_ratings");
  if (replay.error) throw replay.error;
  assertEquals(await ratingsOf(userIds), before);
}

/** A closed night for six players: two rounds of three boards, every game final. */
async function playedNight(name: string, players: readonly string[]): Promise<{ night: string; games: string[] }> {
  const night = await makeNight(admin, name, { rounds: 2 });
  const games: string[] = [];
  // Round 1 is 1-2, 3-4, 5-6; round 2 turns the room so everyone has both colours over the night.
  const pairings = [
    [[0, 1], [2, 3], [4, 5]],
    [[3, 0], [5, 2], [1, 4]],
  ];
  const results = ["1-0", "0-1", "1/2-1/2"] as const;
  for (const [index, boards] of pairings.entries()) {
    const round = await admin.from("rounds").insert({ event_id: night, number: index + 1 }).select("id").single();
    if (round.error) throw round.error;
    const inserted = await admin
      .from("games")
      .insert(boards.map(([white, black], board) => ({
        round_id: round.data.id,
        board: board + 1,
        white_id: players[white!]!,
        black_id: players[black!]!,
        result: results[(board + index) % 3]!,
        result_status: "final" as const,
      })))
      .select("id");
    if (inserted.error) throw inserted.error;
    games.push(...inserted.data.map((game) => game.id));
  }
  const closed = await admin.from("events").update({ status: "closed" }).eq("id", night);
  if (closed.error) throw closed.error;
  return { night, games };
}

Deno.test("a removed player, a deleted night and deleted rounds each replay the ratings once, through the API", async (t) => {
  const people: { id: string }[] = [];
  const signedIn: Person[] = [];
  const nights: string[] = [];
  const placeholders: string[] = [];
  const failures: unknown[] = [];
  try {
    const clubAdmin = await person(admin, "admin", "Test Admin");
    const organizer = await person(admin, "organizer", "Test Organizer");
    signedIn.push(clubAdmin, organizer);
    const players: string[] = [];
    for (let i = 0; i < 6; i++) {
      const { id } = await member(admin, `Replay Player ${i + 1}`, 1500 - i * 60);
      people.push({ id });
      players.push(id);
    }
    const leaving = players[0]!;
    const staying = players.slice(1);

    const first = await playedNight("Replay test night one", players);
    nights.push(first.night);
    const second = await playedNight("Replay test night two", players);
    nights.push(second.night);
    // A third night that nobody deletes, so there is always something left to replay.
    const third = await playedNight("Replay test night three", players);
    nights.push(third.night);
    await assertAReplayChangesNothing(players);

    await t.step("an admin removes a player with games in both colours, in one request and one replay", async () => {
      const profile = await admin.from("profiles").select("display_name").eq("id", leaving).single();
      if (profile.error) throw profile.error;
      const before = { history: await history(), ratings: (await ratingsOf(staying)).ratings };

      const { data, error } = await (await clientAs(clubAdmin)).rpc("remove_player", {
        p_player: leaving,
        p_confirm_name: profile.data.display_name,
      });
      assertEquals(error, null);
      const answer = data as { placeholderId: string; games: number };
      placeholders.push(answer.placeholderId);
      people.splice(people.findIndex((one) => one.id === leaving), 1);
      assertEquals(answer.games, 6, "two games on each of three nights moved");

      // From their first game on: all three nights, six games each, two lines a game.
      await assertOneReplaySince(before.history, "removing a player", 36);
      assertEquals((await ratingsOf(staying)).ratings, before.ratings, "everyone else's rating is as it was");
      await assertAReplayChangesNothing([...staying, answer.placeholderId]);
    });
    const everyone = [...staying, ...placeholders];

    await t.step("an organizer cannot delete a played night", async () => {
      const { data, error } = await (await clientAs(organizer)).from("events").delete().eq("id", first.night).select(
        "id",
      );
      assertEquals(error, null);
      assertEquals(data, [], "row-level security leaves the night where it is");
    });

    await t.step("an admin deletes a played night in one request and one replay", async () => {
      const before = await history();
      const { data, error } = await (await clientAs(clubAdmin)).from("events").delete().eq("id", first.night).select(
        "id",
      );
      assertEquals(error, null);
      assertEquals(data?.length, 1);

      const left = await admin.from("rating_history").select("id").in("game_id", first.games);
      if (left.error) throw left.error;
      assertEquals(left.data, [], "the night's games are out of the history");
      // From the first game after it: nights two and three.
      await assertOneReplaySince(before, "deleting a night of six games", 24);
      await assertAReplayChangesNothing(everyone);
    });

    // A closed night's rounds are an admin's to delete; an organizer deletes the
    // rounds of a night that is still open.
    await t.step("an organizer cannot delete the rounds of a closed night", async () => {
      const before = await history();
      const { error } = await (await clientAs(organizer)).from("rounds").delete().eq("event_id", second.night)
        .select("id");
      assertEquals(error?.code, "42501");
      assertEquals(error?.message, "This night is closed. Only an admin can add, change or remove its rounds.");
      assertEquals((await history()).lastId, before.lastId, "nothing was replayed");
      const reopened = await admin.from("events").update({ status: "open" }).eq("id", second.night);
      if (reopened.error) throw reopened.error;
    });

    await t.step("an organizer deletes both rounds of a night in one request and one replay", async () => {
      const before = await history();
      const { data, error } = await (await clientAs(organizer)).from("rounds").delete().eq("event_id", second.night)
        .select("id");
      assertEquals(error, null);
      assertEquals(data?.length, 2);

      // From the first game after them: night three.
      await assertOneReplaySince(before, "deleting two rounds of three games each", 12);
      const { ratings } = await ratingsOf(everyone);
      for (const row of ratings) {
        assertEquals(row.games_played, 2, "each has the third night's two games and no others");
      }
      await assertAReplayChangesNothing(everyone);
    });
  } catch (error) {
    failures.push(error);
  }
  const cleanups = [
    ...nights.map((night) => () => removeNight(admin, night)),
    async () => {
      if (placeholders.length === 0) return;
      await admin.from("audit_log").delete().in("row_id", placeholders);
      const { error } = await admin.from("profiles").delete().in("id", placeholders);
      if (error) throw error;
    },
    () => removePeople(admin, [...people, ...signedIn]),
  ];
  for (const cleanup of cleanups) await cleanup().catch((error: unknown) => failures.push(error));
  if (failures.length > 0) throw failures[0];
});
