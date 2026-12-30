// The player's own request in Supabase, behind the AccountStore seam. Asking and keeping go
// through the `account` function, which acts on the caller's own account only; the database
// decides who may ask. account_removals is read directly: row-level security gives a player their
// own row and an admin every row.
import type { AccountAnswer } from "@fscc/rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DatabaseRefusal, writeThrough } from "../functions/write-through";
import type { Database } from "../lib/database.types";
import { DeleteRefusedError, type AccountStore, type DeleteRefusal, type LeavingAccount } from "./account";

type Client = SupabaseClient<Database>;

/** The database's refusals of ask_to_remove_account_as(), by SQLSTATE. */
const REFUSED: Record<string, DeleteRefusal> = { "22023": "name", FSA01: "staff", FSA02: "suspended", FSC05: "in-meetup" };

/** More than a club has leaving at once. */
const MOST = 200;

export function supabaseAccount(client: Client): AccountStore {
  return {
    async askToDelete(name) {
      let answer: AccountAnswer;
      try {
        answer = await writeThrough<AccountAnswer>(client, "account", { action: "delete", name });
      } catch (error) {
        const why = error instanceof DatabaseRefusal ? REFUSED[error.code] : undefined;
        if (why) throw new DeleteRefusedError(why);
        throw error;
      }
      if (answer.removeAfter === null) throw new Error("account answered no date for the removal.");
      return { removeAfter: answer.removeAfter };
    },

    async keep() {
      // `changed` false: kept already on another phone, which is what was wanted.
      await writeThrough<AccountAnswer>(client, "account", { action: "keep" });
    },

    async loadLeaving() {
      const rows = await client
        .from("account_removals")
        .select("user_id, remove_after, tries, last_refusal")
        .order("remove_after")
        .limit(MOST);
      if (rows.error) throw rows.error;
      if (rows.data.length === 0) return [];
      const names = await client
        .from("profiles")
        .select("id, display_name")
        .in(
          "id",
          rows.data.map((row) => row.user_id),
        );
      if (names.error) throw names.error;
      const nameOf = new Map(names.data.map((row) => [row.id, row.display_name]));
      return rows.data.map(
        (row): LeavingAccount => ({
          userId: row.user_id,
          displayName: nameOf.get(row.user_id) ?? `Someone (${row.user_id.slice(0, 8)})`,
          removeAfter: row.remove_after,
          heldUp: row.last_refusal === null ? null : { tries: row.tries, code: row.last_refusal },
        }),
      );
    },
  };
}
