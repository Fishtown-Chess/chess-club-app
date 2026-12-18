import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { CameBackBoard, CameBackNight, CameBackStore, FirstTimer } from "../../came-back/came-back";
import { NO_ANSWERS } from "../../came-back/heard";
import { onALaptop, onAPhone } from "../../test-widths";
import { CameBack } from "./CameBack";

// Thursday 10 December 2026, at noon in Rookwood.
const NOW = new Date("2026-12-10T17:00:00Z");
const WINTER = { id: "s2", name: "Winter season" };
const AUTUMN = { id: "s1", name: "Autumn season" };

function night(id: string, name: string, startsAt: string, knownBy: string, counts: Partial<CameBackNight>): CameBackNight {
  return { id, name, startsAt, status: "closed", season: WINTER, atRoundOne: 12, came: 12, newPlayers: 0, cameBack: 0, notBack: 0, notKnown: 0, knownBy, heard: NO_ANSWERS, ...counts };
}

function player(eventId: string, name: string, outcome: FirstTimer["outcome"], extra: Partial<FirstTimer> = {}): FirstTimer {
  return { eventId, userId: `${eventId}-${name}`, name, former: false, outcome, backAt: null, knownBy: "2026-12-31T00:00:00Z", heard: null, ...extra };
}

const BOARD: CameBackBoard = {
  nights: [
    // Opened for next week, nobody yet: left off.
    night("w4", "Winter night 4", "2026-12-18T00:00:00Z", "2027-01-15T00:00:00Z", { status: "open", atRoundOne: null, came: 0 }),
    night("w3", "Winter night 3", "2026-12-04T00:00:00Z", "2027-01-01T00:00:00Z", { atRoundOne: 14, came: 15, newPlayers: 3, cameBack: 1, notKnown: 2, heard: { ...NO_ANSWERS, instagram: 1, friend: 1 } }),
    night("w2", "Winter night 2", "2026-11-06T00:00:00Z", "2026-12-04T00:00:00Z", { newPlayers: 4, cameBack: 2, notBack: 2 }),
    night("w1", "Winter night 1", "2026-10-30T00:00:00Z", "2026-11-27T00:00:00Z", { newPlayers: 0 }),
    night("a1", "Autumn meetup 1", "2026-09-04T00:00:00Z", "2026-10-02T00:00:00Z", { season: AUTUMN, newPlayers: 10, cameBack: 3, notBack: 7 }),
  ],
  firstTimers: [
    player("w3", "Iris Bellamy", "back", { backAt: "2026-12-11T00:00:00Z" }),
    player("w3", "Tobias Reyes", "not-known"),
    player("w3", "Former player 2", "not-known", { former: true }),
    player("w2", "Hugo Lindahl", "not-back"),
  ],
};

function show(board: CameBackBoard | (() => Promise<CameBackBoard>) = BOARD) {
  const store: CameBackStore = { load: vi.fn(typeof board === "function" ? board : () => Promise.resolve(board)) };
  render(
    <MemoryRouter>
      <CameBack cameBack={store} now={() => NOW} />
    </MemoryRouter>,
  );
  return store;
}

const totalsRegion = () => screen.findByRole("region", { name: "The numbers" });
const seasonPicked = () => screen.getByLabelText<HTMLSelectElement>("Season", { exact: true });
const figures = (region: HTMLElement) => within(region).getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent]);

