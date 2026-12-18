// An admin removing a player's account through the API.
//
// remove_player() is a database function, not an edge function, but an admin may call it through
// the API, and every request there runs with Supabase's `safeupdate`. The pgTAP suite
// (supabase/tests/19_remove_a_player.sql) runs as the database owner and cannot see that, so this
// calls it the way the app would: a player is refused, an admin removes someone who played.
import { assert, assertEquals } from "@std/assert";
import { clientAs, makeNight, type Person, person, removeNight, removePeople, serviceRole } from "./local.ts";

const admin = await serviceRole();

Deno.test("an admin removes a player who has played, through the API", async (t) => {
  const people: Person[] = [];
  const nights: string[] = [];
  const placeholders: string[] = [];
  const notRemoved: Person[] = [];
  const failures: unknown[] = [];
  try {
    const clubAdmin = await person(admin, "admin", "Test Admin");
    const leaving = await person(admin, "player", "Test Leaving");
    const staying = await person(admin, "player", "Test Staying");
    people.push(clubAdmin, staying);
    notRemoved.push(leaving);
    const night = await makeNight(admin, "Removal test night");
    nights.push(night);

    const round = await admin.from("rounds").insert({ event_id: night, number: 1 }).select("id").single();
    if (round.error) throw round.error;
    const game = await admin
      .from("games")
      .insert({
        round_id: round.data.id,
        board: 1,
        white_id: leaving.id,
        black_id: staying.id,
        result: "1-0",
        result_status: "final",
      })
      .select("id")
      .single();
    if (game.error) throw game.error;
    const closed = await admin.from("events").update({ status: "closed" }).eq("id", night);
    if (closed.error) throw closed.error;

    const rating = async (id: string) => {
      const { data, error } = await admin.from("ratings").select("rating").eq("user_id", id).single();
      if (error) throw error;
      return data.rating;
    };
    const before = await rating(staying.id);
    const profile = await admin.from("profiles").select("display_name").eq("id", leaving.id).single();
    if (profile.error) throw profile.error;
    const name = profile.data.display_name;

    await t.step("a player cannot run it", async () => {
      const { error } = await (await clientAs(staying)).rpc("remove_player", {
        p_player: leaving.id,
        p_confirm_name: name,
      });
      assertEquals(error?.code, "42501");
    });

    await t.step("an admin can, and the game stays with a placeholder", async () => {
      const { data, error } = await (await clientAs(clubAdmin)).rpc("remove_player", {
        p_player: leaving.id,
        p_confirm_name: name,
      });
      assertEquals(error, null);
      const answer = data as { placeholderId: string; displayName: string; games: number };
      placeholders.push(answer.placeholderId);
      notRemoved.length = 0;
      assertEquals(answer.games, 1);
      assert(/^Former player \d+$/.test(answer.displayName));

      const account = await admin.auth.admin.getUserById(leaving.id);
      assert(account.error !== null, "the account is gone");
      const moved = await admin.from("games").select("white_id").eq("id", game.data.id).single();
      if (moved.error) throw moved.error;
      assertEquals(moved.data.white_id, answer.placeholderId);
      assertEquals(await rating(staying.id), before, "the opponent's rating is as it was");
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
    () => removePeople(admin, [...people, ...notRemoved]),
  ];
  for (const cleanup of cleanups) await cleanup().catch((error: unknown) => failures.push(error));
  if (failures.length > 0) throw failures[0];
});
