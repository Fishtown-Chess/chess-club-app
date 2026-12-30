// The files a host and a search engine read and the app never does, written into the build beside
// index.html:
//
//   _redirects    which addresses are real. Cloudflare Pages answers any address with the app's page
//                 and a 200 only while the build has no 404.html. With one, an address it has no
//                 file for answers 404, so each of the app's own addresses needs a rule here that
//                 hands it the app's page with a 200. https://developers.cloudflare.com/pages/configuration/serving-pages/
//                 The blog's addresses are among them only when the club has written a post, and
//                 then each post has a rule of its own.
//   404.html      the app's own page again, which Pages serves with a 404 for every other address.
//                 The app starts as it always does and draws its "Not here" screen, so a rule
//                 missing from _redirects costs an address its status and never its screen.
//   robots.txt    whether search engines may read the site, and where its sitemap is.
//   sitemap.xml   the pages anyone can read, the blog's posts among them, at the club's own address.
//                 Only when the checkout says what that address is (the club's theme.json), and
//                 only for a site that is listed.
//
// A demo is never listed, and a club that wants to stay out of search engines builds with
// VITE_UNLISTED set. Neither the dev server nor the preview server reads _redirects or serves
// 404.html: `wrangler pages dev dist` does, as Pages does.
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";
import { addressesOf, listedOf } from "../src/addresses.ts";
import type { Theme } from "../src/theme/types.ts";
import { CLUB_POSTS, postsIn } from "./posts.ts";
import { clubThemeFolder, defaultTheme, readTheme } from "./theme.ts";

/** What the build knows about where the site will be and who may find it. */
export interface Site {
  /** The site's front door, like https://example.com/, or null when the checkout does not say. */
  address: string | null;
  /** Whether search engines may read it. */
  listed: boolean;
}

/**
 * The site's front door as the club's theme has it, or null: with no theme of the club's own, and
 * with one that still holds the core's stand-in address, nobody has said where the site is.
 */
export function siteAddress(clubs: Theme | null): string | null {
  if (!clubs || clubs.address === defaultTheme().address) return null;
  return clubs.address;
}

/**
 * Whether this build may be found by search engines. A demo never is: it is a copy on made-up
 * people. Nor is a build with VITE_UNLISTED set to anything but "false", so a value typed wrong
 * errs towards staying out.
 */
export function isListed(env: Record<string, unknown>): boolean {
  const unlisted = typeof env.VITE_UNLISTED === "string" ? env.VITE_UNLISTED.trim().toLowerCase() : "";
  return env.VITE_DEMO !== "true" && (unlisted === "" || unlisted === "false");
}

/** Whether a listed site gets a sitemap: only one whose address is known. */
const hasSitemap = (site: Site): site is Site & { address: string } => site.listed && site.address !== null;

/**
 * robots.txt. A listed site lets every crawler read everything: the screens behind sign-in send it
 * to the sign-in form anyway. An unlisted one asks every crawler to read nothing.
 */
export function robotsTxt(site: Site): string {
  if (!site.listed) return "User-agent: *\nDisallow: /\n";
  const sitemap = hasSitemap(site) ? `\nSitemap: ${new URL("/sitemap.xml", site.address).href}\n` : "";
  return `User-agent: *\nAllow: /\n${sitemap}`;
}

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** sitemap.xml: each page at the site's own address, and nothing else about it. */
export function sitemapXml(address: string, pages: readonly string[]): string {
  const urls = pages.map((page) => `  <url><loc>${escaped(new URL(page, address).href)}</loc></url>`);
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, "</urlset>", ""].join("\n");
}

// Cloudflare Pages' limits on a _redirects file: rules with no part that varies, rules with one,
// and the length of a line. https://developers.cloudflare.com/pages/configuration/redirects/
export const MOST_FIXED_RULES = 2000;
export const MOST_VARYING_RULES = 100;
export const LONGEST_RULE = 1000;

