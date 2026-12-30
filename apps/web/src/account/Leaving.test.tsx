import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import type { AccountStore } from "./account";
import { Leaving } from "./Leaving";

const NOW = new Date("2026-12-30T15:00:00Z");
const REMOVE_AFTER = "2027-01-29T15:00:00Z";

function show(keep: AccountStore["keep"] = () => Promise.resolve()) {
  const did: string[] = [];
  const account: AccountStore = {
    askToDelete: () => Promise.reject(new Error("not here")),
    keep: vi.fn(async () => {
      await keep();
      did.push("kept");
    }),
    loadLeaving: () => Promise.resolve([]),
  };
  const auth: AuthValue = {
    state: {
      status: "signed-in",
      session: { user: { id: "u-ellie", email: "ellie.park@example.com" }, profile: { displayName: "Ellie Park", confirmed: true }, roles: ["player"], leaving: { removeAfter: REMOVE_AFTER } },
    },
    refresh: vi.fn(() => {
      did.push("session read again");
      return Promise.resolve();
    }),
    signOut: vi.fn(() => Promise.resolve()),
  };
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <Leaving account={account} removeAfter={REMOVE_AFTER} now={() => NOW} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return { auth, account, did };
}

describe("the page a player sees when they sign in again after Delete my account", () => {
  it("says the day the account goes, on the club's clock, and that it can be kept until then", () => {
    show();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your account will be deleted on 29 January 2027");
    expect(screen.getByText("You asked for it to be deleted. Until 29 January 2027 nothing more is removed, and you can keep it.")).toBeInTheDocument();
  });

  it("says what keeping it brings back and what it does not", () => {
    show();
    expect(screen.getByText(/^Keep it and your games, results and rating are as you left them\./)).toHaveTextContent(
      "Your sign-ups for meetups were taken back, so say you're coming again.",
    );
  });

  it("says that signing in again once it is gone makes a new, empty account", () => {
    show();
    expect(screen.getByText(/^Leave it and it goes on 29 January 2027\./)).toHaveTextContent(
      "After that, signing in again with the same email or Google account makes a new, empty account.",
    );
  });

  it("keeps the account, then reads the session again so the app comes back", async () => {
    const { did } = show();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Keep my account" }));
      await Promise.resolve();
    });
    expect(did).toEqual(["kept", "session read again"]);
  });

  it("says so and frees the button when keeping fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { auth } = show(() => Promise.reject(new Error("offline")));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Keep my account" }));
      await Promise.resolve();
    });
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't keep your account just now. Check your connection and try again.");
    expect(screen.getByRole("button", { name: "Keep my account" })).toBeEnabled();
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it("links to what goes and what stays, and lets them sign out again", () => {
    const { auth } = show();
    expect(screen.getByRole("link", { name: "What goes and what stays" })).toHaveAttribute("href", "/privacy#privacy-leave");
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(auth.signOut).toHaveBeenCalled();
  });
});
