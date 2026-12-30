import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { GOODBYE_PATH } from "../account/account";
import { AuthContext, type AuthValue } from "../auth/auth";
import { Goodbye } from "./Goodbye";

const NOW = new Date("2026-12-30T15:00:00Z");

function show(state: unknown, status: "signed-in" | "signed-out" = "signed-out") {
  const auth: AuthValue = {
    state:
      status === "signed-in"
        ? { status, session: { user: { id: "u1", email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] } }
        : { status, why: "left" },
    refresh: () => Promise.resolve(),
    signOut: vi.fn(() => Promise.resolve()),
  };
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={[{ pathname: GOODBYE_PATH, state }]}>
        <Routes>
          <Route path={GOODBYE_PATH} element={<Goodbye now={() => NOW} />} />
          <Route path="/sign-in" element={<p>The sign-in screen</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return auth;
}

describe("the last screen of Delete my account", () => {
  it("says when the account goes, and that the sign-ups were taken back", () => {
    show({ removeAfter: "2027-01-29T15:00:00Z" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your account will be deleted on 29 January 2027");
    expect(screen.getByText("You're signed out, and your sign-ups for meetups to come have been taken back.")).toBeInTheDocument();
  });

  it("says how to keep it, and that signing in again afterwards makes a new, empty account", () => {
    show({ removeAfter: "2027-01-29T15:00:00Z" });
    expect(screen.getByText("Changed your mind? Sign in before then and choose “Keep my account”.")).toBeInTheDocument();
    expect(screen.getByText("After that, signing in again with the same email or Google account makes a new, empty account.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
    expect(screen.getByRole("link", { name: "What goes and what stays" })).toHaveAttribute("href", "/privacy#privacy-leave");
  });

  it("signs this device out once it is up, for the player who has just asked", () => {
    const auth = show({ removeAfter: "2027-01-29T15:00:00Z" }, "signed-in");
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your account will be deleted on 29 January 2027");
  });

  it("leaves alone someone who signs in again while the page is still open", () => {
    const signOut = vi.fn(() => Promise.resolve());
    const value = (status: "signed-in" | "signed-out"): AuthValue => ({
      state:
        status === "signed-in"
          ? { status, session: { user: { id: "u1", email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles: ["player"] } }
          : { status, why: "left" },
      refresh: () => Promise.resolve(),
      signOut,
    });
    const page = (status: "signed-in" | "signed-out") => (
      <AuthContext.Provider value={value(status)}>
        <MemoryRouter initialEntries={[{ pathname: GOODBYE_PATH, state: { removeAfter: "2027-01-29T15:00:00Z" } }]}>
          <Goodbye now={() => NOW} />
        </MemoryRouter>
      </AuthContext.Provider>
    );
    const view = render(page("signed-in"));
    view.rerender(page("signed-out"));
    view.rerender(page("signed-in"));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("signs nobody out who is signed out already", () => {
    expect(show({ removeAfter: "2027-01-29T15:00:00Z" }).signOut).not.toHaveBeenCalled();
  });

  it.each([null, {}, { removeAfter: 5 }])("goes to sign in, and signs nobody out, when it was not handed a date (%j)", (state) => {
    const auth = show(state, "signed-in");
    expect(screen.getByText("The sign-in screen")).toBeInTheDocument();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});
