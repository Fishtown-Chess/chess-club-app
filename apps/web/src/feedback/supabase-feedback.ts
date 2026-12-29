// What players say about a night, in Supabase, behind the FeedbackStore seam.
// The database decides everything here: a player answers through answer_night_feedback(), once, for
// a closed night they played, and the answer is stored without them; organizers read three columns
// of it and nothing that says who gave it
// (supabase/tests/27_how_was_tonight.sql). The club's note back, "You said, we did", is gone from
// the app: its tables are still in the database, and nothing here reads them.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { NIGHTS_READ, TurnTakenError, type Answer, type FeedbackStore, type NightAnswers, type NightToAsk } from "./feedback";

type Client = SupabaseClient<Database>;

/** Postgres' code for a row that is already there: the turn was used before. */
const ALREADY_THERE = "23505";

export function supabaseFeedback(client: Client): FeedbackStore {
  return {
    async loadHome() {
      // The database picks the night: the latest closed one this player was in, until they have
      // answered or skipped, or check-in for the next night has opened.
      const due = await client.rpc("night_feedback_due");
      if (due.error) throw due.error;
      const night = due.data[0];
      const ask: NightToAsk | null = night ? { eventId: night.event_id, name: night.name, startsAt: night.starts_at } : null;
      return { ask };
    },

    async answer(eventId, choice) {
      const { data, error } = await client.rpc("answer_night_feedback", { p_event: eventId, p_choice: choice });
      if (error) throw error.code === ALREADY_THERE ? new TurnTakenError() : error;
      return data;
    },

    async addLine(answerKey, line) {
      const { error } = await client.rpc("add_night_feedback_line", { p_answer: answerKey, p_line: line });
      if (error) throw error;
    },

    async skip(eventId) {
      const { error } = await client.rpc("skip_night_feedback", { p_event: eventId });
      if (error) throw error.code === ALREADY_THERE ? new TurnTakenError() : error;
    },

    async loadAnswers() {
      const nights = await client
        .from("events")
        .select("id, name, starts_at, format")
        .eq("status", "closed")
        .order("starts_at", { ascending: false })
        .limit(NIGHTS_READ);
      if (nights.error) throw nights.error;
      if (nights.data.length === 0) return [];
      const ids = nights.data.map((night) => night.id);
      const social = nights.data.filter((night) => night.format === "casual").map((night) => night.id);
      const [answers, results, boards] = await Promise.all([
        // The three columns an organizer may read. There is no fourth that says whose it is.
        client.from("night_feedback").select("event_id, choice, comment").in("event_id", ids),
        // Everyone who played a night has a row here: they are who was asked.
        client.from("event_results").select("event_id").in("event_id", ids),
        // A social meetup has no results: whoever was given a board there was asked.
        client.from("rounds").select("event_id, games(white_id, black_id)").in("event_id", social),
      ]);
      if (answers.error) throw answers.error;
      if (results.error) throw results.error;
      if (boards.error) throw boards.error;
      const answersOf = new Map<string, Answer[]>();
      for (const { event_id, choice, comment } of answers.data) {
        answersOf.set(event_id, [...(answersOf.get(event_id) ?? []), { choice, comment }]);
      }
      const played = new Map<string, number>();
      for (const { event_id } of results.data) played.set(event_id, (played.get(event_id) ?? 0) + 1);
      const atBoards = new Map<string, Set<string>>();
      for (const { event_id, games } of boards.data) {
        const players = atBoards.get(event_id) ?? new Set<string>();
        for (const game of games) if (game.black_id) players.add(game.white_id).add(game.black_id);
        atBoards.set(event_id, players);
      }
      for (const [event_id, players] of atBoards) played.set(event_id, players.size);
      return nights.data.map(
        (night): NightAnswers => ({
          night: { id: night.id, name: night.name, startsAt: night.starts_at },
          played: played.get(night.id) ?? 0,
          answers: answersOf.get(night.id) ?? [],
        }),
      );
    },
  };
}
