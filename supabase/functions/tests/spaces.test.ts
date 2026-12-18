// A night's limit and its waitlist with many phones at once, through the API as the app writes them:
// a sign-up through the sign-up function, the rest over PostgREST. The pgTAP file 38_a_limit_and_a_waitlist.sql covers each rule, but it is
// one session and cannot have two requests in flight; these fire them together.
//
// A race is not certain to happen on any one try, so each is run five times, and what they assert
// must hold every time. Tried with the lock on the night's row taken out of the
// sign-up trigger: the first step failed on each of three runs, by its third race at the latest,
// once with six of the eight holding the one space. And the second and third steps found a real
// fault before they passed: one freed space moved three players in (see fill_spaces()).
import { assert, assertEquals } from "@std/assert";
import type { Client } from "../_shared/auth.ts";
import { clientAs, type Person, person, serviceRole, sqlStateOf, through, withCleanup } from "./local.ts";

const admin = await serviceRole();

/** An open night with this many spaces, starting in an hour, with check-in open from an hour ago. */
async function nightOf(spaces: number, name: string, startsInMinutes = 60): Promise<string> {
  const now = Date.now();
  const { data, error } = await admin
    .from("events")
    .insert({
      name,
      format: "swiss",
      status: "open",
      starts_at: new Date(now + startsInMinutes * 60_000).toISOString(),
      checkin_opens_at: new Date(now - 3_600_000).toISOString(),
      checkin_closes_at: new Date(now + 2 * 3_600_000).toISOString(),
      settings: { rounds: 3 },
      spaces,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** Each sign-up of a night: who, with a space or waiting. */
async function placesOf(night: string): Promise<Map<string, "in" | "waiting">> {
  const { data, error } = await admin.from("event_signups").select("user_id, place").eq("event_id", night);
  if (error) throw error;
  return new Map(data.map((row) => [row.user_id, row.place]));
}

/** The night as every screen reads it. */
async function spacesOf(as: Client, night: string) {
  const { data, error } = await as.rpc("night_spaces", { p_event: night }).single();
  if (error) throw error;
  return data;
}

/** Players, each with their own session, as on their own phones. */
async function players(made: { people: { id: string }[] }, count: number): Promise<{ who: Person; as: Client }[]> {
  const list: { who: Person; as: Client }[] = [];
  for (let i = 0; i < count; i++) {
    const who = await person(admin, "player", `Racer ${i + 1}`);
    made.people.push(who);
    list.push({ who, as: await clientAs(who) });
  }
  return list;
}

/** "I'm coming", through the sign-up function as the app sends it. */
const signUp = async (_as: Client, night: string, who: Person) => {
  const answer = await through.signUp(who, night, who.id);
  return { error: answer.status === 200 ? null : new Error(`${sqlStateOf(answer)}: ${JSON.stringify(answer.body)}`) };
};
const withdraw = (as: Client, night: string, userId: string) =>
  as.from("event_signups").delete().eq("event_id", night).eq("user_id", userId);

// Eight players, each signed in on their own phone, for every race below: Auth allows thirty
// sign-ins in five minutes, and the other function tests need theirs.
Deno.test("many phones at once on a night with a limit", async (t) => {
  await withCleanup(admin, async (made) => {
    const racers = await players(made, 8);
    const [a, b, c, d, e] = racers;

    await t.step("players racing for the last space never both get it", async () => {
      for (let race = 0; race < 5; race++) {
        const night = await nightOf(1, `The last space, race ${race + 1}`);
        made.nights.push(night);
        // All eight tap "I'm coming" at the same moment.
        const answers = await Promise.all(racers.map(({ who, as }) => signUp(as, night, who)));
        assertEquals(answers.map((answer) => answer.error), racers.map(() => null), "every sign-up is taken");
        const places = await placesOf(night);
        const inside = racers.filter(({ who }) => places.get(who.id) === "in");
        assertEquals(inside.length, 1, `race ${race + 1}: exactly one has the space`);
        assertEquals(places.size, 8, "and the other seven are on the waitlist");
        const spaces = await spacesOf(racers[0]!.as, night);
        assertEquals({ taken: spaces.taken, waiting: spaces.waiting, waitlistLength: spaces.waitlist.length }, {
          taken: 1,
          waiting: 7,
          waitlistLength: 7,
        });
        assert(!spaces.waitlist.includes(inside[0]!.who.id), "the one with the space is not also waiting");
      }
    });

    await t.step("two withdrawals at once move two waiting players in, and nobody twice", async () => {
      for (let race = 0; race < 5; race++) {
        const night = await nightOf(2, `Two withdrawals, race ${race + 1}`);
        made.nights.push(night);
        // One at a time, so the order is known: a and b have the spaces; c, d and e wait, in that order.
        for (const { who, as } of [a!, b!, c!, d!, e!]) {
          const { error } = await signUp(as, night, who);
          if (error) throw error;
        }
        const [one, two] = await Promise.all([withdraw(a!.as, night, a!.who.id), withdraw(b!.as, night, b!.who.id)]);
        assertEquals([one.error, two.error], [null, null]);
        const places = await placesOf(night);
        assertEquals(
          [places.get(c!.who.id), places.get(d!.who.id), places.get(e!.who.id)],
          ["in", "in", "waiting"],
          `race ${race + 1}: the first two in line have the two spaces, and the third still waits`,
        );
      }
    });

    await t.step("a withdrawal and a new sign-up at once: the space goes to whoever was waiting", async () => {
      for (let race = 0; race < 5; race++) {
        const night = await nightOf(1, `A space and a newcomer, race ${race + 1}`);
        made.nights.push(night);
        for (const { who, as } of [a!, b!]) {
          const { error } = await signUp(as, night, who);
          if (error) throw error;
        }
        const [gone, joined] = await Promise.all([withdraw(a!.as, night, a!.who.id), signUp(c!.as, night, c!.who)]);
        assertEquals([gone.error, joined.error], [null, null]);
        const places = await placesOf(night);
        assertEquals(
          [places.get(b!.who.id), places.get(c!.who.id)],
          ["in", "waiting"],
          `race ${race + 1}: nobody jumps the line by signing up as a space comes free`,
        );
      }
    });

    await t.step(
      "a waiting player leaving the line as a space comes free: the next has it, and nothing deadlocks",
      async () => {
        for (let race = 0; race < 5; race++) {
          const night = await nightOf(1, `Leaving the line, race ${race + 1}`);
          made.nights.push(night);
          for (const { who, as } of [a!, b!, c!]) {
            const { error } = await signUp(as, night, who);
            if (error) throw error;
          }
          const [gone, left] = await Promise.all([
            withdraw(a!.as, night, a!.who.id),
            withdraw(b!.as, night, b!.who.id),
          ]);
          assertEquals([gone.error, left.error], [null, null], `race ${race + 1}: both go through`);
          const places = await placesOf(night);
          assertEquals([...places.entries()], [[c!.who.id, "in"]], "the second in line has the space");
        }
      },
    );

    await t.step("after the release, two waiting players racing for the one free space: one checks in", async () => {
      for (let race = 0; race < 5; race++) {
        // Before the start: a has the space and b and c wait. Then the night started ten minutes
        // ago, which is past the five minutes it holds its spaces after the start.
        const night = await nightOf(1, `The room at the start, race ${race + 1}`);
        made.nights.push(night);
        for (const { who, as } of [a!, b!, c!]) {
          const { error } = await signUp(as, night, who);
          if (error) throw error;
        }
        const started = await admin
          .from("events")
          .update({ starts_at: new Date(Date.now() - 600_000).toISOString() })
          .eq("id", night);
        if (started.error) throw started.error;
        assertEquals((await spacesOf(b!.as, night)).released, true, "a's space is released");
        const answers = await Promise.all(
          [b!, c!].map(({ who, as }) => as.from("event_checkins").insert({ event_id: night, user_id: who.id })),
        );
        const codes = answers.map((answer) => answer.error?.code ?? null).sort();
        assertEquals(codes, ["FSP01", null], `race ${race + 1}: one is in, and the other is told the night is full`);
        const { count, error } = await admin
          .from("event_checkins")
          .select("user_id", { count: "exact", head: true })
          .eq("event_id", night);
        if (error) throw error;
        assertEquals(count, 1);
      }
    });

    // Not a race: the same request a phone's Tonight screen makes, with the player's own token, for
    // the one who holds a space after the start. pgTAP 82 has each rule. With the
    // racers above, so this file signs nobody else in.
    await t.step("after check-in has closed: a held space until the release, then a waiting player", async () => {
      const [holder, late, waits, stranger] = [a!, b!, c!, d!];
      const night = await nightOf(2, "Held after the start");
      made.nights.push(night);
      for (const { who, as } of [holder, late, waits]) {
        const { error } = await signUp(as, night, who);
        if (error) throw error;
      }
      /** The night started this many minutes ago, and check-in closed at its start, as the night form has it. */
      const startedAgo = async (minutes: number) => {
        const at = new Date(Date.now() - minutes * 60_000).toISOString();
        const moved = await admin.from("events").update({ starts_at: at, checkin_closes_at: at }).eq("id", night);
        if (moved.error) throw moved.error;
      };
      const checkIn = async ({ who, as }: { who: Person; as: Client }) =>
        (await as.from("event_checkins").insert({ event_id: night, user_id: who.id })).error?.code ?? null;

      // Two minutes after the start: the spaces are still held.
      await startedAgo(2);
      assertEquals((await spacesOf(holder.as, night)).released, false, "the spaces are still held");
      assertEquals(await checkIn(holder), null, "a player with a space checks themselves in");
      assertEquals(await checkIn(waits), "FSP01", "a waiting player is told the night is full");
      assertEquals(await checkIn(stranger), "FSP01", "and so is someone who never signed up");
      assertEquals((await spacesOf(holder.as, night)).taken, 2, "into their own space: still 2 of 2");

      // Ten minutes after: released, so the other who had a space goes through an organizer.
      await startedAgo(10);
      assertEquals((await spacesOf(late.as, night)).released, true, "the spaces are released");
      assertEquals(await checkIn(late), "42501", "check-in has closed, and the grace is over");

      // The room is 1 of 2. From the release a waiting player who is there takes the free space
      // themselves, though check-in has closed; someone with no sign-up does not.
      // pgTAP 83 has each rule.
      assertEquals(await checkIn(stranger), "42501", "someone who never signed up is still refused by the window");
      assertEquals(await checkIn(waits), null, "a waiting player checks themselves in to the free space");
      const after = await spacesOf(holder.as, night);
      assertEquals(after.taken, 2, "the room is full: 2 of 2");
      assertEquals(after.waiting, 0, "and they are off the waitlist");
    });
  });
});
