// "Delete my account" and "Keep my account" through the account function, against the local stack:
// a player asks for their own account and nobody else's, typing their name; an organizer and an
// admin are refused; asking takes back a sign-up, ends every session and deletes nothing yet; a
// marked account cannot sign up, and its own write to the table is refused; signing in again, the
// player keeps the account. pgTAP 95 has each write in the database, and the daily job.
// Needs `supabase start`.
import { assert, assertEquals } from "@std/assert";
import { createClient } from "@supabase/supabase-js";
import {
  call,
  clientAs,
  localStack,
  makeNight,
  type Person,
  person,
  serviceRole,
  sqlStateOf,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

/** The name on someone's profile, which is what they type to confirm. */
async function nameOf(id: string): Promise<string> {
  const { data, error } = await admin.from("profiles").select("display_name").eq("id", id).single();
  if (error) throw error;
  return data.display_name;
}

/** Whether a token is still a live session, as the functions ask Auth. */
async function live(token: string): Promise<boolean> {
  const { data, error } = await admin.auth.getUser(token);
  return !error && data.user !== null;
}

Deno.test("a player deletes their own account, and keeps it after all", async (t) => {
  await withCleanup(admin, async (made) => {
    const chief = await person(admin, "admin", "Mo Leaving");
    const organizer = await person(admin, "organizer", "Olu Leaving");
    const ana = await person(admin, "player", "Ana Leaving");
    const bo = await person(admin, "player", "Bo Leaving");
    made.people.push(chief, organizer, ana, bo);
    const night = await makeNight(admin, "Leaving test night", { startsInHours: 48 });
    made.nights.push(night);
    assertEquals((await through.signUp(ana, night)).status, 200);
    const marked = async (id: string) =>
      (await admin.from("account_removals").select("remove_after, tries").eq("user_id", id).maybeSingle()).data;

    await t.step("no token is a 401, and a body that is neither action a 400", async () => {
      assertEquals((await call("account", { body: { action: "delete", name: "Ana Leaving" } })).status, 401);
      assertEquals((await through.account(ana, { action: "remove" })).status, 400);
      assertEquals((await through.account(ana, { action: "delete" })).status, 400, "a delete carries the name");
      assertEquals(await marked(ana.id), null);
    });

    await t.step("the body names nobody: a player's request is about their own account", async () => {
      const answer = await through.account(bo, { action: "delete", name: await nameOf(ana.id), userId: ana.id });
      assertEquals(sqlStateOf(answer), "22023", "Ana's name is not Bo's, and her id in the body is not read");
      assertEquals(await marked(ana.id), null);
      assertEquals(await marked(bo.id), null);
    });

    await t.step("an organizer and an admin are refused, and so is the wrong name", async () => {
      assertEquals(
        sqlStateOf(await through.account(organizer, { action: "delete", name: await nameOf(organizer.id) })),
        "FSA01",
      );
      assertEquals(
        sqlStateOf(await through.account(chief, { action: "delete", name: await nameOf(chief.id) })),
        "FSA01",
      );
      assertEquals(sqlStateOf(await through.account(ana, { action: "delete", name: "Somebody Else" })), "22023");
      assertEquals(await marked(ana.id), null);
      assert(await live(ana.token), "a refusal signs nobody out");
    });

    await t.step("the browser's own write to the table is refused", async () => {
      const asAna = await clientAs(ana);
      assertEquals((await asAna.from("account_removals").insert({ user_id: ana.id })).error?.code, "42501");
      assertEquals(await marked(ana.id), null);
    });

    let again: Person;
    await t.step("a player asks: marked for 30 days, the sign-up taken back, signed out everywhere", async () => {
      // A second device, signed in beside the first.
      const other = await admin.auth.admin.generateLink({
        type: "magiclink",
        email: (await admin.auth.admin.getUserById(ana.id)).data.user!.email!,
      });
      if (other.error) throw other.error;
      const { url, anonKey } = await localStack();
      const second = await createClient(url, anonKey, { auth: { persistSession: false } }).auth.verifyOtp({
        token_hash: other.data.properties.hashed_token,
        type: "magiclink",
      });
      if (second.error) throw second.error;
      const secondToken = second.data.session!.access_token;
      assert(await live(secondToken));

      const answer = await through.account(ana, { action: "delete", name: await nameOf(ana.id) });
      assertEquals(answer.status, 200);
      const body = answer.body as { changed: boolean; removeAfter: string };
      assertEquals(body.changed, true);
      const days = (Date.parse(body.removeAfter) - Date.now()) / 86_400_000;
      assert(days > 29.9 && days < 30.1, `removed in 30 days, not ${days}`);
      assertEquals(Date.parse((await marked(ana.id))!.remove_after), Date.parse(body.removeAfter));

      const signUps = await admin.from("event_signups").select("event_id").eq("user_id", ana.id);
      assertEquals(signUps.data, [], "her sign-up for the meetup to come is taken back");
      assert((await admin.auth.admin.getUserById(ana.id)).data.user !== null, "the account itself is still there");
      assertEquals(await live(ana.token), false, "the session that asked is ended");
      assertEquals(await live(secondToken), false, "and so is her other device's");
      assertEquals((await through.account(ana, { action: "keep" })).status, 401, "the old token keeps nothing");

      // Signing in again within the 30 days.
      const link = await admin.auth.admin.generateLink({
        type: "magiclink",
        email: (await admin.auth.admin.getUserById(ana.id)).data.user!.email!,
      });
      if (link.error) throw link.error;
      const back = await createClient(url, anonKey, { auth: { persistSession: false } }).auth.verifyOtp({
        token_hash: link.data.properties.hashed_token,
        type: "magiclink",
      });
      if (back.error) throw back.error;
      again = { id: ana.id, role: "player", token: back.data.session!.access_token };
    });

    await t.step("signed in again, she reads her own date and not other members, and cannot sign up", async () => {
      const asAna = await clientAs(again);
      const own = await asAna.from("account_removals").select("user_id, remove_after");
      assertEquals(own.data?.map((row) => row.user_id), [ana.id]);
      assertEquals((await asAna.rpc("sees_members")).data, false);
      const others = await asAna.from("profiles").select("id").in("id", [ana.id, bo.id]);
      assertEquals(others.data?.map((row) => row.id), [ana.id]);
      assertEquals(sqlStateOf(await through.signUp(again, night)), "FSA03");
      const second = await through.account(again, { action: "delete", name: "anything" });
      assertEquals((second.body as { changed: boolean }).changed, false, "asking again changes nothing");
      assert(await live(again.token), "and does not sign her out again");
    });

    await t.step("an admin reads who is leaving; another player and an organizer do not", async () => {
      const seen = async (who: Person) =>
        (await (await clientAs(who)).from("account_removals").select("user_id").eq("user_id", ana.id)).data?.length;
      assertEquals(await seen(chief), 1);
      assertEquals(await seen(organizer), 0);
      assertEquals(await seen(bo), 0);
    });

    await t.step("she keeps the account: the mark is gone and she can sign up again", async () => {
      assertEquals((await through.account(again, { action: "keep" })).body, { changed: true, removeAfter: null });
      assertEquals(await marked(ana.id), null);
      assertEquals((await through.account(again, { action: "keep" })).body, { changed: false, removeAfter: null });
      assertEquals((await through.signUp(again, night)).status, 200);
    });
  });
});
