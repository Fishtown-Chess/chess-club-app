import { fireEvent, render as renderPlain, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import type { Board, Round, StandingRow } from "../events/events";
import { Boards, StandingsTable } from "./NightTables";

/** Rendered inside a router: a player's name on the boards and tables is a link to their card. */
const render = (ui: ReactElement) => renderPlain(ui, { wrapper: MemoryRouter });

const row = (userId: string, displayName: string, place: number, points: number, rounds: StandingRow["rounds"]): StandingRow => ({
  userId,
  displayName,
  rating: null,
  place,
  points,
  seasonPoints: null,
  rounds,
  opponents: rounds.map(() => null),
  tiebreaks: { modifiedMedian: 0, solkoff: 0, cumulative: 0, opponentsCumulative: 0, resultAmongTied: null },
});

// The home screen and the organizer's night page both show the night's table with this.
describe("the night's table before the first result", () => {
  const nothingYet = [
    row("eve", "Eve", 1, 1, ["bye"]),
    row("ana", "Ana", 2, 0, ["playing"]),
    row("cy", "Cy", 2, 0, ["playing"]),
    row("late", "Late Lou", 2, 0, ["absent"]),
  ];

  it("is one line in place of the table while every game is still being played", () => {
    render(<StandingsTable rows={nothingYet} me="ana" title="Standings so far" closed={false} />);
    const region = screen.getByRole("region", { name: "Standings so far" });
    expect(region).toHaveTextContent(/^The table starts when the first result is in\.$/);
    expect(screen.queryByRole("table")).toBeNull();
    // The key and the tiebreaks wait with it.
    expect(screen.queryByText(/^Ties go first to/)).toBeNull();
  });

  it("is the table once one game has a result", () => {
    const started = [row("ana", "Ana", 1, 1, ["win"]), row("eve", "Eve", 1, 1, ["bye"]), row("cy", "Cy", 3, 0, ["loss"])];
    render(<StandingsTable rows={started} me="ana" title="Standings so far" closed={false} />);
    const region = screen.getByRole("region", { name: "Standings so far" });
    expect(within(region).getByRole("table")).toBeInTheDocument();
    expect(within(region).queryByText("The table starts when the first result is in.")).toBeNull();
  });

  it("never holds a closed night's final table back", () => {
    render(<StandingsTable rows={nothingYet} me="ana" title="Final table" closed />);
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  // A table resting on a result that can still change says so, the same on every screen.
  it("says results are waiting while one counts unsettled, or a disputed game is left out, in the fold too", () => {
    const waitingRows = [{ ...row("ana", "Ana", 1, 1, ["win"]), waiting: [1] }, { ...row("cy", "Cy", 2, 0, ["loss"]), waiting: [1] }];
    const { rerender } = render(<StandingsTable rows={waitingRows} me="ana" title="Standings so far" closed={false} unsettled titleShown={false} />);
    expect(screen.getByText("Results waiting: a dashed mark and dimmed points can still change.")).not.toHaveClass("visually-hidden");
    // Only a dispute: nothing counted is waiting, and the line says what is left out.
    const settledRows = [row("ana", "Ana", 1, 1, ["win", "playing"]), row("cy", "Cy", 2, 0, ["loss", "playing"])];
    rerender(<StandingsTable rows={settledRows} me="ana" title="Standings so far" closed={false} unsettled />);
    expect(screen.getByText("Results waiting: a disputed game counts as reported until an organizer settles it.")).toBeInTheDocument();
    rerender(<StandingsTable rows={settledRows} me="ana" title="Standings so far" closed={false} />);
    expect(screen.queryByText(/^Results waiting/)).toBeNull();
  });

  // A disputed game was marked "·" and read "still playing". The game is over, and
  // waits for an organizer: its mark says so, in the dashed box, and the row's points are dimmed.
  it("marks a disputed game as disputed, not still playing, and says what the mark means", () => {
    const disputedRows = [
      { ...row("ana", "Ana", 1, 1, ["win", "playing"]), disputed: [2] },
      { ...row("cy", "Cy", 2, 0, ["loss", "playing"]), disputed: [2] },
    ];
    const { rerender } = render(<StandingsTable rows={disputedRows} me="ana" title="Standings so far" closed={false} unsettled />);
    const ana = screen.getByRole("row", { name: /Ana/ });
    expect(ana.querySelector(".marks")).toHaveTextContent(/^W\?$/);
    expect(ana.querySelector(".marks > span:last-child")).toHaveClass("waiting");
    expect(ana).toHaveTextContent("Round 1: won. Round 2: disputed, counts as reported until an organizer settles it.");
    expect(ana).not.toHaveTextContent("still playing");
    expect(within(ana).getAllByRole("cell").at(-1)).toHaveClass("waiting");
    expect(screen.getByText("Results waiting: a disputed game, marked ?, counts as reported until an organizer settles it.")).toBeInTheDocument();
    expect(screen.getByText(/, \? disputed, · no result yet, or not in that round\.$/)).toBeInTheDocument();
    // With a result waiting too, the line says both.
    rerender(
      <StandingsTable rows={[{ ...disputedRows[0]!, waiting: [1] }, disputedRows[1]!]} me="ana" title="Standings so far" closed={false} unsettled />,
    );
    expect(
      screen.getByText(
        "Results waiting: a dashed mark and dimmed points can still change. A disputed game, marked ?, counts as reported until an organizer settles it.",
      ),
    ).toBeInTheDocument();
  });

  // One name for the table while the night is played, on every screen.
  it("keeps its name for a screen reader inside a fold that already says it on the screen", () => {
    const started = [row("ana", "Ana", 1, 1, ["win"]), row("cy", "Cy", 2, 0, ["loss"])];
    const { rerender } = render(<StandingsTable rows={started} me="ana" title="Standings so far" closed={false} />);
    expect(screen.getByRole("heading", { level: 2, name: "Standings so far" })).toHaveClass("label");
    rerender(<StandingsTable rows={started} me="ana" title="Standings so far" closed={false} titleShown={false} />);
    const region = screen.getByRole("region", { name: "Standings so far" });
    expect(within(region).getByRole("heading", { level: 2, name: "Standings so far" })).toHaveClass("visually-hidden");
  });
});

// On a laptop a past night's table has a column for each round and each tiebreak.
// The stylesheet shows them, once the shell has room, on a screen marked .wide.
describe("the night's table on a wide screen", () => {
  const ties = (modifiedMedian: number, solkoff: number, cumulative: number, opponentsCumulative: number, resultAmongTied: number | null) => ({
    modifiedMedian,
    solkoff,
    cumulative,
    opponentsCumulative,
    resultAmongTied,
  });
  const rows: StandingRow[] = [
    { ...row("ana", "Ana", 1, 2.5, ["win", "draw", "bye"]), opponents: ["cy", "eve", null], tiebreaks: ties(1.5, 2, 4, 3.5, 1) },
    { ...row("eve", "Eve", 2, 2, ["requested-bye", "draw", "forfeit-win"]), opponents: [null, "ana", "cy"], tiebreaks: ties(1, 1.5, 2.5, 6, -1) },
    { ...row("cy", "Cy", 3, 0, ["loss", "absent", "forfeit-loss"]), opponents: ["ana", null, "eve"], tiebreaks: ties(0, 0.5, 0, 4, null) },
  ];
  const cells = (tr: HTMLElement) => [...(tr as HTMLTableRowElement).cells];
  const wide = (tr: HTMLElement) => cells(tr).filter((cell) => cell.classList.contains("wide-only"));

  it("adds nothing where the screen does not ask for it: Tonight's table is the phone's", () => {
    render(<StandingsTable rows={rows} me="ana" title="Final table" closed />);
    expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["#Place", "Player", "Pts", "Season"]);
    expect(document.querySelector(".wide-only, .wide-note")).toBeNull();
  });

  it("has a column per round, then the points, each tiebreak in the rules' order, and the season points", () => {
    render(<StandingsTable rows={rows} me="ana" title="Final table" closed wide />);
    const headers = screen.getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      "#Place",
      "Player",
      "R1Round 1",
      "R2Round 2",
      "R3Round 3",
      "Pts",
      "Median",
      "Solkoff",
      "Cumulative",
      "Opp. cumulative",
      "Between them",
      "Season",
    ]);
    expect(screen.getByRole("table")).toHaveClass("night-table");
    // The tiebreaks as a chess table writes them; the result between the players is a plus or minus
    // score, and empty where it separated nobody.
    const [ana, eve, cy] = screen.getAllByRole("row").slice(1);
    expect(wide(ana!).slice(3).map((cell) => cell.textContent)).toEqual(["1½", "2", "4", "3½", "+1"]);
    expect(wide(eve!).slice(3).map((cell) => cell.textContent)).toEqual(["1", "1½", "2½", "6", "-1"]);
    expect(wide(cy!).slice(3).map((cell) => cell.textContent)).toEqual(["0", "½", "0", "4", ""]);
    expect(wide(eve!).slice(3).every((cell) => cell.classList.contains("number") && cell.classList.contains("night-tiebreak"))).toBe(true);
    // The phone's marks and words are still under each name, for the narrow table.
    expect(within(ana!).getByText("Round 1: won. Round 2: drew. Round 3: a bye.")).toHaveClass("round-words");
  });

  it("puts each round's mark and the place of the player met in its cell, and says them in words", () => {
    render(<StandingsTable rows={rows} me="ana" title="Final table" closed wide />);
    const [ana, eve, cy] = screen.getAllByRole("row").slice(1);
    const rounds = (tr: HTMLElement) => wide(tr).slice(0, 3);
    expect(rounds(ana!).map((cell) => cell.querySelector("[aria-hidden]")!.textContent)).toEqual(["W3", "D2", "B"]);
    expect(rounds(eve!).map((cell) => cell.querySelector("[aria-hidden]")!.textContent)).toEqual(["S", "D1", "B3"]);
    expect(rounds(cy!).map((cell) => cell.querySelector("[aria-hidden]")!.textContent)).toEqual(["L1", "·", "·2"]);
    expect(rounds(ana!).map((cell) => cell.querySelector(".visually-hidden")!.textContent)).toEqual([
      "won against Cy, 3rd.",
      "drew against Eve, 2nd.",
      "a bye.",
    ]);
    expect(rounds(cy!)[2]!.querySelector(".visually-hidden")).toHaveTextContent("not there against Eve, 2nd.");
  });

  it("keeps the dashed waiting box on a round still waiting or disputed, and says so", () => {
    const open = [
      { ...rows[0]!, rounds: ["win", "draw", "playing"] as StandingRow["rounds"], opponents: ["cy", "eve", "cy"], waiting: [2], disputed: [3] },
      { ...rows[1]!, waiting: [2] },
      rows[2]!,
    ];
    render(<StandingsTable rows={open} me="ana" title="Standings so far" closed={false} wide />);
    const [ana] = screen.getAllByRole("row").slice(1);
    const [, second, third] = wide(ana!);
    expect(second!.querySelector(".marks > span:first-child")).toHaveClass("waiting");
    expect(second!.querySelector(".visually-hidden")).toHaveTextContent("drew against Eve, 2nd, still waiting.");
    expect(third!.querySelector(".marks > span:first-child")).toHaveTextContent("?");
    expect(third!.querySelector(".marks > span:first-child")).toHaveClass("waiting");
    expect(third!.querySelector(".visually-hidden")).toHaveTextContent("disputed against Cy, 3rd, counts as reported until an organizer settles it.");
    expect(wide(ana!)[0]!.querySelector(".marks > span:first-child")).not.toHaveClass("waiting");
  });

  it("leaves a round's cell empty for a row with fewer rounds, and names nobody it cannot find", () => {
    const short = [rows[0]!, { ...row("lou", "Late Lou", 4, 0, ["loss"]), opponents: ["gone"] }];
    render(<StandingsTable rows={short} me="ana" title="Final table" closed wide />);
    const lou = screen.getAllByRole("row")[2]!;
    expect(wide(lou).slice(0, 3).map((cell) => cell.textContent)).toEqual(["Llost.", "", ""]);
  });

  it("says what the number beside a mark is, in the key", () => {
    render(<StandingsTable rows={rows} me="ana" title="Final table" closed wide />);
    expect(within(screen.getByText("How ties are broken").closest("details")!).getByText("Beside each round's mark, the place of the player they met.")).toHaveClass(
      "wide-note",
    );
  });
});

