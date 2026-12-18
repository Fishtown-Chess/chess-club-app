// Who is who in the club, for the admin screen under /admin/people: everyone's role, making
// a player an organizer or taking it back, and the latest role changes from the audit log. The
// rules live here, with no React and no Supabase, so they can be tested on their own. Supabase
// implements PeopleStore in supabase-people.ts; the demo has its own in src/demo.
//
// Making someone an admin is rare and deliberate, so it stays a database change.
// The policies would let an admin set any role; keeping admin off this screen is the screen's own
// choice, and so is leaving an admin's role alone.
import type { Role } from "../auth/roles";

/** Someone with an account, and their one role. */
export interface ClubPerson {
  userId: string;
  displayName: string;
  role: Role;
}

/** One change to someone's role, as the audit log recorded it. */
export interface RoleChange {
  id: number;
  at: string;
  /** The admin who made the change. */
  by: { userId: string; displayName: string };
  /** Whose role it was. */
  who: { userId: string; displayName: string };
  /** Null when the row was made or deleted rather than changed. */
  from: Role | null;
  to: Role | null;
}

/** Where roles are kept. The policies let only admins write them. */
export interface PeopleStore {
  /** Everyone who has signed in and saved their name, by name. */
  loadPeople(): Promise<ClubPerson[]>;
  /**
   * Makes a player an organizer, or an organizer a player again, and records `adminId` as the one
   * who did it. Fails, changing nothing, when the person's role is not what the change starts from:
   * an admin is never changed here.
   */
  setOrganizer(userId: string, organizer: boolean, adminId: string): Promise<void>;
  /** The latest changes to anyone's role, newest first. */
  loadRoleChanges(): Promise<RoleChange[]>;
}

/** How many role changes the screen shows. */
export const RECENT_CHANGES = 8;

/** What an admin can do to someone's role from this screen. Null for an admin. */
export function roleAction(person: Pick<ClubPerson, "role">): "grant" | "revoke" | null {
  if (person.role === "player") return "grant";
  if (person.role === "organizer") return "revoke";
  return null;
}

/** Folds case and accents, so "jose" finds "José". */
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** The people whose name has `query` in it, by name. An empty query keeps everyone. */
export function findPeople(people: readonly ClubPerson[], query: string): ClubPerson[] {
  const wanted = fold(query);
  return people
    .filter((person) => wanted === "" || fold(person.displayName).includes(wanted))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/**
 * The people who run the club, admins first, then everyone else: the few an admin looks for
 * are not scattered among forty players. Each group keeps the order it is given.
 */
export function groupByRole(people: readonly ClubPerson[]): { running: ClubPerson[]; players: ClubPerson[] } {
  return {
    running: [...people.filter((person) => person.role === "admin"), ...people.filter((person) => person.role === "organizer")],
    players: people.filter((person) => person.role === "player"),
  };
}

export const ROLE_WORDS: Record<Role, string> = { player: "Player", organizer: "Organizer", admin: "Admin" };

/** The first word of a name, for a sentence that already said the whole name: "Jo" for "Jo Kim". */
export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

/** The question before a role changes, in the sheet's words: what it asks, what it means, and its button. */
export interface RoleQuestion {
  ask: string;
  says: string;
  yes: string;
}

/**
 * "Make Jo Kim an organizer?", what that lets them do and that it can be taken back, and "Make
 * organizer"; or the same for taking it away. Null for an admin, whose role isn't changed here.
 */
export function roleQuestion(person: ClubPerson): RoleQuestion | null {
  const action = roleAction(person);
  if (action === null) return null;
  const name = person.displayName;
  const first = firstName(name);
  return action === "grant"
    ? {
        ask: `Make ${name} an organizer?`,
        says: `${first} will be able to check people in, pair rounds, settle results and close meetups. You can take it back here at any time.`,
        yes: "Make organizer",
      }
    : {
        ask: `Remove ${name} as an organizer?`,
        says: `${first} won't be able to check people in, pair rounds, settle results or close meetups any more. You can make ${first} an organizer again here at any time.`,
        yes: "Remove organizer",
      };
}

const withArticle: Record<Role, string> = { player: "a player", organizer: "an organizer", admin: "an admin" };

/** "Marcus Bell made Priya Raman an organizer." and its variations. */
export function describeChange(change: RoleChange): string {
  const by = change.by.displayName;
  const who = change.who.displayName;
  if (change.to === null) return `${by} removed ${who}'s role.`;
  if (change.from === "organizer" && change.to === "player") return `${by} took organizer away from ${who}.`;
  return `${by} made ${who} ${withArticle[change.to]}.`;
}

/** Only the rows where the role itself moved: a row that only changed who granted it says nothing. */
export function onlyRoleChanges(changes: readonly RoleChange[]): RoleChange[] {
  return changes.filter((change) => change.from !== change.to);
}