describe("who came back: the organizer's screen", () => {
  afterEach(() => vi.restoreAllMocks());

  it("leads with the season of the newest night: how many were new, how many came back, and the rate", async () => {
    show();
    const totals = await totalsRegion();
    expect(seasonPicked().selectedOptions[0]?.text).toBe("Winter season");
    expect(figures(totals)).toEqual([
      ["New", "7"],
      ["Came back", "3"],
      // From Winter night 2 alone: Winter night 3's four weeks are not up, so its early yes waits.
      ["Rate", "50%"],
    ]);
    expect(within(totals).getByText("2 of 4 came back, counting meetups whose four weeks are up. That meets the club's aim of a third.")).toBeInTheDocument();
    expect(within(totals).getByText("2 first-timers aren't back yet and still inside their four weeks.")).toBeInTheDocument();
    expect(screen.getByLabelText("Season")).toHaveValue("s2");
    // How the season's first-timers heard about the club, added up from each night's counts.
    expect(within(totals).getByText("How they heard: Instagram 1, a friend 1. 5 didn't say.")).toBeInTheDocument();
  });

  it("lists the season night by night, newest first, and leaves off a night nobody has come to yet", async () => {
    show();
    const weeks = await screen.findByRole("region", { name: "Week by week" });
    const rows = within(weeks).getAllByRole("row").slice(1);
    // The phone's cells: on a laptop the day has a cell of its own too, below.
    const phoneCells = (row: HTMLElement) => within(row).getAllByRole("cell").filter((cell) => !cell.classList.contains("wide-only"));
    expect(rows.map((row) => phoneCells(row).map((cell) => cell.textContent))).toEqual([
      ["14", "3", "1", "2"],
      ["12", "4", "2", "0"],
      ["12", "0", "0", "0"],
    ]);
    expect(rows.map((row) => within(row).getByRole("rowheader").textContent)).toEqual(["Winter night 3Dec 3", "Winter night 2Nov 5", "Winter night 1Oct 29"]);
    expect(screen.queryByText("Winter night 4")).toBeNull();
  });

  // On a laptop the screen goes wide: the week-by-week table takes the shell's
  // width with a column for the day, and the first-timers are a row a night, under headings.
  describe("on a wide screen", () => {
    it("gives the day a column of its own in the week-by-week table, and takes the line under the name out", async () => {
      show();
      const weeks = await screen.findByRole("region", { name: "Week by week" });
      const headers = within(weeks).getAllByRole("columnheader");
      expect(headers.map((header) => [header.textContent, header.classList.contains("wide-only")])).toEqual([
        ["Meetup", false],
        ["Date", true],
        ["Round one", false],
        ["New", false],
        ["Back", false],
        ["Too soon", false],
      ]);
      const [latest] = within(weeks).getAllByRole("row").slice(1);
      expect(within(latest!).getAllByRole("cell")[0]).toHaveTextContent("Dec 3");
      expect(within(latest!).getAllByRole("cell")[0]).toHaveClass("wide-only");
      expect(weeks.closest("section.tonight")).toHaveClass("came-back", "wide");
    });

    it("has the Date column for a screen reader on a laptop, and not on a phone", async () => {
      onALaptop();
      show();
      const weeks = await screen.findByRole("region", { name: "Week by week" });
      // The line under the name going on a laptop is the stylesheet's .came-back-weeks rule, which
      // wide.e2e.ts checks in a browser.
      expect(within(weeks).getByRole("columnheader", { name: "Date" })).toBeInTheDocument();
      onAPhone();
      expect(within(weeks).queryByRole("columnheader", { name: "Date" })).toBeNull();
    });

    it("lays the first-timers out under headings for the eye, a night's parts in the phone's markup", async () => {
      show();
      const names = (await screen.findByRole("heading", { level: 2, name: "First-timers" })).closest("section")!;
      expect(names).toHaveClass("goes-wide", "came-back-names");
      const head = names.querySelector(".wide-head")!;
      expect(head).toHaveAttribute("aria-hidden", "true");
      expect([...head.children].map((cell) => cell.textContent)).toEqual(["Meetup", "Who came", "First-timers", "How they heard"]);
      // Each night is still its own region with its heading, its counts, its names and how they heard.
      expect(within(names).getAllByRole("region").map((region) => region.getAttribute("aria-label"))).toEqual(["Winter night 3", "Winter night 2"]);
    });
  });

  it("names each night's first-timers and says what became of each, a removed player under their placeholder", async () => {
    show();
    const latest = await screen.findByRole("region", { name: "Winter night 3" });
    expect(within(latest).getByRole("heading", { level: 3 })).toHaveTextContent("Winter night 3 · Thursday, December 3");
    expect(within(latest).getByText("14 at round one. 3 on their first meetup.")).toBeInTheDocument();
    expect(within(latest).getByText("How they heard: Instagram 1, a friend 1. 1 didn't say.")).toBeInTheDocument();
    const names = within(within(latest).getByRole("list", { name: "New on Winter night 3" })).getAllByRole("listitem");
    expect(names.map((item) => item.textContent)).toEqual([
      "Iris BellamyCame back Thursday, December 10",
      "Tobias ReyesNot back yet. Four weeks are up Wednesday, December 30.",
      "Former player 2Not back yet. Four weeks are up Wednesday, December 30.",
    ]);
    expect(within(await screen.findByRole("region", { name: "Winter night 2" })).getByText("Not back within four weeks")).toBeInTheDocument();
    // A night with nobody new has no list of names.
    expect(screen.queryByRole("region", { name: "Winter night 1" })).toBeNull();
    expect(screen.getByText(/The app sends nothing\./)).toBeInTheDocument();
  });

  it("changes to another season, or to every night", async () => {
    show();
    await totalsRegion();
    fireEvent.change(screen.getByLabelText("Season"), { target: { value: "s1" } });
    let totals = await totalsRegion();
    expect(seasonPicked().selectedOptions[0]?.text).toBe("Autumn season");
    expect(figures(totals)).toEqual([
      ["New", "10"],
      ["Came back", "3"],
      ["Rate", "30%"],
    ]);
    fireEvent.change(screen.getByLabelText("Season"), { target: { value: "all" } });
    totals = await totalsRegion();
    expect(seasonPicked().selectedOptions[0]?.text).toBe("All meetups");
    expect(figures(totals)).toEqual([
      ["New", "17"],
      ["Came back", "6"],
      ["Rate", "36%"],
    ]);
    expect([...screen.getByLabelText<HTMLSelectElement>("Season").options].map((option) => option.text)).toEqual([
      "Winter season",
      "Autumn season",
      "All meetups",
    ]);
  });

  it("says it is too soon for a rate before any night has had its four weeks", async () => {
    show({ nights: BOARD.nights.slice(1, 2), firstTimers: BOARD.firstTimers.slice(0, 3) });
    const totals = await totalsRegion();
    expect(figures(totals)).toEqual([
      ["New", "3"],
      ["Came back", "1"],
      ["Rate", "Not yet"],
    ]);
    expect(within(totals).getByText("Too soon to say. No meetup here has had its four weeks yet.")).toBeInTheDocument();
  });

  it("says what will turn up before the first night", async () => {
    show({ nights: [], firstTimers: [] });
    expect(await screen.findByText("No meetup has happened yet. First-timers show up here after the first one.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Season")).toBeNull();
  });

  it("says it could not fetch when the database refuses or the read fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    show(() => Promise.reject(Object.assign(new Error("refused"), { code: "42501" })));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't fetch that. Check your connection and reload.");
    expect(screen.getByRole("link", { name: "Back to Organize" })).toHaveAttribute("href", "/organize");
  });

  it("says who can see it", async () => {
    show();
    await totalsRegion();
    expect(screen.getByText(/Only organizers and admins can see this\./)).toBeInTheDocument();
  });
});
