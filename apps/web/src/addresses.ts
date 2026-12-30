/**
 * Every address the app has a screen at, as the router in App.tsx writes them, with a colon before
 * each part that varies. The build reads this list (scripts/site-files.ts), because the host has to
 * be told which addresses are real: it answers 200 for these and 404 for every other, and the app
 * draws its own "Not here" screen either way.
 *
 * It is a second copy of the router's paths, kept honest by addresses.test.tsx: a route added to
 * App.tsx without its line here fails that test, and so does a line left here after its route goes.
 * No React and nothing of the app's is imported, so the build can read it.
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
  "/goodbye",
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
 * "/goodbye" is in neither list: it is read signed out only by the player "Delete my account" has
 * just brought there, and sends anyone who opens it by its address to sign in.
 */
export const OPEN_BUT_UNLISTED: readonly string[] = ["/sign-in", "/unsubscribe"];
