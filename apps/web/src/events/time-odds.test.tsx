// Suggesting time odds: far apart and the lower under 800, both ratings shown
// and settled. Both cards say it in one quiet line, and the organizer's boards list marks the board.
import { render as renderPlain, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { Boards } from "../routes/NightTables";
import { timeOddsLine } from "../routes/your-game";
import { YourGame } from "../routes/YourGame";
import { ratingSettled, SETTLED_AFTER_GAMES, timeOddsOn, yourRound, type Board, type BoardPlayer, type Night, type Round, type Tonight } from "./events";

/** Rendered inside a router: a player's name on the boards and tables is a link to their card. */
const render = (ui: ReactElement) => renderPlain(ui, { wrapper: MemoryRouter });

const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: null,
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
};
const sam: BoardPlayer = { userId: "sam", displayName: "Sam Okafor", rating: 1200, settled: true };
const ellie: BoardPlayer = { userId: "ellie", displayName: "Ellie Park", rating: 600, settled: true };
const board = (n: number, white: BoardPlayer, black: BoardPlayer | null, result: Board["result"] = null): Board => ({
  board: n,
  gameId: `g${n}`,
  white,
  black,
  result,
  status: result === null ? "pending" : "final",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
const tonight = (boards: Board[], on: Night = night): Tonight => ({
  night: on,
  attendees: [],
  rounds: [{ number: 1, boards }],
  final: null,
  byeRequests: [],
});

describe("time odds on a board", () => {
  it("counts a rating as settled after fifteen rated games", () => {
    expect(SETTLED_AFTER_GAMES).toBe(15);
    expect(ratingSettled(14)).toBe(false);
    expect(ratingSettled(15)).toBe(true);
  });

  it("gives the lower-rated player the full time and the other half, from the night's time control", () => {
    expect(timeOddsOn(night, board(1, sam, ellie))).toEqual({ lower: "black", white: 5, black: 10 });
    expect(timeOddsOn({ ...night, timeControl: { minutes: 15, increment: 10 } }, board(1, ellie, sam))).toEqual({ lower: "white", white: 15, black: 7 });
  });

  it("suggests nothing for a bye, a casual night, a hidden rating or one still settling", () => {
    expect(timeOddsOn(night, board(1, sam, null))).toBeNull();
    expect(timeOddsOn({ ...night, format: "casual" }, board(1, sam, ellie))).toBeNull();
    // A hidden rating is null beside the name, for everyone.
    expect(timeOddsOn(night, board(1, sam, { ...ellie, rating: null }))).toBeNull();
    const settling: BoardPlayer = { userId: "ellie", displayName: "Ellie Park", rating: 600 };
    expect(timeOddsOn(night, board(1, sam, settling))).toBeNull();
    // Close enough already.
    expect(timeOddsOn(night, board(1, sam, { ...ellie, rating: 800 }))).toBeNull();
  });

  it("is on both players' rounds, each from their own side", () => {
    const boards = [board(1, sam, ellie)];
    expect(yourRound(tonight(boards), "ellie")).toMatchObject({ kind: "playing", timeOdds: { yours: 10, theirs: 5, lower: true } });
    expect(yourRound(tonight(boards), "sam")).toMatchObject({ kind: "playing", timeOdds: { yours: 5, theirs: 10, lower: false } });
    expect(yourRound(tonight([board(1, sam, { ...ellie, rating: 900 })]), "sam")).not.toHaveProperty("timeOdds");
  });

  it("says it in minutes, with names and no pronoun", () => {
    expect(timeOddsLine({ yours: 10, theirs: 5, lower: true }, "Sam Okafor")).toBe("Want it closer? You could play 10 minutes against Sam Okafor's 5.");
    expect(timeOddsLine({ yours: 5, theirs: 10, lower: false }, "Ellie Park")).toBe(
      "Want it closer? You could give Ellie Park time odds: your 5 minutes against Ellie Park's 10.",
    );
    expect(timeOddsLine({ yours: 1, theirs: 2, lower: false }, "Ellie Park")).toBe(
      "Want it closer? You could give Ellie Park time odds: your 1 minute against Ellie Park's 2.",
    );
    // A name written right to left is isolated, so the 's and the figure stay to its right.
    expect(timeOddsLine({ yours: 10, theirs: 5, lower: true }, "يوسف")).toBe("Want it closer? You could play 10 minutes against ⁨يوسف⁩'s 5.");
  });
});

describe("the card's time-odds line", () => {
  const card = (boards: Board[], userId: string, over = false) => {
    const yours = yourRound(tonight(boards), userId);
    if (yours === null || yours.kind === "not-checked-in") throw new Error("not on a board");
    return render(
      <YourGame yours={yours} over={over} lastRound={false} userId={userId} busy={null} note={null} settle={() => {}} timeControl={night.timeControl} />,
    );
  };

  it("sits under the colour line on both cards while the game is to play", () => {
    const { unmount } = card([board(1, sam, ellie)], "ellie");
    const line = screen.getByText("Want it closer? You could play 10 minutes against Sam Okafor's 5.");
    expect(line.previousElementSibling).toHaveTextContent("You have Black. 10+0.");
    expect(line).toHaveClass("muted");
    // Nothing to tap: the only buttons are the card's own.
    expect(screen.queryByRole("button", { name: /odds|closer/i })).toBeNull();
    unmount();
    card([board(1, sam, ellie)], "sam");
    expect(screen.getByText("Want it closer? You could give Ellie Park time odds: your 5 minutes against Ellie Park's 10.")).toBeInTheDocument();
  });

  it("is not there when the ratings are close, a rating is hidden, or the game has a result", () => {
    const { unmount } = card([board(1, sam, { ...ellie, rating: 1000 })], "sam");
    expect(screen.queryByText(/Want it closer/)).toBeNull();
    unmount();
    const hidden = card([board(1, sam, { ...ellie, rating: null })], "ellie");
    expect(screen.queryByText(/Want it closer/)).toBeNull();
    hidden.unmount();
    card([board(1, sam, ellie, "1-0")], "sam");
    expect(screen.queryByText(/Want it closer/)).toBeNull();
  });
});

describe("the organizer's time-odds mark", () => {
  const round: Round = {
    number: 1,
    boards: [board(1, sam, ellie), board(2, { ...sam, userId: "a" }, { ...ellie, userId: "b", rating: null }), board(3, { ...sam, userId: "c" }, null)],
  };

  it("marks the board in words on the organizer's list, and only that board", () => {
    render(<Boards round={round} rounds={[round]} me="org" title="Round 1" timeOddsOf={night} />);
    const [first, second, third] = within(screen.getByRole("region", { name: "Round 1" })).getAllByRole("listitem");
    expect(first).toHaveTextContent("Time odds?");
    // A hidden rating, and the bye: no mark.
    expect(second).not.toHaveTextContent("Time odds?");
    expect(third).not.toHaveTextContent("Time odds?");
  });

  it("is not on the players' list, nor once the board has a result", () => {
    const { unmount } = render(<Boards round={round} rounds={[round]} me="sam" title="Round 1" />);
    expect(screen.queryByText("Time odds?")).toBeNull();
    unmount();
    const played: Round = { number: 1, boards: [board(1, sam, ellie, "0-1")] };
    render(<Boards round={played} rounds={[played]} me="org" title="Round 1" timeOddsOf={night} />);
    expect(screen.queryByText("Time odds?")).toBeNull();
  });
});
