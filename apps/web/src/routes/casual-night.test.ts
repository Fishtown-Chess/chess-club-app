import { describe, expect, it } from "vitest";
import type { Attendee, Board, BoardPlayer, Night, Tonight } from "../events/events";
import { casualBoardLine, casualPart } from "./casual-night";

const night: Night = {
  id: "n1",
  name: "Casual Thursday",
  status: "open",
  format: "casual",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: null,
  rounds: null,
  timeControl: { minutes: 10, increment: 0 },
};
const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: 1000 });
const person = (userId: string, displayName: string, checkedIn = true): Attendee => ({
  userId,
  displayName,
  rating: 1000,
  signedUp: true,
  checkedIn,
});
const board = (n: number, white: BoardPlayer, black: BoardPlayer): Board => ({
  board: n,
  gameId: `g${n}`,
  white,
  black,
  result: null,
  status: "pending",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
const ann = player("u-ann", "Ann Lee");
const ben = player("u-ben", "Ben Ode");
const cy = player("u-cy", "Cy Park");
const di = player("u-di", "Di Moss");
const attendees = [person("u-ann", "Ann Lee"), person("u-ben", "Ben Ode"), person("u-cy", "Cy Park"), person("u-di", "Di Moss"), person("u-ed", "Eli Hale"), person("u-fay", "Fay Ruiz"), person("u-gus", "Gus Tan", false)];
const paired: Tonight = { night, attendees, rounds: [{ number: 1, boards: [board(1, ann, ben), board(2, cy, di)] }], final: null };

describe("casualPart", () => {
  it("is the player's board, colour and opponent", () => {
    expect(casualPart(paired, "u-ann")).toEqual({ kind: "board", board: 1, colour: "white", opponent: "Ben Ode" });
    expect(casualPart(paired, "u-di")).toEqual({ kind: "board", board: 2, colour: "black", opponent: "Cy Park" });
  });

  it("is no board for someone checked in and not paired, with the others who have none", () => {
    expect(casualPart(paired, "u-ed")).toEqual({ kind: "no-board", free: ["Fay Ruiz"] });
    expect(casualPart(paired, "u-fay")).toEqual({ kind: "no-board", free: ["Eli Hale"] });
  });

  it("is nothing before the night is paired, or for someone not checked in", () => {
    expect(casualPart({ ...paired, rounds: [] }, "u-ann")).toBeNull();
    expect(casualPart(paired, "u-gus")).toBeNull();
    expect(casualPart(paired, "u-nobody")).toBeNull();
  });
});

describe("casualBoardLine", () => {
  it("says the board, the colour and who against", () => {
    expect(casualBoardLine({ kind: "board", board: 4, colour: "white", opponent: "Sam Okafor" })).toBe("Board 4. You have White against Sam Okafor.");
    expect(casualBoardLine({ kind: "board", board: 1, colour: "black", opponent: "Ann Lee" })).toBe("Board 1. You have Black against Ann Lee.");
  });
});
