// Bans and concerns in Supabase, behind the BanStore seam. Row-level security lets only
// admins read either table, or write a ban; organizers and admins may write a concern.
// The database sets who did
// it and when, refuses a ban on anyone but a player, and writes each one to the audit log.
import type { PeopleAnswer } from "@fscc/rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DatabaseRefusal, writeThrough } from "../functions/write-through";
import type { Database } from "../lib/database.types";
import { BanChangedError, type Ban, type BanStore, type Concern, type Named } from "./bans";

type Client = SupabaseClient<Database>;

/** More than the club keeps: a ban is forgotten a year after it ends, and a concern a year on. */
const MOST = 500;

/**
 * The database's refusals that mean the list was out of date: FSB02, the person is no longer a
 * player who can be banned; FSB03, banned already, or a ban lifted or ended already.
 */
const OUT_OF_DATE = new Set(["FSB02", "FSB03"]);

/** Someone whose profile is gone, by the start of their id. */
const unknownName = (userId: string) => `Someone (${userId.slice(0, 8)})`;

/** Everyone's name among these ids, read once. Placeholders included: a ban outlives no account. */
async function namesOf(client: Client, ids: readonly (string | null)[]): Promise<(id: string | null) => Named | null> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  const names = new Map<string, string>();
  if (wanted.length > 0) {
    const rows = await client.from("profiles").select("id, display_name").in("id", wanted);
    if (rows.error) throw rows.error;
    for (const row of rows.data) names.set(row.id, row.display_name);
  }
  return (id) => (id === null ? null : { userId: id, displayName: names.get(id) ?? unknownName(id) });
}

export function supabaseBans(client: Client): BanStore {
  return {
    async loadBans() {
      const rows = await client
        .from("player_bans")
        .select("id, player_id, banned_by, reason, rule, starts_at, ends_at, lifted_at, lifted_by")
        .order("starts_at", { ascending: false })
        .limit(MOST);
      if (rows.error) throw rows.error;
      const named = await namesOf(client, rows.data.flatMap((row) => [row.player_id, row.banned_by, row.lifted_by]));
      return rows.data.map(
        (row): Ban => ({
          id: row.id,
          player: named(row.player_id)!,
          by: named(row.banned_by),
          reason: row.reason,
          rule: row.rule,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          liftedAt: row.lifted_at,
          liftedBy: named(row.lifted_by),
        }),
      );
    },

    async loadConcerns() {
      const rows = await client
        .from("player_concerns")
        .select("id, player_id, raised_by, note, raised_at")
        .order("raised_at", { ascending: false })
        .limit(MOST);
      if (rows.error) throw rows.error;
      const named = await namesOf(client, rows.data.flatMap((row) => [row.player_id, row.raised_by]));
      return rows.data.map(
        (row): Concern => ({ id: row.id, player: named(row.player_id)!, by: named(row.raised_by), note: row.note, at: row.raised_at }),
      );
    },

    // A ban, lifting one and a concern go through the people function, which
    // writes each as the admin or organizer: who did it and from when are still the database's to
    // write, and its refusals come back as its own errors. The browser's own write is refused.
    async ban({ userId, endsAt, reason, rule }) {
      try {
        await writeThrough<PeopleAnswer>(client, "people", { action: "ban", userId, reason, rule, endsAt });
      } catch (error) {
        if (error instanceof DatabaseRefusal && OUT_OF_DATE.has(error.code)) throw new BanChangedError();
        throw error;
      }
    },

    async lift(banId) {
      let answer: PeopleAnswer;
      try {
        answer = await writeThrough<PeopleAnswer>(client, "people", { action: "lift", banId });
      } catch (error) {
        if (error instanceof DatabaseRefusal && OUT_OF_DATE.has(error.code)) throw new BanChangedError();
        throw error;
      }
      // No such ban for them to lift: gone, or lifted on another phone.
      if (!answer.changed) throw new BanChangedError();
    },

    async raiseConcern(userId, note) {
      // No read back: an organizer cannot read a concern, their own included.
      await writeThrough<PeopleAnswer>(client, "people", { action: "concern", userId, note: note.trim() });
    },
  };
}
