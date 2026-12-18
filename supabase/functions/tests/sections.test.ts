// A Swiss night in two rating sections, against the local stack: night-status
// names each section and its bye, pair-round pairs each section on its own and never across the
// line, a late arrival joins by their rating, a section with one player holds round 1 up, a round
// robin is refused, taking round 1 back takes the sections with it, and close-night and
// recompute-standings table each section on its own, with the season adding up the same way in
// either. From round 2 each section pairs its own rounds: one section
// moves on while the other is still playing, and the result that finishes a section's round pairs
// that section's next. The rules' half is
// packages/rules/src/swiss/sections.test.ts, the database's pgTAP 70 and 78. Needs `supabase start`.
import { assert, assertEquals } from "@std/assert";
import {
  call,
  checkIn,
  type Made,
  makeSeason,
  member,
  type Person,
  person,
  reportRound,
  room,
  serviceRole,
  through,
  withCleanup,
} from "./local.ts";

const admin = await serviceRole();

interface Board {
  board: number;
  gameId: string;
  whiteId: string;
  blackId: string | null;
  bye: boolean;
  requested: boolean;
  section?: number;
}
interface Paired {
  created: boolean;
  round: { id: string; number: number; section?: number; pairing: string; boards: Board[] };
}
interface SectionStatus {
  number: number;
  label: string;
  players: string[];
  nextBye: string | null;
  roundsPaired: number;
  nextRound: number | null;
  canPair: boolean;
  blockers: Record<string, unknown>[];
}
interface Status {
  canPair: boolean;
  nextRound: number | null;
  blockers: Record<string, unknown>[];
  nextBye: string | null;
  roundRobin: unknown;
  byeRequests?: { player: string; round: number }[];
  sections: SectionStatus[] | null;
}
interface Result {
  userId: string;
  section?: number;
  place: number;
  seasonPoints: number;
}

async function organizerOf(made: Made): Promise<Person> {
  const organizer = await person(admin, "organizer", "Sections Organizer");
  made.people.push(organizer);
  return organizer;
}

async function split(night: string, rounds: number, rating: number | null) {
  const settings = rating === null ? { rounds } : { rounds, split_rating: rating };
  const { error } = await admin.from("events").update({ settings }).eq("id", night);
  if (error) throw error;
}

async function statusOf(organizer: Person, eventId: string): Promise<Status> {
  const { status, body } = await call("night-status", { token: organizer.token, body: { eventId } });
  assertEquals(status, 200, JSON.stringify(body));
  return body as Status;
}

async function pairOk(organizer: Person, eventId: string, round: number, section?: number): Promise<Paired> {
  const body = section === undefined ? { eventId, round } : { eventId, round, section };
  const answer = await call("pair-round", { token: organizer.token, body });
  assertEquals(answer.status, 200, JSON.stringify(answer.body));
  return answer.body as Paired;
}

/** Every board names its section, both its players are in it, and each section's boards run from 1. */
function assertInSections(paired: Paired, sectionOf: ReadonlyMap<string, number>) {
  for (const board of paired.round.boards) {
    assert(board.section === 1 || board.section === 2, `board ${board.board} names its section`);
    assertEquals(sectionOf.get(board.whiteId), board.section, `board ${board.board}: White is in its section`);
    if (board.blackId !== null) {
      assertEquals(sectionOf.get(board.blackId), board.section, `board ${board.board}: Black is in its section`);
    }
  }
  for (const section of [1, 2]) {
    const boards = paired.round.boards.filter((b) => b.section === section).map((b) => b.board);
    assertEquals(boards, boards.map((_, i) => i + 1), `section ${section}'s boards run from 1`);
  }
}

/** Every round of the night with this number, each section's: round 1 is one for each. */
async function roundsNumbered(eventId: string, number: number): Promise<string[]> {
  const rounds = await admin.from("rounds").select("id").eq("event_id", eventId).eq("number", number);
  if (rounds.error) throw rounds.error;
  return rounds.data.map((round) => round.id);
}

