// The roster in Supabase, behind the RosterStore seam. Two reads every
// signed-in member already has: the names in profiles and the ratings in ratings.
// The database gives a member no row for a rating its player hid; the player and
// staff do get one, and onRoster() leaves it off the list for them too.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { onRoster, type RosterMember, type RosterStore } from "./roster";

type Client = SupabaseClient<Database>;

/** More than the club will have for a while: the whole roster is one screen. */
const MOST_PEOPLE = 1000;

export function supabaseRoster(client: Client): RosterStore {
  return {
    async loadRoster() {
      const [people, ratings] = await Promise.all([
        client
          .from("profiles")
          .select("id, display_name, rating_hidden")
          // A removed player's placeholder ("Former player N") is nobody in the club.
          .is("removed_at", null)
          // Asking for a sign-in email makes an account before anyone has proved the address is
          // theirs. Until its owner signs in and saves a name, it is not a member.
          .not("confirmed_at", "is", null)
          .order("display_name", { ascending: true })
          .limit(MOST_PEOPLE),
        client.from("ratings").select("user_id, rating").limit(MOST_PEOPLE),
      ]);
      if (people.error) throw people.error;
      if (ratings.error) throw ratings.error;
      const ratingOf = new Map(ratings.data.map((row) => [row.user_id, row.rating]));
      return people.data.map(
        (person): RosterMember => ({
          userId: person.id,
          displayName: person.display_name,
          ...onRoster(ratingOf.get(person.id) ?? null, person.rating_hidden),
        }),
      );
    },
  };
}
