import { describe, expect, it } from "vitest";
import { pairCasualNight, seatLateArrivals, type CasualPlayer } from "./casual.ts";

// The same eight players as supabase/tests/53_a_casual_night.sql, so the browser and the database
// are tested against each other: two level on 1200 and two on 400, checked in a minute apart.
const id = (n: number) => `54000000-0000-4000-8000-00000000000${n}`;
const RATINGS = [1500, 1200, 1200, 900, 800, 700, 400, 400];
const at = (minute: number) => new Date(Date.UTC(2026, 10, 20, 19, minute)).toISOString();
const eight: CasualPlayer[] = RATINGS.map((rating, i) => ({ id: id(i + 1), rating, checkedInAt: at(i) }));

describe("pairCasualNight", () => {
  it("pairs neighbours by club rating, the lower rated White, ties by id", () => {
    expect(pairCasualNight(eight)).toEqual({
      boards: [
        { board: 1, white: id(2), black: id(1) },
        { board: 2, white: id(4), black: id(3) },
        { board: 3, white: id(6), black: id(5) },
        { board: 4, white: id(8), black: id(7) },
      ],
      waiting: null,
    });
  });

  it("leaves the last to check in waiting when the room is odd, whatever their rating", () => {
    // Player 3 checks in last; player 8 is not there.
    const seven = eight.slice(0, 7).map((player) => (player.id === id(3) ? { ...player, checkedInAt: at(30) } : player));
    expect(pairCasualNight(seven)).toEqual({
      boards: [
        { board: 1, white: id(2), black: id(1) },
        { board: 2, white: id(5), black: id(4) },
        { board: 3, white: id(7), black: id(6) },
      ],
      waiting: id(3),
    });
  });

  it("breaks a tie for last to check in by the higher id", () => {
    const three = [eight[0]!, { ...eight[1]!, checkedInAt: at(9) }, { ...eight[2]!, checkedInAt: at(9) }];
    expect(pairCasualNight(three).waiting).toBe(id(3));
  });

  it("is the same whatever order the players come in", () => {
    expect(pairCasualNight([...eight].reverse())).toEqual(pairCasualNight(eight));
  });

  it("pairs nobody with fewer than two", () => {
    expect(pairCasualNight([])).toEqual({ boards: [], waiting: null });
    expect(pairCasualNight([eight[0]!])).toEqual({ boards: [], waiting: null });
  });

  it("puts everyone on exactly one board, or waiting, in rooms of every size", () => {
    for (let size = 2; size <= 31; size++) {
      const room = Array.from({ length: size }, (_, i) => ({
        id: `54000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        rating: 400 + ((i * 37) % 1100),
        checkedInAt: at(i % 59),
      }));
      const { boards, waiting } = pairCasualNight(room);
      const seated = boards.flatMap((board) => [board.white, board.black]);
      expect(new Set(seated).size).toBe(seated.length);
      expect(seated.length + (waiting === null ? 0 : 1)).toBe(size);
      expect(waiting === null).toBe(size % 2 === 0);
      const rating = new Map(room.map((player) => [player.id, player.rating]));
      for (const board of boards) expect(rating.get(board.white)!).toBeLessThanOrEqual(rating.get(board.black)!);
    }
  });
});

// The same arrivals as supabase/tests/89_a_late_arrival_at_a_casual_night_gets_a_board.sql.
describe("seatLateArrivals", () => {
  const start = [{ board: 1, white: id(2), black: id(1) }];

  it("pairs the one who waited with the next arrival, on the next board, the longer wait White", () => {
    expect(seatLateArrivals(start, [id(3), id(4)])).toEqual([{ board: 2, white: id(3), black: id(4) }]);
  });

  it("leaves one alone waiting", () => {
    expect(seatLateArrivals(start, [id(5)])).toEqual([]);
    expect(seatLateArrivals(start, [])).toEqual([]);
  });

  it("pairs two at a time in the order they checked in, and the odd one waits", () => {
    expect(seatLateArrivals(start, [id(3), id(4), id(5), id(6), id(7)])).toEqual([
      { board: 2, white: id(3), black: id(4) },
      { board: 3, white: id(5), black: id(6) },
    ]);
  });

  it("numbers on from the last board, wherever it is in the list", () => {
    const boards = [{ board: 3 }, { board: 1 }, { board: 2 }];
    expect(seatLateArrivals(boards, [id(7), id(8)])).toEqual([{ board: 4, white: id(7), black: id(8) }]);
  });

  it("hands out a board taken back from a no-show before a new one", () => {
    const boards = [{ board: 1 }, { board: 3 }];
    expect(seatLateArrivals(boards, [id(5), id(6), id(7), id(8)])).toEqual([
      { board: 2, white: id(5), black: id(6) },
      { board: 4, white: id(7), black: id(8) },
    ]);
  });

  it("starts at board 1 when the start paired nobody", () => {
    expect(seatLateArrivals([], [id(1), id(2)])).toEqual([{ board: 1, white: id(1), black: id(2) }]);
  });
});
