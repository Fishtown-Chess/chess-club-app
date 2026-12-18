import { newestFirst, postDay, postPath, type PostSummary } from "./blog";

// The blog's own rules: the order of the list, a post's address and its day.

const post = (slug: string, date: string): PostSummary => ({ slug, date, title: slug, summary: "One line." });

describe("the order of the posts", () => {
  it("is newest first", () => {
    const listed = newestFirst([post("first", "2026-12-10"), post("third", "2027-01-04"), post("second", "2026-12-14")]);
    expect(listed.map((each) => each.slug)).toEqual(["third", "second", "first"]);
  });

  it("is by address for two posts of one day, whichever way they came", () => {
    const one = [post("b-post", "2026-12-10"), post("a-post", "2026-12-10")];
    expect(newestFirst(one).map((each) => each.slug)).toEqual(["a-post", "b-post"]);
    expect(newestFirst([...one].reverse()).map((each) => each.slug)).toEqual(["a-post", "b-post"]);
  });

  it("leaves the list it was given as it was", () => {
    const given = [post("old", "2026-01-01"), post("new", "2026-02-01")];
    newestFirst(given);
    expect(given.map((each) => each.slug)).toEqual(["old", "new"]);
  });
});

describe("a post", () => {
  it("is at its slug, under the blog", () => {
    expect(postPath("our-first-meetup")).toBe("/blog/our-first-meetup");
  });

  it("says its day in words, the same day on every phone", () => {
    expect(postDay("2026-12-10")).toBe("December 10, 2026");
    expect(postDay("2027-01-01")).toBe("January 1, 2027");
  });
});
