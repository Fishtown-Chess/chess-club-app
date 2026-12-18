// How was tonight, through the API as the app does it.
//
// These are database functions and policies, not an edge function. The pgTAP suite
// (supabase/tests/27_how_was_tonight.sql) checks them as the database owner switching roles; this
// signs real people in and asks the API, the way a phone would and the way someone poking at it
// would: answering for a night they were not in, answering twice, reading other people's
// answers, reading who answered, and writing the tables directly. Each is refused.
import { assert, assertEquals } from "@std/assert";
import { createClient } from "@supabase/supabase-js";
import {
  clientAs,
  localStack,
  makeNight,
  type Person,
  person,
  removeNight,
  removePeople,
  serviceRole,
} from "./local.ts";

const admin = await serviceRole();

/** The refusal's code, as Postgres or the API gave it. */
const codeOf = (answer: { error: { code?: string } | null }) => answer.error?.code ?? null;

Deno.test("players say how a night went, and organizers read it without a name, through the API", async (t) => {
  const people: Person[] = [];
  const nights: string[] = [];
  const notes: string[] = [];
  const failures: unknown[] = [];
  // A note that was up before the test, on a database someone is working in: put back afterwards.
  const upBefore = await admin.from("club_notes").select("id").is("taken_down_at", null).maybeSingle();
  if (upBefore.error) throw upBefore.error;
  try {
    const pia = await person(admin, "player", "Test Pia");
    const quin = await person(admin, "player", "Test Quin");
    const sid = await person(admin, "player", "Test Sid");
    const olu = await person(admin, "organizer", "Test Olu");
    const nat = await person(admin, "organizer", "Test Nat");
    const ada = await person(admin, "admin", "Test Ada");
    people.push(pia, quin, sid, olu, nat, ada);

    // A closed night that Pia, Quin and Olu, who organizes, played. Sid did not. It starts in a
    // week by the clock, after every night in the database whose check-in is open: the seed's, the
    // other tests' and the open one below all start within hours. A night that starts later with
    // its check-in open would stop this one asking.
    const night = await makeNight(admin, "Feedback test night", { startsInHours: 7 * 24 });
    nights.push(night);
    const stillOpen = await makeNight(admin, "Feedback test night, still open");
    nights.push(stillOpen);
    const results = await admin.from("event_results").insert([
      { event_id: night, user_id: pia.id, place: 1, games_played: 2, game_points: 2 },
      { event_id: night, user_id: quin.id, place: 2, games_played: 2, game_points: 1 },
      { event_id: night, user_id: olu.id, place: 3, games_played: 2, game_points: 0 },
      { event_id: stillOpen, user_id: pia.id, place: 1, games_played: 1, game_points: 1 },
    ]);
    if (results.error) throw results.error;
    const closed = await admin.from("events").update({ status: "closed" }).eq("id", night);
    if (closed.error) throw closed.error;

    const asPia = await clientAs(pia);
    const asQuin = await clientAs(quin);
    const asSid = await clientAs(sid);
    const asOlu = await clientAs(olu);
    const asNat = await clientAs(nat);
    const asAda = await clientAs(ada);
    const { url, anonKey } = await localStack();
    const asNobody = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    let piasAnswer = "";

    await t.step("a player who played is asked about the night; one who did not is not", async () => {
      const due = await asPia.rpc("night_feedback_due");
      assertEquals(due.error, null);
      assertEquals(due.data?.map((row) => [row.event_id, row.name]), [[night, "Feedback test night"]]);
      const notDue = await asSid.rpc("night_feedback_due");
      assertEquals(notDue.error, null);
      assertEquals(notDue.data?.filter((row) => row.event_id === night), []);
    });

    await t.step("a player who did not play the night cannot answer for it, or skip it", async () => {
      assertEquals(codeOf(await asSid.rpc("answer_night_feedback", { p_event: night, p_choice: "great" })), "42501");
      assertEquals(codeOf(await asSid.rpc("skip_night_feedback", { p_event: night })), "42501");
    });

    await t.step("nobody answers for a night that has not closed, or without signing in", async () => {
      assertEquals(
        codeOf(await asPia.rpc("answer_night_feedback", { p_event: stillOpen, p_choice: "great" })),
        "42501",
      );
      assertEquals(codeOf(await asNobody.rpc("answer_night_feedback", { p_event: night, p_choice: "great" })), "42501");
      assertEquals(codeOf(await asNobody.rpc("night_feedback_due")), "42501");
    });

    await t.step("a player answers once; a second answer and a skip are refused", async () => {
      const first = await asPia.rpc("answer_night_feedback", { p_event: night, p_choice: "not_great" });
      assertEquals(first.error, null);
      piasAnswer = first.data ?? "";
      assert(/^[0-9a-f-]{36}$/.test(piasAnswer), "answering hands back the answer's id");
      assertEquals(codeOf(await asPia.rpc("answer_night_feedback", { p_event: night, p_choice: "great" })), "23505");
      assertEquals(codeOf(await asPia.rpc("skip_night_feedback", { p_event: night })), "23505");
      const due = await asPia.rpc("night_feedback_due");
      assertEquals(due.data?.filter((row) => row.event_id === night), [], "and the night stops asking");
    });

    await t.step("the line goes on once, and only for someone who has had their turn", async () => {
      // Quin played, has not answered, and has somehow got hold of the id.
      assertEquals(
        codeOf(await asQuin.rpc("add_night_feedback_line", { p_answer: piasAnswer, p_line: "Not mine." })),
        "P0002",
      );
      assertEquals(
        codeOf(await asPia.rpc("add_night_feedback_line", { p_answer: piasAnswer, p_line: "   " })),
        "22023",
      );
      assertEquals(
        codeOf(await asPia.rpc("add_night_feedback_line", { p_answer: piasAnswer, p_line: "x".repeat(201) })),
        "22023",
      );
      const added = await asPia.rpc("add_night_feedback_line", {
        p_answer: piasAnswer,
        p_line: "  The clocks\n ran out. ",
      });
      assertEquals(added.error, null);
      assertEquals(
        codeOf(await asPia.rpc("add_night_feedback_line", { p_answer: piasAnswer, p_line: "Again." })),
        "P0002",
      );
    });

    await t.step("an organizer who played answers like anyone else, and a player skips", async () => {
      assertEquals((await asOlu.rpc("answer_night_feedback", { p_event: night, p_choice: "great" })).error, null);
      assertEquals((await asQuin.rpc("skip_night_feedback", { p_event: night })).error, null);
      assertEquals(codeOf(await asQuin.rpc("answer_night_feedback", { p_event: night, p_choice: "fine" })), "23505");
      const stored = await admin.from("night_feedback").select("choice, comment").eq("event_id", night).order("choice");
      if (stored.error) throw stored.error;
      assertEquals(stored.data, [
        { choice: "great", comment: null },
        { choice: "not_great", comment: "The clocks ran out." },
      ]);
    });

    await t.step("a player cannot read answers, their own included, or who else has answered", async () => {
      const answers = await asPia.from("night_feedback").select("event_id, choice, comment");
      assertEquals(answers.error, null);
      assertEquals(answers.data, []);
      assertEquals(codeOf(await asPia.from("night_feedback").select("*")), "42501");
      const turns = await asPia.from("night_feedback_done").select("event_id, user_id");
      assertEquals(turns.error, null);
      assertEquals(turns.data, [{ event_id: night, user_id: pia.id }]);
      const none = await asSid.from("night_feedback_done").select("event_id, user_id");
      assertEquals(none.data, []);
    });

    await t.step("an organizer and an admin read the answers, and nothing that says who gave them", async () => {
      for (const asStaff of [asNat, asAda]) {
        const answers = await asStaff.from("night_feedback").select("event_id, choice, comment").eq("event_id", night)
          .order("choice");
        assertEquals(answers.error, null);
        assertEquals(answers.data, [
          { event_id: night, choice: "great", comment: null },
          { event_id: night, choice: "not_great", comment: "The clocks ran out." },
        ]);
        // Who answered or skipped: three people have, and neither of these two is one of them.
        const turns = await asStaff.from("night_feedback_done").select("event_id, user_id");
        assertEquals(turns.error, null);
        assertEquals(turns.data, []);
        // The row's id, the whole row, and the hidden columns that say when a row was written.
        assertEquals(codeOf(await asStaff.from("night_feedback").select("id")), "42501");
        assertEquals(codeOf(await asStaff.from("night_feedback").select("*")), "42501");
        for (const hidden of ["xmin", "ctid"]) {
          // Not a column the API's types know of, which is the point.
          assertEquals(codeOf(await asStaff.from("night_feedback").select(hidden as "choice")), "42501");
        }
        assertEquals(codeOf(await asStaff.from("night_feedback").select("choice").order("id" as "choice")), "42501");
      }
      // An organizer who answered reads their own turn, like any player, and nobody else's.
      const own = await asOlu.from("night_feedback_done").select("user_id");
      assertEquals(own.data, [{ user_id: olu.id }]);
    });

    await t.step("nobody writes the two tables directly, and an anonymous visitor reads neither", async () => {
      assertEquals(codeOf(await asPia.from("night_feedback").insert({ event_id: night, choice: "great" })), "42501");
      assertEquals(
        codeOf(await asSid.from("night_feedback_done").insert({ event_id: night, user_id: sid.id })),
        "42501",
      );
      assertEquals(codeOf(await asPia.from("night_feedback_done").delete().eq("user_id", pia.id)), "42501");
      assertEquals(
        codeOf(await asNat.from("night_feedback").update({ comment: "Edited." }).eq("event_id", night)),
        "42501",
      );
      assertEquals(codeOf(await asAda.from("night_feedback").delete().eq("event_id", night)), "42501");
      assertEquals(codeOf(await asNobody.from("night_feedback").select("choice")), "42501");
      assertEquals(codeOf(await asNobody.from("night_feedback_done").select("user_id")), "42501");
      const after = await admin.from("night_feedback").select("choice", { count: "exact", head: true }).eq(
        "event_id",
        night,
      );
      assertEquals(after.count, 2, "and the answers are as they were");
    });

    await t.step("only an organizer or an admin posts the note, and posting takes the last one down", async () => {
      assertEquals(codeOf(await asPia.rpc("post_club_note", { p_body: "Players write the notes now." })), "42501");
      assertEquals(codeOf(await asNobody.rpc("post_club_note", { p_body: "Anyone home?" })), "42501");
      assertEquals(
        codeOf(await asPia.from("club_notes").insert({ body: "Straight in.", created_by: pia.id })),
        "42501",
      );
      assertEquals(
        codeOf(await asNat.from("club_notes").insert({ body: "Straight in.", created_by: nat.id })),
        "42501",
      );
      assertEquals(codeOf(await asNat.rpc("post_club_note", { p_body: "  " })), "22023");

      const first = await asNat.rpc("post_club_note", {
        p_body: " You said the rounds ran late.\nWe start at 6:30 now. ",
      });
      assertEquals(first.error, null);
      const firstNote = first.data ?? "";
      notes.push(firstNote);
      const second = await asAda.rpc("post_club_note", { p_body: "You asked for more clocks. We bought four." });
      assertEquals(second.error, null);
      const secondNote = second.data ?? "";
      notes.push(secondNote);

      // What the home screen asks for: the current note, with the player's own closing of it.
      const home = () =>
        asPia
          .from("club_notes")
          .select("id, body, club_note_dismissals(note_id)")
          .is("taken_down_at", null)
          .eq("club_note_dismissals.user_id", pia.id)
          .limit(1);
      const seen = await home();
      assertEquals(seen.error, null);
      assertEquals(seen.data, [{
        id: secondNote,
        body: "You asked for more clocks. We bought four.",
        club_note_dismissals: [],
      }]);
      const all = await asNat.from("club_notes").select("id, body, taken_down_at").in("id", notes).order("created_at");
      assertEquals(all.data?.map((note) => [note.id, note.body, note.taken_down_at === null]), [
        [firstNote, "You said the rounds ran late.\nWe start at 6:30 now.", false],
        [secondNote, "You asked for more clocks. We bought four.", true],
      ]);
    });

    await t.step("a player closes the note for themselves only, and nobody else can read that", async () => {
      const current = notes[1]!;
      assertEquals(
        codeOf(await asPia.from("club_note_dismissals").insert({ note_id: current, user_id: quin.id })),
        "42501",
      );
      assertEquals(
        (await asPia.from("club_note_dismissals").insert({ note_id: current, user_id: pia.id })).error,
        null,
      );
      assertEquals(
        codeOf(await asPia.from("club_note_dismissals").insert({ note_id: current, user_id: pia.id })),
        "23505",
      );
      assertEquals(codeOf(await asPia.from("club_note_dismissals").delete().eq("user_id", pia.id)), "42501");
      const mine = await asPia
        .from("club_notes")
        .select("id, club_note_dismissals(note_id)")
        .is("taken_down_at", null)
        .eq("club_note_dismissals.user_id", pia.id);
      assertEquals(mine.data, [{ id: current, club_note_dismissals: [{ note_id: current }] }]);
      for (const other of [asQuin, asNat, asAda]) {
        const theirs = await other.from("club_note_dismissals").select("note_id, user_id");
        assertEquals(theirs.error, null);
        assertEquals(theirs.data, []);
      }
    });

    await t.step("an organizer takes the note down, and a player cannot", async () => {
      const current = notes[1]!;
      assertEquals(codeOf(await asPia.rpc("take_down_club_note", { p_note: current })), "42501");
      assertEquals(
        codeOf(await asPia.from("club_notes").update({ taken_down_at: new Date().toISOString() }).eq("id", current)),
        "42501",
      );
      assertEquals(codeOf(await asNat.from("club_notes").update({ body: "Edited." }).eq("id", current)), "42501");
      const down = await asNat.rpc("take_down_club_note", { p_note: current });
      assertEquals([down.error, down.data], [null, true]);
      const again = await asNat.rpc("take_down_club_note", { p_note: current });
      assertEquals([again.error, again.data], [null, false]);
      const seen = await asQuin.from("club_notes").select("id");
      assertEquals(seen.data, []);
    });

    await t.step("removing the account deletes the rows that named the player, and leaves the answers", async () => {
      const profile = await admin.from("profiles").select("display_name").eq("id", pia.id).single();
      if (profile.error) throw profile.error;
      const removed = await asAda.rpc("remove_player", { p_player: pia.id, p_confirm_name: profile.data.display_name });
      assertEquals(removed.error, null);
      const placeholder = (removed.data as { placeholderId: string }).placeholderId;
      people.splice(people.indexOf(pia), 1);
      const turns = await admin.from("night_feedback_done").select("user_id").eq("event_id", night).order("user_id");
      if (turns.error) throw turns.error;
      assertEquals(turns.data.map((row) => row.user_id).sort(), [olu.id, quin.id].sort());
      const closedNotes = await admin.from("club_note_dismissals").select("user_id").in("note_id", notes);
      assertEquals(closedNotes.data, []);
      const answers = await admin.from("night_feedback").select("choice, comment").eq("event_id", night).order(
        "choice",
      );
      assertEquals(answers.data, [
        { choice: "great", comment: null },
        { choice: "not_great", comment: "The clocks ran out." },
      ]);
      // The placeholder that took over the removed player's results goes with the night's cleanup.
      await admin.from("audit_log").delete().eq("row_id", placeholder);
      const results = await admin.from("event_results").delete().eq("user_id", placeholder);
      if (results.error) throw results.error;
      const gone = await admin.from("profiles").delete().eq("id", placeholder);
      if (gone.error) throw gone.error;
    });
  } catch (error) {
    failures.push(error);
  }
  const cleanups = [
    ...nights.map((night) => () => removeNight(admin, night)),
    async () => {
      if (notes.length === 0) return;
      await admin.from("audit_log").delete().eq("table_name", "club_notes").in("row_id", notes);
      const { error } = await admin.from("club_notes").delete().in("id", notes);
      if (error) throw error;
    },
    async () => {
      if (!upBefore.data) return;
      const { error } = await admin.from("club_notes").update({ taken_down_at: null }).eq("id", upBefore.data.id);
      if (error) throw error;
    },
    () => removePeople(admin, people),
  ];
  for (const cleanup of cleanups) await cleanup().catch((error: unknown) => failures.push(error));
  if (failures.length > 0) throw failures[0];
});
