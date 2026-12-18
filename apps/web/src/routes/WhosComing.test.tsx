import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { onALaptop, onAPhone } from "../test-widths";
import { WhosComing, type ComingList } from "./WhosComing";

const person = (userId: string, displayName: string, rating: number | null = null) => ({ userId, displayName, rating });

const HERE: ComingList = { title: "Here", people: [person("u1", "Dmitri Volkov", 1508), person("u2", "Jamal Carter", 1270)] };
const COMING: ComingList = { title: "Coming", people: [person("u3", "Ellie Park"), person("u4", "Aisha Rahman", 846), person("u5", "Diego Alvarez", 1047)] };
const WAITING: ComingList = { title: "Waiting", people: [person("u6", "Ravi Patel", 522)] };

function show(lists: readonly ComingList[], sittingOut = new Map<string, number>()) {
  return render(
    <MemoryRouter>
      <main>
        <WhosComing lists={lists} me="u3" sittingOut={sittingOut} />
      </main>
    </MemoryRouter>,
  );
}

const names = (region: HTMLElement) => within(region).getAllByRole("listitem").map((item) => item.textContent);

describe("who is coming, on a phone", () => {
  beforeEach(onAPhone);

  it("is one row with the counts, and no list of names on the page", () => {
    show([HERE, COMING, WAITING]);
    const row = screen.getByRole("button", { name: "Who's coming: 2 here 3 coming · 1 waiting" });
    expect(row).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens a tray with a part for each list, starting on the first, with each name a link to that player's card", () => {
    show([HERE, COMING, WAITING]);
    fireEvent.click(screen.getByRole("button", { name: /^Who's coming/ }));
    const tray = screen.getByRole("dialog", { name: "Who's coming" });
    expect(screen.getByRole("heading", { name: "Who's coming" })).toHaveFocus();
    expect(within(tray).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Here 2", "Coming 3", "Waiting 1"]);
    // A person's initials are drawn by the stylesheet, so a row's text is the name, once.
    expect(names(within(tray).getByRole("region", { name: "Here" }))).toEqual(["Dmitri Volkov (1508)", "Jamal Carter (1270)"]);
    expect(within(tray).getByRole("link", { name: "Dmitri Volkov (1508)" })).toHaveAttribute("href", "/players/u1");
  });

  it("shows another list on a tap, marks the player's own row, and says who is sitting out", () => {
    show([HERE, COMING, WAITING], new Map([["u4", 2]]));
    fireEvent.click(screen.getByRole("button", { name: /^Who's coming/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Coming 3" }));
    expect(screen.queryByRole("region", { name: "Here" })).toBeNull();
    expect(names(screen.getByRole("region", { name: "Coming" }))).toEqual(["Ellie Park (you)", "Aisha Rahman (846) · Sitting out round 2", "Diego Alvarez (1047)"]);
  });

  it("closes with the button at its top, and gives the keyboard back to the row", () => {
    show([HERE, COMING]);
    const row = screen.getByRole("button", { name: /^Who's coming/ });
    row.focus();
    fireEvent.click(row);
    const tray = screen.getByRole("dialog", { name: "Who's coming" });
    // Close is the tray's first control, at its top: the bottom edge of a phone is the browser's.
    expect(within(tray).getAllByRole("button")[0]).toHaveTextContent("Close");
    fireEvent.click(within(tray).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(row).toHaveFocus();
  });

  it("closes on Escape", () => {
    show([HERE, COMING]);
    fireEvent.click(screen.getByRole("button", { name: /^Who's coming/ }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("with one list has no parts to choose between: the row says its count, and the tray is the list", () => {
    show([HERE]);
    fireEvent.click(screen.getByRole("button", { name: "Who's coming: 2 here" }));
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(names(screen.getByRole("region", { name: "Here" }))).toHaveLength(2);
  });

  it("draws nothing for a night with no lists", () => {
    const { container } = show([]);
    expect(container.querySelector("main")).toBeEmptyDOMElement();
  });
});

describe("who is coming, on a laptop", () => {
  beforeEach(onALaptop);

  it("has every list open in a panel beside the night, and no row to open them", () => {
    show([HERE, COMING, WAITING]);
    const panel = screen.getByRole("complementary", { name: "Who's coming" });
    expect(within(panel).getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["Here · 2", "Coming · 3", "Waiting · 1"]);
    expect(names(within(panel).getByRole("region", { name: "Waiting" }))).toEqual(["Ravi Patel (522)"]);
    expect(screen.queryByRole("button", { name: /^Who's coming/ })).toBeNull();
  });

  // A long list: 27 names ran well past the bottom of the window.
  const crowd = (count: number): ComingList => ({
    title: "Coming",
    people: Array.from({ length: count }, (_, at) => person(`c${at + 1}`, `Player ${at + 1}`)),
  });

  it("shows a long list's first five names, and the rest on a tap", () => {
    show([crowd(27)]);
    const coming = within(screen.getByRole("complementary", { name: "Who's coming" })).getByRole("region", { name: "Coming" });
    // The heading counts everyone, shown or not.
    expect(within(coming).getByRole("heading")).toHaveTextContent("Coming · 27");
    expect(names(coming)).toEqual(Array.from({ length: 5 }, (_, at) => `Player ${at + 1}`));
    const more = within(coming).getByRole("button", { name: "Show all 27" });
    expect(more).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(more);
    expect(names(coming)).toHaveLength(27);
    const fewer = within(coming).getByRole("button", { name: "Show fewer" });
    expect(fewer).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(fewer);
    expect(names(coming)).toHaveLength(5);
  });

  it("keeps every name in the page, for a printed sheet", () => {
    show([crowd(27)]);
    const coming = within(screen.getByRole("complementary", { name: "Who's coming" })).getByRole("region", { name: "Coming" });
    expect(within(coming).getAllByRole("listitem", { hidden: true })).toHaveLength(27);
  });

  it("leaves a list of six whole, since the button would hide one name and take its row", () => {
    show([crowd(6)]);
    const panel = screen.getByRole("complementary", { name: "Who's coming" });
    expect(names(panel)).toHaveLength(6);
    expect(within(panel).queryByRole("button")).toBeNull();
    // Seven is the first that is shortened: five, and two behind the button.
    cleanup();
    show([crowd(7)]);
    expect(names(screen.getByRole("complementary", { name: "Who's coming" }))).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Show all 7" })).toBeInTheDocument();
  });

  it("shortens each list on its own", () => {
    show([HERE, crowd(20), WAITING]);
    const panel = screen.getByRole("complementary", { name: "Who's coming" });
    expect(names(within(panel).getByRole("region", { name: "Here" }))).toHaveLength(2);
    expect(names(within(panel).getByRole("region", { name: "Coming" }))).toHaveLength(5);
    expect(within(panel).getAllByRole("button").map((button) => button.textContent)).toEqual(["Show all 20"]);
  });
});

describe("who is coming, in a phone's tray", () => {
  beforeEach(onAPhone);

  it("shows a long list whole: the tray is what the tap opened", () => {
    show([{ title: "Coming", people: Array.from({ length: 27 }, (_, at) => person(`c${at + 1}`, `Player ${at + 1}`)) }]);
    fireEvent.click(screen.getByRole("button", { name: /^Who's coming/ }));
    const tray = screen.getByRole("dialog", { name: "Who's coming" });
    expect(names(tray)).toHaveLength(27);
    expect(within(tray).queryByRole("button", { name: /^Show/ })).toBeNull();
  });
});
