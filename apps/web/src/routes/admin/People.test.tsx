import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../../auth/auth";
import type { ClubPerson, PeopleStore, RoleChange } from "../../people/people";
import { onALaptop, onAPhone } from "../../test-widths";
import { People, STALE_LIST } from "./People";

const session: Session = {
  user: { id: "u-marcus", email: "marcus.bell@example.com" },
  profile: { displayName: "Marcus Bell", confirmed: true },
  roles: ["admin"],
};
const auth: AuthValue = {
  state: { status: "signed-in", session },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};
const NOW = new Date("2026-11-20T18:00:00Z");

// Forty-odd people, as the screen has to handle at phone width.
const crowd: ClubPerson[] = Array.from({ length: 40 }, (_, i) => ({
  userId: `u-${i}`,
  displayName: `Player ${String(i).padStart(2, "0")}`,
  role: "player",
}));
const everyone: ClubPerson[] = [
  { userId: "u-marcus", displayName: "Marcus Bell", role: "admin" },
  { userId: "u-priya", displayName: "Priya Raman", role: "organizer" },
  { userId: "u-sofia", displayName: "Sofia Marchetti", role: "player" },
  ...crowd,
];
const granted: RoleChange = {
  id: 1,
  at: "2026-11-19T23:30:00Z",
  by: { userId: "u-marcus", displayName: "Marcus Bell" },
  who: { userId: "u-priya", displayName: "Priya Raman" },
  from: "player",
  to: "organizer",
};

const mocks = () => ({
  loadPeople: vi.fn<PeopleStore["loadPeople"]>(() => Promise.resolve(everyone)),
  setOrganizer: vi.fn<PeopleStore["setOrganizer"]>(() => Promise.resolve()),
  loadRoleChanges: vi.fn<PeopleStore["loadRoleChanges"]>(() => Promise.resolve([granted])),
});

const store = (overrides: Partial<PeopleStore> = {}): PeopleStore => ({ ...mocks(), ...overrides });

