// What "Delete my account" does to the app around the player: the button at the foot of the profile,
// the goodbye page anyone can read, and, signed in again, one page in place of every screen until
// the account is kept. The pages' own words are in account/Leaving.test.tsx and routes/Goodbye.test.tsx.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { App } from "./App";
import type { AccountStore } from "./account/account";
import type { Session, SessionSource } from "./auth/auth";
import type { ProfileStore } from "./profile/profile";

const REMOVE_AFTER = new Date(Date.now() + 30 * 86_400_000).toISOString();

const member: Session = { user: { id: "u1", email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] };
const marked: Session = { ...member, leaving: { removeAfter: REMOVE_AFTER } };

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

/** A session source whose session the test can change, as keeping the account does. */
function changing(first: Session | null) {
  let session = first;
  let tell: (session: Session | null, ended?: boolean) => void = () => {};
  const source: SessionSource = {
    load: () => Promise.resolve(session),
    subscribe: (onChange) => {
      tell = onChange;
      return () => {};
    },
    refresh: () => Promise.resolve(session),
    signOut: () => {
      session = null;
      tell(null);
      return Promise.resolve();
    },
  };
  return { source, set: (next: Session | null) => (session = next) };
}

async function renderAt(path: string, source: SessionSource, account: AccountStore | null) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App source={source} profiles={profiles} account={account} />
      <Where />
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
}

const account = (parts: Partial<AccountStore> = {}): AccountStore => ({
  askToDelete: () => Promise.resolve({ removeAfter: REMOVE_AFTER }),
  keep: () => Promise.resolve(),
  loadLeaving: () => Promise.resolve([]),
  ...parts,
});

describe("a player who asked for their account to be deleted", () => {
  it.each(["/", "/me", "/season", "/nights/n1", "/roster", "/organize", "/admin/people"])("sees the one page at %s, with nothing else to tap", async (path) => {
    await renderAt(path, changing(marked).source, account());
    expect(screen.getByTestId("path").textContent).toBe(path);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Your account will be deleted on \d{1,2} [A-Z][a-z]+/);
    expect(screen.getByRole("button", { name: "Keep my account" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
  });

  it("still opens the pages anyone can read", async () => {
    await renderAt("/privacy", changing(marked).source, account());
    expect(screen.getByRole("heading", { level: 1, name: "What we keep about you" })).toBeInTheDocument();
  });

  it("gets the app back on keeping the account", async () => {
    const session = changing(marked);
    const keep = vi.fn(() => {
      session.set(member);
      return Promise.resolve();
    });
    await renderAt("/me", session.source, account({ keep }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Keep my account" }));
      await Promise.resolve();
    });
    expect(keep).toHaveBeenCalled();
    expect(await screen.findByRole("heading", { level: 1, name: "Sam" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
  });
});

describe("Delete my account, from the profile", () => {
  it("is the last thing on the profile, under Sign out", async () => {
    await renderAt("/me", changing(member).source, account());
    await screen.findByRole("heading", { level: 1, name: "Sam" });
    const buttons = screen.getAllByRole("button").map((button) => button.textContent);
    expect(buttons.slice(-2)).toEqual(["Sign out", "Delete my account"]);
  });

  it("ends signed out on the goodbye page, which says the date", async () => {
    const session = changing(member);
    await renderAt("/me", session.source, account());
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account" }));
    fireEvent.change(screen.getByLabelText("Type your name to confirm"), { target: { value: "Sam" } });
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Delete my account" }).at(-1)!);
      await Promise.resolve();
    });
    await act(() => Promise.resolve());
    expect(screen.getByTestId("path").textContent).toBe("/goodbye");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Your account will be deleted on /);
    expect(screen.getByText(/signing in again with the same email or Google account makes a new, empty account/)).toBeInTheDocument();
    // Signed out: the header offers the way in, and nothing of the app.
    expect(screen.getByRole("link", { name: "Sign in / Sign up" })).toBeInTheDocument();
  });

  it("sends someone signed in who opens the goodbye page by its address back into the app", async () => {
    await renderAt("/goodbye", changing(member).source, account());
    expect(screen.getByTestId("path").textContent).toBe("/");
  });
});
