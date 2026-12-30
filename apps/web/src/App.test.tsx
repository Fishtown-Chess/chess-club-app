import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { App } from "./App";
import type { Session, SessionSource } from "./auth/auth";
import type { Role } from "./auth/roles";
import type { BlogStore } from "./blog/blog";
import type { ProfileStore } from "./profile/profile";
import { agreement, TERMS_VERSION } from "./terms/terms";

function sessionWith(roles: Role[]): Session {
  return { user: { id: "u1", email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles };
}

function fakeSource(initial: Session | null) {
  let listener: (s: Session | null, ended?: boolean) => void = () => {};
  const source: SessionSource = {
    load: () => Promise.resolve(initial),
    subscribe: (cb) => {
      listener = cb;
      return () => {};
    },
    refresh: () => Promise.resolve(initial),
    signOut: () => {
      listener(null);
      return Promise.resolve();
    },
  };
  // `ended`: the session stopped without Sign out being tapped, as the real source says of one that expired.
  return { source, emit: (s: Session | null, ended?: boolean) => listener(s, ended) };
}

/** A way to sign in that does nothing: enough for the sign-in screen to show its form. */
const signInForm = {
  sendMagicLink: () => Promise.resolve(),
  verifyEmailCode: () => Promise.resolve(),
  googleAvailable: () => Promise.resolve(false),
  signInWithGoogle: () => Promise.resolve(),
};

/** Profiles enough for the profile screen to show, which is where Sign out is. */
const profiles: ProfileStore = {
  load: () => Promise.resolve({ displayName: "Sam", rating: null, ratingSource: null, ratingHidden: false, confirmed: true }),
  save: () => Promise.resolve(),
  agree: () => Promise.resolve(),
  loadRating: () => Promise.resolve({ rating: 400, gamesPlayed: 0, provisional: true, recent: [] }),
  loadHistory: () => Promise.resolve({ games: [], total: 0, seasons: [] }),
};

/** Signs out as a player does: their circle in the header opens the profile, and Sign out is at its foot. */
async function signOutFromTheProfile() {
  fireEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "Sam" }));
  fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  await act(() => Promise.resolve());
}

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

async function renderAt(path: string, session: Session | null, backend: { profiles?: ProfileStore; blog?: BlogStore } = {}) {
  const fake = fakeSource(session);
  render(
    <MemoryRouter initialEntries={[path]}>
      <App source={fake.source} {...backend} />
      <Where />
    </MemoryRouter>,
  );
  // Let the session load settle before asserting.
  await act(() => Promise.resolve());
  return fake;
}

const path = () => screen.getByTestId("path").textContent;
const link = (name: string) => screen.queryByRole("link", { name });

// Every test starts in a tab that was on its way nowhere.
beforeEach(() => window.sessionStorage.clear());

