// A role, a ban and a concern through the people function, against the local
// stack: an admin makes a player an organizer and a player again, bans a player and lifts the ban;
// an organizer raises a concern and is refused what only an admin may do; a player is refused
// everything; and the browser's own write to roles, player_bans or player_concerns is refused, an
// admin's too. pgTAP 87 has each write in the database. Needs `supabase start`.
import { assertEquals } from "@std/assert";
import { call, clientAs, person, serviceRole, sqlStateOf, through, withCleanup } from "./local.ts";

const admin = await serviceRole();

Deno.test("a role, a ban and a concern through the people function", async (t) => {
  await withCleanup(admin, async (made) => {
    const chief = await person(admin, "admin", "Mo People");
    const organizer = await person(admin, "organizer", "Olu People");
    const ana = await person(admin, "player", "Ana People");
    const bo = await person(admin, "player", "Bo People");
    made.people.push(chief, organizer, ana, bo);
    const roleOf = async (id: string) =>
      (await admin.from("roles").select("role, granted_by").eq("user_id", id).single()).data;

    await t.step("no token is a 401, a player a 403, and a body that is none of the four a 400", async () => {
      assertEquals((await call("people", { body: { action: "role", userId: ana.id, organizer: true } })).status, 401);
      assertEquals((await through.people(ana, { action: "role", userId: bo.id, organizer: true })).status, 403);
      assertEquals((await through.people(chief, { action: "promote", userId: ana.id })).status, 400);
      assertEquals((await through.people(chief, { action: "ban", userId: ana.id })).status, 400, "a ban says why");
    });

    await t.step("the browser's own write is refused, an admin's too", async () => {
      const asChief = await clientAs(chief);
      const role = await asChief.from("roles").update({ role: "organizer" }).eq("user_id", ana.id);
      assertEquals(role.error?.code, "42501");
      const ban = await asChief.from("player_bans").insert({ player_id: bo.id, reason: "No" });
      assertEquals(ban.error?.code, "42501");
      const concern = await (await clientAs(organizer)).from("player_concerns").insert({
        player_id: bo.id,
        note: "Loud",
      });
      assertEquals(concern.error?.code, "42501");
      assertEquals((await roleOf(ana.id))?.role, "player");
    });

    await t.step("an admin makes a player an organizer, and a player again, in their own name", async () => {
      assertEquals((await through.people(chief, { action: "role", userId: ana.id, organizer: true })).body, {
        changed: true,
      });
      assertEquals(await roleOf(ana.id), { role: "organizer", granted_by: chief.id });
      assertEquals((await through.people(chief, { action: "role", userId: ana.id, organizer: true })).body, {
        changed: false,
      });
      assertEquals((await through.people(chief, { action: "role", userId: ana.id, organizer: false })).body, {
        changed: true,
      });
      assertEquals((await roleOf(ana.id))?.role, "player");
    });

    await t.step("an organizer cannot change a role or ban: the database's answer, not the function's", async () => {
      assertEquals((await through.people(organizer, { action: "role", userId: bo.id, organizer: true })).body, {
        changed: false,
      });
      assertEquals((await roleOf(bo.id))?.role, "player");
      const ban = await through.people(organizer, { action: "ban", userId: bo.id, reason: "No" });
      assertEquals(ban.status, 409);
      assertEquals(sqlStateOf(ban), "42501");
    });

    await t.step("an admin bans a player and lifts the ban, each recorded in their name", async () => {
      const until = new Date(Date.now() + 14 * 86_400_000).toISOString();
      assertEquals(
        (await through.people(chief, {
          action: "ban",
          userId: bo.id,
          reason: "Test.",
          rule: "no-harassment",
          endsAt: until,
        }))
          .body,
        { changed: true },
      );
      const again = await through.people(chief, { action: "ban", userId: bo.id, reason: "Again." });
      assertEquals(sqlStateOf(again), "FSB03", "banned already is the database's refusal, with its code");
      const ban = await admin.from("player_bans").select("id, banned_by, rule, lifted_at").eq("player_id", bo.id)
        .single();
      assertEquals([ban.data?.banned_by, ban.data?.rule, ban.data?.lifted_at], [chief.id, "no-harassment", null]);
      assertEquals((await through.people(organizer, { action: "lift", banId: ban.data!.id })).body, { changed: false });
      assertEquals((await through.people(chief, { action: "lift", banId: ban.data!.id })).body, { changed: true });
      const lifted = await admin.from("player_bans").select("lifted_by").eq("id", ban.data!.id).single();
      assertEquals(lifted.data?.lifted_by, chief.id);
    });

    await t.step("an organizer raises a concern, and it says who raised it", async () => {
      assertEquals(
        (await through.people(organizer, { action: "concern", userId: bo.id, note: "Talked over the next board." }))
          .body,
        {
          changed: true,
        },
      );
      const concern = await admin.from("player_concerns").select("raised_by, note").eq("player_id", bo.id).single();
      assertEquals(concern.data, { raised_by: organizer.id, note: "Talked over the next board." });
    });
  });
});
