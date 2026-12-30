/**
 * Every address the app has a screen at in every build, as the router in App.tsx writes them, with
 * a colon before each part that varies. The build reads this list (scripts/site-files.ts), because
 * the host has to be told which addresses are real: it answers 200 for these and 404 for every
 * other, and the app draws its own "Not here" screen either way.
 *
 * It is a second copy of the router's paths, kept honest by addresses.test.tsx: a route added to
 * App.tsx without its line here fails that test, and so does a line left here after its route goes.
 * No React and nothing of the app's is imported, so the build can read it.
 *
 * The blog's screens are not in it: the router has them only for a club that has written a post.
 * They are BLOG_ADDRESSES below, and a build's whole list is addressesOf its posts.
 */
export const ADDRESSES: readonly string[] = [
  "/",
  "/privacy",
  "/rules",
  "/terms",
  "/how-it-works",
  "/about",
  "/faq",
  "/unsubscribe",
  "/sign-in",
  "/me",
  "/me/games",
  "/welcome",
  "/nights",
  "/nights/:id",
  "/nights/:id/big-screen",
  "/season",
  "/season/:id",
  "/season/:id/ladder",
  "/roster",
  "/players/:id",
  "/leagues/:slug",
  "/organize",
  "/organize/nights/new",
  "/organize/nights/:id",
  "/organize/nights/:id/edit",
  "/organize/seasons/new",
  "/organize/seasons/:id",
  "/organize/leagues/new",
  "/organize/leagues/:slug",
  "/organize/door",
  "/organize/feedback",
  "/organize/came-back",
  "/organize/concern",
  "/admin",
  "/admin/people",
];

/**
 * The pages a search engine is told about, in the sitemap: the ones anyone can read without
 * signing in, and that say something about the club. Every other screen sends a visitor to sign in.
 */
export const LISTED: readonly string[] = ["/", "/how-it-works", "/about", "/faq", "/rules", "/privacy", "/terms"];

/**
 * Readable signed out as well, and left out of the sitemap on purpose: the sign-in form says
 * nothing about the club, and the page that stops calendar emails is only for the link in one.
 */
export const OPEN_BUT_UNLISTED: readonly string[] = ["/sign-in", "/unsubscribe"];

/**
 * The blog's screens, as the router writes them. It has them only in a build whose club has written
 * a post: with none there is no blog, and both addresses are its "Not here" screen. Held to the
 * router by addresses.test.tsx like the list above, with a blog and without one.
 */
export const BLOG_ADDRESSES: readonly string[] = ["/blog", "/blog/:slug"];

/**
 * The blog's addresses in one build, from the slugs of the club's posts: the list of posts, and
 * each post at its own address. None for a club with no post.
 *
 * A post's address is written out rather than left as a part that varies, because the posts are
 * files of the build: every one is known when the host's rules are written. So the host answers 404
 * for a post nobody wrote, where the app says there is no such post, and the sitemap can name each
 * post that there is.
 */
export function blogAddresses(slugs: readonly string[]): string[] {
  if (slugs.length === 0) return [];
  return BLOG_ADDRESSES.flatMap((address) => (address.includes(":slug") ? slugs.map((slug) => address.replace(":slug", slug)) : [address]));
}

/** Every address that is real in one build: the ones every build has, then its blog's. */
export function addressesOf(slugs: readonly string[]): string[] {
  return [...ADDRESSES, ...blogAddresses(slugs)];
}

/**
 * The sitemap's pages in one build. The blog and its posts are readable signed out and are the
 * club's own words, so a build with posts lists them, in the order the slugs are given.
 */
export function listedOf(slugs: readonly string[]): string[] {
  return [...LISTED, ...blogAddresses(slugs)];
}
