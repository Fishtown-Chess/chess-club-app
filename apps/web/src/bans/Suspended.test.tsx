import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import { DEMO_CLUB } from "../demo/club";
import { HOW_TO_LEAVE, Suspended } from "./Suspended";

const CONTACT_EMAIL = DEMO_CLUB.contactEmail;

const NOW = new Date("2026-11-16T00:00:00Z");

function renderSuspended(until: string | null) {
  const auth: AuthValue = {
    state: {
      status: "signed-in",
      session: { user: { id: "u-pete", email: "pete@example.com" }, profile: { displayName: "Pete Novak", confirmed: true }, roles: ["player"] },
    },
    refresh: () => Promise.resolve(),
    signOut: vi.fn(() => Promise.resolve()),
  };
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <Suspended until={until} now={() => NOW} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return auth;
}

describe("the suspended page", () => {
  it("says until when, on the club's clock, and what that stops", () => {
    renderSuspended("2026-12-15T05:00:00Z");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your account is suspended until 15 December");
    expect(screen.getByText(/until then you can't say you're coming to a meetup, check in or play/)).toBeInTheDocument();
    expect(screen.getByText("Your games, results and rating stay as they are.")).toBeInTheDocument();
  });

  it("says from the club for a ban until lifted", () => {
    renderSuspended(null);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your account is suspended from the club");
    expect(screen.getByText(/check in or play until it is lifted/)).toBeInTheDocument();
  });

  it("never says why", () => {
    renderSuspended(null);
    expect(screen.queryByText(/reason|because|why/i)).toBeNull();
  });

  it("says how to write to the club", () => {
    renderSuspended(null);
    expect(screen.getByRole("link", { name: CONTACT_EMAIL })).toHaveAttribute("href", `mailto:${CONTACT_EMAIL}`);
  });

  it("links to their own profile and games, and to how to remove their account", () => {
    renderSuspended(null);
    expect(screen.getByRole("link", { name: "Your profile and games" })).toHaveAttribute("href", "/me");
    expect(screen.getByRole("link", { name: "How to remove your account" })).toHaveAttribute("href", HOW_TO_LEAVE);
    expect(HOW_TO_LEAVE).toBe("/privacy#privacy-leave");
    // And the pages anyone can read.
    expect(screen.getByRole("link", { name: "How we play" })).toHaveAttribute("href", "/rules");
  });

  it("lets them sign out", () => {
    const auth = renderSuspended(null);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(auth.signOut).toHaveBeenCalled();
  });
});
