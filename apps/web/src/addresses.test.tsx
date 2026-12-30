// The build tells the host which addresses are real from the list in addresses.ts, and the router
// in App.tsx is what decides. Nothing else would notice the two apart: a route missing from the
// list still draws its screen, and only answers a search engine or a link checker with a 404.
// So the list is held to the router here, both ways, and the sitemap's pages to what a visitor who
// is not signed in can read. scripts/site-files.test.ts holds the host's rules to the list.
import { act, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { createRoutesFromElements, matchRoutes, MemoryRouter, useLocation, type RouteObject } from "react-router";
import { App, AppRoutes } from "./App";
import { ADDRESSES, LISTED, OPEN_BUT_UNLISTED } from "./addresses";
import type { SessionSource } from "./auth/auth";

// The routes as the app declares them: AppRoutes only returns its <Routes>, so it can be called.
const routes = createRoutesFromElements((AppRoutes({}) as ReactElement<{ children: ReactNode }>).props.children);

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

/** The path of the route the router would draw for an address. */
const drawn = (address: string) => matchRoutes(routes, address)?.at(-1)?.route.path;

describe("the list of the app's addresses", () => {
  it("is the router's own: every route in it once, and nothing the router does not have", () => {
    expect([...ADDRESSES].sort()).toEqual(paths(routes).sort());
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

describe("the pages a search engine is told about", () => {
  beforeEach(() => window.sessionStorage.clear());

  const open = [...LISTED, ...OPEN_BUT_UNLISTED];

  it("are all addresses of the app, and none of them twice", () => {
    expect(ADDRESSES).toEqual(expect.arrayContaining(open));
    expect(new Set(open).size).toBe(open.length);
  });

  // Every address with no part that varies: a new page that anyone can read fails here until it is
  // put in the sitemap or named as left out of it, and a listed page put behind sign-in fails too.
  it.each(ADDRESSES.filter((address) => !address.includes(":")))("%s is among them only if a visitor who is not signed in can read it", async (address) => {
    render(
      <MemoryRouter initialEntries={[address]}>
        <App source={signedOut} />
        <Where />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    if (open.includes(address)) {
      expect(screen.getByTestId("path")).toHaveTextContent(new RegExp(`^${address}$`));
      expect(screen.getByRole("heading", { level: 1 })).not.toHaveTextContent("Not here");
    } else {
      await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent(/^\/sign-in$/));
    }
  });
});
