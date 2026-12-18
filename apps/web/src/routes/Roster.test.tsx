// The roster's screen: everyone by name, each name opening a card, and the
// club rating at the end of the row.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { AuthContext, type AuthValue } from "../auth/auth";
import type { RosterMember, RosterStore } from "../roster/roster";
import { Roster } from "./Roster";

const ME = "u-bo";
const auth: AuthValue = {
  state: { status: "signed-in", session: { user: { id: ME, email: "bo.li@example.com" }, profile: { displayName: "Bo Li", confirmed: true }, roles: ["player"] } },
  refresh: () => Promise.resolve(),
  signOut: () => Promise.resolve(),
};

const MEMBERS: RosterMember[] = [
  { userId: "u-cy", displayName: "Cy Moss", rating: null, ratingHidden: true },
  { userId: ME, displayName: "Bo Li", rating: 1210, ratingHidden: false },
  { userId: "u-di", displayName: "Di Novak", rating: null, ratingHidden: false },
  { userId: "u-ada", displayName: "Ada Park", rating: 1490, ratingHidden: false },
];

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}

function show(roster: RosterStore | null, at = "/roster") {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AuthContext.Provider value={auth}>
        <Roster roster={roster} />
        <Where />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const storeOf = (members: RosterMember[]): RosterStore => ({ loadRoster: vi.fn(() => Promise.resolve(members)) });
const rows = () => within(screen.getByRole("list")).getAllByRole("listitem");
/** The names down the list, as the links say them. */
const names = () => within(screen.getByRole("list")).getAllByRole("link").map((link) => link.textContent);
const order = () => within(screen.getByRole("group", { name: "Order by" }));

afterEach(cleanup);

describe("the roster", () => {
  it("lists everyone by name, says how many, and opens a card from each name", async () => {
    show(storeOf(MEMBERS));
    expect(await screen.findByText("4 members. Tap a name for that player's card.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Roster" })).toBeInTheDocument();
    expect(within(screen.getByRole("list")).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Ada Park", "/players/u-ada"],
      ["Bo Li", "/players/u-bo"],
      ["Cy Moss", "/players/u-cy"],
      ["Di Novak", "/players/u-di"],
    ]);
  });

  it("marks the viewer's own row, outside the link", async () => {
    show(storeOf(MEMBERS));
    await screen.findByRole("list");
    expect(rows()[1]).toHaveTextContent("Bo Li (you)");
    expect(screen.getByRole("link", { name: "Bo Li" })).toBeInTheDocument();
    expect(rows()[0]).not.toHaveTextContent("(you)");
  });

  it("ends a row with the rating, read out as one, in the figures that line up", async () => {
    show(storeOf(MEMBERS));
    await screen.findByRole("list");
    const shown = within(rows()[0]!).getByText("1490");
    expect(shown).toHaveAttribute("aria-hidden", "true");
    expect(shown.parentElement).toHaveClass("club-roster-rating");
    expect(shown.parentElement).not.toHaveClass("muted");
    expect(within(rows()[0]!).getByText("rated 1490")).toHaveClass("visually-hidden");
  });

  it("says a hidden rating is hidden, quietly, and says nothing for a member with none yet", async () => {
    show(storeOf(MEMBERS));
    await screen.findByRole("list");
    expect(within(rows()[2]!).getByText("Hidden").parentElement).toHaveClass("club-roster-rating", "muted");
    expect(within(rows()[2]!).getByText("rating hidden")).toHaveClass("visually-hidden");
    expect(rows()[3]!.querySelector(".club-roster-rating")).toBeNull();
    expect(rows()[3]).toHaveTextContent(/^Di Novak$/);
  });

  it("counts one member in the singular", async () => {
    show(storeOf([MEMBERS[1]!]));
    expect(await screen.findByText("1 member. Tap a name for that player's card.")).toBeInTheDocument();
  });

  it("says who will turn up when nobody has", async () => {
    show(storeOf([]));
    expect(await screen.findByText("Nobody yet. When someone signs in and saves their name, they show up here.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("says so when the roster can't be fetched", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    show({ loadRoster: () => Promise.reject(new Error("offline")) });
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't fetch that. Check your connection and reload.");
    expect(screen.getByRole("heading", { level: 1, name: "Roster" })).toBeInTheDocument();
    quiet.mockRestore();
  });

  it("shows nothing in a build with no backend", () => {
    show(null);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
  });
});

describe("the roster's order", () => {
  it("opens by name, with the two orders offered and Name marked as the one showing", async () => {
    show(storeOf(MEMBERS));
    await screen.findByRole("list");
    expect(names()).toEqual(["Ada Park", "Bo Li", "Cy Moss", "Di Novak"]);
    expect(order().getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href"), link.getAttribute("aria-current")])).toEqual([
      ["Name", "/roster", "true"],
      ["Rating", "/roster?by=rating", null],
    ]);
    expect(screen.queryByText("Anyone with no rating showing comes after the rest, by name.")).toBeNull();
  });

  it("goes by rating at a tap, the highest first, and says where the rest are", async () => {
    show(storeOf(MEMBERS));
    await screen.findByRole("list");
    fireEvent.click(order().getByRole("link", { name: "Rating" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/roster?by=rating");
    // Ada 1490, Bo 1210, then Cy (hidden) and Di (none yet), by name.
    expect(names()).toEqual(["Ada Park", "Bo Li", "Cy Moss", "Di Novak"]);
    expect(order().getByRole("link", { name: "Rating" })).toHaveAttribute("aria-current", "true");
    expect(order().getByRole("link", { name: "Name" })).not.toHaveAttribute("aria-current");
    expect(screen.getByText("Anyone with no rating showing comes after the rest, by name.")).toHaveClass("small", "muted");
  });

  it("puts a higher rating over an earlier name, and reads the roster once for both orders", async () => {
    const loadRoster = vi.fn<RosterStore["loadRoster"]>(() =>
      Promise.resolve([
        { userId: "u-ann", displayName: "Ann Abel", rating: 620, ratingHidden: false },
        { userId: "u-zed", displayName: "Zed Young", rating: 1800, ratingHidden: false },
        { userId: "u-mo", displayName: "Mo Hale", rating: 1100, ratingHidden: false },
      ]),
    );
    show({ loadRoster }, "/roster?by=rating");
    await screen.findByRole("list");
    expect(names()).toEqual(["Zed Young", "Mo Hale", "Ann Abel"]);
    // Everyone has a rating showing, so there is nothing to explain.
    expect(screen.queryByText("Anyone with no rating showing comes after the rest, by name.")).toBeNull();
    fireEvent.click(order().getByRole("link", { name: "Name" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/roster$/);
    expect(names()).toEqual(["Ann Abel", "Mo Hale", "Zed Young"]);
    expect(loadRoster).toHaveBeenCalledTimes(1);
  });

  it("has no order to choose while there is nobody to order", async () => {
    show(storeOf([]));
    await screen.findByText(/^Nobody yet\./);
    expect(screen.queryByRole("group", { name: "Order by" })).toBeNull();
  });
});

describe("finding a member", () => {
  const find = () => screen.getByRole("searchbox", { name: "Find a member" });

  it("narrows the names as they are typed, whatever the capitals, and brings them back when cleared", async () => {
    show(storeOf(MEMBERS));
    await screen.findByRole("list");
    fireEvent.change(find(), { target: { value: "pa" } });
    expect(names()).toEqual(["Ada Park"]);
    // Anywhere in the name, not only at its start.
    fireEvent.change(find(), { target: { value: " O " } });
    expect(names()).toEqual(["Bo Li", "Cy Moss", "Di Novak"]);
    fireEvent.change(find(), { target: { value: "" } });
    expect(names()).toHaveLength(4);
  });

  it("keeps the order that is showing, and the count of everyone", async () => {
    show(storeOf(MEMBERS), "/roster?order=rating");
    await screen.findByRole("list");
    fireEvent.change(find(), { target: { value: "a" } });
    expect(names()).toEqual(["Ada Park", "Di Novak"]);
    expect(screen.getByText("4 members. Tap a name for that player's card.")).toBeInTheDocument();
  });

  it("says so when nobody has that name, where a screen reader hears it", async () => {
    show(storeOf(MEMBERS));
    await screen.findByRole("list");
    fireEvent.change(find(), { target: { value: "zz" } });
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText("Nobody by that name.")).toHaveAttribute("role", "status");
  });

  it("has no field while there is nobody to find", async () => {
    show(storeOf([]));
    await screen.findByText(/^Nobody yet\./);
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});
