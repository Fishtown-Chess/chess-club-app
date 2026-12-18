// The club's roster: everyone in the club on one screen, by name, each name
// opening that player's card. App-wide: a league's own roster is separate work. Types and the
// screen's rules, with no React and no Supabase. Supabase implements RosterStore in
// supabase-roster.ts; the demo has its own in src/demo/roster.ts.

/** Someone on the roster: a member who has signed in and saved a name. */
export interface RosterMember {
  userId: string;
  displayName: string;
  /** Their club rating. Null when they hid it, for every viewer, and when they have none yet. */
  rating: number | null;
  /** Whether they hid their rating: the row says so in place of the number. */
  ratingHidden: boolean;
}

export interface RosterStore {
  /**
   * Everyone who has signed in and saved a name, in any order. Not a removed player's placeholder,
   * and not an account nobody has signed in to.
   */
  loadRoster(): Promise<RosterMember[]>;
}

/** The roster's address. */
export const ROSTER_PATH = "/roster";

/**
 * A rating as a store hands it to the roster: a hidden one is never the number, for anyone, the
 * player and staff included, though the database lets them read it. The card is
 * where they see it.
 */
export function onRoster(rating: number | null, hidden: boolean): Pick<RosterMember, "rating" | "ratingHidden"> {
  return { rating: hidden ? null : rating, ratingHidden: hidden };
}

/**
 * The roster in the order it is shown: by name, whatever the capitals and accents, so "ada" sits
 * with "Ada" and "Élise" with "Elise". Two people with one name keep a steady order, by id.
 */
export function byName(members: readonly RosterMember[]): RosterMember[] {
  return [...members].sort(
    (a, b) => a.displayName.localeCompare(b.displayName, "en", { sensitivity: "base" }) || a.userId.localeCompare(b.userId),
  );
}

/** The order the roster is shown in: by name, or by club rating. */
export type RosterOrder = "name" | "rating";

/** The orders, as the screen offers them: the word on each, in the order they sit. */
export const ORDERS: readonly { order: RosterOrder; word: string }[] = [
  { order: "name", word: "Name" },
  { order: "rating", word: "Rating" },
];

/**
 * The order an address asks for: "?by=rating" is by rating, and anything else is by name, which
 * is how the roster opens. The order is in the address so that it is still there when the player
 * comes back from a card.
 */
export function orderOf(search: string): RosterOrder {
  return new URLSearchParams(search).get("by") === "rating" ? "rating" : "name";
}

/** The roster's address in an order: the plain one by name. */
export function rosterPath(order: RosterOrder): string {
  return order === "rating" ? `${ROSTER_PATH}?by=rating` : ROSTER_PATH;
}

/** Whether a member has a rating the roster shows: not hidden, and not still to come. */
const rated = (member: RosterMember): member is RosterMember & { rating: number } => member.rating !== null && !member.ratingHidden;

/**
 * The roster by club rating, the highest first; two on the same rating are by name. Whoever has no
 * rating showing, hidden or not there yet, has no place among the numbers and comes after them, by
 * name: a hidden rating is not given away by where its row sits.
 */
export function byRating(members: readonly RosterMember[]): RosterMember[] {
  const named = byName(members);
  // The sort is stable, so equal ratings keep the order by name.
  return [...named.filter(rated).sort((a, b) => b.rating - a.rating), ...named.filter((member) => !rated(member))];
}

/** The roster in the order asked for. */
export function inOrder(members: readonly RosterMember[], order: RosterOrder): RosterMember[] {
  return order === "rating" ? byRating(members) : byName(members);
}

/** Said under the roster by rating when someone on it has no rating showing, so the rows after the numbers make sense. */
export const UNRATED_LAST = "Anyone with no rating showing comes after the rest, by name.";

/** Whether anyone on the roster has no rating showing. */
export function anyUnrated(members: readonly RosterMember[]): boolean {
  return members.some((member) => !rated(member));
}

/** "1 member", "42 members". */
export function memberCount(count: number): string {
  return count === 1 ? "1 member" : `${count} members`;
}

/** What a row says in place of a rating its player hid. */
export const HIDDEN = "Hidden";

/**
 * A row's rating column: the number, "Hidden" for a rating the player hid, or nothing for a member
 * with no rating yet. `said` is what a screen reader hears, which has no column to go by.
 */
export function ratingCell(member: Pick<RosterMember, "rating" | "ratingHidden">): { shown: string; said: string; hidden: boolean } | null {
  if (member.ratingHidden) return { shown: HIDDEN, said: "rating hidden", hidden: true };
  if (member.rating === null) return null;
  return { shown: String(member.rating), said: `rated ${member.rating}`, hidden: false };
}
