// A hidden rating against the local stack: pairing reads ratings with the
// service role, which the switch does not touch, so a night pairs exactly the same with half the
// room hiding their ratings as with nobody hiding them. A player in the room is shown to really be
// kept from the hidden numbers. Needs `supabase start`.
import { assertEquals } from "@std/assert";
import { call, clientAs, type Person, person, reportRound, room, serviceRole, withCleanup } from "./local.ts";

const admin = await serviceRole();

interface Paired {
  round: { id: string; boards: { board: number; whiteId: string; blackId: string | null }[] };
}

async function pair(organizer: Person, eventId: string, round: number): Promise<Paired> {
  const { status, body } = await call("pair-round", { token: organizer.token, body: { eventId, round } });
  assertEquals(status, 200, JSON.stringify(body));
  return body as Paired;
}

async function unpair(organizer: Person, eventId: string, round: number) {
  const { status, body } = await call("unpair-round", { token: organizer.token, body: { eventId, round } });
  assertEquals(status, 200, JSON.stringify(body));
}

/** Who would have the bye if the round were paired now, as the organizer's screen asks. */
async function nextBye(organizer: Person, eventId: string): Promise<unknown> {
  const { status, body } = await call("night-status", { token: organizer.token, body: { eventId } });
  assertEquals(status, 200, JSON.stringify(body));
  return (body as { nextBye: unknown }).nextBye;
}

/** A round as "board: white v black", the part pairing decides. */
const boardsOf = (paired: Paired) =>
  paired.round.boards.map((board) => `${board.board}: ${board.whiteId} v ${board.blackId ?? "bye"}`);

async function hide(ids: readonly string[], hidden: boolean) {
  // The service role carries no user, so the database lets it set the switch, as the seed may.
  const { error } = await admin.from("profiles").update({ rating_hidden: hidden }).in("id", ids);
  if (error) throw error;
}

Deno.test("a night pairs the same with ratings hidden as with them showing", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const watcher = await person(admin, "player", "Test Watcher");
    made.people.push(organizer, watcher);
    const { night, players } = await room(admin, made, 9, { rounds: 3, players: [watcher.id] });
    // Every other player, from the top seed down, hides their rating.
    const hiding = players.filter((_, index) => index % 2 === 1);

    for (const number of [1, 2, 3]) {
      const byeShowing = await nextBye(organizer, night);
      const showing = await pair(organizer, night, number);
      await unpair(organizer, night, number);

      await hide(hiding, true);
      const watching = await clientAs(watcher);
      const seen = await watching.from("ratings").select("user_id").in("user_id", players);
      if (seen.error) throw seen.error;
      assertEquals(
        seen.data.map((row) => row.user_id).sort(),
        players.filter((id) => !hiding.includes(id)).sort(),
        "a player in the room reads every rating but the hidden ones",
      );
      const byeHidden = await nextBye(organizer, night);
      const hidden = await pair(organizer, night, number);

      assertEquals(boardsOf(hidden), boardsOf(showing), `round ${number} pairs the same`);
      assertEquals(byeHidden, byeShowing, `night-status names the same bye before round ${number}`);

      // Play the round as it was paired with the ratings hidden, and show them again for the next.
      await reportRound(admin, hidden.round.id);
      await hide(hiding, false);
    }
  });
});

// An opponent's exact numbers before and after a game with a
// hidden player could be run back through Glicko-2 to her rating. They are now the player's own and
// staff's: every member reads the whole numbers as before, and nobody but the player and staff reads
// a double, by naming it or by asking for every column.
Deno.test("a player reads another's whole numbers and not the exact ones, and their own exact ones through exact_rating()", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const ana = await person(admin, "player", "Test Ana");
    const ben = await person(admin, "player", "Test Ben");
    made.people.push(organizer, ana, ben);
    const { night } = await room(admin, made, 2, { rounds: 1, players: [ana.id, ben.id] });
    const paired = await pair(organizer, night, 1);
    const game = await admin.from("games").update({ result: "1-0", result_status: "final" }).eq(
      "round_id",
      paired.round.id,
    ).select("id");
    if (game.error) throw game.error;
    await hide([ana.id], true);

    const asBen = await clientAs(ben);
    const codeOf = (answer: { error: { code?: string } | null }) => answer.error?.code ?? "no error";
    // Ana is hidden: nothing of hers, as before. Ben's own whole numbers are his.
    const anas = await asBen.from("rating_history").select("rating_before, rating_after").eq("user_id", ana.id);
    assertEquals(anas.data, [], "Ben reads none of the hidden player's lines");
    const asAna = await clientAs(ana);
    const bens = await asAna.from("rating_history").select("rating_before, rating_after, games_played_after").eq(
      "user_id",
      ben.id,
    );
    if (bens.error) throw bens.error;
    assertEquals(bens.data.length, 1, "Ana reads her opponent's whole numbers before and after their game");
    assertEquals(
      codeOf(
        await asAna.from("rating_history").select("rating_exact_after, deviation_after, volatility_after").eq(
          "user_id",
          ben.id,
        ),
      ),
      "42501",
      "and not his exact numbers after it",
    );
    assertEquals(
      codeOf(await asAna.from("rating_history").select("deviation_before").eq("user_id", ben.id)),
      "42501",
      "nor before it",
    );
    assertEquals(
      codeOf(await asAna.from("rating_history").select("*").eq("user_id", ben.id)),
      "42501",
      "nor every column at once",
    );
    assertEquals(
      codeOf(await asAna.from("ratings").select("deviation").eq("user_id", ben.id)),
      "42501",
      "nor his deviation now",
    );
    const exactBen = await asAna.rpc("exact_rating", { p_player: ben.id });
    if (exactBen.error) throw exactBen.error;
    assertEquals(exactBen.data, [], "exact_rating() gives her no row of his");

    // Ben's own, and an organizer's view of anyone's, match what the database holds.
    const held = await admin.from("ratings").select("rating_exact, deviation, volatility, initial_deviation").eq(
      "user_id",
      ben.id,
    ).single();
    if (held.error) throw held.error;
    const own = await asBen.rpc("exact_rating", { p_player: ben.id });
    if (own.error) throw own.error;
    assertEquals(own.data, [held.data], "Ben reads his own rating in full");
    const lines = await admin.from("rating_history").select(
      "id, game_id, deviation_before, deviation_after, rating_exact_after, volatility_after",
    ).in("user_id", [ana.id]);
    if (lines.error) throw lines.error;
    const asOrganizer = await clientAs(organizer);
    const staff = await asOrganizer.rpc("exact_rating_history", { p_player: ana.id });
    if (staff.error) throw staff.error;
    assertEquals(staff.data, lines.data, "an organizer reads the hidden player's history in full");
  });
});
