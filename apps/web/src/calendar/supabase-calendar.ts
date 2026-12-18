// The calendar feed and the unsubscribe button in Supabase, behind the CalendarStore seam.
// calendar_tokens is read by its player alone, so the feed is the signed-in
// player's own row. The unsubscribe goes to the `unsubscribe` edge function, which works signed out.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { feedAddresses, functionsBase, type CalendarStore } from "./calendar";

type Fetch = typeof fetch;

/** `supabaseUrl` is the one the client was made with, where the feed and the functions answer. */
export function supabaseCalendar(client: SupabaseClient<Database>, supabaseUrl: string, fetcher: Fetch = (...args) => fetch(...args)): CalendarStore {
  return {
    async loadFeed() {
      const { data, error } = await client.from("calendar_tokens").select("feed_token, link_token, feed_rotated_at").single();
      if (error) throw error;
      return feedAddresses(supabaseUrl, data.feed_token);
    },

    async newFeed() {
      const { data, error } = await client.rpc("rotate_calendar_feed");
      if (error) throw error;
      return feedAddresses(supabaseUrl, data);
    },

    // A POST with nothing but the address is a simple request: no preflight, so the function, which
    // answers no OPTIONS, takes it, and it allows any origin, so the page reads the real answer. No
    // connection throws, and the page says it didn't go through.
    async unsubscribe(linkToken) {
      const url = `${functionsBase(supabaseUrl)}/unsubscribe?token=${encodeURIComponent(linkToken)}`;
      const response = await fetcher(url, { method: "POST" });
      if (response.ok) return "off";
      if (response.status === 404) return "bad-link";
      throw new Error(`The unsubscribe function answered ${response.status}`);
    },
  };
}
