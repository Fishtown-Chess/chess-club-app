// What a direct request through the API can change in a played night, and in what a player types
// (migration guardrails_on_played_nights_names_and_times). The pgTAP file of the same
// name holds every rule. This asks for them the way a signed-in organizer, admin or player would, so
// it sees the API's own answers (the status, the code and the words), and it does the one thing a
// pgTAP test cannot: two players saving one name at the same moment, from two connections.
import { assert, assertEquals } from "@std/assert";
import {
  call,
  clientAs,
  type Made,
  makeNight,
  person,
  serviceRole,
  sqlStateOf,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();
// Names this run gives, so that a database already in use holds nobody else by them.
const run = crypto.randomUUID().slice(0, 8);

/** A night with one round and one final rated game, White winning, made from the club's own side. */
async function playedNight(made: Made, name: string, whiteId: string, blackId: string, closed: boolean) {
  const night = await makeNight(admin, name, { rounds: 3 });
  made.nights.push(night);
  const round = await admin.from("rounds").insert({ event_id: night, number: 1 }).select("id").single();
  if (round.error) throw round.error;
  const game = await admin
    .from("games")
    .insert({
      round_id: round.data.id,
      board: 1,
      white_id: whiteId,
      black_id: blackId,
      result: "1-0",
      result_status: "final",
    })
    .select("id")
    .single();
  if (game.error) throw game.error;
  if (closed) {
    const done = await admin.from("events").update({ status: "closed" }).eq("id", night);
    if (done.error) throw done.error;
  }
  return { night, round: round.data.id, game: game.data.id };
}

/** Fails unless a full replay, run now, leaves these players' ratings as they are. */
async function assertRatingsEqualAReplay(userIds: readonly string[]) {
  const read = async () => {
    const { data, error } = await admin.from("ratings").select("user_id, rating_exact, deviation, games_played")
      .in("user_id", userIds).order("user_id");
    if (error) throw error;
    return data;
  };
  const before = await read();
  const replay = await admin.rpc("recompute_ratings");
  if (replay.error) throw replay.error;
  assertEquals(await read(), before);
}

Deno.test("an organizer, an admin and players ask through the API for what the guardrails settle", async (t) => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const clubAdmin = await person(admin, "admin", "Test Admin");
    const white = await person(admin, "player", "Test White");
    const black = await person(admin, "player", "Test Black");
    made.people.push(organizer, clubAdmin, white, black);
    const asOrganizer = await clientAs(organizer);
    const asAdmin = await clientAs(clubAdmin);
    // A player's own first save of their profile carries the agreement to the rules and terms, as the
    // app's first save does, or the database refuses it before it looks at the name.
    const terms = await admin.rpc("terms_version");
    if (terms.error) throw terms.error;
    const agreeing = { terms_version: terms.data as number };

    await t.step("a played night does not go back to draft, and only an admin deletes it", async () => {
      const { night } = await playedNight(made, `Guardrails S2 ${run}`, white.id, black.id, false);
      const back = await through.saveNight(organizer, night, { status: "draft" }, ["open"]);
      assertEquals(sqlStateOf(back), "23514");
      assertEquals(
        (back.body as { message: string }).message,
        "A night that has had a round paired can't go back to being a draft.",
      );
      const byOrganizer = await asOrganizer.from("events").delete().eq("id", night).select("id");
      assertEquals(byOrganizer.data, [], "an open night is not an organizer's to delete");
      const byAdmin = await asAdmin.from("events").delete().eq("id", night).select("id");
      assertEquals(byAdmin.error, null);
      assertEquals(byAdmin.data?.length, 1, "an admin deletes it");
    });

    await t.step("a closed night takes a corrected result from an organizer, and nothing else", async () => {
      const closed = await playedNight(made, `Guardrails S3 ${run}`, white.id, black.id, true);
      // A board nobody entered: the organizer and the admin played each other.
      const another = {
        round_id: closed.round,
        board: 2,
        white_id: organizer.id,
        black_id: clubAdmin.id,
        result: "1-0" as const,
        result_status: "final" as const,
      };
      const added = await asOrganizer.from("games").insert(another).select("id");
      assertEquals(added.error?.code, "42501");
      assertEquals(added.error?.message, "This night is closed. Only an admin can add a game to it.");
      const removed = await asOrganizer.from("games").delete().eq("id", closed.game).select("id");
      assertEquals(removed.error?.message, "This night is closed. Only an admin can remove a game from it.");
      const rounds = await asOrganizer.from("rounds").delete().eq("event_id", closed.night).select("id");
      assertEquals(rounds.error?.message, "This night is closed. Only an admin can add, change or remove its rounds.");

      // The app's correction, then its "Work the table out again".
      const corrected = await asOrganizer.from("games").update({ result: "0-1", result_status: "final" })
        .eq("id", closed.game).eq("result_status", "final").eq("result", "1-0").select("id");
      assertEquals(corrected.error, null);
      assertEquals(corrected.data?.length, 1, "an organizer corrects the result");
      const table = await call("recompute-standings", { token: organizer.token, body: { eventId: closed.night } });
      assertEquals(table.status, 200);

      // The admin's path: add a game, then work the table out again.
      const byAdmin = await asAdmin.from("games").insert(another).select("id");
      assertEquals(byAdmin.error, null);
      assertEquals(byAdmin.data?.length, 1, "an admin adds a game to the closed night");
      const again = await call("recompute-standings", { token: clubAdmin.token, body: { eventId: closed.night } });
      assertEquals(again.status, 200);
      const results = again.body as { changed: boolean; results: { userId: string }[] };
      assertEquals(results.changed, true);
      assertEquals(
        results.results.map((row) => row.userId).sort(),
        [white.id, black.id, organizer.id, clubAdmin.id].sort(),
        "the table has the admin's game in it",
      );
      await assertRatingsEqualAReplay([white.id, black.id, organizer.id, clubAdmin.id]);
    });

    await t.step(
      "only an admin moves the start of a night with a rated result, and the ratings follow at once",
      async () => {
        const { night } = await playedNight(made, `Guardrails S4 ${run}`, black.id, white.id, false);
        const byOrganizer = await through.saveNight(organizer, night, { starts_at: "2026-01-01T19:00:00Z" });
        assertEquals(sqlStateOf(byOrganizer), "42501");
        assertEquals(
          (byOrganizer.body as { message: string }).message,
          "This night has rated results, so when it starts can't change.",
        );
        const renamed = await asOrganizer.from("events").update({ name: `Guardrails S4 ${run}, renamed` }).eq(
          "id",
          night,
        )
          .select("id");
        assertEquals(renamed.data?.length, 1, "the organizer still renames it");
        const byAdmin = await through.saveNight(clubAdmin, night, { starts_at: "2026-01-01T19:00:00Z" });
        assertEquals(byAdmin.status, 200, JSON.stringify(byAdmin.body));
        assertEquals((byAdmin.body as { changed: boolean }).changed, true, "an admin moves it");
        await assertRatingsEqualAReplay([white.id, black.id]);
      },
    );

    await t.step("of two players saving one name at the same moment, one gets it", async () => {
      for (let attempt = 1; attempt <= 3; attempt++) {
        const first = await person(admin, "player", "Test Twin");
        const second = await person(admin, "player", "Test Twin");
        made.people.push(first, second);
        const name = `Twin ${run} ${attempt}`;
        const clients = [await clientAs(first), await clientAs(second)];
        const saves = await Promise.all(
          [first, second].map((who, index) =>
            clients[index]!.from("profiles").update({ display_name: name, ...agreeing }).eq("id", who.id).select("id")
          ),
        );
        const refused = saves.filter((save) => save.error !== null);
        assertEquals(refused.length, 1, `attempt ${attempt}: one save is refused`);
        assertEquals(refused[0]!.error?.code, "23505");
        assertEquals(refused[0]!.error?.message, "Someone else here already goes by that name.");
      }
    });

    await t.step("a name, and a dispute, that show nothing are refused", async () => {
      const asWhite = await clientAs(white);
      const invisible = String.fromCodePoint(0x200b).repeat(3);
      const named = await asWhite.from("profiles").update({ display_name: invisible, ...agreeing }).eq("id", white.id)
        .select("id");
      assertEquals(named.error?.code, "23514");

      const night = await makeNight(admin, `Guardrails S7 ${run}`, { rounds: 3 });
      made.nights.push(night);
      const round = await admin.from("rounds").insert({ event_id: night, number: 1 }).select("id").single();
      if (round.error) throw round.error;
      const game = await admin.from("games").insert({
        round_id: round.data.id,
        board: 1,
        white_id: white.id,
        black_id: black.id,
      })
        .select("id").single();
      if (game.error) throw game.error;
      const reported = await through.report(black, game.data.id, "0-1");
      assertEquals(reported.status, 200, JSON.stringify(reported.body));
      const blank = await asWhite.from("result_flags").insert({
        game_id: game.data.id,
        flagged_by: white.id,
        reason: "  \t\n ",
      });
      assertEquals(blank.error?.code, "23514");
      const disputed = await asWhite.from("result_flags").insert({
        game_id: game.data.id,
        flagged_by: white.id,
        reason: "White won (1-0).",
      });
      assertEquals(disputed.error, null, "a dispute as the app writes it is taken");
    });

    await t.step("a player's check-in is at the database's time, whatever the request says", async () => {
      const night = await makeNight(admin, `Guardrails S9 ${run}`, { rounds: 3 });
      made.nights.push(night);
      const checkedIn = await (await clientAs(white)).from("event_checkins")
        .insert({ event_id: night, user_id: white.id, checked_in_at: "2020-01-01T00:00:00Z" }).select("checked_in_at")
        .single();
      assertEquals(checkedIn.error, null);
      const at = Date.parse(checkedIn.data!.checked_in_at);
      assert(Math.abs(at - Date.now()) < 5 * 60_000, `checked in at ${checkedIn.data!.checked_in_at}, which is now`);
    });
  });
});
