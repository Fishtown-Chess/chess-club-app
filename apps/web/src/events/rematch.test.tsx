// Telling players a pairing is a rematch: the two have played earlier tonight because the
// room had nobody new left. The card says it in a sentence, and the boards list marks the board.
import { render as renderPlain, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { Boards } from "../routes/NightTables";
import { rematchLine } from "../routes/your-game";
import { metBefore, yourRound, type Attendee, type Board, type Night, type Round, type Tonight } from "./events";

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
const person = (userId: string): Attendee => ({ userId, displayName: userId.toUpperCase(), rating: null, signedUp: true, checkedIn: true });
const board = (n: number, white: string, black: string | null, result: Board["result"]): Board => ({
  board: n,
  gameId: `g${n}-${white}`,
  white: { userId: white, displayName: white.toUpperCase(), rating: null },
  black: black === null ? null : { userId: black, displayName: black.toUpperCase(), rating: null },
  result,
  status: result === null ? "pending" : "final",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
// Four players. Round 1: a beat b, c and d drew. Round 2: a and c drew, d won against b by forfeit.
// Round 3: a and b again, a rematch; c and d again, a rematch; nothing on round 3 is reported yet.
const round1: Round = { number: 1, boards: [board(1, "a", "b", "1-0"), board(2, "c", "d", "1/2-1/2")] };
const round2: Round = { number: 2, boards: [board(1, "a", "c", "1/2-1/2"), board(2, "d", "b", "+/-")] };
const round3: Round = { number: 3, boards: [board(1, "b", "a", null), board(2, "d", "c", null)] };
const tonight = (rounds: Round[]): Tonight => ({ night, attendees: ["a", "b", "c", "d"].map(person), rounds, final: null, byeRequests: [] });

describe("a rematch tonight", () => {
  it("is two players who played each other to a result in an earlier round, either colour", () => {
    const rounds = [round1, round2, round3];
    expect(metBefore(rounds, 3, "a", "b")).toBe(true);
    expect(metBefore(rounds, 3, "b", "a")).toBe(true);
    expect(metBefore(rounds, 3, "c", "d")).toBe(true);
    // Only earlier rounds: in round 1 nobody had met.
    expect(metBefore(rounds, 1, "a", "b")).toBe(false);
    // A forfeit is no game, as for the pairing's own mark: b and d have not met.
    expect(metBefore(rounds, 3, "b", "d")).toBe(false);
  });

  it("is on the player's own round, and not there for a new opponent", () => {
    const mine = yourRound(tonight([round1, round2, round3]), "a");
    expect(mine).toMatchObject({ kind: "playing", rematch: true });
    const fresh = yourRound(tonight([round1]), "a");
    expect(fresh?.kind).toBe("playing");
    expect(fresh).not.toHaveProperty("rematch");
    expect(rematchLine("Dee")).toBe("You've played Dee already today: there was nobody new left.");
  });

  it("marks the board in words on the boards list, and only that board", () => {
    const rounds = [round1, round2, { number: 3, boards: [board(1, "b", "a", null), board(2, "d", "b", null)] }];
    render(<Boards round={rounds[2]!} rounds={rounds} me="a" title="Round 3" />);
    const [first, second] = within(screen.getByRole("region", { name: "Round 3" })).getAllByRole("listitem");
    expect(first).toHaveTextContent("Rematch");
    expect(second).not.toHaveTextContent("Rematch");
  });
});