Deno.test("a night in two sections is paired, tabled and closed section by section", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await organizerOf(made);
    const season = await makeSeason(admin, made);
    // Nine players rated 1900 down by 37: six at or above 1700 are Open, three below are Under 1700.
    const { night, players } = await room(admin, made, 9, { rounds: 3, seasonId: season });
    await split(night, 3, 1700);
    const open = players.slice(0, 6);
    const under = players.slice(6);

    const before = await statusOf(organizer, night);
    assertEquals(before.canPair, true, JSON.stringify(before.blockers));
    assertEquals(before.nextBye, null, "a night in sections names its byes by section");
    assertEquals(before.roundRobin, null, "and offers no round robin");
    assertEquals(before.sections?.map((s) => [s.number, s.label, s.players]), [
      [1, "Open", open],
      [2, "Under 1700", under],
    ]);
    assertEquals(before.sections?.[0]?.nextBye, null, "Open is even");
    assertEquals(before.sections?.[1]?.nextBye, under.at(-1), "Under 1700's bottom seed would sit out");

    const robin = await call("pair-round", {
      token: organizer.token,
      body: { eventId: night, round: 1, roundRobin: true },
    });
    assertEquals(robin.status, 409);
    assertEquals((robin.body as { problem?: string }).problem, "round-robin-sectioned", "a round robin is refused");

    const sectionOf = new Map([...open.map((id) => [id, 1] as const), ...under.map((id) => [id, 2] as const)]);
    const round1 = await pairOk(organizer, night, 1);
    assertInSections(round1, sectionOf);
    assertEquals(round1.round.boards.filter((b) => b.bye).map((b) => [b.whiteId, b.section]), [[under.at(-1), 2]]);
    const sections = await admin.from("event_sections").select("number, label").eq("event_id", night).order("number");
    assertEquals(sections.data, [{ number: 1, label: "Open" }, { number: 2, label: "Under 1700" }]);

    // The split is fixed now.
    const moved = await admin.from("events").update({ settings: { rounds: 3, split_rating: 1500 } }).eq("id", night);
    assertEquals(moved.error?.code, "23514", "the split stays once round 1 is paired");

    // A late arrival at 1500 joins Under 1700, which is now even.
    const late = await member(admin, "Late Arrival", 1500);
    made.people.push(late);
    await checkIn(admin, night, [late.id]);
    sectionOf.set(late.id, 2);
    for (const id of await roundsNumbered(night, 1)) await reportRound(admin, id);
    // From round 2 each section pairs its own.
    for (const round of [2, 3]) {
      for (const section of [1, 2]) {
        const paired = await pairOk(organizer, night, round, section);
        assertEquals(paired.round.section, section);
        assertInSections(paired, sectionOf);
        assert(paired.round.boards.every((b) => b.section === section), "a section's round holds its own boards");
        assertEquals(paired.round.boards.filter((b) => b.bye).length, 0, "both sections are even");
        await reportRound(admin, paired.round.id);
      }
    }

    const closed = await call("close-night", { token: organizer.token, body: { eventId: night } });
    assertEquals(closed.status, 200, JSON.stringify(closed.body));
    const results = (closed.body as { results: Result[] }).results;
    assertEquals(results.length, 10);
    for (const result of results) {
      assertEquals(result.section, sectionOf.get(result.userId), "each row is in its section");
    }
    assertEquals(results.filter((r) => r.place === 1).map((r) => r.section), [1, 2], "each section has a first place");
    assertEquals(
      results.map((r) => r.section),
      [...results.map((r) => r.section)].sort(),
      "the table is section by section, top first",
    );

    const standings = await admin.from("season_standings").select("user_id, points, quad_wins").eq("season_id", season);
    if (standings.error) throw standings.error;
    for (const result of results) {
      const row = standings.data.find((s) => s.user_id === result.userId)!;
      assertEquals(Number(row.points), result.seasonPoints, "the season adds up each night's points");
      assertEquals(row.quad_wins, 0, "first in a section is no quad won");
    }

    const again = await call("recompute-standings", { token: organizer.token, body: { eventId: night } });
    assertEquals(again.status, 200, JSON.stringify(again.body));
    assertEquals((again.body as { changed: boolean }).changed, false, "working the table out again changes nothing");
  });
});

