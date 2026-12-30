// @vitest-environment node
// _redirects, 404.html, robots.txt and sitemap.xml are read by Cloudflare Pages and by search
// engines, never by the app, and neither the dev server nor the preview server applies them, so the
// browser tests cannot see one broken. These hold them to the app's list of addresses
// (src/addresses.ts), which src/addresses.test.tsx holds to the router.
//
// A club's blog is in them only when it has written a post, so the rules and the sitemap are held
// both ways: with no post, and with a made-up club's two.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ResolvedConfig } from "vite";
import { ADDRESSES, addressesOf, LISTED, listedOf } from "../src/addresses.ts";
import {
  isListed,
  LONGEST_RULE,
  MOST_FIXED_RULES,
  MOST_VARYING_RULES,
  redirects,
  robotsTxt,
  siteAddress,
  siteFiles,
  sitemapXml,
  writeSiteFiles,
} from "./site-files.ts";

const ROOKWOOD = "https://rookwood.example.com/";
const rookwood = { name: "Rookwood Chess Club", address: ROOKWOOD, colors: {} };

// Rookwood's blog, made up here: the slugs of its two posts, newest first.
const POSTS = ["winter-season", "our-first-meetup"];

/** The rules of a _redirects file, as Pages reads a line: where from, where to, the status. */
function rules(text: string) {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.startsWith("#"))
    .map((line) => {
      const [from, to, status] = line.split(" ");
      return { line, from: from!, to, status };
    });
}

/**
 * Whether Pages would apply a rule to a path: the whole path, a part that varies standing for
 * anything but a slash. (Checked against `wrangler pages dev`, which runs the code Pages runs.)
 */
