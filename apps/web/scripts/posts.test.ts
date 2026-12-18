// @vitest-environment node
// A blog post's file, read at build time: what a post must be, what it may
// not hold, and that every post in the repository passes. The last part is what holds the club's
// posts to the copy rules, since a post is words nobody types into a screen.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { blogPosts, readPost, summaryOf } from "./posts";

const NAME = "2026-12-10-our-first-meetup.md";
const file = (body = "Some words.\n", header = "title: Our first meetup\nsummary: Who came, and what happens next.") => `---\n${header}\n---\n\n${body}`;

describe("a post's file", () => {
  it("gives its day and its address by its name, and its title and one line by its header", () => {
    expect(readPost(NAME, file())).toEqual({
      slug: "our-first-meetup",
      date: "2026-12-10",
      title: "Our first meetup",
      summary: "Who came, and what happens next.",
      html: "<p>Some words.</p>\n",
    });
  });

  it("turns Markdown into HTML: sections, lists, links, emphasis, a quote, a picture", () => {
    const { html } = readPost(
      NAME,
      file("## A section\n\nRead [how a meetup works](/how-it-works), it is **short**.\n\n- one\n- two\n\n> Bring a friend.\n\n![The room, boards set up](/post-images/room.jpg)\n"),
    );
    expect(html).toContain("<h2>A section</h2>");
    expect(html).toContain('<a href="/how-it-works">how a meetup works</a>');
    expect(html).toContain("<strong>short</strong>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<blockquote>");
    expect(html).toContain('<img src="/post-images/room.jpg" alt="The room, boards set up">');
  });

  it("reads a file saved with Windows line endings the same", () => {
    expect(readPost(NAME, file().replace(/\n/g, "\r\n"))).toEqual(readPost(NAME, file()));
  });

  it("keeps a colon in a title", () => {
    expect(readPost(NAME, file(undefined, "title: The rating: how it moves\nsummary: One line.")).title).toBe("The rating: how it moves");
  });

  it("without its words is what a list shows", () => {
    expect(summaryOf(readPost(NAME, file()))).toEqual({ slug: "our-first-meetup", date: "2026-12-10", title: "Our first meetup", summary: "Who came, and what happens next." });
  });
});

describe("a post is refused, by name, when", () => {
  const refused = (name: string, text: string) => {
    try {
      readPost(name, text);
    } catch (error) {
      return (error as Error).message;
    }
    return "accepted";
  };

  it.each([
    ["our-first-meetup.md", "its name must be a day and an address"],
    ["2026-12-10-Our-First-Meetup.md", "its name must be a day and an address"],
    ["2026-12-10-our_first_meetup.md", "its name must be a day and an address"],
    ["2026-12-10-.md", "its name must be a day and an address"],
    ["2026-02-30-our-first-meetup.md", "2026-02-30 is not a day on the calendar"],
  ])("its file is named %s", (name, why) => {
    expect(refused(name, file())).toBe(`Blog post ${name}: ${why}${why.endsWith("address") ? ', like "2026-12-10-our-first-meetup.md", in lower case with hyphens.' : "."}`);
  });

  it.each([
    ["it has no header", "Some words.\n", "it must open with a header"],
    ["its header has no title", file(undefined, "summary: One line."), 'its header needs a "title:"'],
    ["its header has an empty title", file(undefined, "title:\nsummary: One line."), 'its header needs a "title:"'],
    ["its header has no summary", file(undefined, "title: A title"), 'its header needs a "summary:"'],
    ["its header has a line that is neither", file(undefined, "title: A title\nsummary: One line.\ndate: 2026-12-10"), 'its header has "date", and only "title" and "summary" go there'],
    ["its header says one twice", file(undefined, "title: A title\ntitle: Another\nsummary: One line."), 'its header has "title" twice'],
    ["it has no words", file("\n"), "it has a header and no words under it"],
    ["its title has an em dash", file(undefined, "title: Chess — and friends\nsummary: One line."), "its title has an em dash"],
    ["its summary has an emoji", file(undefined, "title: A title\nsummary: Come play ♟️"), "its summary has an emoji"],
    ["its words have an em dash", file("We play — a lot.\n"), "its text has an em dash"],
    ["its words have an emoji", file("See you there \u{1F600}\n"), "its text has an emoji"],
    ["it has HTML typed into it", file("Some words.\n\n<script>alert(1)</script>\n"), "it has HTML in it"],
    ["it has HTML inside a line", file("Some <b>bold</b> words.\n"), "it has HTML in it"],
    ["it has a heading as big as its title", file("# Another title\n\nWords.\n"), 'it has a "#" heading'],
    ["a link could run something", file("[tap me](javascript:alert(1))\n"), '"javascript:alert(1)" is not an address a post may point at'],
    ["a link is to a site without https", file("[the club](http://example.com)\n"), '"http://example.com" is not an address a post may point at'],
    ["a link borrows this site's scheme for another site", file("[the club](//example.com)\n"), '"//example.com" is not an address a post may point at'],
    ["a picture inside a list is from nowhere it may be", file("- ![a board](data:image/png;base64,AAAA)\n"), '"data:image/png;base64,AAAA" is not an address a post may point at'],
    ["a picture has no words for it", file("![](/post-images/room.jpg)\n"), "the picture /post-images/room.jpg needs words"],
  ])("%s", (_what, text, why) => {
    expect(refused(NAME, text)).toContain(`Blog post ${NAME}: ${why}`);
  });

  it("and lets through an address on this site, a section, an https site and an email", () => {
    expect(refused(NAME, file("[a](/rules) [b](#a-section) [c](https://lichess.org/) [d](mailto:someone@example.com)\n"))).toBe("accepted");
  });
});

describe("the build's plugin", () => {
  const posts = fileURLToPath(new URL("../../../club/posts/", import.meta.url));
  const names = existsSync(posts) ? readdirSync(posts) : [];
  const load = blogPosts().load as (this: { addWatchFile: (file: string) => void }, id: string) => { code: string } | null;
  const watched: string[] = [];
  const loaded = (id: string) => load.call({ addWatchFile: (path) => watched.push(path) }, id);

  it("leaves every file that is not a post alone", () => {
    expect(loaded("/repo/apps/web/src/blog/blog.ts")).toBeNull();
    expect(loaded("/repo/docs/runbook.md")).toBeNull();
    expect(loaded("/repo/club/posts/deeper/2026-12-10-a-post.md")).toBeNull();
  });

  // The club's own posts. With none, as in a checkout with no club folder, these pass.
  it("holds nothing but posts in the posts folder", () => {
    expect(names.filter((name) => !name.endsWith(".md"))).toEqual([]);
  });

  it.each(names)("makes %s a module holding the post, and one holding it without its words", (name) => {
    const post = readPost(name, readFileSync(posts + name, "utf8"));
    const whole = loaded(posts + name);
    expect(whole?.code).toBe(`export default ${JSON.stringify(post)};`);
    expect(loaded(`${posts}${name}?summary`)?.code).toBe(`export default ${JSON.stringify(summaryOf(post))};`);
    expect(watched).toContain(posts + name);
  });

  it("finds no two posts at one address", () => {
    const slugs = names.map((name) => readPost(name, readFileSync(posts + name, "utf8")).slug);
    expect(slugs.filter((slug, at) => slugs.indexOf(slug) !== at)).toEqual([]);
  });
});