Deno.test("a night in sections waits for two in each section, and taking round 1 back takes the sections", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await organizerOf(made);
    const { night, players } = await room(admin, made, 5, { rounds: 3 });
    // Only the top player is at or above 1890.
    await split(night, 3, 1890);
    const held = await statusOf(organizer, night);
    assertEquals(held.canPair, false);
    assertEquals(held.blockers, [{ kind: "section-too-small", section: 1, label: "Open", playing: 1 }]);
    const refused = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 1 } });
    assertEquals(refused.status, 409);
    assertEquals((refused.body as { error: string }).error, "cannot-pair");

    await split(night, 3, 1850);
    const paired = await pairOk(organizer, night, 1);
    assertEquals(paired.round.boards.filter((b) => b.section === 1).length, 1, "Open is the top two");
    const unpaired = await call("unpair-round", { token: organizer.token, body: { eventId: night, round: 1 } });
    assertEquals(unpaired.status, 200, JSON.stringify(unpaired.body));
    const left = await admin.from("event_sections").select("id").eq("event_id", night);
    assertEquals(left.data, [], "the sections go with round 1");
    const members = await admin.from("event_section_members").select("user_id").eq("event_id", night);
    assertEquals(members.data, [], "and so does everyone's place");
    await split(night, 3, null);
    const one = await pairOk(organizer, night, 1);
    assert(one.round.boards.every((b) => b.section === undefined), "made one section again, the night pairs as before");
    assertEquals(new Set(one.round.boards.flatMap((b) => [b.whiteId, b.blackId]).filter(Boolean)).size, players.length);
  });
});

