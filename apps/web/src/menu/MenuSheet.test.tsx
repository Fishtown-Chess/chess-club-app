// The menu on a phone: the button, the sheet it opens, and the ways out of it.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import type { Role } from "../auth/roles";
import { Menu } from "./MenuSheet";

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

/** Stands in for the browser's own Back. */
function GoTo({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(to)}>
      Go elsewhere
    </button>
  );
}

function show({ roles = ["player"] as Role[], path = "/", notOnList = false, hasBlog = false } = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <header>
        <Menu name="Ellie Park" roles={roles} notOnList={notOnList} hasBlog={hasBlog} />
      </header>
      <main>
        <GoTo to="/season" />
        <Where />
      </main>
    </MemoryRouter>,
  );
}

const button = () => screen.getByRole("button", { name: /^Menu/ });
const sheet = () => screen.queryByRole("dialog", { name: "Menu" });
const open = () => fireEvent.click(button());
const rows = () => within(sheet()!).getAllByRole("link");
const path = () => screen.getByTestId("path").textContent;
/** The page as the sheet sees it: what is in the body beside the sheet's own layer. */
const page = () => screen.getByTestId("path").closest("body > *");

afterEach(cleanup);

describe("the menu's button", () => {
  it("is three lines for the eye and \"Menu\" in words, and says it opens a dialog", () => {
    show();
    expect(button()).toHaveAccessibleName("Menu");
    expect(button().querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(button()).toHaveAttribute("aria-haspopup", "dialog");
    expect(button()).toHaveAttribute("aria-expanded", "false");
    expect(sheet()).toBeNull();
  });

  it("carries the dot while the player hasn't said they're coming, read after its name", () => {
    show({ notOnList: true });
    expect(button()).toHaveAccessibleName("Menu Action needed");
    expect(within(button()).getByRole("img", { name: "Action needed" })).toHaveClass("nav-dot");
  });
});

describe("the menu, open", () => {
  it("is a dialog named Menu, with the page behind it out of reach and the keyboard at its top", () => {
    show();
    open();
    expect(sheet()).toHaveAttribute("aria-modal", "true");
    expect(within(sheet()!).getByRole("heading", { level: 2, name: "Menu" })).toHaveFocus();
    expect(within(sheet()!).getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(page()).toHaveAttribute("inert");
  });

  it("has Blog after the player's own screens when the club has written a post", () => {
    show({ hasBlog: true });
    open();
    expect(rows().map((row) => row.getAttribute("href"))).toEqual(["/me", "/", "/season", "/roster", "/nights", "/blog"]);
  });

  it("has the player first, by name, with their initials for the eye, then every screen a player has", () => {
    show();
    open();
    expect(rows().map((row) => row.getAttribute("href"))).toEqual(["/me", "/", "/season", "/roster", "/nights"]);
    const who = rows()[0]!;
    expect(who).toHaveAccessibleName("Ellie Park Your profile, rating and games");
    expect(within(who).getByText("EP")).toHaveAttribute("aria-hidden", "true");
    expect(rows()[1]).toHaveAccessibleName("Meetup The next one, and your board on the day");
  });

  it("marks the row for the page the player is on, and no other", () => {
    show({ path: "/roster" });
    open();
    expect(rows().filter((row) => row.getAttribute("aria-current") === "page").map((row) => row.getAttribute("href"))).toEqual(["/roster"]);
  });

  it("marks the player's own row on their profile", () => {
    show({ path: "/me" });
    open();
    expect(rows().filter((row) => row.getAttribute("aria-current") === "page").map((row) => row.getAttribute("href"))).toEqual(["/me"]);
  });

  it("says on the Meetup row that the player hasn't said, with the dot", () => {
    show({ notOnList: true, path: "/season" });
    open();
    expect(rows()[1]).toHaveAccessibleName("Meetup Action needed You haven't said if you're coming");
  });

  it("has nothing for running the club for a player", () => {
    show();
    open();
    expect(within(sheet()!).queryByRole("heading", { name: "Running the club" })).toBeNull();
  });

  it("has Organize for an organizer, under its heading", () => {
    show({ roles: ["organizer"] });
    open();
    const running = within(within(sheet()!).getByRole("list", { name: "Running the club" }));
    expect(running.getAllByRole("link").map((row) => row.getAttribute("href"))).toEqual(["/organize"]);
  });

  it("has People and roles as well for an admin", () => {
    show({ roles: ["admin"], path: "/admin/people" });
    open();
    const running = within(within(sheet()!).getByRole("list", { name: "Running the club" }));
    expect(running.getAllByRole("link").map((row) => [row.getAttribute("href"), row.getAttribute("aria-current")])).toEqual([
      ["/organize", null],
      ["/admin/people", "page"],
    ]);
  });
});

describe("the ways out of the menu", () => {
  it("a row goes there and closes it", () => {
    show();
    open();
    fireEvent.click(within(sheet()!).getByRole("link", { name: /^Roster/ }));
    expect(path()).toBe("/roster");
    expect(sheet()).toBeNull();
    expect(button()).toHaveAttribute("aria-expanded", "false");
  });

  it("the row for the page the player is on closes it too, and gives the keyboard back to the button", () => {
    show({ path: "/roster" });
    button().focus();
    open();
    fireEvent.click(within(sheet()!).getByRole("link", { name: /^Roster/ }));
    expect(path()).toBe("/roster");
    expect(sheet()).toBeNull();
    expect(button()).toHaveFocus();
  });

  it("Close closes it, and the keyboard is back on the button", () => {
    show();
    button().focus();
    open();
    fireEvent.click(within(sheet()!).getByRole("button", { name: "Close" }));
    expect(sheet()).toBeNull();
    expect(button()).toHaveFocus();
    expect(page()).not.toHaveAttribute("inert");
  });

  it("Escape closes it", () => {
    show();
    button().focus();
    open();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(sheet()).toBeNull();
    expect(button()).toHaveFocus();
    expect(path()).toBe("/");
  });

  it("a tap on the dimmed page closes it", () => {
    show();
    open();
    fireEvent.click(document.querySelector(".sheet-dim")!);
    expect(sheet()).toBeNull();
  });

  it("the page changing under it closes it", () => {
    show();
    open();
    // The button is out of reach behind the sheet; the browser's Back is not.
    act(() => screen.getByRole("button", { name: "Go elsewhere", hidden: true }).click());
    expect(path()).toBe("/season");
    expect(sheet()).toBeNull();
  });

  it("Tab from the last control goes round to the first, and back", () => {
    show();
    open();
    const close = within(sheet()!).getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.keyDown(close, { key: "Tab" });
    expect(rows()[0]).toHaveFocus();
    fireEvent.keyDown(rows()[0]!, { key: "Tab", shiftKey: true });
    expect(close).toHaveFocus();
  });
});

describe("turned wide while the menu is open", () => {
  it("closes it, as the links are then a row and the button is gone", () => {
    let onChange: (() => void) | null = null;
    const wide = { matches: false, addEventListener: (_: string, listener: () => void) => (onChange = listener), removeEventListener: vi.fn() };
    vi.stubGlobal("matchMedia", () => wide);
    show();
    open();
    wide.matches = true;
    act(() => onChange?.());
    expect(sheet()).toBeNull();
    expect(wide.removeEventListener).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("stays open for a change that is not to wide", () => {
    let onChange: (() => void) | null = null;
    const wide = { matches: false, addEventListener: (_: string, listener: () => void) => (onChange = listener), removeEventListener: vi.fn() };
    vi.stubGlobal("matchMedia", () => wide);
    show();
    open();
    act(() => onChange?.());
    expect(sheet()).not.toBeNull();
    vi.unstubAllGlobals();
  });
});
