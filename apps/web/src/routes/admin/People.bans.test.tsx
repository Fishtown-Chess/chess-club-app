// People's bans: "Ban from the club" on a player's row behind the shared
// sheet, the Banned group with "Lift the ban", and the concerns organizers flagged.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../../auth/auth";
import { BanChangedError, type Ban, type BanStore, type Concern } from "../../bans/bans";
import type { ClubPerson, PeopleStore } from "../../people/people";
import { People } from "./People";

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
// 7 PM in Rookwood on Sunday 15 November 2026.
const NOW = new Date("2026-11-16T00:00:00Z");

const everyone: ClubPerson[] = [
  { userId: "u-marcus", displayName: "Marcus Bell", role: "admin" },
  { userId: "u-priya", displayName: "Priya Raman", role: "organizer" },
  { userId: "u-sofia", displayName: "Sofia Marchetti", role: "player" },
  { userId: "u-pete", displayName: "Pete Novak", role: "player" },
  { userId: "u-ana", displayName: "Ana Lima", role: "player" },
];
const peteBan: Ban = {
  id: "b-pete",
  player: { userId: "u-pete", displayName: "Pete Novak" },
  by: { userId: "u-marcus", displayName: "Marcus Bell" },
  reason: "Shouted at his opponent after the game.",
  rule: "no-harassment",
  startsAt: "2026-11-10T17:00:00Z",
  endsAt: "2026-12-15T05:00:00Z",
  liftedAt: null,
  liftedBy: null,
};
// Ana was banned once before; it ended in October.
const anaBefore: Ban = {
  ...peteBan,
  id: "b-ana",
  player: { userId: "u-ana", displayName: "Ana Lima" },
  reason: "Left without reporting, twice.",
  rule: null,
  startsAt: "2026-09-20T17:00:00Z",
  endsAt: "2026-10-04T04:00:00Z",
};
const concern: Concern = {
  id: "c1",
  player: { userId: "u-ana", displayName: "Ana Lima" },
  by: { userId: "u-priya", displayName: "Priya Raman" },
  note: "Talked over her opponent all night.",
  at: "2026-11-14T23:00:00Z",
};

const peopleStore = (): PeopleStore => ({
  loadPeople: vi.fn(() => Promise.resolve(everyone)),
  setOrganizer: vi.fn(() => Promise.resolve()),
  loadRoleChanges: vi.fn(() => Promise.resolve([])),
});
const banStore = (overrides: Partial<BanStore> = {}) => ({
  loadBans: vi.fn<BanStore["loadBans"]>(() => Promise.resolve([peteBan, anaBefore])),
  loadConcerns: vi.fn<BanStore["loadConcerns"]>(() => Promise.resolve([concern])),
  ban: vi.fn<BanStore["ban"]>(() => Promise.resolve()),
  lift: vi.fn<BanStore["lift"]>(() => Promise.resolve()),
  raiseConcern: vi.fn<BanStore["raiseConcern"]>(() => Promise.resolve()),
  ...overrides,
});

function renderPeople(bans: BanStore, people = peopleStore()) {
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <People people={people} bans={bans} now={() => NOW} />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return people;
}

const rowOf = (name: string) => screen.getAllByText(name).find((element) => element.closest(".people-list"))!.closest("li")!;
const banButton = (name: string) => screen.getByRole("button", { name: `Ban from the club for ${name}` });
const liftButton = (name: string) => screen.getByRole("button", { name: `Lift the ban on ${name}` });
const sheet = () => screen.getByRole("alertdialog");
/** What a button shows on screen: its words without the ones only a screen reader is given. */
const shown = (element: HTMLElement) => {
  const copy = element.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(".visually-hidden").forEach((hidden) => hidden.remove());
  return copy.textContent?.replace(/\s+/g, " ").trim();
};
const listed = (group: string | RegExp) =>
  within(screen.getByRole("list", { name: group }))
    .getAllByRole("listitem")
    .map((row) => row.querySelector(".person bdi")?.textContent);