describe("route guards", () => {
  it.each(["/organize", "/admin/people", "/nights", "/nights/n1", "/nights/n1/big-screen", "/season", "/season/s1"])("sends a signed-out visitor from %s to /sign-in", async (p) => {
    await renderAt(p, null);
    // The big screen's guard arrives with its code, which loads when it is opened.
    await waitFor(() => expect(path()).toBe("/sign-in"));
  });

  it("shows a signed-out visitor the club's homepage at /, with the way in at the top right", async () => {
    await renderAt("/", null);
    expect(path()).toBe("/");
    expect(screen.getByRole("heading", { level: 1, name: "Rookwood Chess Club" })).toBeInTheDocument();
    const way = within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "Sign in / Sign up" });
    fireEvent.click(way);
    expect(path()).toBe("/sign-in");
    // Not on the sign-in screen itself.
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
  });

  it.each(["/how-it-works", "/about", "/privacy", "/rules", "/terms"])("lets a signed-out visitor read %s, with the way in in the header", async (p) => {
    await renderAt(p, null);
    expect(path()).toBe(p);
    expect(link("Sign in / Sign up")).toBeInTheDocument();
  });

  // The blog: a visitor's to read, from the header and from the homepage's row, when the club has one.
  describe("the blog", () => {
    it("is nowhere for a club that has written no post: no link, no row and no page", async () => {
      await renderAt("/", null);
      const links = within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link");
      expect(links.map((each) => each.textContent)).toEqual(["Sign in / Sign up"]);
      expect(screen.queryByRole("region", { name: "From the blog" })).toBeNull();
      cleanup();
      await renderAt("/blog", sessionWith(["player"]));
      expect(screen.queryByRole("heading", { level: 1, name: "Blog" })).toBeNull();
      expect(await screen.findByRole("heading", { level: 1, name: "Not here" })).toBeInTheDocument();
      expect(within(screen.getByRole("navigation", { name: "Main" })).queryByRole("link", { name: "Blog" })).toBeNull();
    });

    const POST = { slug: "the-app", title: "The app behind the meetups", date: "2026-12-10", summary: "What it does." };
    const blog: BlogStore = {
      list: () => Promise.resolve([POST]),
      post: (slug) => Promise.resolve(slug === POST.slug ? { ...POST, html: "<p>We built an app.</p>" } : null),
    };

    it("is the signed-out header's other link, before the way in, and opens the list of posts", async () => {
      await renderAt("/", null, { blog });
      const links = within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link");
      expect(links.map((each) => each.textContent)).toEqual(["Blog", "Sign in / Sign up"]);
      fireEvent.click(links[0]!);
      expect(path()).toBe("/blog");
      expect(await screen.findByRole("heading", { level: 1, name: "Blog" })).toBeInTheDocument();
      expect(links[0]).toHaveAttribute("aria-current", "page");
    });

    it("has its newest post as a row on the homepage, which opens the post", async () => {
      await renderAt("/", null, { blog });
      fireEvent.click(within(await screen.findByRole("region", { name: "From the blog" })).getByRole("link"));
      expect(path()).toBe("/blog/the-app");
      expect(await screen.findByRole("heading", { level: 1, name: "The app behind the meetups" })).toBeInTheDocument();
      expect(screen.getByText("We built an app.")).toBeInTheDocument();
    });

    it("opens for a signed-in player too, from the sidebar's link, and stays off the Meetup screen", async () => {
      await renderAt("/", sessionWith(["player"]), { blog });
      expect(screen.queryByRole("region", { name: "From the blog" })).toBeNull();
      fireEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "Blog" }));
      expect(path()).toBe("/blog");
      expect(await screen.findByRole("link", { name: /^The app behind the meetups/ })).toHaveAttribute("href", "/blog/the-app");
    });
  });

  it("keeps a visitor on the homepage to read its two rows", async () => {
    await renderAt("/", null);
    for (const row of ["How a meetup works", "Who we are"]) {
      fireEvent.click(screen.getByText(row));
      expect(path()).toBe("/");
      expect(screen.queryByRole("heading", { level: 1, name: row })).toBeNull();
    }
  });

  it("sends a tab that was on its way somewhere to sign in from /, not to the homepage", async () => {
    window.sessionStorage.setItem("fscc-sign-in-to", "/season");
    await renderAt("/", null);
    expect(path()).toBe("/sign-in");
  });

  it("gives a signed-in player the home screen at /, and no homepage", async () => {
    await renderAt("/", sessionWith(["player"]));
    expect(screen.queryByRole("heading", { level: 1, name: "Rookwood Chess Club" })).toBeNull();
    expect(link("Sign in / Sign up")).toBeNull();
  });

  it("sends a signed-in player away from /sign-in", async () => {
    await renderAt("/sign-in", sessionWith(["player"]));
    expect(path()).toBe("/");
  });

  it.each([
    ["player", "/organize", "/"],
    ["player", "/admin", "/"],
    ["organizer", "/organize/tonight", "/organize/tonight"],
    ["organizer", "/admin", "/"],
    ["admin", "/organize", "/organize"],
    // The admin's start is gone: its address goes on to the people screen.
    ["admin", "/admin", "/admin/people"],
    ["admin", "/admin/people", "/admin/people"],
    ["player", "/admin/people", "/"],
    ["organizer", "/admin/people", "/"],
  ] as const)("a %s typing %s ends up at %s", async (role, from, to) => {
    await renderAt(from, sessionWith([role]));
    expect(path()).toBe(to);
  });

  it("shows a loading state until the session is known", () => {
    const pending: SessionSource = {
      load: () => new Promise(() => {}),
      subscribe: () => () => {},
      refresh: () => Promise.resolve(null),
      signOut: async () => {},
    };
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App source={pending} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});