function renderPeople(people: PeopleStore) {
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <People people={people} now={() => NOW} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

const rowOf = (name: string) => screen.getByText(name).closest("li")!;
const changeRole = (name: string) => screen.getByRole("button", { name: `Change role for ${name}` });
const sheet = () => screen.getByRole("alertdialog");

/** What a phone shows of a row: not the cells only a wide screen has. */
const ON_A_PHONE = { ignore: ".wide-only, .wide-only *, script, style" };

describe("the admin's people screen", () => {
  afterEach(() => vi.restoreAllMocks());

  /** The names in a group, by its heading: "Runs the night · 2". */
  const listed = (group: string | RegExp) =>
    within(screen.getByRole("list", { name: group }))
      .getAllByRole("listitem")
      .map((row) => row.querySelector(".person bdi")?.textContent);

  it("opens on the search, then lists who runs the night, with their role, then the players, each group counted", async () => {
    renderPeople(store());
    const search = await screen.findByRole("searchbox", { name: "Find a person" });
    // The search is the first thing under the heading.
    expect(screen.getByRole("heading", { level: 1, name: "People" }).nextElementSibling).toContainElement(search);
    expect(listed("Runs the meetup · 2")).toEqual(["Marcus Bell", "Priya Raman"]);
    expect(listed("Players · 41")).toHaveLength(41);
    expect(listed("Players · 41")[0]).toBe("Player 00");
    expect(within(rowOf("Marcus Bell")).getByText("Admin", ON_A_PHONE)).toHaveClass("label");
    expect(within(rowOf("Priya Raman")).getByText("Organizer", ON_A_PHONE)).toHaveClass("label");
    // A player's row says no role: the group says it.
    expect(within(rowOf("Sofia Marchetti")).queryByText("Player", ON_A_PHONE)).toBeNull();
    expect(screen.getByText(/Making someone an admin isn.t done here/)).toHaveTextContent(
      "Making someone an admin isn't done here. It is rare and deliberate, so it is a change in the database.",
    );
  });

  it("offers a quiet Change role on a player's and an organizer's row, and none on an admin's", async () => {
    renderPeople(store());
    await screen.findByText("Marcus Bell");
    expect(within(rowOf("Marcus Bell")).queryByRole("button")).toBeNull();
    expect(changeRole("Priya Raman")).toHaveClass("button-quiet");
    expect(changeRole("Sofia Marchetti")).toHaveTextContent("Change role");
  });

  it("asks in a sheet, with the page dimmed behind it, and writes nothing on the first tap", async () => {
    const people = mocks();
    renderPeople(people);
    await screen.findByText("Sofia Marchetti");
    fireEvent.click(changeRole("Sofia Marchetti"));
    expect(sheet()).toHaveAccessibleName("Make Sofia Marchetti an organizer?");
    expect(sheet()).toHaveAccessibleDescription(
      "Sofia will be able to check people in, pair rounds, settle results and close meetups. You can take it back here at any time.",
    );
    expect(screen.getByRole("heading", { name: "Make Sofia Marchetti an organizer?" })).toHaveFocus();
    expect(within(sheet()).getAllByRole("button").map((button) => button.textContent)).toEqual(["Make organizer", "Not now"]);
    // The list behind is out of reach while the sheet is up.
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(people.setOrganizer).not.toHaveBeenCalled();
  });

  it("writes nothing when the admin says Not now, or presses Escape, and gives the keyboard back to the row", async () => {
    const people = mocks();
    renderPeople(people);
    await screen.findByText("Sofia Marchetti");
    const sofia = changeRole("Sofia Marchetti");
    sofia.focus();
    fireEvent.click(sofia);
    fireEvent.click(within(sheet()).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(sofia).toHaveFocus();
    fireEvent.click(sofia);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(sofia).toHaveFocus();
    expect(people.setOrganizer).not.toHaveBeenCalled();
  });

  it("finds people by name as the admin types, in both groups, and counts what it found", async () => {
    renderPeople(store());
    await screen.findByText("Marcus Bell");
    fireEvent.change(screen.getByLabelText("Find a person"), { target: { value: "marc" } });
    expect(listed("Runs the meetup · 1")).toEqual(["Marcus Bell"]);
    expect(listed("Players · 1")).toEqual(["Sofia Marchetti"]);
    fireEvent.change(screen.getByLabelText("Find a person"), { target: { value: "player 0" } });
    expect(screen.queryByRole("list", { name: /^Runs the meetup/ })).toBeNull();
    expect(listed("Players · 10")).toHaveLength(10);
    fireEvent.change(screen.getByLabelText("Find a person"), { target: { value: "Liam" } });
    expect(screen.getByText("Nobody by that name has an account.")).toBeInTheDocument();
  });

  it("makes a player an organizer from the sheet, as the signed-in admin, reads the list and the log again, and puts the keyboard on her row", async () => {
    const people = mocks();
    renderPeople(people);
    await screen.findByText("Sofia Marchetti");
    people.loadPeople.mockResolvedValue(everyone.map((p) => (p.userId === "u-sofia" ? { ...p, role: "organizer" } : p)));
    people.loadRoleChanges.mockResolvedValue([
      { ...granted, id: 2, at: "2026-11-20T17:59:00Z", who: { userId: "u-sofia", displayName: "Sofia Marchetti" } },
      granted,
    ]);
    fireEvent.click(changeRole("Sofia Marchetti"));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Make organizer" }));
    expect(people.setOrganizer).toHaveBeenCalledWith("u-sofia", true, "u-marcus");
    expect(await screen.findByText("Marcus Bell made Sofia Marchetti an organizer.")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    // The keyboard first: the page under the sheet is hidden until the sheet's clean-up runs, a
    // tick after it closes, and her row can only take the focus once it is back.
    await waitFor(() => expect(changeRole("Sofia Marchetti")).toHaveFocus());
    expect(listed("Runs the meetup · 3")).toEqual(["Marcus Bell", "Priya Raman", "Sofia Marchetti"]);
    expect(within(rowOf("Sofia Marchetti")).getByText("Organizer", ON_A_PHONE)).toBeInTheDocument();
  });

  it("keeps the list up while it reads it again after a change, never going back to the loading line", async () => {
    const people = mocks();
    renderPeople(people);
    await screen.findByText("Sofia Marchetti");
    let answer = (value: ClubPerson[]) => value as unknown as void;
    people.loadPeople.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    fireEvent.click(changeRole("Sofia Marchetti"));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Make organizer" }));
    await waitFor(() => expect(people.loadPeople).toHaveBeenCalledTimes(2));
    // While it looks, the old list stays, and nothing says it is loading. The page under the sheet
    // is hidden until the sheet's clean-up runs, a tick after it closes, so this waits for that;
    // the read hasn't answered yet, so the list found is the old one.
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(listed("Players · 41")).toContain("Sofia Marchetti"));
    expect(screen.queryByText(/^Loading/)).toBeNull();
    answer(everyone.map((p) => (p.userId === "u-sofia" ? { ...p, role: "organizer" } : p)));
    await waitFor(() => expect(listed("Runs the meetup · 3")).toContain("Sofia Marchetti"));
    await waitFor(() => expect(changeRole("Sofia Marchetti")).toHaveFocus());
  });

  it("keeps the list it had when it can't read it again after a change, says it may be out of date, and puts the keyboard there", async () => {
    const people = mocks();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    renderPeople(people);
    await screen.findByText("Sofia Marchetti");
    people.loadPeople.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(changeRole("Sofia Marchetti"));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Make organizer" }));
    const stale = await screen.findByRole("status");
    expect(stale).toHaveTextContent(STALE_LIST);
    await waitFor(() => expect(stale).toHaveFocus());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(listed("Players · 41")).toContain("Sofia Marchetti");
    expect(error).toHaveBeenCalled();

    // Look again reads it once more, and the line goes once that works.
    people.loadPeople.mockResolvedValue(everyone.map((p) => (p.userId === "u-sofia" ? { ...p, role: "organizer" } : p)));
    fireEvent.click(within(stale).getByRole("button", { name: "Look again" }));
    await waitFor(() => expect(listed("Runs the meetup · 3")).toContain("Sofia Marchetti"));
    expect(screen.queryByText(STALE_LIST)).toBeNull();
  });

  // On a laptop the groups go wide, a row a person with a column for the role and one for a ban.
  // The screen reads no ratings, nights or last visits, so it has no column
  // for them. Whichever of the tag and the cell is not shown is display: none, so each is heard once.
  describe("on a wide screen", () => {
    const cells = (name: string) => [...rowOf(name).querySelectorAll(".wide-only")].map((cell) => cell.textContent);

    it("gives every row its role in a column, and a player's that they are not banned", async () => {
      renderPeople(store());
      await screen.findByText("Marcus Bell");
      expect(cells("Marcus Bell")).toEqual(["Admin", ""]);
      expect(cells("Priya Raman")).toEqual(["Organizer", ""]);
      expect(cells("Sofia Marchetti")).toEqual(["Player", "Not banned"]);
      // The tag that says the role on a phone is the phone's alone.
      expect(within(rowOf("Priya Raman")).getByText("Organizer", { selector: ".person-role" })).toHaveClass("phone-only");
    });

    it("has headings for the eye over the columns, and the groups take the shell's width", async () => {
      renderPeople(store());
      await screen.findByText("Marcus Bell");
      const head = document.querySelector(".wide-head")!;
      expect(head).toHaveAttribute("aria-hidden", "true");
      expect([...head.children].map((cell) => cell.textContent)).toEqual(["Name", "Role", "Ban", ""]);
      expect(head.closest("section")).toHaveClass("tonight", "wide");
      const groups = [...document.querySelectorAll(".people-group")];
      expect(groups.length).toBeGreaterThan(0);
      expect(groups.every((group) => group.classList.contains("goes-wide"))).toBe(true);
    });

    it("hears a role once at each width", async () => {
      onALaptop();
      renderPeople(store());
      await screen.findByText("Marcus Bell");
      const row = rowOf("Priya Raman");
      const heard = () => [...row.querySelectorAll("span")].filter((span) => span.textContent === "Organizer" && getComputedStyle(span).display !== "none");
      expect(heard()).toHaveLength(1);
      expect(heard()[0]).toHaveClass("wide-only");
      onAPhone();
      expect(heard()).toHaveLength(1);
      expect(heard()[0]).toHaveClass("person-role");
    });

    it("still asks before a role changes", async () => {
      onALaptop();
      const people = mocks();
      renderPeople(people);
      fireEvent.click(await screen.findByRole("button", { name: "Change role for Sofia Marchetti" }));
      expect(sheet()).toBeInTheDocument();
      expect(people.setOrganizer).not.toHaveBeenCalled();
    });
  });

  it("says Saving while the change is written, and the sheet can't be left until it is", async () => {
    let finish = () => undefined as void;
    const people = { ...mocks(), setOrganizer: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))) };
    renderPeople(people);
    await screen.findByText("Sofia Marchetti");
    fireEvent.click(changeRole("Sofia Marchetti"));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Make organizer" }));
    expect(await within(sheet()).findByRole("button", { name: "Saving" })).toBeDisabled();
    expect(within(sheet()).getByRole("button", { name: "Not now" })).toBeDisabled();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(sheet()).toBeInTheDocument();
    finish();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("takes organizer back from the sheet", async () => {
    const people = mocks();
    renderPeople(people);
    await screen.findByText("Priya Raman");
    fireEvent.click(changeRole("Priya Raman"));
    expect(sheet()).toHaveAccessibleName("Remove Priya Raman as an organizer?");
    expect(sheet()).toHaveAccessibleDescription(
      "Priya won't be able to check people in, pair rounds, settle results or close meetups any more. You can make Priya an organizer again here at any time.",
    );
    expect(people.setOrganizer).not.toHaveBeenCalled();
    fireEvent.click(within(sheet()).getByRole("button", { name: "Remove organizer" }));
    expect(people.setOrganizer).toHaveBeenCalledWith("u-priya", false, "u-marcus");
  });

  it("says so on the row when a change did not go through, changes nothing, and gives the keyboard back to the row", async () => {
    const people = { ...mocks(), setOrganizer: vi.fn(() => Promise.reject(new Error("The role was not changed"))) };
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderPeople(people);
    await screen.findByText("Sofia Marchetti");
    const sofia = changeRole("Sofia Marchetti");
    sofia.focus();
    fireEvent.click(sofia);
    fireEvent.click(within(sheet()).getByRole("button", { name: "Make organizer" }));
    expect(await within(rowOf("Sofia Marchetti")).findByRole("alert")).toHaveTextContent("That didn't change.");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(sofia).toHaveFocus();
    expect(listed("Players · 41")).toContain("Sofia Marchetti");
    expect(people.loadPeople).toHaveBeenCalledTimes(1);
  });

  it("shows the latest role changes with when they happened", async () => {
    renderPeople(store());
    expect(await screen.findByText("Marcus Bell made Priya Raman an organizer.")).toBeInTheDocument();
    expect(screen.getByText("Thursday, November 19, 6:30 PM")).toBeInTheDocument();
  });

  // The admin's start is gone: the header leads straight here, so the page has
  // no way "back" to it.
  it("has no link back to an admin's start", async () => {
    renderPeople(store());
    await screen.findByText("Marcus Bell");
    expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
  });

  it("says when there have been no role changes", async () => {
    renderPeople(store({ loadRoleChanges: vi.fn(() => Promise.resolve([])) }));
    expect(await screen.findByText("No role changes yet.")).toBeInTheDocument();
  });

  it("says so when the list cannot be fetched", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderPeople(store({ loadPeople: vi.fn(() => Promise.reject(new Error("offline"))) }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't fetch that.");
  });
});
