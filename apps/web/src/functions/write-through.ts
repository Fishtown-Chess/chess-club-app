// The writes the club's edge functions make for the signed-in person: a report, an
// organizer's result or settlement, a sign-up, a night saved. They used to be the browser's own
// writes to the tables; now a function writes them as the person, then pairs the next round when the
// write finished one, or sends the calendar emails it queued. The database decides as it did, and
// when it refuses, the function passes its refusal on (`refused`, with its SQLSTATE). This throws
// that refusal as the database's own error, `code` and all, so a store reads it as it read the
// browser's write, and the screens say what they always said.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { FunctionError } from "./functions";
import { callFunction } from "./supabase-functions";

type Client = SupabaseClient<Database>;

/** The database's refusal of a write a function made, shaped as supabase-js's own error. */
export class DatabaseRefusal extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: string = "",
    readonly hint: string = "",
  ) {
    super(message);
    this.name = "DatabaseRefusal";
  }
}

/** Calls the function and answers its JSON; a refusal by the database is thrown as a DatabaseRefusal, any other as a FunctionError. */
export async function writeThrough<T>(client: Client, name: string, body: Record<string, unknown>): Promise<T> {
  try {
    return await callFunction<T>(client, name, body);
  } catch (error) {
    if (error instanceof FunctionError && error.code === "refused") {
      throw new DatabaseRefusal(error.details.sqlState ?? "", error.message, error.details.detail ?? "", error.details.hint ?? "");
    }
    throw error;
  }
}
