// Roles in Supabase, behind the PeopleStore seam. Row-level security lets only admins update
// public.roles, and the database's trigger writes each change to audit_log, which admins read. A player who tried the
// update would change no rows.
import type { PeopleAnswer } from "@fscc/rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "../auth/roles";
import { writeThrough } from "../functions/write-through";
import type { Database, Json } from "../lib/database.types";
import { RECENT_CHANGES, onlyRoleChanges, type ClubPerson, type PeopleStore, type RoleChange } from "./people";

type Client = SupabaseClient<Database>;

/** More than the club will have for a while. The list is searched in the browser. */
const MOST_PEOPLE = 1000;

const ROLES: readonly Role[] = ["player", "organizer", "admin"];

/** The role an audit row's old or new value holds, or null when it holds none. */
function roleIn(value: Json): Role | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const role = value.role;
  return typeof role === "string" && (ROLES as readonly string[]).includes(role) ? (role as Role) : null;
}

/** Someone whose profile is gone, by the start of their id. */
const unknownName = (userId: string) => `Someone (${userId.slice(0, 8)})`;

export function supabasePeople(client: Client): PeopleStore {
  return {
    async loadPeople() {
      const [profiles, roles] = await Promise.all([
        // Not a removed player's placeholder ("Former player N"): it has no account or role. And not
        // an account nobody has signed in to and named: asking for a sign-in email is enough to make one.
        client
          .from("profiles")
          .select("id, display_name")
          .is("removed_at", null)
          .not("confirmed_at", "is", null)
          .order("display_name")
          .limit(MOST_PEOPLE),
        client.from("roles").select("user_id, role").limit(MOST_PEOPLE),
      ]);
      if (profiles.error) throw profiles.error;
      if (roles.error) throw roles.error;
      const roleOf = new Map(roles.data.map((row) => [row.user_id, row.role]));
      // Every account gets a roles row when it is made; a missing one reads as a player.
      return profiles.data.map((row): ClubPerson => ({
        userId: row.id,
        displayName: row.display_name,
        role: roleOf.get(row.id) ?? "player",
      }));
    },

    async setOrganizer(userId, organizer) {
      // Only from the role the change starts at, so an admin is never changed here, and a tap on a
      // list that is out of date changes nothing.
      // Through the people function, which writes it as the admin; the
      // database names them as who granted it. The browser's own write to roles is refused.
      const answer = await writeThrough<PeopleAnswer>(client, "people", { action: "role", userId, organizer });
      if (!answer.changed) throw new Error("The role was not changed");
    },

    async loadRoleChanges() {
      // A few more than are shown, as a row can be about something other than the role itself.
      const rows = await client
        .from("audit_log")
        .select("id, created_at, actor_id, row_id, old_value, new_value")
        .eq("table_name", "roles")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(RECENT_CHANGES * 3);
      if (rows.error) throw rows.error;
      const changes = onlyRoleChanges(
        rows.data.map(
          (row): RoleChange => ({
            id: row.id,
            at: row.created_at,
            by: { userId: row.actor_id, displayName: "" },
            who: { userId: row.row_id, displayName: "" },
            from: roleIn(row.old_value),
            to: roleIn(row.new_value),
          }),
        ),
      ).slice(0, RECENT_CHANGES);
      const ids = [...new Set(changes.flatMap((change) => [change.by.userId, change.who.userId]))];
      if (ids.length === 0) return [];
      const names = await client.from("profiles").select("id, display_name").in("id", ids);
      if (names.error) throw names.error;
      const nameOf = new Map(names.data.map((row) => [row.id, row.display_name]));
      const named = (userId: string) => ({ userId, displayName: nameOf.get(userId) ?? unknownName(userId) });
      return changes.map((change) => ({ ...change, by: named(change.by.userId), who: named(change.who.userId) }));
    },
  };
}