function applies(from: string, path: string): boolean {
  const pattern = from
    .split("/")
    .map((part) => (part.startsWith(":") ? "[^/]+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("/");
  return new RegExp(`^${pattern}$`).test(path);
}

const example = (address: string) => address.replace(/:id/g, "0b9d8a52-6c1e-4f3a-9d7b-2f4e6a8c0e11").replace(/:slug/g, "thursday-league");

describe("_redirects", () => {
  const text = redirects(ADDRESSES);
  const all = rules(text);
  const real = (path: string) => all.some((rule) => applies(rule.from, path));

  it("hands every rule the app's page with a 200, at the address that was asked for", () => {
    expect(all.length).toBeGreaterThan(0);
    for (const rule of all) {
      // "/" and not "/index.html", which Pages answers by sending the browser to "/".
      expect(rule.to, rule.line).toBe("/");
      expect(rule.status, rule.line).toBe("200");
    }
  });

  it.each(ADDRESSES.filter((address) => address !== "/"))("%s has a rule, with and without a slash after it", (address) => {
    expect(real(example(address))).toBe(true);
    expect(real(`${example(address)}/`)).toBe(true);
  });

  it("has no rule for the front door, which is a file", () => {
    expect(real("/")).toBe(false);
  });

  it.each([
    "/nope-404",
    "/nights/n1/nope",
    "/organize/nope",
    "/admin/nope",
    "/players",
    "/sign-in/again",
    "/robots.txt",
    "/sitemap.xml",
    "/favicon.svg",
    "/assets/index-abc123.js",
    // A club with no post has no blog.
    "/blog",
    "/blog/",
    "/blog/our-first-meetup",
  ])("%s has none, so an address the app does not have, and a file, are the host's to answer", (path) => {
    expect(real(path)).toBe(false);
  });

  it("has no rule that would take in every address", () => {
    for (const rule of all) expect(rule.from, rule.line).not.toContain("*");
  });

  it("puts the rules with no part that varies first, as Pages asks", () => {
    const firstVarying = all.findIndex((rule) => rule.from.includes(":"));
    expect(firstVarying).toBeGreaterThan(0);
    expect(all.slice(firstVarying).every((rule) => rule.from.includes(":"))).toBe(true);
  });

  it("is inside Pages' limits, with room left", () => {
    const varying = all.filter((rule) => rule.from.includes(":"));
    expect(varying.length).toBeLessThanOrEqual(MOST_VARYING_RULES);
    expect(all.length - varying.length).toBeLessThanOrEqual(MOST_FIXED_RULES);
    for (const rule of all) expect(rule.line.length).toBeLessThanOrEqual(LONGEST_RULE);
  });

  it("stops the build past a limit, rather than publishing rules Pages would drop", () => {
    const many = Array.from({ length: MOST_VARYING_RULES / 2 + 1 }, (_, i) => `/page-${i}/:id`);
    expect(() => redirects(many)).toThrow(/more addresses than Cloudflare Pages takes rules for/);
    expect(() => redirects([`/${"a".repeat(LONGEST_RULE)}`])).toThrow(/longer than/);
  });

  it.each(["/admin/*", "/nights/:id?", "nights", "/a//b", "/swap/:id/:id", "/a b"])("stops the build on %s, which the host's rules cannot say", (address) => {
    expect(() => redirects([address])).toThrow(/not one the host's rules can say/);
  });
});

describe("_redirects, for a club that has written a post", () => {
  const all = rules(redirects(addressesOf(POSTS)));
  const real = (path: string) => all.some((rule) => applies(rule.from, path));

  it("is the same rules with no post at all: no blog, and nothing of one", () => {
    expect(redirects(addressesOf([]))).toBe(redirects(ADDRESSES));
    expect(redirects(addressesOf([]))).not.toContain("blog");
  });

  it.each(["/blog", "/blog/", "/blog/winter-season", "/blog/winter-season/", "/blog/our-first-meetup", "/blog/our-first-meetup/"])("%s has a rule", (path) => {
    expect(real(path)).toBe(true);
  });

  it.each(["/blog/nope", "/blog/winter", "/blog/winter-season/again", "/blogs", "/nope-404"])("%s has none: a post nobody wrote is the host's to answer", (path) => {
    expect(real(path)).toBe(false);
  });

  it("gives each post a rule of its own, with no part that varies, among the rules that go first", () => {
    const blogs = all.filter((rule) => rule.from.startsWith("/blog"));
    expect(blogs.map((rule) => rule.line)).toEqual([
      "/blog / 200",
      "/blog/ / 200",
      "/blog/winter-season / 200",
      "/blog/winter-season/ / 200",
      "/blog/our-first-meetup / 200",
      "/blog/our-first-meetup/ / 200",
    ]);
    const firstVarying = all.findIndex((rule) => rule.from.includes(":"));
    expect(all.slice(firstVarying).filter((rule) => rule.from.startsWith("/blog"))).toEqual([]);
  });

  it("changes no other rule", () => {
    const others = all.filter((rule) => !rule.from.startsWith("/blog")).map((rule) => rule.line);
    expect(others).toEqual(rules(redirects(ADDRESSES)).map((rule) => rule.line));
  });

  it("stops the build when the posts would take more rules than Pages reads", () => {
    const fixedNow = rules(redirects(ADDRESSES)).filter((rule) => !rule.from.includes(":")).length;
    // The list of posts takes two rules, and so does each post: with and without a slash after it.
    const room = (MOST_FIXED_RULES - fixedNow) / 2 - 1;
    const posts = (count: number) => Array.from({ length: count }, (_, i) => `post-${i}`);
    expect(() => redirects(addressesOf(posts(room)))).not.toThrow();
    expect(() => redirects(addressesOf(posts(room + 1)))).toThrow(/more addresses than Cloudflare Pages takes rules for/);
  });
});

describe("whether a build is listed", () => {
  it("is, unless something says not", () => {
    expect(isListed({})).toBe(true);
    expect(isListed({ VITE_UNLISTED: "" })).toBe(true);
    expect(isListed({ VITE_UNLISTED: " False " })).toBe(true);
  });

  it("is not as a demo", () => {
    expect(isListed({ VITE_DEMO: "true" })).toBe(false);
  });

  it("is not with the switch set, however it is spelled", () => {
    for (const value of ["true", "TRUE", "yes", "1", "on"]) expect(isListed({ VITE_UNLISTED: value }), value).toBe(false);
  });
});

describe("the site's address", () => {
  it("is not known without a theme of the club's own, or with the core's stand-in still in it", () => {
    expect(siteAddress(null)).toBeNull();
    expect(siteAddress({ ...rookwood, address: "https://example.com/" })).toBeNull();
  });

  it("is the front door the club's theme names", () => {
    expect(siteAddress(rookwood)).toBe(ROOKWOOD);
  });
});

describe("robots.txt", () => {
  it("lets every crawler read a listed site and says where its sitemap is", () => {
    expect(robotsTxt({ address: ROOKWOOD, listed: true })).toBe("User-agent: *\nAllow: /\n\nSitemap: https://rookwood.example.com/sitemap.xml\n");
  });

  it("names no sitemap when nobody has said where the site is", () => {
    expect(robotsTxt({ address: null, listed: true })).toBe("User-agent: *\nAllow: /\n");
  });

  it("asks every crawler to read nothing of an unlisted site, and names no sitemap", () => {
    expect(robotsTxt({ address: ROOKWOOD, listed: false })).toBe("User-agent: *\nDisallow: /\n");
    expect(robotsTxt({ address: null, listed: false })).toBe("User-agent: *\nDisallow: /\n");
  });
});

describe("sitemap.xml", () => {
  const xml = sitemapXml(ROOKWOOD, LISTED);
  const listed = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);

  it("is XML, with each listed page at the club's own address", () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')).toBe(true);
    expect(xml.endsWith("</urlset>\n")).toBe(true);
    expect(listed).toEqual(LISTED.map((page) => `https://rookwood.example.com${page}`));
    expect(listed).toContain("https://rookwood.example.com/");
    expect(listed).toContain("https://rookwood.example.com/faq");
  });

  it("lists no screen behind sign-in, and not the sign-in form", () => {
    for (const address of ["/sign-in", "/me", "/nights", "/season", "/roster", "/organize", "/admin/people"]) {
      expect(listed).not.toContain(`https://rookwood.example.com${address}`);
    }
  });

  it("writes an address's marks as XML reads them", () => {
    expect(sitemapXml(ROOKWOOD, ["/a?b=1&c=2"])).toContain("<loc>https://rookwood.example.com/a?b=1&amp;c=2</loc>");
  });

  it("says nothing of a blog for a club with no post", () => {
    expect(sitemapXml(ROOKWOOD, listedOf([]))).toBe(xml);
    expect(xml).not.toContain("blog");
  });

  it("lists the blog and each post, newest first, for a club that has written some", () => {
    const withPosts = [...sitemapXml(ROOKWOOD, listedOf(POSTS)).matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);
    expect(withPosts).toEqual([
      ...listed,
      "https://rookwood.example.com/blog",
      "https://rookwood.example.com/blog/winter-season",
      "https://rookwood.example.com/blog/our-first-meetup",
    ]);
  });
});

describe("the files written into a build", () => {
  const PAGE = '<!doctype html>\n<title>Chess Club</title>\n<div id="root"></div>\n';
  let outDir = "";

  beforeEach(() => {
    outDir = mkdtempSync(join(tmpdir(), "site-files-"));
    writeFileSync(join(outDir, "index.html"), PAGE);
  });
  afterEach(() => rmSync(outDir, { recursive: true, force: true }));

  const read = (name: string) => readFileSync(join(outDir, name), "utf8");

  it("are the rules, the app's own page for an address that is not real, robots.txt and the sitemap", () => {
    writeSiteFiles(outDir, { address: ROOKWOOD, listed: true }, []);
    expect(readdirSync(outDir).sort()).toEqual(["404.html", "_redirects", "index.html", "robots.txt", "sitemap.xml"]);
    expect(read("404.html")).toBe(PAGE);
    expect(read("_redirects")).toBe(redirects(ADDRESSES));
    expect(read("robots.txt")).toContain("Sitemap: https://rookwood.example.com/sitemap.xml");
    expect(read("sitemap.xml")).toBe(sitemapXml(ROOKWOOD, LISTED));
  });

  it("have the blog in the rules and the sitemap for a club that has written a post", () => {
    writeSiteFiles(outDir, { address: ROOKWOOD, listed: true }, POSTS);
    expect(readdirSync(outDir).sort()).toEqual(["404.html", "_redirects", "index.html", "robots.txt", "sitemap.xml"]);
    expect(read("_redirects")).toBe(redirects(addressesOf(POSTS)));
    expect(read("_redirects")).toContain("\n/blog/our-first-meetup / 200\n");
    expect(read("sitemap.xml")).toBe(sitemapXml(ROOKWOOD, listedOf(POSTS)));
    expect(read("sitemap.xml")).toContain("<loc>https://rookwood.example.com/blog/our-first-meetup</loc>");
    expect(read("404.html")).toBe(PAGE);
  });

  it("have no sitemap when nobody has said where the site is", () => {
    writeSiteFiles(outDir, { address: null, listed: true }, []);
    expect(readdirSync(outDir)).not.toContain("sitemap.xml");
    expect(read("robots.txt")).toBe("User-agent: *\nAllow: /\n");
  });

  it("have no sitemap for an unlisted site or a demo, and a robots.txt that says keep out", () => {
    writeSiteFiles(outDir, { address: ROOKWOOD, listed: false }, POSTS);
    expect(readdirSync(outDir)).not.toContain("sitemap.xml");
    expect(read("robots.txt")).toBe("User-agent: *\nDisallow: /\n");
    // The rules and the page are the same: being listed changes nothing about which address is real.
    expect(read("_redirects")).toBe(redirects(addressesOf(POSTS)));
    expect(read("404.html")).toBe(PAGE);
  });
});

// The plugin itself, run as a build runs it, over a folder of posts made up here in place of the
// club's own. Only the rules are read: the sitemap needs the club's address, which is the
// checkout's to say.
describe("the build's plugin", () => {
  const PAGE = '<!doctype html>\n<title>Chess Club</title>\n<div id="root"></div>\n';
  const post = (title: string) => `---\ntitle: ${title}\nsummary: One line for the list of posts.\n---\n\nSome words.\n`;
  let root = "";

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "site-files-plugin-"));
    mkdirSync(join(root, "dist"));
    mkdirSync(join(root, "posts"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** A build's last steps, as Vite calls them: the settings, then the end of the bundle. */
  function built(postsFolder: string) {
    const plugin = siteFiles(postsFolder);
    (plugin.configResolved as (config: ResolvedConfig) => void)({ root, build: { outDir: "dist" }, env: {} } as unknown as ResolvedConfig);
    (plugin.closeBundle as () => void)();
  }
  const written = () => readFileSync(join(root, "dist", "_redirects"), "utf8");

  it("gives each post in the folder a rule, newest first whatever the files' order", () => {
    writeFileSync(join(root, "dist", "index.html"), PAGE);
    writeFileSync(join(root, "posts", "2026-12-10-our-first-meetup.md"), post("Our first meetup"));
    writeFileSync(join(root, "posts", "2027-01-05-winter-season.md"), post("The winter season"));
    built(join(root, "posts"));
    expect(written()).toBe(redirects(addressesOf(POSTS)));
  });

  it("writes no rule for a blog with the folder empty, or not there", () => {
    writeFileSync(join(root, "dist", "index.html"), PAGE);
    built(join(root, "posts"));
    expect(written()).toBe(redirects(ADDRESSES));
    built(join(root, "no-such-folder"));
    expect(written()).toBe(redirects(ADDRESSES));
  });

  it("stops the build on a post that cannot be shown, by its name", () => {
    writeFileSync(join(root, "dist", "index.html"), PAGE);
    writeFileSync(join(root, "posts", "2027-01-05-winter-season.md"), "Some words and no header.\n");
    expect(() => built(join(root, "posts"))).toThrow(/Blog post 2027-01-05-winter-season\.md: it must open with a header/);
  });

  it("writes nothing after a build that failed: there is no page to copy", () => {
    writeFileSync(join(root, "posts", "2027-01-05-winter-season.md"), post("The winter season"));
    built(join(root, "posts"));
    expect(readdirSync(join(root, "dist"))).toEqual([]);
  });
});