Deno.test("each section pairs its next round as soon as it is settled, without waiting for the other", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await organizerOf(made);
    // Eight players rated 1900 down by 37: four at or above 1780 are Open, four below are Under 1780.
    const { night, players } = await room(admin, made, 8, { rounds: 3 });
    await split(night, 3, 1780);
    const under = players.slice(4);
    const round1 = await pairOk(organizer, night, 1);
    assertEquals(round1.round.boards.map((b) => [b.section, b.board]), [[1, 1], [1, 2], [2, 1], [2, 2]]);
    const [rounds, sections] = await Promise.all([
      admin.from("rounds").select("id, section_id").eq("event_id", night).eq("number", 1),
      admin.from("event_sections").select("id, number").eq("event_id", night),
    ]);
    if (rounds.error) throw rounds.error;
    if (sections.error) throw sections.error;
    const roundOf = (number: number) =>
      rounds.data.find((round) => round.section_id === sections.data.find((s) => s.number === number)?.id)!.id;
    const openRound1 = roundOf(1);
    const underRound1 = roundOf(2);

    // Open finishes; Under 1780 is still playing.
    await reportRound(admin, openRound1);
    const status = await statusOf(organizer, night);
    assertEquals(status.canPair, false);
    assertEquals(status.nextRound, null);
    assertEquals(status.blockers, [{ kind: "paired-by-section" }], "the night as a whole pairs nothing");
    assertEquals(status.sections?.map((s) => [s.number, s.roundsPaired, s.nextRound, s.canPair]), [
      [1, 1, 2, true],
      [2, 1, 2, false],
    ]);
    assertEquals(status.sections?.[1]?.blockers, [{ kind: "unreported", boards: [1, 2] }]);

    const unnamed = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 2 } });
    assertEquals(unnamed.status, 409, JSON.stringify(unnamed.body));
    assertEquals((unnamed.body as { blockers: unknown[] }).blockers, [{ kind: "paired-by-section" }]);
    const early = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 2, section: 2 } });
    assertEquals(early.status, 409, "Under 1780 waits for its own games");
    const wrong = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 3, section: 1 } });
    assertEquals(wrong.status, 409);
    assertEquals((wrong.body as { error: string }).error, "wrong-round");

    // The organizer's result for the last of Open's games pairs Open's round 2 in the same request,
    // naming the section, while Under 1780 plays on.
    const last = await admin.from("games").select("id, result").eq("round_id", openRound1).order("board", {
      ascending: false,
    }).limit(1).single();
    if (last.error) throw last.error;
    const reopened = await admin.from("games").update({ result_status: "pending" }).eq("id", last.data.id);
    if (reopened.error) throw reopened.error;
    const settled = await through.settle(organizer, {
      action: "set",
      gameId: last.data.id,
      result: last.data.result,
      seen: { status: "pending", result: null },
    });
    assertEquals(settled.body, { changed: true, nextRound: { paired: true, round: 2, section: 1 } });
    const open2 = await pairOk(organizer, night, 2, 1);
    assertEquals(open2.created, false, "Open's round 2 is there: asked again, it changes nothing");
    assertEquals([open2.round.number, open2.round.section], [2, 1]);

    // Under 1780 still sees its round 1 as the latest, and a bye asked for its round 2 is its own.
    const asked = await admin.from("bye_requests").insert({ event_id: night, user_id: under[0]!, round: 2 });
    assertEquals(asked.error, null, "Under 1780's round 2 is not paired yet");
    const after = await statusOf(organizer, night);
    assertEquals(after.byeRequests, [{ player: under[0]!, round: 2 }]);
    assertEquals(after.sections?.map((s) => s.roundsPaired), [2, 1]);

    // Round 1 stays while Open has its round 2; Open's round 2 can be taken back on its own.
    const one = await call("unpair-round", { token: organizer.token, body: { eventId: night, round: 1 } });
    assertEquals(one.status, 409, JSON.stringify(one.body));
    assertEquals((one.body as { error: string }).error, "wrong-round");
    const unnamedBack = await call("unpair-round", { token: organizer.token, body: { eventId: night, round: 2 } });
    assertEquals(unnamedBack.status, 400, JSON.stringify(unnamedBack.body));
    const back = await call("unpair-round", { token: organizer.token, body: { eventId: night, round: 2, section: 1 } });
    assertEquals(back.status, 200, JSON.stringify(back.body));
    assertEquals(back.body, { eventId: night, round: 2, deleted: true, section: 1 });

    // Under 1780 finishes, with the request standing for its round 2.
    await reportRound(admin, underRound1);
    const under2 = await pairOk(organizer, night, 2, 2);
    assertEquals(under2.round.boards.filter((b) => b.requested).map((b) => b.whiteId), [under[0]]);

    // Closing waits for both sections: Under 1780's round 2 is being played.
    const closing = await call("close-night", { token: organizer.token, body: { eventId: night } });
    assertEquals(closing.status, 409, JSON.stringify(closing.body));
    await reportRound(admin, under2.round.id);
    const closed = await call("close-night", { token: organizer.token, body: { eventId: night } });
    assertEquals(closed.status, 200, JSON.stringify(closed.body));
    assertEquals((closed.body as { rounds: number }).rounds, 2, "the night reached round 2, in Under 1780");
  });
});

Deno.test("a night of one section takes no section", async () => {
  await withCleanup(admin, async (made) => {
    const organizer = await organizerOf(made);
    const { night } = await room(admin, made, 4, { rounds: 3 });
    const named = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 1, section: 1 } });
    assertEquals(named.status, 400, JSON.stringify(named.body));
    const odd = await call("pair-round", { token: organizer.token, body: { eventId: night, round: 1, section: 3 } });
    assertEquals(odd.status, 400, JSON.stringify(odd.body));
    const status = await statusOf(organizer, night);
    assertEquals(status.sections, undefined);
    const paired = await pairOk(organizer, night, 1);
    assertEquals(paired.round.section, undefined);
    const back = await call("unpair-round", { token: organizer.token, body: { eventId: night, round: 1, section: 1 } });
    assertEquals(back.status, 400, JSON.stringify(back.body));
  });
});
