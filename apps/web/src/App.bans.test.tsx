// What a ban does to the app around the player: the suspended page in place
// of every screen but their own profile, a header with nothing to tap, and the organizer's page for
// flagging a concern. The page's words are in bans/Suspended.test.tsx.
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { App } from "./App";
import type { Session, SessionSource } from "./auth/auth";
import type { Role } from "./auth/roles";
import type { BanStore } from "./bans/bans";
import type { OrganizerStore } from "./organize/organize";
import type { ProfileStore } from "./profile/profile";

const sessionWith = (roles: Role[], suspended?: Session["suspended"]): Session => ({
  user: { id: "u1", email: "sam@example.com" },
  profile: { displayName: "Sam", confirmed: true },
  roles,
  ...(suspended ? { suspended } : {}),
});

const source = (session: Session): SessionSource => ({
  load: () => Promise.resolve(session),
  subscribe: () => () => {},
  refresh: () => Promise.resolve(session),
  signOut: () => Promise.resolve(),
});

const profiles: ProfileStore = {
  load: () => Promise.resolve({ displayName: "Sam", rating: null, ratingSource: null, ratingHidden: false, confirmed: true }),
  save: () => Promise.resolve(),
  agree: () => Promise.resolve(),
  loadRating: () => Promise.resolve({ rating: 400, gamesPlayed: 0, provisional: true, recent: [] }),
  loadHistory: () => Promise.resolve({ games: [], total: 0, seasons: [] }),
};

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

async function renderAt(path: string, session: Session, backend: { organize?: OrganizerStore; bans?: BanStore } = {}) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App source={source(session)} profiles={profiles} {...backend} />
      <Where />
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
}

// A month from now, so the ban is in force whenever this runs.
const until = new Date(Date.now() + 30 * 86_400_000).toISOString();

describe("a suspended player", () => {
  it.each(["/", "/season", "/nights/n1", "/welcome", "/organize", "/admin/people"])("sees the suspended page at %s, with nothing else to tap", async (path) => {
    await renderAt(path, sessionWith(["player"], { until }));
    expect(screen.getByTestId("path").textContent).toBe(path);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Your account is suspended until \d{1,2} [A-Z][a-z]+/);
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
  });

  it("says from the club for a ban until lifted", async () => {
    await renderAt("/", sessionWith(["player"], { until: null }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your account is suspended from the club");
  });

  it("still opens their own profile and games", async () => {
    await renderAt("/me", sessionWith(["player"], { until: null }));
    // The profile is headed with the player's name.
    expect(await screen.findByRole("heading", { level: 1, name: "Sam" })).toBeInTheDocument();
    expect(screen.queryByText(/Your account is suspended/)).toBeNull();
  });

  it("still opens the pages anyone can read", async () => {
    await renderAt("/privacy", sessionWith(["player"], { until: null }));
    expect(screen.getByRole("heading", { level: 1, name: "What we keep about you" })).toBeInTheDocument();
  });

  it("is let back in once the ban's date has passed, whatever the session still says", async () => {
    await renderAt("/", sessionWith(["player"], { until: new Date(Date.now() - 60_000).toISOString() }));
    expect(screen.queryByText(/Your account is suspended/)).toBeNull();
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
  });

  it("is not a player with no ban", async () => {
    await renderAt("/", sessionWith(["player"]));
    expect(screen.queryByText(/Your account is suspended/)).toBeNull();
  });
});

describe("flagging a concern", () => {
  const organize = { findMembers: () => Promise.resolve([]) } as unknown as OrganizerStore;
  const bans = { raiseConcern: () => Promise.resolve() } as unknown as BanStore;

  it("is under Organize for an organizer", async () => {
    await renderAt("/organize/concern", sessionWith(["organizer"]), { organize, bans });
    expect(screen.getByRole("heading", { level: 1, name: "Flag a concern" })).toBeInTheDocument();
  });

  it("is not for a player", async () => {
    await renderAt("/organize/concern", sessionWith(["player"]), { organize, bans });
    expect(screen.getByTestId("path").textContent).toBe("/");
  });
});
