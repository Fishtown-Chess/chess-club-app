// The blog's store: the posts are the Markdown files in club/posts at the top of the repository,
// the club's own words, read when
// the site is built by the plugin in apps/web/scripts/posts.ts. The real app, the demo and a build
// with no backend all read these same files, so this is the one store the blog has.
//
// Each file is asked for twice. Its summary (title, day, one line) comes with the app, so the list
// and the homepage's row cost a visitor nothing to show. Its words are a file of their own, fetched
// when someone opens that post.
import { newestFirst, type BlogStore, type Post, type PostSummary } from "./blog";

const SUMMARIES = import.meta.glob<PostSummary>("../../../../club/posts/*.md", { query: "?summary", import: "default", eager: true });
const POSTS = import.meta.glob<Post>("../../../../club/posts/*.md", { import: "default" });

/** A store over posts keyed by their file, as the two globs above give them. Exported for its test. */
export function storeOf(summaries: Record<string, PostSummary>, posts: Record<string, () => Promise<Post>>): BlogStore {
  const listed = newestFirst(Object.values(summaries));
  const fileOf = new Map(Object.entries(summaries).map(([file, { slug }]) => [slug, file]));
  return {
    list: () => Promise.resolve(listed),
    post: async (slug) => {
      const file = fileOf.get(slug);
      const read = file === undefined ? undefined : posts[file];
      return read ? read() : null;
    },
  };
}

export const postsInFiles: BlogStore = storeOf(SUMMARIES, POSTS);

/**
 * The blog for this build, or none: a club that has written no post has no blog, so the app shows
 * no link to one and has no page for it. Known when the site is built, so nothing waits on it.
 */
export const blogOfThisBuild: BlogStore | null = Object.keys(SUMMARIES).length > 0 ? postsInFiles : null;
