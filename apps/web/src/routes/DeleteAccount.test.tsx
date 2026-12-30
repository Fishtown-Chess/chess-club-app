// "Delete my account" at the foot of the profile: who is offered it, what its sheet says and asks
// for, and what going ahead does. The store's own rules are in account/ and demo/account.test.ts.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { DeleteRefusedError, GOODBYE_PATH, type AccountStore } from "../account/account";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import { DEFAULT_WORDING } from "../wording/defaults";
import { DeleteAccount } from "./DeleteAccount";

const NOW = new Date("2026-12-30T15:00:00Z");
const REMOVE_AFTER = "2027-01-29T15:00:00Z";

const session = (extra: Partial<Session> = {}): Session => ({
  user: { id: "u-ellie", email: "ellie.park@example.com" },
  profile: { displayName: "Ellie Park", confirmed: true },
  roles: ["player"],
  ...extra,
});

function fakeAccount(askToDelete: AccountStore["askToDelete"] = () => Promise.resolve({ removeAfter: REMOVE_AFTER })) {
  return { askToDelete: vi.fn(askToDelete), keep: vi.fn(() => Promise.resolve()), loadLeaving: vi.fn(() => Promise.resolve([])) };
}

function Landed() {
  const location = useLocation();
  return <output data-testid="landed">{JSON.stringify({ path: location.pathname, state: location.state as unknown })}</output>;
}

function show(account: AccountStore | null, who: Session = session()) {
  const did: string[] = [];
  const auth: AuthValue = {
    state: { status: "signed-in", session: who },
    refresh: () => Promise.resolve(),
    signOut: vi.fn(() => {
      did.push("signed out");
      return Promise.resolve();
    }),
  };
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={["/me"]}>
        <Routes>
          <Route path="/me" element={<DeleteAccount account={account} displayName="Ellie Park" now={() => NOW} />} />
          <Route path={GOODBYE_PATH} element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return { auth, did };
}

const open = () => fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
const sheet = () => screen.getByRole("alertdialog", { name: "Delete your account?" });
const typeName = (name: string) => fireEvent.change(within(sheet()).getByLabelText("Type your name to confirm"), { target: { value: name } });
const goAhead = () => within(sheet()).getByRole("button", { name: "Delete my account" });

describe("Delete my account", () => {
  it("is one red button for a player, which asks first", () => {
    show(fakeAccount());
    const button = screen.getByRole("button", { name: "Delete my account" });
    expect(button).toHaveClass("button-danger");
    expect(screen.getByText("It asks first. You get 30 days to change your mind.")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("is not offered to an organizer or an admin, who are told who to ask", () => {
    show(fakeAccount(), session({ roles: ["organizer"] }));
    expect(screen.queryByRole("button", { name: "Delete my account" })).toBeNull();
    expect(screen.getByText("Organizers and admins can't delete their own account here. Ask an admin to make you a player first.")).toBeInTheDocument();
  });

  it("is not offered while the player is suspended, and says how to leave all the same", () => {
    show(fakeAccount(), session({ suspended: { until: null } }));
    expect(screen.queryByRole("button", { name: "Delete my account" })).toBeNull();
    expect(screen.getByText(/^You can't delete your account here while it is suspended\. To leave, write to the club/)).toBeInTheDocument();
  });

  it("is not there at all in a build with no backend", () => {
    show(null);
    expect(screen.queryByRole("button", { name: "Delete my account" })).toBeNull();
  });

  it("says in the sheet what happens, and what goes and what stays in the privacy page's words", () => {
    show(fakeAccount());
    open();
    expect(within(sheet()).getByText(/You'll be signed out, and your sign-ups for meetups to come are taken back\. Your account is deleted 30 days from now\./)).toHaveTextContent(
      "Until then you can sign in and keep it; after that it can't be brought back.",
    );
    const goes = within(sheet()).getByRole("list", { name: "What goes" });
    expect(within(goes).getAllByRole("listitem").map((item) => item.textContent)).toEqual([...DEFAULT_WORDING.leaving.goes]);
    const stays = within(sheet()).getByRole("list", { name: "What stays" });
    expect(within(stays).getAllByRole("listitem").map((item) => item.textContent)).toEqual([...DEFAULT_WORDING.leaving.stays]);
  });

  it("waits for the player's name, typed as it is on the profile", () => {
    show(fakeAccount());
    open();
    expect(within(sheet()).getByText("As it is on your profile: Ellie Park")).toBeInTheDocument();
    expect(goAhead()).toBeDisabled();
    typeName("Ellie");
    expect(goAhead()).toBeDisabled();
    typeName("Ellie Park");
    expect(goAhead()).toBeEnabled();
  });

  it("asks with the name, then lands on the goodbye page with the date, which does the signing out", async () => {
    const account = fakeAccount();
    const { did } = show(account);
    open();
    typeName(" Ellie Park ");
    await act(async () => {
      fireEvent.click(goAhead());
      await Promise.resolve();
    });
    expect(account.askToDelete).toHaveBeenCalledWith("Ellie Park");
    expect(JSON.parse(screen.getByTestId("landed").textContent ?? "")).toEqual({ path: GOODBYE_PATH, state: { removeAfter: REMOVE_AFTER } });
    // Signed out on the profile, the guard would send the tab to sign in.
    expect(did).toEqual([]);
  });

  it("holds both buttons while the request is on its way", async () => {
    let finish: (value: { removeAfter: string }) => void = () => {};
    show(fakeAccount(() => new Promise((resolve) => (finish = resolve))));
    open();
    typeName("Ellie Park");
    fireEvent.click(goAhead());
    expect(within(sheet()).getByRole("button", { name: "Deleting" })).toBeDisabled();
    expect(within(sheet()).getByRole("button", { name: "Not now" })).toBeDisabled();
    await act(async () => {
      finish({ removeAfter: REMOVE_AFTER });
      await Promise.resolve();
    });
  });

  it.each([
    ["in-meetup", "You're in a meetup that is still open. Leave it, or wait until it closes, then delete your account."],
    ["staff", "An organizer or an admin can't delete their own account. Ask an admin to make you a player first."],
    ["suspended", "Your account is suspended, so it can't be deleted here. Write to the club to leave."],
    ["name", "That isn't the name on your account. Reload the page and try again."],
  ] as const)("says what the database said when it refuses (%s), signs nobody out, and frees the button", async (why, words) => {
    const { did } = show(fakeAccount(() => Promise.reject(new DeleteRefusedError(why))));
    open();
    typeName("Ellie Park");
    await act(async () => {
      fireEvent.click(goAhead());
      await Promise.resolve();
    });
    expect(within(sheet()).getByRole("alert")).toHaveTextContent(words);
    expect(goAhead()).toBeEnabled();
    expect(did).toEqual([]);
    expect(screen.queryByTestId("landed")).toBeNull();
  });

  it("says it did not go through when the request fails, and stays on the profile", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { did } = show(fakeAccount(() => Promise.reject(new Error("offline"))));
    open();
    typeName("Ellie Park");
    await act(async () => {
      fireEvent.click(goAhead());
      await Promise.resolve();
    });
    expect(within(sheet()).getByRole("alert")).toHaveTextContent("That didn't go through. Check your connection and try again.");
    expect(did).toEqual([]);
  });

  it("forgets what was typed when the player says not now", () => {
    const account = fakeAccount();
    show(account);
    open();
    typeName("Ellie Park");
    fireEvent.click(within(sheet()).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    open();
    expect(within(sheet()).getByLabelText("Type your name to confirm")).toHaveValue("");
    expect(account.askToDelete).not.toHaveBeenCalled();
  });
});