// A part of an address is a word, or a colon and a name for a part that varies. Pages reads a name
// as a letter and then letters, digits and underscores.
const PART = /^(?:[A-Za-z0-9._~-]+|:[A-Za-z]\w*)$/;

/**
 * _redirects: one rule for each of the app's addresses, and one more for the same address with a
 * slash after it, which the app's router reads as the same screen. Each hands over "/" with a 200:
 * the app's page, at the address that was asked for. (Not "/index.html", which Pages answers by
 * sending the browser to "/".) "/" itself needs no rule: it is a file.
 *
 * Pages matches a rule against the whole path and nothing else, so an address's query string, where
 * a sign-in link carries its code, changes nothing. Rules with no part that varies go first, as
 * Pages asks. An address this cannot write a rule for stops the build, and so does a list past
 * Pages' limits.
 */
export function redirects(addresses: readonly string[]): string {
  const fixed: string[] = [];
  const varying: string[] = [];
  for (const address of addresses) {
    if (address === "/") continue;
    const parts = address.split("/").slice(1);
    const names = parts.filter((part) => part.startsWith(":"));
    if (!address.startsWith("/") || !parts.every((part) => PART.test(part)) || new Set(names).size !== names.length) {
      throw new Error(`The app's address "${address}" is not one the host's rules can say.`);
    }
    (names.length > 0 ? varying : fixed).push(`${address} / 200`, `${address}/ / 200`);
  }
  if (fixed.length > MOST_FIXED_RULES || varying.length > MOST_VARYING_RULES) {
    throw new Error(
      `The app has more addresses than Cloudflare Pages takes rules for: ${fixed.length} of ${MOST_FIXED_RULES} with no part that varies, ${varying.length} of ${MOST_VARYING_RULES} with one.`,
    );
  }
  const rules = [...fixed, ...varying];
  const long = rules.find((rule) => rule.length > LONGEST_RULE);
  if (long) throw new Error(`A rule is longer than the ${LONGEST_RULE} characters Cloudflare Pages reads: ${long}`);
  return [
    "# Written by the build from the app's own addresses (apps/web/src/addresses.ts). Each answers",
    "# with the app's page and a 200. Any other address gets 404.html: the same page, with a 404.",
    ...rules,
    "",
  ].join("\n");
}

/**
 * Writes the four files into a finished build. The folder already holds the app's index.html.
 * `posts` is the slug of each of the club's blog posts, newest first, and empty for a club that has
 * written none: then the build has no blog, so the host has no rule for one and the sitemap no line.
 */
export function writeSiteFiles(outDir: string, site: Site, posts: readonly string[]): void {
  writeFileSync(join(outDir, "_redirects"), redirects(addressesOf(posts)));
  copyFileSync(join(outDir, "index.html"), join(outDir, "404.html"));
  writeFileSync(join(outDir, "robots.txt"), robotsTxt(site));
  if (hasSitemap(site)) writeFileSync(join(outDir, "sitemap.xml"), sitemapXml(site.address, listedOf(posts)));
}

/**
 * Vite plugin: writes the files once a build has written the app. List it before the club's theme,
 * so that a file of the same name in the club's own public folder is the one that is served.
 * The posts are read from the club's folder, the same files the app is built with; a test hands it
 * a folder of its own.
 */
export function siteFiles(postsFolder: string = CLUB_POSTS): Plugin {
  let outDir = "";
  let site: Site = { address: null, listed: false };
  return {
    name: "fscc-site-files",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      site = { address: siteAddress(clubThemeFolder() ? readTheme() : null), listed: isListed(config.env) };
    },
    closeBundle() {
      // A build that failed has no page to copy, and has said why already.
      if (!existsSync(join(outDir, "index.html"))) return;
      writeSiteFiles(
        outDir,
        site,
        postsIn(postsFolder).map((post) => post.slug),
      );
    },
  };
}
