// An organizer correcting or removing a final game, through the API as the app does it.
//
// Every request through the API runs with Supabase's `safeupdate`, which refuses an UPDATE or
// DELETE with no WHERE clause. Changing a final game replays every rating (recompute_ratings()),
// and the replay used to empty rating_history with a bare DELETE, so both of these failed for
// every organizer. The pgTAP suite runs as the database owner, without safeupdate, and could not
// see it; supabase/tests/14_writes_name_their_rows.sql now checks the functions' text as well.
import { assert, assertEquals } from "@std/assert";
import { clientAs, makeNight, type Person, person, removeNight, removePeople, serviceRole, through } from "./local.ts";

const admin = await serviceRole();

Deno.test("an organizer corrects, then removes, a final game through the API", async (t) => {
  const people: Person[] = [];
  const nights: string[] = [];
  const failures: unknown[] = [];
  try {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const white = await person(admin, "player", "Test White");
    const black = await person(admin, "player", "Test Black");
    people.push(organizer, white, black);
    const night = await makeNight(admin, "Ratings test night");
    nights.push(night);

    const round = await admin.from("rounds").insert({ event_id: night, number: 1 }).select("id").single();
    if (round.error) throw round.error;
    const game = await admin
      .from("games")
      .insert({
        round_id: round.data.id,
        board: 1,
        white_id: white.id,
        black_id: black.id,
        result: "1-0",
        result_status: "final",
      })
      .select("id")
      .single();
    if (game.error) throw game.error;
    const gameId = game.data.id;

    /** Each player's rating before and after this game, from rating_history. */
    const history = async () => {
      const { data, error } = await admin
        .from("rating_history")
        .select("user_id, rating_before, rating_after")
        .eq("game_id", gameId);
      if (error) throw error;
      return Object.fromEntries(data.map((row) => [row.user_id, row.rating_after - row.rating_before]));
    };
    const won = await history();
    assert(won[white.id]! > 0 && won[black.id]! < 0, "the final game moved both ratings, White up");

    const asOrganizer = await clientAs(organizer);

    await t.step("correcting the result replays the ratings", async () => {
      const corrected = await through.settle(organizer, {
        action: "set",
        gameId,
        result: "0-1",
        seen: { status: "final", result: "1-0" },
      });
      assertEquals(corrected.body, { changed: true, nextRound: null });
      const replayed = await history();
      assert(replayed[white.id]! < 0 && replayed[black.id]! > 0, "after the correction Black went up");
    });

    await t.step("removing the game replays the ratings without it", async () => {
      // A game of an open night is no longer the browser's to take away: an admin
      // would, with the service role.
      const refused = await asOrganizer.from("games").delete().eq("id", gameId);
      assertEquals(refused.error?.code, "42501");
      const { error } = await admin.from("games").delete().eq("id", gameId);
      assertEquals(error, null);
      assertEquals(await history(), {});
      const { data, error: readError } = await admin
        .from("ratings")
        .select("user_id, rating, initial_rating, games_played")
        .in("user_id", [white.id, black.id]);
      if (readError) throw readError;
      for (const row of data) {
        assertEquals(row.games_played, 0);
        assertEquals(row.rating, row.initial_rating);
      }
    });
  } catch (error) {
    failures.push(error);
  }
  const cleanups = [...nights.map((night) => () => removeNight(admin, night)), () => removePeople(admin, people)];
  for (const cleanup of cleanups) await cleanup().catch((error: unknown) => failures.push(error));
  if (failures.length > 0) throw failures[0];
});
