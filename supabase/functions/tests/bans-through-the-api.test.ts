// Bans through the API, as the app makes them: an admin bans a player during
// a night, and pair-round leaves them out; a banned player still checked in to a night that was
// called off and opened again is not paired, and night-status agrees; and the database refuses a
// banned player's check-in and sign-up, whoever asks. Needs `supabase start`.
import { assert, assertEquals } from "@std/assert";
import {
  assertThrough,
  call,
  checkIn,
  clientAs,
  type Person,
  person,
  reportRound,
  room,
  serviceRole,
  sqlStateOf,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

interface Paired {
  round: { id: string; number: number; boards: { whiteId: string; blackId: string | null; bye: boolean }[] };
}

async function pairOk(organizer: Person, eventId: string, round: number): Promise<Paired> {
  const { status, body } = await call("pair-round", { token: organizer.token, body: { eventId, round } });
  assertEquals(status, 200, JSON.stringify(body));
  return body as Paired;
}

async function status(organizer: Person, eventId: string) {
  const { status, body } = await call("night-status", { token: organizer.token, body: { eventId } });
  assertEquals(status, 200, JSON.stringify(body));
  return body as { checkedIn: number; canPair: boolean; nextBye: string | null };
}

const seated = (paired: Paired) =>
  paired.round.boards.flatMap((board) => [board.whiteId, board.blackId]).filter((id): id is string => id !== null)
    .sort();

/** Bans `who` as `by`, an admin signed in to the app: through the people function. */
async function ban(by: Person, who: string, days: number | null) {
  assertThrough(
    await through.people(by, {
      action: "ban",
      userId: who,
      reason: "Shouted at an opponent after the game.",
      rule: "no-harassment",
      endsAt: days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString(),
    }),
    "the ban",
  );
}

Deno.test("a player banned during a night leaves it, and the next round is paired without them", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const chief = await person(admin, "admin", "Test Admin");
    made.people.push(organizer, chief);
    const { night, players } = await room(admin, made, 5);

    const first = await pairOk(organizer, night, 1);
    assertEquals(seated(first), [...players].sort());
    await reportRound(admin, first.round.id);

    const banned = players[0]!;
    await ban(chief, banned, 30);
    const left = await admin.from("event_checkins").select("user_id").eq("event_id", night).eq("user_id", banned);
    assertEquals(left.data, [], "the ban took the check-in away");
    assertEquals((await status(organizer, night)).checkedIn, 4);

    const second = await pairOk(organizer, night, 2);
    assertEquals(
      seated(second),
      players.slice(1).sort(),
      "everyone but the banned player, and no bye in a room of four",
    );
    assert(second.round.boards.every((board) => !board.bye));

    // Their round 1 game stands.
    const games = await admin.from("games").select("result_status").eq("round_id", first.round.id).or(
      `white_id.eq.${banned},black_id.eq.${banned}`,
    );
    assertEquals(games.data?.map((game) => game.result_status), ["final"]);
  });
});

Deno.test("a banned player still checked in to a night opened again is not paired, and night-status agrees", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const chief = await person(admin, "admin", "Test Admin");
    made.people.push(organizer, chief);
    const { night, players } = await room(admin, made, 5);
    const banned = players[2]!;

    // Called off with everyone checked in: those check-ins are the record, and a ban leaves them.
    assertThrough(await through.saveNight(organizer, night, { status: "cancelled" }, ["open"]), "cancelled");
    await ban(chief, banned, null);
    const kept = await admin.from("event_checkins").select("user_id").eq("event_id", night).eq("user_id", banned);
    assertEquals(kept.data?.length, 1);
    assertThrough(await through.saveNight(organizer, night, { status: "open" }, ["cancelled"]), "opened again");

    const before = await status(organizer, night);
    assertEquals(before.checkedIn, 4, "night-status leaves the banned player out of the room");
    assertEquals(before.nextBye, null, "and so sees an even room");

    const paired = await pairOk(organizer, night, 1);
    assertEquals(seated(paired), players.filter((id) => id !== banned).sort());
  });
});

Deno.test("the database refuses a banned player's check-in and sign-up, whoever asks", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await person(admin, "organizer", "Test Organizer");
    const chief = await person(admin, "admin", "Test Admin");
    const banned = await person(admin, "player", "Test Banned Player");
    made.people.push(organizer, chief, banned);
    const { night } = await room(admin, made, 2);
    await ban(chief, banned.id, 30);

    const own = await (await clientAs(banned)).from("event_checkins").insert({ event_id: night, user_id: banned.id });
    assertEquals(own.error?.code, "FSB01");
    assertEquals(sqlStateOf(await through.signUp(banned, night)), "FSB01");
    // An organizer's check-in for a player goes through the check-in function, as the organizer.
    const byOrganizer = await call("check-in", {
      token: organizer.token,
      body: { action: "in", eventId: night, userId: banned.id },
    });
    assertEquals(sqlStateOf(byOrganizer), "FSB01");
    const byServiceRole = await admin.from("event_checkins").insert({ event_id: night, user_id: banned.id });
    assertEquals(byServiceRole.error?.code, "FSB01");

    // What the player reads: until when, and nothing else. What the organizer reads: the mark.
    const mine = await (await clientAs(banned)).rpc("my_ban").maybeSingle();
    assertEquals(mine.error, null);
    assert(mine.data !== null && typeof (mine.data as { ends_at: string }).ends_at === "string");
    assertEquals(Object.keys(mine.data as object).sort(), ["ends_at", "starts_at"]);
    const reads = await (await clientAs(banned)).from("player_bans").select("id");
    assertEquals(reads.data, [], "the banned player reads no ban, not even their own");
    const mark = await (await clientAs(organizer)).rpc("banned_among", { p_players: [banned.id] });
    assertEquals(mark.data, [banned.id]);
    const organizerReads = await (await clientAs(organizer)).from("player_bans").select("id");
    assertEquals(organizerReads.data, [], "an organizer reads no ban");

    // Lifted, they can check in again.
    const theBan = await admin.from("player_bans").select("id").eq("player_id", banned.id).single();
    if (theBan.error) throw theBan.error;
    assertEquals((await through.people(chief, { action: "lift", banId: theBan.data.id })).body, { changed: true });
    const lifted = await admin.from("player_bans").select("lifted_by").eq("id", theBan.data.id);
    assertEquals(lifted.data, [{ lifted_by: chief.id }]);
    await checkIn(admin, night, [banned.id]);
  });
});