describe("bans on the admin's people screen", () => {
  afterEach(() => vi.restoreAllMocks());

  it("lists anyone banned in a group of their own, after those who run the night and before the players", async () => {
    renderPeople(banStore());
    await screen.findByRole("button", { name: "Lift the ban on Pete Novak" });
    const groups = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    // What organizers flagged leads while there is any: it is waiting on the admin.
    expect(groups[0]).toMatch(/^Concerns from organizers · \d+$/);
    expect(groups.slice(1, 4)).toEqual(["Runs the meetup · 2", "Banned · 1", "Players · 2"]);
    expect(listed("Banned · 1")).toEqual(["Pete Novak"]);
    // A ban that ended is not in the group.
    expect(listed("Players · 2")).toEqual(["Ana Lima", "Sofia Marchetti"]);
  });

  it("shows who banned them, when, until when, the rule and why, and Lift the ban", async () => {
    renderPeople(banStore());
    await screen.findByRole("button", { name: "Lift the ban on Pete Novak" });
    const row = rowOf("Pete Novak");
    expect(within(row).getByText("Until 15 December")).toHaveClass("label");
    expect(within(row).getByText("Banned by Marcus Bell on 10 November.")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "No harassment, no unwanted comments or attention, no slurs or threats." })).toHaveAttribute(
      "href",
      "/rules#no-harassment",
    );
    expect(within(row).getByText("Shouted at his opponent after the game.")).toBeInTheDocument();
    expect(liftButton("Pete Novak")).toHaveClass("button-quiet");
    // A banned player is not offered a role.
    expect(within(row).queryByRole("button", { name: /Change role/ })).toBeNull();
  });

  it("on a laptop gives a banned player's row the role's column and the ban's, in place of the tag", async () => {
    renderPeople(banStore());
    await screen.findByRole("button", { name: "Lift the ban on Pete Novak" });
    const row = rowOf("Pete Novak");
    expect([...row.querySelectorAll(".wide-only")].map((cell) => cell.textContent)).toEqual(["Player", "Banned until 15 December"]);
    expect(within(row).getByText("Until 15 December")).toHaveClass("phone-only");
  });

  it("says until lifted for a ban with no end", async () => {
    renderPeople(banStore({ loadBans: vi.fn(() => Promise.resolve([{ ...peteBan, endsAt: null }])) }));
    expect(await within(await screen.findByRole("list", { name: "Banned · 1" })).findByText("Until lifted")).toBeInTheDocument();
  });

  it("offers Ban from the club on a player's row only: not an organizer's, not an admin's", async () => {
    renderPeople(banStore());
    await screen.findByRole("button", { name: "Ban from the club for Sofia Marchetti" });
    // One word to the eye, so a row is one line on a phone; the whole of it is the button's name.
    expect(shown(banButton("Sofia Marchetti"))).toBe("Ban");
    expect(banButton("Sofia Marchetti")).toHaveClass("button-quiet");
    expect(within(rowOf("Priya Raman")).queryByRole("button", { name: /from the club/ })).toBeNull();
    expect(within(rowOf("Marcus Bell")).queryByRole("button")).toBeNull();
    expect(screen.getByText(/To ban an organizer, make them a player first\./)).toBeInTheDocument();
  });

  it("asks in the shared sheet, says what a ban does, and writes nothing on the first tap", async () => {
    const bans = banStore();
    renderPeople(bans);
    await screen.findByRole("button", { name: "Ban from the club for Sofia Marchetti" });
    fireEvent.click(banButton("Sofia Marchetti"));
    expect(sheet()).toHaveAccessibleName("Ban Sofia Marchetti from the club?");
    // The description is what a ban does, not every label of the form under it.
    expect(sheet()).toHaveAccessibleDescription(
      "Sofia won't be able to say they're coming, check in or play until the ban ends, and their places on meetups to come are given up. They'll see that their account is suspended and until when, and how to write to the club. They won't see why.",
    );
    expect(within(sheet()).getByRole("radio", { name: "Until a date" })).toBeChecked();
    expect(within(sheet()).getByLabelText("Until")).toHaveValue("2026-12-15");
    expect(within(sheet()).getByLabelText("Until")).toHaveAttribute("min", "2026-11-16");
    expect(within(sheet()).getByLabelText("Why")).toHaveValue("");
    expect(within(sheet()).getByLabelText("Which rule, if one fits")).toHaveValue("");
    expect(within(sheet()).getByText("Only admins read this. 300 characters at most.")).toBeInTheDocument();
    expect(within(sheet()).getAllByRole("button").map(shown)).toEqual(["Ban from the club", "Not now"]);
    expect(bans.ban).not.toHaveBeenCalled();
  });

  it("will not ban without a reason, says so under the field and puts the keyboard there", async () => {
    const bans = banStore();
    renderPeople(bans);
    await screen.findByRole("button", { name: "Ban from the club for Sofia Marchetti" });
    fireEvent.click(banButton("Sofia Marchetti"));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Ban from the club" }));
    expect(within(sheet()).getByRole("alert")).toHaveTextContent("Say why, in a sentence. Only admins will read it.");
    expect(within(sheet()).getByLabelText("Why")).toHaveFocus();
    expect(within(sheet()).getByLabelText("Why")).toHaveAttribute("aria-invalid", "true");
    // The problem goes once the field changes.
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "Rude." } });
    expect(within(sheet()).queryByRole("alert")).toBeNull();
    expect(bans.ban).not.toHaveBeenCalled();
  });

  it("will not ban until a day that has passed", async () => {
    const bans = banStore();
    renderPeople(bans);
    await screen.findByRole("button", { name: "Ban from the club for Sofia Marchetti" });
    fireEvent.click(banButton("Sofia Marchetti"));
    fireEvent.change(within(sheet()).getByLabelText("Until"), { target: { value: "2026-11-15" } });
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "Rude." } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Ban from the club" }));
    expect(within(sheet()).getByRole("alert")).toHaveTextContent("Choose a day after today.");
    expect(within(sheet()).getByLabelText("Until")).toHaveFocus();
    expect(bans.ban).not.toHaveBeenCalled();
  });

  it("bans for 30 days with a reason and a rule, then lists them as banned and puts the keyboard on Lift the ban", async () => {
    const bans = banStore();
    renderPeople(bans);
    await screen.findByRole("button", { name: "Ban from the club for Sofia Marchetti" });
    fireEvent.click(banButton("Sofia Marchetti"));
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "  Took photos of people without asking.  " } });
    fireEvent.change(within(sheet()).getByLabelText("Which rule, if one fits"), { target: { value: "photos-ok" } });
    const sofiaBan: Ban = { ...peteBan, id: "b-sofia", player: { userId: "u-sofia", displayName: "Sofia Marchetti" }, rule: "photos-ok" };
    vi.mocked(bans.loadBans).mockResolvedValue([sofiaBan, peteBan, anaBefore]);
    fireEvent.click(within(sheet()).getByRole("button", { name: "Ban from the club" }));
    expect(bans.ban).toHaveBeenCalledWith({
      userId: "u-sofia",
      // The start of 15 December in Rookwood.
      endsAt: "2026-12-15T05:00:00.000Z",
      reason: "Took photos of people without asking.",
      rule: "photos-ok",
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(await screen.findByRole("list", { name: "Banned · 2" })).toBeInTheDocument();
    expect(listed("Banned · 2")).toEqual(["Pete Novak", "Sofia Marchetti"]);
    await waitFor(() => expect(liftButton("Sofia Marchetti")).toHaveFocus());
  });

  it("bans until lifted", async () => {
    const bans = banStore();
    renderPeople(bans);
    await screen.findByRole("button", { name: "Ban from the club for Sofia Marchetti" });
    fireEvent.click(banButton("Sofia Marchetti"));
    fireEvent.click(within(sheet()).getByRole("radio", { name: "Until an admin lifts it" }));
    expect(within(sheet()).queryByLabelText("Until")).toBeNull();
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "Threatened an organizer." } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Ban from the club" }));
    expect(bans.ban).toHaveBeenCalledWith({ userId: "u-sofia", endsAt: null, reason: "Threatened an organizer.", rule: null });
  });

  it("shows an earlier ban and what organizers flagged about the player, for the admin deciding", async () => {
    renderPeople(banStore());
    await screen.findByRole("button", { name: "Ban from the club for Ana Lima" });
    fireEvent.click(banButton("Ana Lima"));
    const before = within(sheet()).getByRole("region", { name: "Banned before" });
    expect(before).toHaveTextContent("20 September to 4 October");
    expect(before).toHaveTextContent("Left without reporting, twice.");
    const flagged = within(sheet()).getByRole("region", { name: "Concerns from organizers" });
    expect(flagged).toHaveTextContent("Priya Raman, 14 November");
    expect(flagged).toHaveTextContent("Talked over her opponent all night.");
  });

  it("keeps the sheet and what was written when the ban did not save", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const bans = banStore({ ban: vi.fn(() => Promise.reject(new Error("offline"))) });
    renderPeople(bans);
    await screen.findByRole("button", { name: "Ban from the club for Sofia Marchetti" });
    fireEvent.click(banButton("Sofia Marchetti"));
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "Rude." } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Ban from the club" }));
    expect(await within(sheet()).findByRole("alert")).toHaveTextContent("That didn't save. Check your connection and try again.");
    expect(within(sheet()).getByLabelText("Why")).toHaveValue("Rude.");
  });

  it("says the list was out of date when someone else changed it first, and reads it again", async () => {
    const bans = banStore({ ban: vi.fn(() => Promise.reject(new BanChangedError())) });
    renderPeople(bans);
    await screen.findByRole("button", { name: "Ban from the club for Sofia Marchetti" });
    fireEvent.click(banButton("Sofia Marchetti"));
    fireEvent.change(within(sheet()).getByLabelText("Why"), { target: { value: "Rude." } });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Ban from the club" }));
    await waitFor(() => expect(within(rowOf("Sofia Marchetti")).getByRole("alert")).toHaveTextContent("That changed on another phone"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(bans.loadBans).toHaveBeenCalledTimes(2);
  });

  it("asks before lifting a ban, writes nothing on Not now, and lifts it on the second tap", async () => {
    const bans = banStore();
    renderPeople(bans);
    await screen.findByRole("button", { name: "Lift the ban on Pete Novak" });
    liftButton("Pete Novak").focus();
    fireEvent.click(liftButton("Pete Novak"));
    expect(sheet()).toHaveAccessibleName("Lift the ban on Pete Novak?");
    expect(sheet()).toHaveAccessibleDescription(
      "Pete will be able to say they're coming, check in and play again straight away. Places the ban gave up don't come back.",
    );
    fireEvent.click(within(sheet()).getByRole("button", { name: "Not now" }));
    expect(bans.lift).not.toHaveBeenCalled();
    expect(liftButton("Pete Novak")).toHaveFocus();

    vi.mocked(bans.loadBans).mockResolvedValue([{ ...peteBan, liftedAt: "2026-11-16T00:00:00Z" }, anaBefore]);
    fireEvent.click(liftButton("Pete Novak"));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Lift the ban" }));
    expect(bans.lift).toHaveBeenCalledWith("b-pete");
    await waitFor(() => expect(listed("Players · 3")).toContain("Pete Novak"));
    expect(screen.queryByRole("list", { name: /^Banned/ })).toBeNull();
    await waitFor(() => expect(banButton("Pete Novak")).toHaveFocus());
  });

  it("says so on the row when a lift did not go through", async () => {
    const bans = banStore({ lift: vi.fn(() => Promise.reject(new BanChangedError())) });
    renderPeople(bans);
    await screen.findByRole("button", { name: "Lift the ban on Pete Novak" });
    fireEvent.click(liftButton("Pete Novak"));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Lift the ban" }));
    // The list is read again, and the row says so there.
    await waitFor(() => expect(within(rowOf("Pete Novak")).getByRole("alert")).toHaveTextContent("That changed on another phone"));
  });

  it("finds a banned player by name as the admin types, as it does the rest", async () => {
    renderPeople(banStore());
    await screen.findByRole("button", { name: "Lift the ban on Pete Novak" });
    fireEvent.change(screen.getByLabelText("Find a person"), { target: { value: "pete" } });
    expect(listed("Banned · 1")).toEqual(["Pete Novak"]);
    expect(screen.queryByRole("list", { name: /^Players/ })).toBeNull();
  });

  it("lists the concerns organizers flagged, for the admins", async () => {
    renderPeople(banStore());
    const concerns = await screen.findByRole("heading", { name: "Concerns from organizers · 1" });
    const section = concerns.closest("section")!;
    expect(section).toHaveTextContent("About Ana Lima");
    expect(section).toHaveTextContent("Talked over her opponent all night.");
    expect(section).toHaveTextContent("From Priya Raman, 14 November");
    expect(section).toHaveTextContent("Only admins read these. Each is kept for a year.");
  });

  it("says when no concern has been flagged", async () => {
    renderPeople(banStore({ loadConcerns: vi.fn(() => Promise.resolve([])) }));
    expect(await screen.findByText("None flagged. Organizers can flag one under Organize.")).toBeInTheDocument();
  });
});
