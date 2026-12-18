// A league's listed organizers run its nights, against the local
// stack: every function that changes a night refuses an organizer who isn't listed for the night's
// league with 403 `not-staff`, before it reads or writes anything; a listed organizer and an admin
// who is listed nowhere get through; and night-status, which only reads, answers any organizer. A round
// that starts by itself on a night whose maker no longer runs it is paired as the club's first admin
// (next-round-on-write.test.ts). Needs `supabase start`.
import { assertEquals } from "@std/assert";
import { call, person, reportRound, room, serviceRole, withCleanup } from "./local.ts";

const admin = await serviceRole();

const REFUSED = {
  error: "not-staff",
  message: "Only an admin or one of this league's organizers can run this meetup.",
};

Deno.test("an organizer not listed for the night's league runs none of it", async () => {
  await withCleanup(admin, async (made) => {
    const unlisted = await person(admin, "organizer", "Test Unlisted Organizer", { listed: false });
    const listed = await person(admin, "organizer", "Test Listed Organizer");
    made.people.push(unlisted, listed);
    const { night } = await room(admin, made, 4);

    for (
      const [name, body] of [
        ["pair-round", { eventId: night, round: 1 }],
        ["unpair-round", { eventId: night, round: 1 }],
        ["seat-quads", { eventId: night }],
        ["seat-quads", { eventId: night, undo: true }],
        ["close-night", { eventId: night }],
        ["recompute-standings", { eventId: night }],
        ["save-night", { eventId: night, changes: { name: "Not theirs" }, from: ["open"] }],
      ] as const
    ) {
      const refused = await call(name, { token: unlisted.token, body });
      assertEquals(refused.status, 403, `${name}: ${JSON.stringify(refused.body)}`);
      assertEquals(refused.body, REFUSED, name);
    }
    const { count } = await admin.from("rounds").select("id", { count: "exact", head: true }).eq("event_id", night);
    assertEquals(count, 0, "nothing was paired");

    // Reading is staff's, whichever league.
    const status = await call("night-status", { token: unlisted.token, body: { eventId: night } });
    assertEquals(status.status, 200, JSON.stringify(status.body));

    // A night that isn't there is still missing, not refused.
    const missing = await call("pair-round", {
      token: unlisted.token,
      body: { eventId: crypto.randomUUID(), round: 1 },
    });
    assertEquals(missing.status, 404, JSON.stringify(missing.body));

    // The organizer listed for the club's league pairs it, and takes it back.
    const paired = await call("pair-round", { token: listed.token, body: { eventId: night, round: 1 } });
    assertEquals(paired.status, 200, JSON.stringify(paired.body));
    const unpaired = await call("unpair-round", { token: listed.token, body: { eventId: night, round: 1 } });
    assertEquals(unpaired.status, 200, JSON.stringify(unpaired.body));
  });
});

Deno.test("an admin runs every league's nights without being listed", async () => {
  await withCleanup(admin, async (made) => {
    const boss = await person(admin, "admin", "Test Admin");
    made.people.push(boss);
    const { night } = await room(admin, made, 4, { rounds: 1 });
    const paired = await call("pair-round", { token: boss.token, body: { eventId: night, round: 1 } });
    assertEquals(paired.status, 200, JSON.stringify(paired.body));
    await reportRound(admin, (paired.body as { round: { id: string } }).round.id);
    const closed = await call("close-night", { token: boss.token, body: { eventId: night } });
    assertEquals(closed.status, 200, JSON.stringify(closed.body));
    const again = await call("recompute-standings", { token: boss.token, body: { eventId: night } });
    assertEquals(again.status, 200, JSON.stringify(again.body));
  });
});
