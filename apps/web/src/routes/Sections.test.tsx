// A night in rating sections on the screens: each round's boards and the table, one
// for each section under its name, on Tonight, the organizer's page and a past night's page.
import { render as renderPlain, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import type { Board, Night, Tonight } from "../events/events";
import { ClosedNight, NightStandingsSoFar, RoundBoards } from "./NightTables";

const render = (ui: ReactElement) => renderPlain(ui, { wrapper: MemoryRouter });

const night: Night = {
  id: "n1",
  name: "Big night",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-21T00:00:00Z",
  checkinOpensAt: "2026-11-20T23:00:00Z",
  checkinClosesAt: "2026-11-21T00:00:00Z",
  location: null,
  rounds: 3,
  timeControl: { minutes: 10, increment: 0 },
  splitRating: 1000,
};
const player = (id: string) => ({ userId: id, displayName: `${id.toUpperCase()} Player`, rating: null });
const board = (n: number, white: string, black: string, section: number | undefined, result: Board["result"]): Board => ({
  board: n,
  gameId: `g${n}`,
  white: player(white),
  black: player(black),
  result,
  status: "final",
  ...(section === undefined ? {} : { section }),
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
const sectioned: Tonight = {
  night,
  attendees: [],
  rounds: [{ number: 1, pairing: "swiss", boards: [board(1, "a", "b", 1, "1-0"), board(2, "c", "d", 2, "0-1")] }],
  final: null,
  sections: [
    { number: 1, label: "Open" },
    { number: 2, label: "Under 1000" },
  ],
};

describe("a night in sections on the screens", () => {
  it("lists a round's boards section by section, each under its name, the boards keeping their numbers", () => {
    render(<RoundBoards tonight={sectioned} round={sectioned.rounds[0]!} me="d" title="Round 1" />);
    const open = screen.getByRole("region", { name: "Round 1, Open" });
    const under = screen.getByRole("region", { name: "Round 1, Under 1000" });
    expect(within(open).getByText("A Player")).toBeInTheDocument();
    expect(within(open).queryByText("C Player")).toBeNull();
    expect(within(under).getByText("Board")?.parentElement).toHaveTextContent("2");
    expect(screen.getByText("Open")).toHaveClass("label");
    expect(screen.getByText("Under 1000")).toHaveClass("label");
  });

  it("lists a night of one section's boards as one list, as before", () => {
    const one = Object.fromEntries(Object.entries(night).filter(([key]) => key !== "splitRating")) as Night;
    const boards = [board(1, "a", "b", undefined, "1-0"), board(2, "c", "d", undefined, "0-1")];
    const plain = { ...sectioned, night: one, sections: [], rounds: [{ number: 1, pairing: "swiss" as const, boards }] };
    render(<RoundBoards tonight={plain} round={plain.rounds[0]!} me="d" title="Round 1" />);
    expect(screen.getByRole("region", { name: "Round 1" })).toBeInTheDocument();
    expect(screen.queryByText("Open")).toBeNull();
  });

  it("tables each section so far on its own", () => {
    render(<NightStandingsSoFar tonight={sectioned} me="d" />);
    const open = screen.getByRole("region", { name: "Standings so far · Open" });
    const under = screen.getByRole("region", { name: "Standings so far · Under 1000" });
    expect(within(open).getAllByRole("row").some((row) => row.textContent?.includes("A Player"))).toBe(true);
    expect(within(under).getAllByRole("row").some((row) => row.textContent?.includes("A Player"))).toBe(false);
    expect(within(under).getAllByRole("row").some((row) => row.textContent?.includes("D Player"))).toBe(true);
  });

  it("gives a closed night a final table for each section, and the player their place in theirs", () => {
    const closed: Tonight = {
      ...sectioned,
      night: { ...night, status: "closed" },
      final: [
        { userId: "a", place: 1, section: 1, gamePoints: 1, seasonPoints: 10 },
        { userId: "b", place: 2, section: 1, gamePoints: 0, seasonPoints: 2 },
        { userId: "d", place: 1, section: 2, gamePoints: 1, seasonPoints: 10 },
        { userId: "c", place: 2, section: 2, gamePoints: 0, seasonPoints: 2 },
      ],
    };
    render(<ClosedNight tonight={closed} me="d" />);
    expect(screen.getByRole("region", { name: "Final table · Open" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Final table · Under 1000" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("You finished 1st of 2 in Under 1000, with 1 point, and earned 10 season points.");
  });
});
