// The club's blog: announcements and other posts, readable signed in or out.
// A post is a Markdown file in ./posts, turned into HTML when the site is built
// (apps/web/scripts/posts.ts), so nothing here reads a database and the browser carries no parser.
// This file is the types, the order and the wording, with no React and no Vite.

/** Where the list of posts is. One post is under it, at its slug. */
export const BLOG_PATH = "/blog";

/** The screen's name: its heading, its row in the menu and its link in the header. */
export const BLOG_NAME = "Blog";

/** Under the name in the menu, small and muted: what is there. */
export const BLOG_DETAIL = "News and notes from the club";

/** The label over the newest post on the public homepage. */
export const FROM_THE_BLOG = "From the blog";

/** What the list says while there is no post. */
export const NO_POSTS = "Nothing here yet. When the club has something to say, it goes here.";

/** What a post is in a list: everything but its words. */
export interface PostSummary {
  /** The last part of its address: lower-case letters, digits and hyphens. */
  slug: string;
  title: string;
  /** The day it went up, as the calendar writes it: "2026-12-10". A day, with no time and no zone. */
  date: string;
  /** One line under the title in a list. */
  summary: string;
}

/** A whole post: `html` is its Markdown as HTML, made at build time from a file a person reviewed. */
export interface Post extends PostSummary {
  html: string;
}

/**
 * Where posts come from. Today that is the files of the build, in the real app and the demo alike
 * (posts-in-files.ts); a store that reads a database could take its place behind the same addresses.
 */
export interface BlogStore {
  /** Every post, newest first. */
  list(): Promise<PostSummary[]>;
  /** One post by its slug, or null when there is none. */
  post(slug: string): Promise<Post | null>;
}

/** The address of one post. */
export const postPath = (slug: string) => `${BLOG_PATH}/${slug}`;

/** Newest first; two posts of one day in the order of their slugs, so the list never shuffles. */
export function newestFirst<T extends PostSummary>(posts: readonly T[]): T[] {
  return [...posts].sort((a, b) => (a.date === b.date ? a.slug.localeCompare(b.slug) : a.date < b.date ? 1 : -1));
}

const DAY = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * "December 10, 2026". A post's date is a calendar day, not a moment, so it reads the same on every
 * phone: it is formatted in UTC from midnight UTC, and no time zone can move it to the day before.
 */
export function postDay(date: string): string {
  return DAY.format(new Date(`${date}T00:00:00Z`));
}
