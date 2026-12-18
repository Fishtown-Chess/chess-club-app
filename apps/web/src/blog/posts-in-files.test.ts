import type { Post, PostSummary } from "./blog";
import { postsInFiles, storeOf } from "./posts-in-files";

// The blog's store over the build's files.

const summary = (slug: string, date: string): PostSummary => ({ slug, date, title: `Title of ${slug}`, summary: "One line." });
const whole = (slug: string, date: string): Post => ({ ...summary(slug, date), html: `<p>${slug}</p>` });

describe("a store over posts in files", () => {
  const read = vi.fn((slug: string, date: string) => Promise.resolve(whole(slug, date)));
  const store = storeOf(
    { "../../../../club/posts/2026-12-10-first.md": summary("first", "2026-12-10"), "../../../../club/posts/2026-12-14-second.md": summary("second", "2026-12-14") },
    { "../../../../club/posts/2026-12-10-first.md": () => read("first", "2026-12-10"), "../../../../club/posts/2026-12-14-second.md": () => read("second", "2026-12-14") },
  );

  it("lists them newest first, without reading any post's words", async () => {
    expect((await store.list()).map((post) => post.slug)).toEqual(["second", "first"]);
    expect(read).not.toHaveBeenCalled();
  });

  it("opens one by its slug, reading that post alone", async () => {
    expect(await store.post("first")).toEqual(whole("first", "2026-12-10"));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("has nothing at a slug no post has", async () => {
    expect(await store.post("nothing")).toBeNull();
    expect(await store.post("")).toBeNull();
  });

  it("is empty, and still a store, with no file at all", async () => {
    const empty = storeOf({}, {});
    expect(await empty.list()).toEqual([]);
    expect(await empty.post("first")).toBeNull();
  });
});

// The real files, through the plugin in scripts/posts.ts. Written to pass with no post at all, as
// a checkout with no club folder has none.
describe("the club's own posts", () => {
  it("each open at the slug the list gives, with the same title and day and some words", async () => {
    for (const listed of await postsInFiles.list()) {
      const post = await postsInFiles.post(listed.slug);
      expect(post).toMatchObject(listed);
      expect(post?.html).toMatch(/<p>/);
    }
  });

  it("are listed newest first", async () => {
    const days = (await postsInFiles.list()).map((post) => post.date);
    expect(days).toEqual([...days].sort().reverse());
  });
});
