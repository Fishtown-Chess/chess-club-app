import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import type { BlogStore, Post, PostSummary } from "../blog/blog";
import { NO_POSTS } from "../blog/blog";
import { LOAD_FAILED } from "../lib/Waiting";
import { Blog, BlogPost } from "./Blog";

// The blog's two screens: the list of posts, and one post.

const summary = (slug: string, date: string): PostSummary => ({ slug, date, title: `Title of ${slug}`, summary: `What ${slug} says.` });
const FIRST: Post = {
  ...summary("first", "2026-12-10"),
  html: '<p>We built an app. Read <a href="/how-it-works">how a meetup works</a>, or <a href="https://lichess.org/">Lichess</a>.</p><h2>A section</h2><p><a href="/post-images/room.jpg">The room</a></p>',
};

const blogOf = (posts: readonly Post[]): BlogStore => ({
  list: () => Promise.resolve(posts.map(({ slug, title, date, summary: line }) => ({ slug, title, date, summary: line }))),
  post: (slug) => Promise.resolve(posts.find((post) => post.slug === slug) ?? null),
});

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

async function show(path: string, blog: BlogStore | null) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="blog" element={<Blog blog={blog} />} />
        <Route path="blog/:slug" element={<BlogPost blog={blog} />} />
        <Route path="*" element={<p>Another page of the app</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
}

const path = () => screen.getByTestId("path").textContent;

describe("the list of posts", () => {
  it("has every post, newest first as the store gives them, each a row with its title, day and one line", async () => {
    await show("/blog", blogOf([{ ...summary("second", "2026-12-14"), html: "<p>Two.</p>" }, FIRST]));
    expect(screen.getByRole("heading", { level: 1, name: "Blog" })).toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Posts" })).getAllByRole("link");
    expect(rows.map((row) => row.getAttribute("href"))).toEqual(["/blog/second", "/blog/first"]);
    expect(rows[0]).toHaveAccessibleName("Title of second December 14, 2026. What second says.");
  });

  it("opens a post from its row", async () => {
    await show("/blog", blogOf([FIRST]));
    fireEvent.click(screen.getByRole("link", { name: /^Title of first/ }));
    expect(path()).toBe("/blog/first");
    expect(await screen.findByRole("heading", { level: 1, name: "Title of first" })).toBeInTheDocument();
  });

  it.each([
    ["no post", blogOf([])],
    ["no store", null],
  ])("says there is nothing yet with %s, and is still a page", async (_what, blog) => {
    await show("/blog", blog);
    expect(screen.getByRole("heading", { level: 1, name: "Blog" })).toBeInTheDocument();
    expect(screen.getByText(NO_POSTS)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Questions people ask" })).toBeInTheDocument();
  });

  it("says so when the posts could not be read", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await show("/blog", { list: () => Promise.reject(new Error("offline")), post: () => Promise.resolve(null) });
    expect(screen.getByRole("alert")).toHaveTextContent(LOAD_FAILED);
    quiet.mockRestore();
  });
});

describe("a post", () => {
  it("leads with its title and the day it went up, then its words", async () => {
    await show("/blog/first", blogOf([FIRST]));
    expect(screen.getByRole("heading", { level: 1, name: "Title of first" })).toBeInTheDocument();
    const day = screen.getByText("December 10, 2026");
    expect(day.tagName).toBe("TIME");
    expect(day).toHaveAttribute("datetime", "2026-12-10");
    expect(screen.getByText(/^We built an app\./)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "A section" })).toBeInTheDocument();
  });

  it("has the way back to the list, and the club's pages", async () => {
    await show("/blog/first", blogOf([FIRST]));
    fireEvent.click(screen.getByRole("link", { name: "All posts" }));
    expect(path()).toBe("/blog");
    expect(screen.getByRole("link", { name: "What we keep about you" })).toBeInTheDocument();
  });

  it("follows a link to another page of the app inside the app", async () => {
    await show("/blog/first", blogOf([FIRST]));
    const followed = fireEvent.click(screen.getByRole("link", { name: "how a meetup works" }));
    // fireEvent gives back false when the click was taken from the browser.
    expect(followed).toBe(false);
    expect(path()).toBe("/how-it-works");
    expect(screen.getByText("Another page of the app")).toBeInTheDocument();
  });

  it.each([
    ["to another site", "Lichess", {}],
    ["to a file of this site", "The room", {}],
    ["opened in a new tab", "how a meetup works", { metaKey: true }],
    ["opened in a new tab on Windows", "how a meetup works", { ctrlKey: true }],
    ["clicked with the middle button", "how a meetup works", { button: 1 }],
  ])("leaves a link %s to the browser", async (_what, name, how) => {
    await show("/blog/first", blogOf([FIRST]));
    // jsdom would log that it cannot navigate; the browser's own move is not this test's to make.
    const link = screen.getByRole("link", { name });
    const browser = vi.fn((event: Event) => event.preventDefault());
    document.addEventListener("click", browser);
    fireEvent.click(link, how);
    document.removeEventListener("click", browser);
    expect(browser).toHaveBeenCalledTimes(1);
    expect(browser.mock.calls[0]![0].defaultPrevented).toBe(true);
    expect(path()).toBe("/blog/first");
  });

  it("says the post doesn't exist at a slug no post has, with the way to the ones that do", async () => {
    await show("/blog/nothing", blogOf([FIRST]));
    expect(screen.getByRole("heading", { level: 1, name: "Not here" })).toBeInTheDocument();
    expect(screen.getByText("That post doesn't exist.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All posts" })).toHaveAttribute("href", "/blog");
  });

  it("is not there either with no store", async () => {
    await show("/blog/first", null);
    expect(screen.getByRole("heading", { level: 1, name: "Not here" })).toBeInTheDocument();
  });

  it("says so when it could not be read", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await show("/blog/first", { list: () => Promise.resolve([]), post: () => Promise.reject(new Error("offline")) });
    expect(screen.getByRole("alert")).toHaveTextContent(LOAD_FAILED);
    quiet.mockRestore();
  });

  it("reads again when the address changes to another post", async () => {
    const second: Post = { ...summary("second", "2026-12-14"), html: '<p>Two. <a href="/blog/first">The first post</a></p>' };
    await show("/blog/second", blogOf([second, FIRST]));
    fireEvent.click(screen.getByRole("link", { name: "The first post" }));
    expect(path()).toBe("/blog/first");
    expect(await screen.findByRole("heading", { level: 1, name: "Title of first" })).toBeInTheDocument();
  });
});
