// The club's identity from the database: club_identity(), the one function the browser may call
// before anyone has signed in. It returns what the public pages show and nothing else; the settings
// row itself is closed to every API role.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import type { Club, ClubStore } from "./club";

export function supabaseClub(client: SupabaseClient<Database>): ClubStore {
  return {
    async load(): Promise<Club> {
      const { data, error } = await client.rpc("club_identity").single();
      if (error) throw error;
      return {
        name: data.name,
        contactEmail: data.contact_email,
        timeZone: data.time_zone,
        timeZoneName: data.time_zone_name,
        siteUrl: data.site_url,
      };
    },
  };
}
