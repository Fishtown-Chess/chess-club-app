// An organizer's taps during a round through the round-taps function, against the local stack: the
// night's organizer gives a player a bye and takes it back, holds the next round and lets it go, and
// swaps two players' boards; a player is refused, an organizer who does not run the night is refused
// by the database, and the browser's own version of each is refused, whoever makes it, while a
// player's own bye is still the browser's call. pgTAP 94 has each write in the database. Needs
// `supabase start`.
import { assertEquals } from "@std/assert";
import { call, clientAs, type Person, person, room, serviceRole, sqlStateOf, withCleanup } from "./local.ts";

const admin = await serviceRole();

const tap = (someone: Person, body: Record<string, unknown>) => call("round-taps", { token: someone.token, body });

Deno.test("a bye, a hold and a swap through the round-taps function", async (t) => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Olu Taps");
    const elsewhere = await person(admin, "organizer", "Uma Taps", { listed: false });
    const ana = await person(admin, "player", "Ana Taps");
    made.people.push(organizer, elsewhere, ana);
    const { night, players } = await room(admin, made, 5, { players: [ana.id] });
    const bo = players[1]!;
    const paired = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 1 } });
    assertEquals(paired.status, 200, JSON.stringify(paired.body));
    const boards = (paired.body as { round: { boards: { gameId: string; whiteId: string; blackId: string | null }[] } })
      .round.boards.filter((board) => board.blackId !== null);
    const [first, second] = [boards[0]!, boards[1]!];
    const swap = {
      action: "swap",
      first: { gameId: first.gameId, userId: first.whiteId },
      second: { gameId: second.gameId, userId: second.whiteId },
    };
    const byes = async () =>
      (await admin.from("bye_requests").select("user_id, round").eq("event_id", night).order("round")).data;
    const held = async () => (await admin.from("events").select("next_round_held").eq("id", night).single()).data;
    const whites = async () =>
      (await admin.from("games").select("white_id").in("id", [first.gameId, second.gameId]).order("board")).data
        ?.map((game) => game.white_id);

    await t.step("no token is a 401, a player a 403, and a body that is none of the four a 400", async () => {
      const bye = { action: "bye", eventId: night, userId: bo, round: 2 };
      assertEquals((await call("round-taps", { body: bye })).status, 401);
      assertEquals((await tap(ana, bye)).status, 403);
      assertEquals((await tap(organizer, { ...bye, action: "sit-out" })).status, 400);
      assertEquals((await tap(organizer, { ...bye, round: 0 })).status, 400, "a round is a round");
      assertEquals((await tap(organizer, { action: "hold", eventId: night })).status, 400, "a hold says which way");
      assertEquals((await tap(organizer, { action: "hold", eventId: night, held: true, section: 3 })).status, 400);
      assertEquals((await tap(organizer, { action: "swap", first: swap.first })).status, 400, "a swap names two seats");
      assertEquals(await byes(), []);
    });

    await t.step("the browser's own version is refused, an organizer's too", async () => {
      const browser = await clientAs(organizer);
      const bye = await browser.rpc("request_bye", { p_event: night, p_round: 2, p_player: bo });
      assertEquals(bye.error?.code, "42501");
      const back = await browser.rpc("withdraw_bye", { p_event: night, p_round: 2, p_player: bo });
      assertEquals(back.error?.code, "42501");
      const hold = await browser.from("events").update({ next_round_held: true }).eq("id", night);
      assertEquals(hold.error?.code, "42501");
      const section = await browser.rpc("hold_section_round", { p_event: night, p_section: 1, p_held: true });
      assertEquals(section.data, false, "a night of one section has no section to hold, so nothing is written");
      const swapped = await browser.rpc("swap_players", {
        p_first_game: first.gameId,
        p_first: first.whiteId,
        p_second_game: second.gameId,
        p_second: second.whiteId,
      });
      assertEquals(swapped.error?.code, "42501");
      assertEquals([await byes(), await held(), await whites()], [[], { next_round_held: false }, [
        first.whiteId,
        second.whiteId,
      ]]);
    });

    await t.step("a player's own bye is still the browser's call", async () => {
      const browser = await clientAs(ana);
      assertEquals((await browser.rpc("request_bye", { p_event: night, p_round: 3 })).data, { created: true });
      assertEquals((await browser.rpc("withdraw_bye", { p_event: night, p_round: 3 })).data, { deleted: true });
    });

    await t.step("the organizer gives a player a bye and takes it back, in their own name", async () => {
      const bye = { action: "bye", eventId: night, userId: bo, round: 2 };
      assertEquals((await tap(organizer, bye)).body, { changed: true });
      assertEquals((await tap(organizer, bye)).body, { changed: false }, "twice is once");
      assertEquals(await byes(), [{ user_id: bo, round: 2 }]);
      const log = await admin.from("audit_log").select("actor_id").eq("table_name", "bye_requests")
        .eq("action", "INSERT").eq("actor_id", organizer.id);
      assertEquals(log.data?.length, 1);
      const late = await tap(organizer, { ...bye, round: 1 });
      assertEquals([late.status, sqlStateOf(late)], [409, "FSC03"], "a paired round is the database's refusal");
      const notTheirs = await tap(elsewhere, { ...bye, action: "bye-back" });
      assertEquals([notTheirs.status, sqlStateOf(notTheirs)], [409, "42501"], "and so is a night they do not run");
      assertEquals((await tap(organizer, { ...bye, action: "bye-back" })).body, { changed: true });
      assertEquals((await tap(organizer, { ...bye, action: "bye-back" })).body, { changed: false });
      assertEquals(await byes(), []);
    });

    await t.step("holds the next round and lets it go", async () => {
      assertEquals((await tap(elsewhere, { action: "hold", eventId: night, held: true })).body, { changed: false });
      assertEquals(await held(), { next_round_held: false }, "not by an organizer who does not run the night");
      assertEquals((await tap(organizer, { action: "hold", eventId: night, held: true })).body, { changed: true });
      assertEquals(await held(), { next_round_held: true });
      assertEquals((await tap(organizer, { action: "hold", eventId: night, held: false, section: null })).body, {
        changed: true,
      });
      assertEquals(await held(), { next_round_held: false });
      assertEquals((await tap(organizer, { action: "hold", eventId: night, held: true, section: 1 })).body, {
        changed: false,
      }, "a night of one section has no section to hold");
    });

    await t.step("swaps two players' boards, and the database says when a board has moved on", async () => {
      const notTheirs = await tap(elsewhere, swap);
      assertEquals([notTheirs.status, sqlStateOf(notTheirs)], [409, "42501"]);
      assertEquals((await tap(organizer, swap)).body, { changed: true });
      assertEquals(await whites(), [second.whiteId, first.whiteId]);
      const stale = await tap(organizer, swap);
      assertEquals([stale.status, sqlStateOf(stale)], [409, "FSC01"], "each is no longer where the screen saw them");
      const log = await admin.from("audit_log").select("actor_id").eq("table_name", "games").eq("action", "UPDATE")
        .in("row_id", [first.gameId, second.gameId]);
      assertEquals(log.data?.map((row) => row.actor_id), [organizer.id, organizer.id]);
    });
  });
});
