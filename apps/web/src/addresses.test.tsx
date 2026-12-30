// The build tells the host which addresses are real from the list in addresses.ts, and the router
// in App.tsx is what decides. Nothing else would notice the two apart: a route missing from the
// list still draws its screen, and only answers a search engine or a link checker with a 404.
// So the list is held to the router here, both ways, and the sitemap's pages to what a visitor who
// is not signed in can read. scripts/site-files.test.ts holds the host's rules to the list.
//
// The router has the blog's screens only for a club that has written a post, so all of it is held
// twice: for a club with no blog, and for a made-up one with two posts.
import { act, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { createRoutesFromElements, matchRoutes, MemoryRouter, useLocation, type RouteObject } from "react-router";
import { App, AppRoutes } from "./App";
import { ADDRESSES, addressesOf, BLOG_ADDRESSES, blogAddresses, LISTED, listedOf, OPEN_BUT_UNLISTED } from "./addresses";
import type { SessionSource } from "./auth/auth";
import { BLOG_PATH, postPath, type BlogStore, type Post } from "./blog/blog";

// The routes as the app declares them: AppRoutes only returns its <Routes>, so it can be called.
const routesOf = (backend: ComponentProps<typeof AppRoutes>) =>
  createRoutesFromElements((AppRoutes(backend) as ReactElement<{ children: ReactNode }>).props.children);

/** A club that has written no post: the app has no blog. */
const routes = routesOf({});

// Rookwood's blog, made up here: two posts, newest first.
const POSTS: Post[] = [
  { slug: "winter-season", date: "2027-01-05", title: "The winter season", summary: "Six Thursdays, starting in January.", html: "<p>Six Thursdays.</p>" },
  { slug: "our-first-meetup", date: "2026-12-10", title: "Our first meetup", summary: "Who came, and what happens next.", html: "<p>Some words.</p>" },
];
const SLUGS = POSTS.map((post) => post.slug);
const blog: BlogStore = {
  list: () => Promise.resolve(POSTS.map(({ slug, date, title, summary }) => ({ slug, date, title, summary }))),
  post: (slug) => Promise.resolve(POSTS.find((post) => post.slug === slug) ?? null),
};

/** The same app for a club with posts. */
const routesWithBlog = routesOf({ blog });

const catchesAll = (path: string | undefined) => path !== undefined && path.endsWith("*");

/** The whole path of every route that draws a screen, left to right, without the catch-alls. */
function paths(list: RouteObject[], above = ""): string[] {
  return list.flatMap((route) => {
    const here = route.path ? `${above}/${route.path}` : above;
    if (route.children?.length) return paths(route.children, here);
    if (catchesAll(route.path)) return [];
    return [here === "" ? "/" : here];
  });
}

/** An address a person could open: each part that varies filled in. */
const example = (address: string) => address.replace(/:id/g, "0b9d8a52-6c1e-4f3a-9d7b-2f4e6a8c0e11").replace(/:slug/g, "thursday-league");

/** The path of the route the router would draw for an address, in an app with no blog unless given one. */
const drawn = (address: string, among: RouteObject[] = routes) => matchRoutes(among, address)?.at(-1)?.route.path;

describe("the list of the app's addresses", () => {
  it("is the router's own: every route in it once, and nothing the router does not have", () => {
    expect([...ADDRESSES].sort()).toEqual(paths(routes).sort());
  });

  it("is the whole list of a build with no post", () => {
    expect(addressesOf([])).toEqual(ADDRESSES);
    expect(blogAddresses([])).toEqual([]);
  });

  it.each(ADDRESSES)("%s is a screen of the app, with or without a slash after it", (address) => {
    expect(example(address)).not.toContain(":");
    for (const asked of [example(address), `${example(address)}/`]) {
      expect(matchRoutes(routes, asked), asked).not.toBeNull();
      expect(catchesAll(drawn(asked)), asked).toBe(false);
    }
  });

  it.each(["/nope-404", "/robots.txt", "/sitemap.xml", "/nights/n1/nope", "/organize/nope", "/admin/nope", "/players", "/sign-in/again"])(
    "%s is not: the router has only its Not here screen for it",
    (address) => {
      expect(ADDRESSES).not.toContain(address);
      expect(catchesAll(drawn(address))).toBe(true);
    },
  );

  it.each([BLOG_PATH, `${BLOG_PATH}/`, ...SLUGS.map(postPath)])("%s is not, for a club with no post: there is no blog", (address) => {
    expect(addressesOf([])).not.toContain(address);
    expect(catchesAll(drawn(address))).toBe(true);
  });
});

describe("the blog's addresses, for a club that has written a post", () => {
  const real = addressesOf(SLUGS);

  it("are what the router gains with a blog: both routes once, and nothing it does not have", () => {
    expect([...ADDRESSES, ...BLOG_ADDRESSES].sort()).toEqual(paths(routesWithBlog).sort());
    expect(ADDRESSES.filter((address) => BLOG_ADDRESSES.includes(address))).toEqual([]);
  });

  it("are the list of posts and each post at its own address, after the addresses every build has", () => {
    expect(real).toEqual([...ADDRESSES, "/blog", "/blog/winter-season", "/blog/our-first-meetup"]);
    expect(blogAddresses(SLUGS)).toEqual([BLOG_PATH, ...SLUGS.map(postPath)]);
  });

  it("have no part left to vary, so the host can tell a post from an address nobody wrote", () => {
    for (const address of blogAddresses(SLUGS)) expect(address).not.toContain(":");
  });

  it.each(blogAddresses(SLUGS))("%s is a screen of the blog, with or without a slash after it", (address) => {
    for (const asked of [address, `${address}/`]) {
      expect(BLOG_ADDRESSES, asked).toContain(`/${drawn(asked, routesWithBlog)}`);
    }
  });

  it.each(["/blog/nope", "/blog/our-first-meetup/again", "/blogs"])("%s is not among them", (address) => {
    expect(real).not.toContain(address);
  });

  it("leaves every other address as it is in a club with no blog", () => {
    for (const address of ADDRESSES) expect(drawn(example(address), routesWithBlog), address).toBe(drawn(example(address)));
  });
});

const signedOut: SessionSource = {
  load: () => Promise.resolve(null),
  subscribe: () => () => {},
  refresh: () => Promise.resolve(null),
  signOut: () => Promise.resolve(),
};

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

/** The app at an address, for a visitor who is not signed in. */
async function visit(address: string, backend: ComponentProps<typeof AppRoutes> = {}) {
  render(
    <MemoryRouter initialEntries={[address]}>
      <App source={signedOut} {...backend} />
      <Where />
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
}

describe("the pages a search engine is told about", () => {
  beforeEach(() => window.sessionStorage.clear());

  const open = [...LISTED, ...OPEN_BUT_UNLISTED];

  it("are all addresses of the app, and none of them twice", () => {
    expect(ADDRESSES).toEqual(expect.arrayContaining(open));
    expect(new Set(open).size).toBe(open.length);
  });

  it("are those alone for a club with no post: nothing about a blog", () => {
    expect(listedOf([])).toEqual(LISTED);
    for (const page of listedOf([])) expect(page.startsWith(BLOG_PATH)).toBe(false);
  });

  // Every address with no part that varies: a new page that anyone can read fails here until it is
  // put in the sitemap or named as left out of it, and a listed page put behind sign-in fails too.
  it.each(ADDRESSES.filter((address) => !address.includes(":")))("%s is among them only if a visitor who is not signed in can read it", async (address) => {
    await visit(address);
    if (open.includes(address)) {
      expect(screen.getByTestId("path")).toHaveTextContent(new RegExp(`^${address}$`));
      expect(screen.getByRole("heading", { level: 1 })).not.toHaveTextContent("Not here");
    } else {
      await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent(/^\/sign-in$/));
    }
  });
});

describe("the pages a search engine is told about, for a club that has written a post", () => {
  beforeEach(() => window.sessionStorage.clear());

  const listed = listedOf(SLUGS);

  it("are the same pages, then the blog and each post, newest first as the posts are given", () => {
    expect(listed).toEqual([...LISTED, "/blog", "/blog/winter-season", "/blog/our-first-meetup"]);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("are all addresses of that build", () => {
    expect(addressesOf(SLUGS)).toEqual(expect.arrayContaining(listed));
  });

  // Every address the blog adds is in the sitemap, so every one has to be readable signed out: a
  // blog put behind sign-in fails here, and so does a post the list names and the store does not have.
  it.each(blogAddresses(SLUGS))("%s is one a visitor who is not signed in can read", async (address) => {
    expect(listed).toContain(address);
    await visit(address, { blog });
    expect(screen.getByTestId("path")).toHaveTextContent(new RegExp(`^${address}$`));
    expect(await screen.findByRole("heading", { level: 1 })).not.toHaveTextContent("Not here");
  });

  it("does not take in a post nobody wrote: the app says it is not here", async () => {
    expect(listed).not.toContain("/blog/nope");
    await visit("/blog/nope", { blog });
    expect(await screen.findByRole("heading", { level: 1, name: "Not here" })).toBeInTheDocument();
  });

  it.each([BLOG_PATH, postPath("our-first-meetup")])("%s is Not here in a club with no post", async (address) => {
    await visit(address);
    expect(await screen.findByRole("heading", { level: 1, name: "Not here" })).toBeInTheDocument();
  });
});
