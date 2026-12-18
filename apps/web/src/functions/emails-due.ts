// Asking for the calendar emails that are due, after a write the browser made itself.
// A sign-up taken back, "Can't make it", leaving a season and an organizer's "Move up" each
// move a night's waitlist, and the database queues a "You're in" email for whoever got the space.
// Those writes are the browser's own, so nothing sends the email by itself: the store
// calls this straight after, and the `emails-due` function sends what is due.
//
// It is not waited for, and a failure is only logged: the write has happened either way, and the
// email then goes with the club's next send, as one that failed does.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { callFunction } from "./supabase-functions";

type Client = SupabaseClient<Database>;

/** Asks the server to send the calendar emails that are due, without waiting for it. */
export function sendEmailsDue(client: Client): void {
  callFunction(client, "emails-due", {}).catch((error: unknown) => {
    console.error("Could not ask for the calendar emails that are due", error);
  });
}