describe("the player's place above a long night table, and the notes folded under it", () => {
  // Twelve players; Ana is the viewer, in 11th place with 1½ points.
  const long = Array.from({ length: 12 }, (_, i) =>
    i === 10 ? row("ana", "Ana", 11, 1.5, ["draw", "win"]) : row(`p${i}`, `Player ${i + 1}`, i + 1, 3 - i * 0.25, ["win", "win"]),
  );
  const scrolled = vi.fn();
  beforeEach(() => {
    // jsdom does no layout, so it has no scrollIntoView; a browser does.
    Element.prototype.scrollIntoView = scrolled;
  });
  afterEach(() => {
    scrolled.mockReset();
  });

  const card = () => document.querySelector(".your-place");
  const jumpButton = () => screen.queryByRole("button", { name: /^Jump to your row$/i });

  it("says where the player is above a table of more than ten, in a card, and jumps to their row", () => {
    render(<StandingsTable rows={long} me="ana" title="Final table" closed />);
    // The place large, who and of how many, then the points and the games.
    // As tiles: the place first, then the points and the games.
    const tiles = within(card() as HTMLElement);
    expect(tiles.getAllByRole("term").map((term) => term.textContent)).toEqual(["Place", "Points", "W D L"]);
    expect(card()!.querySelector(".tile-figure")).toHaveTextContent(/^11th$/);
    // The table's shorthand on the screen; the words for a screen reader.
    expect(tiles.getByText("1-1-0").closest("[aria-hidden]")).toHaveAttribute("aria-hidden", "true");
    expect(tiles.getByText("11th of 12 players")).toHaveClass("visually-hidden");
    expect(tiles.getByText("1½ points")).toHaveClass("visually-hidden");
    expect(tiles.getByText("1 won, 1 drawn, 0 lost")).toHaveClass("visually-hidden");
    // "Your row" on the screen, "Jump to your row" to a screen reader.
    expect(jumpButton()).toHaveTextContent("Jump to Your row");
    const mine = screen.getAllByRole("row").find((tr) => tr.textContent?.includes("Ana (you)"))!;
    expect(mine).toHaveClass("mine");
    // Above the table, which stays open.
    expect(card()!.compareDocumentPosition(screen.getByRole("table")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(13);
    fireEvent.click(jumpButton()!);
    expect(scrolled).toHaveBeenCalledOnce();
    expect(scrolled.mock.contexts[0]).toBe(mine);
    // The keyboard and the screen reader land on the row.
    expect(mine).toHaveFocus();
  });

  it("works on a night still being played", () => {
    render(<StandingsTable rows={long} me="ana" title="Standings so far" closed={false} />);
    expect(within(card() as HTMLElement).getByText("11th of 12 players")).toBeInTheDocument();
  });

  it("counts a no-show, either side, and a bye with none of the games, and says pt for one point", () => {
    const rows = long.map((row) => (row.userId === "ana" ? { ...row, points: 1, rounds: ["forfeit-win", "bye", "forfeit-loss", "playing"] as StandingRow["rounds"] } : row));
    render(<StandingsTable rows={rows} me="ana" title="Standings so far" closed={false} />);
    // The points tile's figure is the number; the word, singular for one, is what a screen reader hears.
    expect(within(card() as HTMLElement).getByText("0-0-0")).toBeInTheDocument();
    expect(within(card() as HTMLElement).getByText("1 point")).toHaveClass("visually-hidden");
    expect(within(card() as HTMLElement).getByText("0 won, 0 drawn, 0 lost")).toHaveClass("visually-hidden");
  });

  it("says nothing above a table the player is not in", () => {
    render(<StandingsTable rows={long} me="someone-else" title="Final table" closed />);
    expect(card()).toBeNull();
    expect(jumpButton()).toBeNull();
  });

  it("says nothing above a table of ten or fewer, which fits a phone", () => {
    render(<StandingsTable rows={long.slice(2, 12)} me="ana" title="Final table" closed />);
    expect(card()).toBeNull();
  });

  it("folds the key, how results count and the tiebreaks behind one row, How ties are broken, shut to begin with", () => {
    render(<StandingsTable rows={long} me="ana" title="Standings so far" closed={false} />);
    const fold = screen.getByText("How ties are broken").closest("details")!;
    expect(fold).not.toHaveAttribute("open");
    expect(within(fold).getByText(/^W won, D drew, L lost/)).toBeInTheDocument();
    expect(within(fold).getByText(/^A reported result counts as it stands/)).toBeInTheDocument();
    expect(within(fold).getByText(/^Ties go first to whoever's opponents scored more/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("How ties are broken"));
    expect(fold).toHaveAttribute("open");
  });

  // The steps in the order swissStandings() takes them.
  it("says how ties are broken in the order the rules break them", () => {
    render(<StandingsTable rows={long} me="ana" title="Standings so far" closed={false} />);
    expect(screen.getByText(/^Ties go first to/)).toHaveTextContent(
      "Ties go first to whoever's opponents scored more, leaving out the least telling one; then counting them all; then to whoever scored earlier in the meetup; then to whoever's opponents did; then to the games between the players still level. A round without a game counts a half for the opponent and nothing for the player. Anyone still level shares the place.",
    );
  });
});

// A 40-character name broke inside its last word on a phone's boards list.
describe("a long name on the boards list", () => {
  const LONG = "Maximiliana Wilhelmina Featherstonehaugh";
  const side = (userId: string, displayName: string) => ({ userId, displayName, rating: null });
  const round: Round = {
    number: 1,
    boards: [
      {
        board: 1,
        gameId: "g1",
        white: side("max", LONG),
        black: side("ana", "Ana"),
        result: null,
        status: "pending",
        reportedBy: null,
        noShowClaim: null,
        disputedAs: null,
        ratingChange: null,
      } satisfies Board,
    ],
  };
  /** jsdom lays nothing out: the long name's side says how wide its widest line is with words kept whole; Ana's fits. */
  function measured(widest: number, room: number) {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("whole-words") && this.textContent?.includes(LONG) ? widest : room / 2;
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => room);
    vi.spyOn(window, "getComputedStyle").mockImplementation(() => ({ fontSize: "16px" }) as CSSStyleDeclaration);
  }
  afterEach(() => vi.restoreAllMocks());

  it("sets a name smaller when a word of it is wider than its side, keeping the word whole", () => {
    measured(130, 120);
    render(<Boards round={round} rounds={[round]} me="ana" title="Round 1" />);
    // 16px by 120 over 130, to a tenth of a pixel down.
    expect(screen.getByText(LONG).style.fontSize).toBe("14.7px");
    expect(document.querySelector(".whole-words")).toBeNull();
  });

  it("goes no smaller than 13px, and then takes more of the row for that side", () => {
    measured(200, 120);
    render(<Boards round={round} rounds={[round]} me="ana" title="Round 1" />);
    expect(screen.getByText(LONG).style.fontSize).toBe("13px");
    const row = screen.getByText(LONG).closest("li")!;
    expect(row).toHaveClass("white-wide");
    expect(row).not.toHaveClass("black-wide");
  });

  it("leaves a name that fits as it is", () => {
    measured(100, 120);
    render(<Boards round={round} rounds={[round]} me="ana" title="Round 1" />);
    expect(screen.getByText(LONG).style.fontSize).toBe("");
  });
});

// A player card anyone can open: from a name on the boards and on the night's table.
describe("names that open a player's card", () => {
  const side = (userId: string, displayName: string, rating: number | null = null) => ({ userId, displayName, rating });
  const round: Round = {
    number: 1,
    boards: [
      {
        board: 1,
        gameId: "g1",
        white: side("ana", "Ana", 1180),
        black: side("bo", "Bo"),
        result: null,
        status: "pending",
        reportedBy: null,
        noShowClaim: null,
        disputedAs: null,
        ratingChange: null,
      } satisfies Board,
      { board: 2, gameId: "g2", white: side("cy", "Cy"), black: null, result: "+/-", status: "final", reportedBy: null, noShowClaim: null, disputedAs: null, ratingChange: null },
    ],
  };

  it("links each name on the boards to its card, keeping (you) and the rating outside the link", () => {
    render(<Boards round={round} rounds={[round]} me="ana" title="Round 1" />);
    const links = screen.getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Ana", "/players/ana"],
      ["Bo", "/players/bo"],
      ["Cy", "/players/cy"],
    ]);
    expect(links[0]!.closest(".board-side")).toHaveTextContent("White: Ana (you) 1180");
    expect(links.every((link) => link.classList.contains("player-link"))).toBe(true);
  });

  it("links each name on the night's table to its card", () => {
    render(<StandingsTable rows={[row("ana", "Ana", 1, 1, ["win"]), row("bo", "Bo", 2, 0, ["loss"])]} me="ana" title="Standings so far" closed={false} />);
    const table = within(screen.getByRole("table"));
    expect(table.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Ana", "/players/ana"],
      ["Bo", "/players/bo"],
    ]);
    expect(table.getByRole("link", { name: "Ana" }).closest(".standing-name")).toHaveTextContent("Ana (you)");
  });
});
