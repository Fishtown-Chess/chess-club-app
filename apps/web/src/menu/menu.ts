// The menu on a phone: the header there is the clock and one button, and
// every destination is a row of a sheet from the bottom of the screen. This is which rows a person
// has, what each says and which one is the page they are on, with no React.
import { canOrganize, isAdmin, type Role } from "../auth/roles";
import { BLOG_DETAIL, BLOG_NAME, BLOG_PATH } from "../blog/blog";
import type { IconName } from "../lib/Icon";
import { ROSTER_PATH } from "../roster/roster";

/** One destination: a row of the menu. */
export interface MenuRow {
  to: string;
  name: string;
  /** Before the name, in the menu and in a laptop's sidebar. */
  icon: IconName;
  /** Under the name, small and muted: what is there. */
  detail: string;
  /** The page the person is on, or the part of the app it is in. */
  current: boolean;
  /** Something there is waiting on the person: the row carries the red dot. */
  waiting?: true;
}

/** The menu's rows: the player's own, then the ones for running the club, empty for a player. */
export interface MenuRows {
  mine: MenuRow[];
  running: MenuRow[];
}

/** The profile's address, which the menu's first row and a laptop's circle open. */
export const PROFILE_PATH = "/me";

/** What the profile's row says under the player's name. */
export const PROFILE_DETAIL = "Your profile, rating and games";

/** The heading over an organizer's and an admin's rows. */
export const RUNNING_LABEL = "Running the club";

/** Whether an address is this page or one under it: "/season" and "/season/s1", not "/seasons". */
const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/** Whether the person is on their profile, for the menu's first row. */
export const onProfile = (pathname: string) => under(pathname, PROFILE_PATH);

/** What the Meetup row says while the player hasn't said whether they're coming. */
export const NOT_SAID = "You haven't said if you're coming";

/**
 * The rows for this person, on this page. Every player has Meetup, Season, Roster, Past meetups and Blog;
 * an organizer has Organize under "Running the club", and an admin People and roles as well, which
 * is the admin's one tool. `notOnList` is the header's dot: the Meetup row carries it and
 * says why.
 */
export function menuRows({ roles, pathname, notOnList, hasBlog = false }: { roles: readonly Role[]; pathname: string; notOnList: boolean; hasBlog?: boolean }): MenuRows {
  const mine: MenuRow[] = [
    {
      to: "/",
      name: "Meetup",
      icon: "meetup",
      detail: notOnList ? NOT_SAID : "The next one, and your board on the day",
      current: pathname === "/",
      ...(notOnList ? { waiting: true as const } : {}),
    },
    { to: "/season", name: "Season", icon: "season", detail: "The table, and the other seasons", current: under(pathname, "/season") },
    { to: ROSTER_PATH, name: "Roster", icon: "roster", detail: "Everyone in the club", current: under(pathname, ROSTER_PATH) },
    { to: "/nights", name: "Past meetups", icon: "history", detail: "Final tables and pairings", current: under(pathname, "/nights") },
  ];
  // The club's posts, when it has written any: for every role, and last, after the player's own pages.
  if (hasBlog) mine.push({ to: BLOG_PATH, name: BLOG_NAME, icon: "blog", detail: BLOG_DETAIL, current: under(pathname, BLOG_PATH) });
  const running: MenuRow[] = [];
  if (canOrganize(roles)) running.push({ to: "/organize", name: "Organize", icon: "organize", detail: "Meetups, seasons and the door code", current: under(pathname, "/organize") });
  if (isAdmin(roles)) running.push({ to: "/admin/people", name: "People and roles", icon: "people", detail: "Organizers, bans and concerns", current: under(pathname, "/admin") });
  return { mine, running };
}
