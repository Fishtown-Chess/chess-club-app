// Turns a blog post's Markdown file into what the app shows.
//
// A post is one file in club/posts at the top of the repository, the club's own words, named for its day and its address:
//
//   2026-12-10-our-first-meetup.md      /blog/our-first-meetup, 10 December 2026
//
// It opens with a header of two lines, then the post in Markdown:
//
//   ---
//   title: Our first meetup
//   summary: One line for the list of posts.
//   ---
//
// The Vite plugin at the foot reads each file when the site is built, so the browser gets HTML and
// no Markdown parser. A file that breaks a rule here fails the build and the tests, with its name
// and what is wrong: a post that cannot be shown never reaches the site.
//
// What a post may hold is Markdown alone. HTML typed into a post is refused, and so is a link or a
// picture that is not an address on this site, an https address or a mailto: the HTML made here is
// put on the page as it is, so nothing in it may be able to run.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked, type Token, type Tokens } from "marked";
import type { Plugin } from "vite";
import { newestFirst, postPath, type Post, type PostSummary } from "../src/blog/blog.ts";

/** The club's folder of posts, whether or not this checkout has one. */
export const CLUB_POSTS = fileURLToPath(new URL("../../../club/posts", import.meta.url));

/** A post's file name: the day, then the slug. */
const FILE_NAME = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

/** The header: the lines between the first two lines of three hyphens. */
const HEADER = /^---\n([\s\S]*?)\n---\n/;

/** The copy rules (design/design-system/README.md): no emojis and no em dashes, in a post as in the app. */
const EM_DASH = /—/;
const EMOJI = /\p{Extended_Pictographic}/u;

/** Where a link or a picture may point: this site, a section of the page, another site over https, an email. */
const ADDRESS = /^(\/(?!\/)|#|https:\/\/|mailto:)/;

/** Whether a day written "2026-12-10" is one the calendar has. */
function isADay(date: string): boolean {
  const day = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === date;
}

/** Every token of a post, the ones inside lists, quotes and emphasis included. */
function eachToken(tokens: readonly Token[], see: (token: Token) => void): void {
  for (const token of tokens) {
    see(token);
    const inside = token as { tokens?: Token[]; items?: Token[] };
    if (inside.tokens) eachToken(inside.tokens, see);
    if (inside.items) eachToken(inside.items, see);
  }
}

/**
 * One post from its file's name and text, or an error that names the file and the rule it broke.
 * Line endings are read as the repository keeps them (LF), and a file saved with CRLF is read the same.
 */
export function readPost(fileName: string, text: string): Post {
  const wrong = (what: string): never => {
    throw new Error(`Blog post ${fileName}: ${what}`);
  };
  const named = FILE_NAME.exec(fileName);
  if (!named) return wrong('its name must be a day and an address, like "2026-12-10-our-first-meetup.md", in lower case with hyphens.');
  const [, date, slug] = named as unknown as [string, string, string];
  if (!isADay(date)) return wrong(`${date} is not a day on the calendar.`);

  const source = text.replace(/\r\n/g, "\n");
  const header = HEADER.exec(source);
  if (!header) return wrong('it must open with a header: a line of "---", then "title:" and "summary:", then a line of "---".');
  const fields = new Map<string, string>();
  for (const line of header[1]!.split("\n")) {
    if (line.trim() === "") continue;
    const colon = line.indexOf(":");
    const key = colon < 0 ? line.trim() : line.slice(0, colon).trim();
    if (key !== "title" && key !== "summary") return wrong(`its header has "${key}", and only "title" and "summary" go there.`);
    if (fields.has(key)) return wrong(`its header has "${key}" twice.`);
    fields.set(key, line.slice(colon + 1).trim());
  }
  const title = fields.get("title") ?? "";
  const summary = fields.get("summary") ?? "";
  if (title === "") return wrong('its header needs a "title:".');
  if (summary === "") return wrong('its header needs a "summary:", one line for the list of posts.');

  const body = source.slice(header[0].length);
  if (body.trim() === "") return wrong("it has a header and no words under it.");
  for (const [what, words] of [["title", title], ["summary", summary], ["text", body]] as const) {
    if (EM_DASH.test(words)) return wrong(`its ${what} has an em dash. The club's copy has none: use a comma, a colon or two sentences.`);
    if (EMOJI.test(words)) return wrong(`its ${what} has an emoji. The club's copy has none.`);
  }

  const markdown = new Marked({ gfm: true });
  eachToken(markdown.lexer(body), (token) => {
    if (token.type === "html") wrong(`it has HTML in it (${token.raw.trim().slice(0, 40)}). A post is Markdown alone.`);
    if (token.type === "heading" && token.depth === 1) wrong('it has a "#" heading. The title is the page\'s heading: start a section with "##".');
    if (token.type === "link" || token.type === "image") {
      const { href, text } = token as Tokens.Link | Tokens.Image;
      if (!ADDRESS.test(href)) wrong(`"${href}" is not an address a post may point at: one on this site ("/how-it-works"), an https address or a mailto.`);
      if (token.type === "image" && text.trim() === "") wrong(`the picture ${href} needs words that say what it shows, between the square brackets.`);
    }
  });
  return { slug, title, date, summary, html: markdown.parse(body, { async: false }) };
}

/** A post without its words, for a list. */
export function summaryOf({ slug, title, date, summary }: Post): PostSummary {
  return { slug, title, date, summary };
}

/**
 * The posts in a folder, newest first and without their words, or none when the folder is not
 * there. They are the files the app itself takes in (the two globs in src/blog/posts-in-files.ts):
 * every file ending .md directly in the folder, but for one whose name starts with a dot.
 *
 * The build asks so that it can tell the host and the sitemap which blog addresses are real
 * (site-files.ts), and those have to be one post each. Two files with one slug would be two posts
 * at one address, where only one could ever be opened, so that stops the build by both names.
 */
export function postsIn(folder: string): PostSummary[] {
  if (!existsSync(folder)) return [];
  const names = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => !entry.isDirectory() && entry.name.endsWith(".md") && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
  const fileAt = new Map<string, string>();
  const posts = names.map((name) => {
    const post = summaryOf(readPost(name, readFileSync(join(folder, name), "utf8")));
    const other = fileAt.get(post.slug);
    if (other) throw new Error(`Blog posts ${other} and ${name}: both are at ${postPath(post.slug)}. Give one of them another address.`);
    fileAt.set(post.slug, name);
    return post;
  });
  return newestFirst(posts);
}

/** The part of an id before its query. */
const fileOf = (id: string) => id.split("?")[0]!;

/** Whether a module id is a post's file, by where it is. */
const isAPost = (id: string) => /\/club\/posts\/[^/]+\.md$/.test(fileOf(id).replaceAll("\\", "/"));

/**
 * Vite plugin: a post's file is a module whose default export is the post. Asked for with
 * `?summary` it is the post without its words, so the list of posts and the homepage's row do not
 * carry every post's text (src/blog/posts-in-files.ts asks both ways).
 */
export function blogPosts(): Plugin {
  return {
    name: "fscc-blog-posts",
    load(id) {
      if (!isAPost(id)) return null;
      const file = fileOf(id);
      this.addWatchFile(file);
      const post = readPost(basename(file), readFileSync(file, "utf8"));
      const exported = id.endsWith("?summary") ? summaryOf(post) : post;
      return { code: `export default ${JSON.stringify(exported)};`, map: null };
    },
  };
}
