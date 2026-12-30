// Everyone's role, which an admin changes under /admin/people, by the same rules as the
// policies: only an admin writes a role, and the screen only moves a player to organizer and back.
import type { Role } from "../auth/roles";
import { RECENT_CHANGES, roleAction, type ClubPerson, type PeopleStore, type RoleChange } from "../people/people";
import { demoPeople } from "./demo-night";
import { personById, PERSONAS } from "./personas";
import { withoutRemoval, type DemoStore } from "./store";

/**
 * Every member in the demo: the personas who have saved a profile, then the seed's players and the
 * guests. As in the database's lists, an account whose owner has not been through the profile screen
 * is left out: the newcomer personas appear once they save.
 */
export function everyone(store: DemoStore) {
  const personas = PERSONAS.map((person) => ({ userId: person.id, displayName: store.profileOf(person).displayName }));
  const unnamed = new Set(PERSONAS.filter((person) => !store.confirmedOf(person)).map((person) => person.id));
  // A seed player's name is the one an organizer gave at the table, if one did.
  const others = demoPeople()
    .filter((p) => !personas.some((persona) => persona.userId === p.userId))
    .map((p) => ({ ...p, displayName: store.nameOf(p.userId) }));
  return [...personas, ...others].filter((person) => !unnamed.has(person.userId));
}

/** Someone's role as the demo has it now: the one an admin gave them here, or the seed's. */
export function demoRoleOf(store: DemoStore, userId: string): Role {
  return store.state.roleEdits[userId] ?? seededRole(userId);
}

/** The seed's roles: player 01 is an admin, players 02 and 07 are organizers (supabase/seed.sql). */
function seededRole(userId: string): Role {
  const persona = personById(userId);
  if (persona) return persona.roles[0] ?? "player";
  return userId === "a0000000-0000-4000-8000-000000000007" ? "organizer" : "player";
}

export function demoPeopleStore(store: DemoStore): PeopleStore {
  const { pause, delayMs, nameOf } = store;
  const roleNow = (userId: string): Role => demoRoleOf(store, userId);

  return {
    async loadPeople() {
      await pause(delayMs / 2);
      return everyone(store)
        .map((person): ClubPerson => ({ ...person, role: roleNow(person.userId) }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    },
    async setOrganizer(userId, organizer, adminId) {
      await pause(delayMs);
      if (!store.viewerIsAdmin()) throw new Error("Only an admin can change a role.");
      const from = roleNow(userId);
      if (roleAction({ role: from }) !== (organizer ? "grant" : "revoke")) throw new Error("The role was not changed");
      // As in the database: a banned player is not made an organizer.
      if (organizer && store.banOf(userId)) throw new Error("The role was not changed");
      const to: Role = organizer ? "organizer" : "player";
      const { roleEdits, roleChanges } = store.state;
      const entry: RoleChange = {
        id: (roleChanges[0]?.id ?? 0) + 1,
        at: new Date().toISOString(),
        by: { userId: adminId, displayName: nameOf(adminId) },
        who: { userId, displayName: nameOf(userId) },
        from,
        to,
      };
      store.change(
        {
          roleEdits: { ...roleEdits, [userId]: to },
          roleChanges: [entry, ...roleChanges].slice(0, RECENT_CHANGES),
          // As in the database: an organizer does not delete themselves, so the role cancels a removal they asked for.
          ...(organizer ? { removals: withoutRemoval(store.state.removals, userId) } : {}),
        },
        // A persona's role is part of its session: the header and the guards follow it.
        personById(userId) !== undefined,
      );
    },
    async loadRoleChanges() {
      await pause(delayMs / 2);
      return store.state.roleChanges;
    },
  };
}
