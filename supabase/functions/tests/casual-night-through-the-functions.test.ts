// A casual night paired and closed through the casual-night function, against
// the local stack: an organizer who runs the night pairs its one round and closes it, a player is
// refused, the database's own refusals come back with their codes, and the browser's own call to
// pair_casual_night() or close_casual_night() is refused, whoever makes it. pgTAP 53 has the pairing
// itself. Needs `supabase start`.
import { assertEquals } from "@std/assert";
import { call, checkIn, clientAs, member, person, serviceRole, sqlStateOf, withCleanup } from "./local.ts";

const admin = await serviceRole();

/** An open casual night with check-in open now. */
async function casualNight(name: string): Promise<string> {
  const start = Date.now() + 20 * 60_000;
  const { data, error } = await admin.from("events").insert({
    name,
    format: "casual",
    status: "open",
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
