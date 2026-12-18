// Who the club is: its name, the address people write to, its clock and its site. The values are a
// row in the database, read once when the page loads, so the same build serves any club. This is
// the browser's copy of them, with no React and no Supabase: what is held, how it is kept between
// visits, and how the page starts with it. Supabase reads the row in supabase-club.ts; the demo has
// its own in src/demo/club.ts.
import type { Club } from "@fscc/rules";

export type { Club };

/** Where the club's identity comes from. */
export interface ClubStore {
  /** The club as the database has it now. */
  load(): Promise<Club>;
}

/**
 * A club nobody has named yet, the same as a new database's row: what a build with nothing to ask
 * shows, so the app still loads.
 */
export const UNNAMED_CLUB: Club = {
  name: "Chess Club",
  contactEmail: "club@example.com",
  timeZone: "UTC",
  timeZoneName: "UTC",
  siteUrl: "https://example.com",
};

let current: Club | null = null;
const listeners = new Set<() => void>();

/**
 * The club this page is for. It is set before anything is drawn (main.tsx), so a screen or a helper
 * may ask at any time after; asking before is a mistake in the code, and says so rather than
 * showing another club's clock.
 */
export function theClub(): Club {
  if (!current) throw new Error("The club was asked for before it was set.");
  return current;
}

/** The club's IANA time zone, which every day and time on a screen is told in. */
export function clubTimeZone(): string {
  return theClub().timeZone;
}

/** Whether two answers are the same club, value for value. */
export function sameClub(a: Club, b: Club): boolean {
  return (
    a.name === b.name &&
    a.contactEmail === b.contactEmail &&
    a.timeZone === b.timeZone &&
    a.timeZoneName === b.timeZoneName &&
    a.siteUrl === b.siteUrl
  );
}

/** Sets the club, and tells whoever is showing it when it changed. */
export function setClub(club: Club): void {
  if (current && sameClub(current, club)) return;
  current = club;
  for (const listener of listeners) listener();
}

/** Calls back when the club changes; returns how to stop. For `useClub()`. */
export function watchClub(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Where the last answer is kept between visits. */
export const CLUB_KEY = "fscc-club";

type Kept = Pick<Storage, "getItem" | "setItem">;

const FIELDS = ["name", "contactEmail", "timeZone", "timeZoneName", "siteUrl"] as const;

/** A time zone this browser can tell the time in. */
function knownZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * The club as something read from outside: every value a string with something in it, and a zone
 * the browser knows. Null for anything else, so a damaged copy is asked for again, not shown.
 */
export function asClub(value: unknown): Club | null {
  if (typeof value !== "object" || value === null) return null;
  const from = value as Record<string, unknown>;
  for (const field of FIELDS) {
    const one = from[field];
    if (typeof one !== "string" || one.trim() === "") return null;
  }
  const club = Object.fromEntries(FIELDS.map((field) => [field, from[field]])) as unknown as Club;
  return knownZone(club.timeZone) ? club : null;
}

/** The club as the last visit left it, or null on a first visit, or when storage is closed to the page. */
export function keptClub(storage: Pick<Storage, "getItem">): Club | null {
  try {
    const kept = storage.getItem(CLUB_KEY);
    return kept ? asClub(JSON.parse(kept)) : null;
  } catch {
    return null;
  }
}

/** Keeps the club for the next visit. A browser that won't keep it only asks again next time. */
export function keepClub(storage: Pick<Storage, "setItem">, club: Club): void {
  try {
    storage.setItem(CLUB_KEY, JSON.stringify(club));
  } catch {
    // Private browsing, or storage is full: nothing is lost but the head start.
  }
}

/**
 * Sets the club as the page starts, and resolves when there is one to show.
 *
 * A returning visitor has the last visit's answer: it is set at once, so nothing waits, and the
 * database is asked in the background; if the club has changed since, the screens showing it
 * follow. A first visit has nothing to show, so it waits for the answer, and fails if there is
 * none: the app cannot say whose it is or tell the time.
 */
export async function startClub(store: ClubStore, storage: Kept): Promise<void> {
  const fresh = store.load().then((club) => {
    keepClub(storage, club);
    setClub(club);
  });
  const kept = keptClub(storage);
  if (!kept) return await fresh;
  setClub(kept);
  // Not waited for. If it fails, the last visit's answer stands until the next one.
  fresh.catch((error: unknown) => console.warn("Could not refresh the club's details; using the last visit's.", error));
}
