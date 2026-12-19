// A casual night paired and closed through the casual-night function, against
// the local stack: an organizer who runs the night pairs its one round and closes it, a player is
// refused, the database's own refusals come back with their codes, and the browser's own call to
// pair_casual_night() or close_casual_night() is refused, whoever makes it. pgTAP 53 has the pairing
// itself. Then an organizer's taps at a social meetup that keeps finding games:
// each of the six goes through the function and answers the tap's id, which "undo" takes; pgTAP 90
// has the rule. Needs `supabase start`.
import { assert, assertEquals } from "@std/assert";
import { call, checkIn, clientAs, member, person, serviceRole, sqlStateOf, withCleanup } from "./local.ts";

const admin = await serviceRole();

/** An open casual night with check-in open now, and a board count if it keeps finding games. */
async function casualNight(name: string, boards: number | null = null): Promise<string> {
  const start = Date.now() + 20 * 60_000;
  const { data, error } = await admin.from("events").insert({
    name,
    format: "casual",
    status: "open",
    boards,
    starts_at: new Date(start).toISOString(),
    checkin_opens_at: new Date(start - 30 * 60_000).toISOString(),
    checkin_closes_at: new Date(start + 60 * 60_000).toISOString(),
  }).select("id").single();
  if (error) throw error;
  return data.id;
}

Deno.test("a casual night through the casual-night function", async (t) => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Olu Casual");
    const player = await person(admin, "player", "Pat Casual");
    made.people.push(organizer, player);
    const room = [await member(admin, "Ana Casual", 1500), await member(admin, "Bo Casual", 1400)];
    made.people.push(...room);
    const night = await casualNight("Casual function test");
    made.nights.push(night);
    {
      await t.step("with one player checked in, the database's refusal comes back with its code", async () => {
        await checkIn(admin, night, [room[0].id]);
        const tooFew = await call("casual-night", { token: organizer.token, body: { eventId: night, action: "pair" } });
        assertEquals(tooFew.status, 409);
        assertEquals(sqlStateOf(tooFew), "FSK02");
      });

      await t.step("no token is a 401, a player a 403, and a body with no action a 400", async () => {
        await checkIn(admin, night, [room[1].id]);
        assertEquals((await call("casual-night", { body: { eventId: night, action: "pair" } })).status, 401);
        assertEquals(
          (await call("casual-night", { token: player.token, body: { eventId: night, action: "pair" } })).status,
          403,
        );
        assertEquals((await call("casual-night", { token: organizer.token, body: { eventId: night } })).status, 400);
      });

      await t.step("the browser's own call is refused, an organizer's too", async () => {
        const direct = await (await clientAs(organizer)).rpc("pair_casual_night", { p_event: night });
        assertEquals(direct.error?.code, "42501");
        const closing = await (await clientAs(organizer)).rpc("close_casual_night", { p_event: night });
        assertEquals(closing.error?.code, "42501");
        const { data } = await admin.from("rounds").select("id").eq("event_id", night);
        assertEquals(data, [], "nothing was paired");
      });

      await t.step("the organizer pairs its one round, and a second time changes nothing", async () => {
        const paired = await call("casual-night", { token: organizer.token, body: { eventId: night, action: "pair" } });
        assertEquals(paired.status, 200);
        assertEquals(paired.body, { eventId: night, changed: true });
        const again = await call("casual-night", { token: organizer.token, body: { eventId: night, action: "pair" } });
        assertEquals(again.body, { eventId: night, changed: false });
        const { data } = await admin.from("rounds").select("number, pairing").eq("event_id", night);
        assertEquals(data, [{ number: 1, pairing: "casual" }]);
      });

      await t.step("and closes it, in their own name in the audit log", async () => {
        const closed = await call("casual-night", {
          token: organizer.token,
          body: { eventId: night, action: "close" },
        });
        assertEquals(closed.body, { eventId: night, changed: true });
        const { data } = await admin.from("events").select("status").eq("id", night).single();
        assertEquals(data?.status, "closed");
        const log = await admin.from("audit_log").select("actor_id").eq("table_name", "events").eq("row_id", night)
          .order("id", { ascending: false }).limit(1);
        assertEquals(log.data?.[0]?.actor_id, organizer.id);
      });
    }
  });
});