// A page opened while signed out (a night's page from a shared link, the season) used to land on
// Home after signing in. The tab now keeps where it was going, and the sign-in takes it on there.
describe("signing in on the way to a page", () => {
  const KEPT = "fscc-sign-in-to";
  afterEach(() => vi.restoreAllMocks());

  /** The same tab loaded again at another address: a new app over the same tab's storage. */
  async function loadedAgainAt(view: { unmount: () => void }, address: string, session: Session | null) {
    view.unmount();
    return renderAt(address, session);
  }

  it.each(["/season", "/nights/n1", "/season/s1", "/nights"])("goes on to %s after signing in by code", async (page) => {
    const fake = await renderAt(page, null);
    expect(path()).toBe("/sign-in");
    // The code is right: the session source reports the sign-in while the sign-in screen is up.
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe(page);
  });

  it("keeps the whole address, with what follows the question mark", async () => {
    const fake = fakeSource(null);
    render(
      <MemoryRouter initialEntries={["/nights?from=poster"]}>
        <App source={fake.source} />
        <Where />
        <Search />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/nights");
    expect(screen.getByTestId("search")).toHaveTextContent("?from=poster");
  });

  it("goes on there once only: the next sign-in in the tab starts at the front door", async () => {
    const fake = await renderAt("/season", null, { profiles });
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/season");
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
    // Signs out with the button, which is leaving, and signs in again.
    await signOutFromTheProfile();
    expect(path()).toBe("/sign-in");
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/");
  });

  it("still knows where the tab was going after the sign-in screen is loaded again", async () => {
    // A phone discards the tab while the player is in their mail app, and loads it again.
    const first = render(
      <MemoryRouter initialEntries={["/season"]}>
        <App source={fakeSource(null).source} />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    const fake = await loadedAgainAt(first, "/sign-in", null);
    expect(path()).toBe("/sign-in");
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/season");
  });

  it("goes on from the front door when the email's link, or Google, brings the tab back signed in", async () => {
    const first = render(
      <MemoryRouter initialEntries={["/season"]}>
        <App source={fakeSource(null).source} />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    // The link comes back to the front door, and the page loads signed in.
    await loadedAgainAt(first, "/", sessionWith(["player"]));
    expect(path()).toBe("/season");
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
    // The first tab goes to tonight's screen again afterwards.
    fireEvent.click(link("Meetup")!);
    expect(path()).toBe("/");
  });

  it("is still on its way there when the link is refused and the player asks again", async () => {
    const first = render(
      <MemoryRouter initialEntries={["/season"]}>
        <App source={fakeSource(null).source} />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    // The refused link lands on the front door signed out, which sends the tab to sign in again.
    const fake = await loadedAgainAt(first, "/", null);
    expect(path()).toBe("/sign-in");
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/season");
  });

  it("lands on the front door when nothing was opened first", async () => {
    const fake = await renderAt("/", null);
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/");
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
  });

  it("sends a player on to a page they may not open back to the front door, once", async () => {
    const fake = await renderAt("/organize", null);
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/");
    expect(link("Meetup")).toBeInTheDocument();
  });

  it("still sends a new account to its profile first", async () => {
    const fake = await renderAt("/season", null);
    act(() => fake.emit({ ...sessionWith(["player"]), profile: { displayName: "Player u1", confirmed: false } }));
    expect(path()).toBe("/me");
  });

  it.each(["//example.com/season", "/\\example.com", "https://example.com/season", "/\t/example.com", "javascript:alert(1)", "/sign-in"])(
    "never follows a kept address that is not a page of the app: %j",
    async (kept) => {
      // Nothing in the app writes such a thing: this is what the tab's storage would hold if something else had.
      window.sessionStorage.setItem(KEPT, kept);
      const fake = await renderAt("/sign-in", null);
      act(() => fake.emit(sessionWith(["player"])));
      expect(path()).toBe("/");
    },
  );

  it("works in a browser that refuses the tab its storage, as long as the screen is not loaded again", async () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    const fake = await renderAt("/season", null);
    expect(path()).toBe("/sign-in");
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/season");
  });
});

describe("a session that ends under a player", () => {
  const ENDED = "You were signed out. Sign in again.";
  async function onTheSeason() {
    const fake = fakeSource(sessionWith(["player"]));
    render(
      <MemoryRouter initialEntries={["/season"]}>
        <App source={fake.source} signIn={signInForm} profiles={profiles} />
        <Where />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    expect(path()).toBe("/season");
    return fake;
  }

  it("says on the sign-in screen that they were signed out, and takes them back where they were", async () => {
    const fake = await onTheSeason();
    // The session expired and could not be renewed, or was ended somewhere else.
    act(() => fake.emit(null, true));
    expect(path()).toBe("/sign-in");
    expect(screen.getByText(ENDED)).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "Email me a code" })).toBeEnabled();

    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/season");
  });

  it("says nothing of the kind after Sign out, and starts the next sign-in at the front door", async () => {
    const fake = await onTheSeason();
    await signOutFromTheProfile();
    expect(path()).toBe("/sign-in");
    expect(screen.queryByText(ENDED)).toBeNull();
    act(() => fake.emit(sessionWith(["player"])));
    expect(path()).toBe("/");
  });

  it("says nothing of the kind to a visitor who arrived signed out", async () => {
    render(
      <MemoryRouter initialEntries={["/season"]}>
        <App source={fakeSource(null).source} signIn={signInForm} />
        <Where />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    expect(path()).toBe("/sign-in");
    expect(screen.queryByText(ENDED)).toBeNull();
  });
});

describe("what we keep about you", () => {
  // Google's consent screen links here, so it opens for anyone, before any sign-in or profile.
  it.each([
    ["a signed-out visitor", null],
    ["a player", sessionWith(["player"])],
    ["a new account still on the made-up name", { ...sessionWith(["player"]), profile: { displayName: "Player u1", confirmed: false } }],
  ] as const)("opens for %s", async (_who, session) => {
    await renderAt("/privacy", session);
    expect(path()).toBe("/privacy");
    expect(screen.getByRole("heading", { level: 1, name: "What we keep about you" })).toBeInTheDocument();
  });
});

describe("the calendar emails' unsubscribe page", () => {
  // An email's link: it opens wherever the player reads their mail, signed in or not.
  it.each([
    ["a signed-out visitor", null],
    ["a player", sessionWith(["player"])],
  ] as const)("opens for %s", async (_who, session) => {
    await renderAt(`/unsubscribe?token=${"ab".repeat(32)}`, session);
    expect(path()).toBe("/unsubscribe");
    expect(screen.getByRole("heading", { level: 1, name: "Stop calendar emails" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop calendar emails" })).toBeInTheDocument();
  });
});

describe("how we play, and the terms of use", () => {
  // Like the privacy page: anyone can read what they would be agreeing to, before signing in.
  it.each([
    ["a signed-out visitor", null],
    ["a player", sessionWith(["player"])],
    ["a new account still on the made-up name", { ...sessionWith(["player"]), profile: { displayName: "Player u1", confirmed: false } }],
    ["a player who has not agreed yet", { ...sessionWith(["player"]), profile: { displayName: "Sam", confirmed: true, termsVersion: null } }],
  ] as const)("open for %s", async (_who, session) => {
    await renderAt("/rules", session);
    expect(path()).toBe("/rules");
    expect(screen.getByRole("heading", { level: 1, name: "How we play" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Terms of use" }));
    expect(path()).toBe("/terms");
    expect(screen.getByRole("heading", { level: 1, name: "Terms of use" })).toBeInTheDocument();
  });
});

describe("asking a player to agree to the rules and terms", () => {
  // Signed up before there were any, or agreed to an older version.
  const before: Session = { ...sessionWith(["organizer"]), profile: { displayName: "Sam", confirmed: true, termsVersion: null } };
  const agreed: Session = { ...before, profile: { displayName: "Sam", confirmed: true, termsVersion: TERMS_VERSION } };
  const asking = () => screen.getByRole("heading", { level: 1, name: /^(Before your next game|The rules or terms have changed)$/ });

  it.each(["/", "/me", "/season", "/nights/n1", "/organize", "/welcome"])("stands in for %s, before anything else, with nothing else to tap", async (p) => {
    await renderAt(p, before, { profiles });
    expect(path()).toBe(p);
    expect(asking()).toHaveTextContent("Before your next game");
    // The header's links would all lead back here.
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
  });

  it("asks a player who agreed to an older version, in the same place", async () => {
    await renderAt("/", { ...before, profile: { displayName: "Sam", confirmed: true, termsVersion: TERMS_VERSION - 1 } });
    expect(asking()).toHaveTextContent("The rules or terms have changed");
  });

  it("keeps the privacy page and the two pages themselves open", async () => {
    await renderAt("/privacy", before, { profiles });
    expect(screen.getByRole("heading", { level: 1, name: "What we keep about you" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "How we play" }));
    expect(screen.getByRole("heading", { level: 1, name: "How we play" })).toBeInTheDocument();
  });

  it("lets them sign out from it", async () => {
    await renderAt("/", before, { profiles });
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await act(() => Promise.resolve());
    // Signed out at the front door, which is the club's homepage.
    expect(path()).toBe("/");
    expect(screen.getByRole("heading", { level: 1, name: "Rookwood Chess Club" })).toBeInTheDocument();
  });

  it("lets the page they opened through once they agree, and asks no more", async () => {
    const fake = fakeSource(before);
    fake.source.refresh = () => Promise.resolve(agreed);
    const agree = vi.fn<ProfileStore["agree"]>(() => Promise.resolve());
    render(
      <MemoryRouter initialEntries={["/season"]}>
        <App source={fake.source} profiles={{ ...profiles, agree }} />
        <Where />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    fireEvent.click(screen.getByRole("checkbox", { name: agreement() }));
    fireEvent.click(screen.getByRole("button", { name: "Carry on" }));
    await act(() => Promise.resolve());
    await act(() => Promise.resolve());
    expect(agree).toHaveBeenCalledExactlyOnceWith("u1", TERMS_VERSION);
    expect(path()).toBe("/season");
    expect(screen.queryByRole("heading", { name: "Before your next game" })).toBeNull();
    expect(link("Season")).toHaveAttribute("aria-current", "page");
  });

  it("leaves a new account to agree on the profile screen, in its first save", async () => {
    await renderAt("/", { ...before, profile: { displayName: "Player u1", confirmed: false, termsVersion: null } }, { profiles });
    expect(path()).toBe("/me");
    expect(screen.queryByRole("heading", { name: "Before your next game" })).toBeNull();
  });

  it.each([
    ["has agreed to this version", agreed],
    ["could not be read", sessionWith(["organizer"])],
  ])("does not ask a player whose agreement %s", async (_why, session) => {
    await renderAt("/", session, { profiles });
    expect(path()).toBe("/");
    expect(screen.queryByRole("heading", { name: "Before your next game" })).toBeNull();
    expect(link("Organize")).toBeInTheDocument();
  });
});

describe("sign-in route", () => {
  it("says sign-in opens soon in a build with no backend", async () => {
    await renderAt("/sign-in", null);
    expect(screen.getByText("Sign-in opens soon.")).toBeInTheDocument();
  });

  it("shows the sign-in screen, with any error the player came back with", async () => {
    const signIn = {
      sendMagicLink: () => Promise.resolve(),
      verifyEmailCode: () => Promise.resolve(),
      googleAvailable: () => Promise.resolve(false),
      signInWithGoogle: () => Promise.resolve(),
    };
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App source={fakeSource(null).source} signIn={signIn} returnError="link-expired" />
        <Where />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    expect(path()).toBe("/sign-in");
    expect(screen.getByRole("button", { name: "Email me a code" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByText("That link has expired or was already used. Ask for a new one.")).toBeInTheDocument();
  });
});

describe("choosing a name", () => {
  // The database names an email sign-up "Player " plus the first eight characters of its id.
  const unnamed: Session = {
    user: { id: "0c875af8-1111-4222-8333-444455556666", email: "rosa@example.com" },
    profile: { displayName: "Player 0c875af8", confirmed: false },
    roles: ["admin"],
  };
  // A sign-up with Google arrives with a name, and has not been through the profile screen.
  const fromGoogle: Session = {
    user: { id: "600971e0-1111-4222-8333-444455556666", email: "gina@example.com" },
    profile: { displayName: "Gina Okafor", confirmed: false },
    roles: ["player"],
  };

  it.each(["/organize", "/admin/roles", "/nights/n1/big-screen"])("sends a player still on the made-up name from %s to /me", async (p) => {
    await renderAt(p, unnamed);
    expect(path()).toBe("/me");
  });

  it.each(["/", "/organize"])("sends a new account that arrived with a name from %s to /me, once", async (p) => {
    await renderAt(p, fromGoogle);
    expect(path()).toBe("/me");
  });

  it("lets that account through once it has saved its profile", async () => {
    await renderAt("/", { ...fromGoogle, profile: { displayName: "Gina Okafor", confirmed: true } });
    expect(path()).toBe("/");
  });

  it("still sends a player on the made-up name to /me, even if the profile says confirmed", async () => {
    await renderAt("/", { ...unnamed, profile: { displayName: "Player 0c875af8", confirmed: true } });
    expect(path()).toBe("/me");
  });

  it("leaves a player who has a name alone", async () => {
    await renderAt("/", sessionWith(["player"]));
    expect(path()).toBe("/");
  });

  it("does not send a player whose profile could not be read", async () => {
    await renderAt("/", { ...unnamed, profile: null });
    expect(path()).toBe("/");
  });

  it.each(["/nights", "/nights/n1", "/season", "/season/s1"])("lets a named player open %s", async (p) => {
    await renderAt(p, sessionWith(["player"]));
    expect(path()).toBe(p);
  });

  it("lets a named player open /me, and links the name in the header to it", async () => {
    await renderAt("/me", sessionWith(["player"]));
    expect(path()).toBe("/me");
    expect(link("Sam")).toHaveAttribute("href", "/me");
  });
});

describe("an address that leads nowhere", () => {
  const page = () => within(screen.getByRole("main"));

  it("says so to a player, with a link to tonight's screen", async () => {
    await renderAt("/no-such-page", sessionWith(["player"]));
    expect(path()).toBe("/no-such-page");
    expect(page().getByRole("heading", { level: 1, name: "Not here" })).toBeInTheDocument();
    expect(page().getByRole("link", { name: "Meetup" })).toHaveAttribute("href", "/");
    expect(page().queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  // Signed out there are no links in the header, so the page itself offers the way to sign in.
  it("offers someone signed out the way to sign in", async () => {
    await renderAt("/no-such-page", null);
    expect(path()).toBe("/no-such-page");
    expect(page().getByRole("heading", { level: 1, name: "Not here" })).toBeInTheDocument();
    expect(page().getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    expect(page().queryByRole("link", { name: "Meetup" })).toBeNull();
  });

  it("gives an admin the link to tonight's screen under /admin too", async () => {
    await renderAt("/admin/no-such-page", sessionWith(["admin"]));
    expect(page().getByRole("heading", { level: 1, name: "Not here" })).toBeInTheDocument();
    expect(page().getByRole("link", { name: "Meetup" })).toHaveAttribute("href", "/");
  });
});

describe("navigation", () => {
  it("links everyone to the season", async () => {
    await renderAt("/", sessionWith(["player"]));
    expect(link("Season")).toHaveAttribute("href", "/season");
  });

  it("links everyone to the roster", async () => {
    await renderAt("/", sessionWith(["player"]));
    expect(link("Roster")).toHaveAttribute("href", "/roster");
  });

  it("never shows organizer or admin links to a player", async () => {
    await renderAt("/", sessionWith(["player"]));
    expect(link("Meetup")).toBeInTheDocument();
    expect(link("Organize")).toBeNull();
    expect(link("People and roles")).toBeNull();
  });

  it("shows Organize but not People and roles to an organizer", async () => {
    await renderAt("/", sessionWith(["organizer"]));
    expect(link("Organize")).toBeInTheDocument();
    expect(link("People and roles")).toBeNull();
  });

  // An admin's one tool by its name, straight to it. No link is named "Admin".
  it("shows both to an admin, the admin's tool by its name", async () => {
    await renderAt("/", sessionWith(["admin"]));
    expect(link("Organize")).toBeInTheDocument();
    expect(link("People and roles")).toHaveAttribute("href", "/admin/people");
    expect(link("Admin")).toBeNull();
  });

  it("shows the player's name", async () => {
    await renderAt("/", sessionWith(["player"]));
    expect(screen.getByText("Sam")).toBeInTheDocument();
  });

  it("falls back to email when there is no profile yet", async () => {
    await renderAt("/", { ...sessionWith(["player"]), profile: null });
    expect(screen.getByText("sam@example.com")).toBeInTheDocument();
  });

  // The first tab is named for what the screen is. Its address is still "/".
  it("names the first tab Meetup, and marks it as the page the player is on", async () => {
    await renderAt("/", sessionWith(["admin"]));
    const tabs = within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Meetup", "Season", "Roster", "Past meetups", "Organize", "People and roles", "SSam"]);
    expect(tabs[0]).toHaveAttribute("href", "/");
    expect(tabs[0]).toHaveAttribute("aria-current", "page");
    expect(link("Home")).toBeNull();
  });

  // On a phone the row of links is display: none and the menu's button is there instead.
  // jsdom reads no stylesheet, so both are in what a test sees: the row is marked
  // for the stylesheet, and the button opens the same destinations in a sheet.
  describe("on a phone, the menu", () => {
    const menuButton = () => screen.getByRole("button", { name: "Menu" });
    const menu = () => within(screen.getByRole("dialog", { name: "Menu" }));

    it("marks the row of links as a laptop's, and has the menu's button beside it", async () => {
      await renderAt("/", sessionWith(["player"]));
      expect(screen.getByRole("navigation", { name: "Main" })).toHaveClass("nav-row");
      expect(menuButton()).toHaveAttribute("aria-expanded", "false");
      expect(menuButton()).toHaveAttribute("aria-haspopup", "dialog");
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("opens every destination a player has, their profile first, and nothing for running the club", async () => {
      await renderAt("/season", sessionWith(["player"]));
      fireEvent.click(menuButton());
      expect(menu().getAllByRole("link").map((row) => row.getAttribute("href"))).toEqual(["/me", "/", "/season", "/roster", "/nights"]);
      expect(menu().getByRole("link", { name: /^Sam Your profile/ })).toBeInTheDocument();
      expect(menu().getByRole("link", { name: /^Season/ })).toHaveAttribute("aria-current", "page");
      expect(menu().queryByText("Running the club")).toBeNull();
    });

    it("gives an admin Organize and People and roles, under their own heading", async () => {
      await renderAt("/", sessionWith(["admin"]));
      fireEvent.click(menuButton());
      const running = within(menu().getByRole("list", { name: "Running the club" }));
      expect(running.getAllByRole("link").map((row) => row.getAttribute("href"))).toEqual(["/organize", "/admin/people"]);
    });

    it("goes where a row says, closes, and puts the keyboard on the new page's heading", async () => {
      await renderAt("/", sessionWith(["player"]));
      fireEvent.click(menuButton());
      fireEvent.click(menu().getByRole("link", { name: /^Past meetups/ }));
      await act(() => Promise.resolve());
      expect(path()).toBe("/nights");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    });

    it("has no button while a new account has only its profile to go to, or signed out", async () => {
      await renderAt("/", { ...sessionWith(["player"]), profile: { displayName: "Player 0c875af8", confirmed: false } });
      expect(screen.queryByRole("button", { name: "Menu" })).toBeNull();
    });

    it("has no button for someone signed out", async () => {
      await renderAt("/", null);
      expect(screen.queryByRole("button", { name: "Menu" })).toBeNull();
    });
  });

  // The header is one row: the player is their initials in a circle, at every width. A
  // screen reader gets the whole name, and nothing else.
  it("shows the initials in a circle, and reads the whole name out", async () => {
    await renderAt("/", { ...sessionWith(["admin"]), profile: { displayName: "Marcus  de la Bell", confirmed: true } });
    const who = screen.getByRole("link", { name: "Marcus de la Bell" });
    expect(who).toHaveAttribute("href", "/me");
    const circle = within(who).getByText("MB");
    expect(circle).toHaveClass("who-circle");
    expect(circle).toHaveAttribute("aria-hidden", "true");
    expect(within(who).getByText("Marcus de la Bell")).toHaveClass("visually-hidden");
    expect(who).not.toHaveAttribute("aria-label");
  });

  it("makes the initials from the email when there is no profile yet", async () => {
    await renderAt("/", { ...sessionWith(["player"]), user: { id: "u1", email: "marcus.bell@example.com" }, profile: null });
    const who = screen.getByRole("link", { name: "marcus.bell@example.com" });
    expect(within(who).getByText("MB")).toHaveClass("who-circle");
  });

  it("marks the circle as the page the player is on when the profile is open", async () => {
    await renderAt("/me", sessionWith(["player"]), { profiles });
    expect(link("Sam")).toHaveAttribute("aria-current", "page");
    expect(link("Meetup")).not.toHaveAttribute("aria-current");
  });

  // A new account can only reach its profile: links would all lead back there.
  it.each([
    ["on the made-up name", { displayName: "Player u1", confirmed: false }],
    ["with a name from Google it has not checked", { displayName: "Gina Okafor", confirmed: false }],
  ])("offers a new account %s no links, and does not call it by that name", async (_, profile) => {
    await renderAt("/me", { ...sessionWith(["admin"]), profile });
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(screen.queryByRole("link", { name: profile.displayName })).toBeNull();
    // The club's name still leads home, which is the profile until it is saved.
    expect(link("ROOKWOOD CHESS CLUB")).toHaveAttribute("href", "/");
  });

  it("shows the links once the profile is saved", async () => {
    const fake = await renderAt("/me", { ...sessionWith(["player"]), profile: { displayName: "Player u1", confirmed: false } });
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    act(() => fake.emit(sessionWith(["player"])));
    expect(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "Sam" })).toHaveAttribute("href", "/me");
  });

  // Sign out moved to the foot of the profile, where a thumb does not land on it by accident.
  it("has no Sign out in the header", async () => {
    await renderAt("/", sessionWith(["admin"]));
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    // The header's one button is the menu's, and Sign out is not in the menu either.
    expect(within(screen.getByRole("banner")).getAllByRole("button").map((button) => button.textContent)).toEqual(["Menu"]);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("lands on /sign-in when the session ends by itself, where the screen says so", async () => {
    const fake = await renderAt("/", sessionWith(["player"]));
    act(() => fake.emit(null, true));
    expect(path()).toBe("/sign-in");
    expect(link("Meetup")).toBeNull();
  });

  it("shows the homepage at / once a player has signed out", async () => {
    const fake = await renderAt("/", sessionWith(["player"]));
    act(() => fake.emit(null));
    expect(path()).toBe("/");
    expect(link("Meetup")).toBeNull();
    expect(link("Sign in / Sign up")).toBeInTheDocument();
  });

  it("lands on /sign-in when a player signs out from another page", async () => {
    const fake = await renderAt("/season", sessionWith(["player"]));
    act(() => fake.emit(null));
    expect(path()).toBe("/sign-in");
  });

  it("follows a sign-in that happens after load", async () => {
    const fake = await renderAt("/sign-in", null);
    act(() => fake.emit(sessionWith(["organizer"])));
    expect(path()).toBe("/");
    expect(link("Organize")).toBeInTheDocument();
  });
});

// The layout does these for every screen (lib/usePage.ts, which has the fuller tests).
describe("the page's title, and where focus goes", () => {
  it("titles the homepage with the club's name once, not twice", async () => {
    await renderAt("/", null);
    expect(document.title).toBe("Rookwood Chess Club");
  });

  it("titles a page from its heading", async () => {
    await renderAt("/privacy", null);
    expect(document.title).toBe("What we keep about you · Rookwood Chess Club");
  });

  it("puts focus on the new page's heading after a link is followed", async () => {
    await renderAt("/no-such-page", null);
    expect(document.title).toBe("Not here · Rookwood Chess Club");
    fireEvent.click(within(screen.getByRole("main")).getByRole("link", { name: "Sign in" }));
    expect(path()).toBe("/sign-in");
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toHaveFocus();
    expect(document.title).toBe("Sign in · Rookwood Chess Club");
  });

  it("leaves focus alone when a signed-out visitor is sent to sign in on arriving", async () => {
    await renderAt("/season", null);
    expect(path()).toBe("/sign-in");
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("starts with a skip link, ahead of the header, that puts focus on the page", async () => {
    await renderAt("/privacy", null);
    const skip = screen.getByRole("link", { name: "Skip to the main content" });
    expect(screen.getAllByRole("link")[0]).toBe(skip);
    fireEvent.click(skip);
    expect(screen.getByRole("main")).toHaveFocus();
    expect(path()).toBe("/privacy");
  });
});

describe("the big screen", () => {
  it("opens for any signed-in member, without the app's header or navigation", async () => {
    await renderAt("/nights/n1/big-screen", sessionWith(["player"]));
    expect(path()).toBe("/nights/n1/big-screen");
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(screen.queryByText("ROOKWOOD CHESS CLUB")).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("stays where it is and says so when the session ends while it is up", async () => {
    const fake = await renderAt("/nights/n1/big-screen", sessionWith(["organizer"]));
    act(() => fake.emit(null));
    expect(path()).toBe("/nights/n1/big-screen");
    expect(screen.getByRole("heading", { level: 1, name: "This screen is signed out" })).toBeInTheDocument();
    // Signing in again, in this tab or another, brings it back without a reload.
    act(() => fake.emit(sessionWith(["organizer"])));
    expect(screen.queryByRole("heading", { level: 1, name: "This screen is signed out" })).toBeNull();
    expect(path()).toBe("/nights/n1/big-screen");
  });

  it("leaves the night's own page with the header it had", async () => {
    await renderAt("/nights/n1", sessionWith(["player"]));
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
  });

  // A ban puts one page in place of every screen but the player's own profile: this one too.
  it("shows a suspended player the suspended page in place of the night, at the same address", async () => {
    const until = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await renderAt("/nights/n1/big-screen", { ...sessionWith(["player"]), suspended: { until } });
    expect(path()).toBe("/nights/n1/big-screen");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Your account is suspended until/);
    expect(screen.getByRole("link", { name: "Your profile and games" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Big screen" })).toBeNull();
  });

  it("opens again for a player whose ban is over", async () => {
    const ended = new Date(Date.now() - 60_000).toISOString();
    await renderAt("/nights/n1/big-screen", { ...sessionWith(["player"]), suspended: { until: ended } });
    expect(path()).toBe("/nights/n1/big-screen");
    expect(screen.queryByText(/Your account is suspended/)).toBeNull();
  });
});