Deno.test("an organizer's taps at a social meetup that keeps finding games", async (t) => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Olu Room");
    const player = await person(admin, "player", "Pat Room");
    made.people.push(organizer, player);
    const room = [
      await member(admin, "Ana Room", 1500),
      await member(admin, "Bo Room", 1400),
      await member(admin, "Cy Room", 1300),
      await member(admin, "Di Room", 1200),
    ];
    made.people.push(...room);
    const night = await casualNight("Room function test", 2);
    made.nights.push(night);
    await checkIn(admin, night, room.map((one) => one.id));
    const tap = (body: Record<string, unknown>, token = organizer.token) =>
      call("casual-night", { token, body: { eventId: night, ...body } });
    const tapId = (answer: { body: unknown }) => (answer.body as { tap?: string | null }).tap ?? null;
    /** The games on now, by board. */
    const gamesOn = async () => {
      const round = await admin.from("rounds").select("id").eq("event_id", night).single();
      if (round.error) throw round.error;
      const { data, error } = await admin.from("games").select("id, board, white_id, black_id")
        .eq("round_id", round.data.id).is("finalized_at", null).order("board");
      if (error) throw error;
      return data;
    };
    const waits = async () => {
      const { data, error } = await admin.from("casual_waits").select("user_id, board").eq("event_id", night)
        .is("ended_at", null);
      if (error) throw error;
      return data;
    };
    const marks = async () => {
      const { data, error } = await admin.from("casual_boards_in_use").select("board").eq("event_id", night);
      if (error) throw error;
      return data.map((mark) => mark.board);
    };

    assertEquals((await tap({ action: "pair" })).body, { eventId: night, changed: true });
    const [first] = await gamesOn();
    assert(first !== undefined, "the start put a game on board 1");

    await t.step("a tap that does not fit the board comes back with the database's code", async () => {
      const taken = await tap({ action: "mark", board: 1 });
      assertEquals(taken.status, 409);
      assertEquals(sqlStateOf(taken), "FSK07");
    });

    await t.step("a player is refused, and a body without what its tap needs is a 400", async () => {
      assertEquals((await tap({ action: "end", gameId: first.id }, player.token)).status, 403);
      assertEquals((await tap({ action: "end" })).status, 400);
      assertEquals((await tap({ action: "mark" })).status, 400);
      assertEquals((await tap({ action: "seat", board: 1 })).status, 400);
      assertEquals(
        (await tap({ action: "seat", board: 1, playerId: first.black_id })).status,
        400,
        "a seat names who waits there",
      );
      assertEquals((await tap({ action: "find_for" })).status, 400);
      assertEquals((await tap({ action: "undo" })).status, 400);
      assertEquals((await gamesOn()).length, 2, "and nothing changed");
    });

    await t.step("the browser's own call is refused, an organizer's too", async () => {
      const direct = await (await clientAs(organizer)).rpc("casual_organizer_tap_as", {
        p_actor: organizer.id,
        p_event: night,
        p_action: "end",
        p_game: first.id,
      });
      assertEquals(direct.error?.code, "42501");
      assertEquals((await gamesOn()).length, 2);
    });

    await t.step("the organizer ends a game, and takes that back", async () => {
      const ended = await tap({ action: "end", gameId: first.id });
      assertEquals(ended.status, 200);
      const id = tapId(ended);
      assert(id !== null, "the answer names the tap");
      assertEquals(ended.body, { eventId: night, changed: true, tap: id });
      assertEquals((await gamesOn()).map((game) => game.board), [2]);

      const undone = await tap({ action: "undo", tapId: id });
      assertEquals(undone.body, { eventId: night, changed: true });
      const back = await gamesOn();
      assertEquals(back.map((game) => game.board), [1, 2]);
      assertEquals(back[0]?.id, first.id, "the same game is on again");
      assertEquals((await tap({ action: "undo", tapId: id })).body, { eventId: night, changed: false }, "once");
    });

    await t.step("a tap that is not theirs to take back is the database's refusal", async () => {
      const missing = await tap({ action: "undo", tapId: crypto.randomUUID() });
      assertEquals(missing.status, 409);
      assertEquals(sqlStateOf(missing), "42501");
    });

    await t.step("marks a free board in use and frees it again", async () => {
      assert(tapId(await tap({ action: "end", gameId: first.id })) !== null);
      assert(tapId(await tap({ action: "mark", board: 1 })) !== null);
      assertEquals(await marks(), [1]);
      assert(tapId(await tap({ action: "free", board: 1 })) !== null);
      assertEquals(await marks(), []);
    });

    await t.step("finds a game for a player, takes them out of the line, and seats someone with them", async () => {
      const [waiter, other] = [first.white_id, first.black_id];
      assert(tapId(await tap({ action: "find_for", playerId: waiter })) !== null);
      assertEquals(await waits(), [{ user_id: waiter, board: 1 }]);
      assert(tapId(await tap({ action: "drop", playerId: waiter })) !== null);
      assertEquals(await waits(), []);
      assertEquals((await tap({ action: "drop", playerId: waiter })).body, {
        eventId: night,
        changed: false,
        tap: null,
      });

      assert(tapId(await tap({ action: "find_for", playerId: waiter })) !== null);
      // Named as someone other than the one waiting there, it is refused: the organizer's screen was out of date.
      const stale = await tap({ action: "seat", board: 1, playerId: other, withId: other });
      assertEquals(stale.status, 409);
      assertEquals(sqlStateOf(stale), "FSK07");
      assert(tapId(await tap({ action: "seat", board: 1, playerId: other, withId: waiter })) !== null);
      const seated = (await gamesOn()).find((game) => game.board === 1);
      assertEquals([seated?.white_id, seated?.black_id], [waiter, other], "whoever was waiting has White");
      assertEquals(await waits(), []);
    });
  });
});
