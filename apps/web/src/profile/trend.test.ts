import { nightPoints, TREND_FROM, trendPoints, trendRange, trendRatings, trendWords, type NightPoint } from "./trend";

/** Nights, oldest first, each finished on the rating given. */
function nights(...ratings: number[]): NightPoint[] {
  return ratings.map((rating, index) => ({ night: { id: `e${index}`, name: `Night ${index + 1}`, startsAt: `2026-10-${10 + index}T23:00:00Z` }, rating }));
}

const night = (id: string) => ({ id, name: `Night ${id}`, startsAt: "2026-11-20T00:00:00Z" });

describe("one point per night", () => {
  it("is the rating after the player's last rated game that night, in the order the games were applied", () => {
    const points = nightPoints([
      { night: night("a"), after: 410 },
      { night: night("a"), after: 425 },
      { night: night("a"), after: 418 },
      { night: night("b"), after: 430 },
      { night: night("c"), after: 444 },
      { night: night("c"), after: 437 },
    ]);
    expect(points.map((point) => [point.night.id, point.rating])).toEqual([
      ["a", 418],
      ["b", 430],
      ["c", 437],
    ]);
  });

  it("has no point for a night with no rated game, and none at all before the first", () => {
    expect(nightPoints([])).toEqual([]);
    // A night with only a bye or a forfeit has no line in rating_history, so it never reaches here.
    expect(nightPoints([{ night: night("a"), after: 400 }, { night: night("c"), after: 410 }]).map((point) => point.night.id)).toEqual(["a", "c"]);
  });
});

describe("the trend line's ratings", () => {
  it("is drawn from two nights, not before", () => {
    expect(TREND_FROM).toBe(2);
    expect(trendRatings([])).toBeNull();
    expect(trendRatings(nights(420))).toBeNull();
    expect(trendRatings(nights(420, 410))).toEqual([420, 410]);
  });

  it("has the lowest and highest at its side", () => {
    expect(trendRange(nights(540, 512, 612, 600))).toEqual({ low: 512, high: 612 });
    expect(trendRange(nights(540))).toBeNull();
  });
});

describe("the trend line in words", () => {
  it("says how many nights, and from where to where, as the ticket has it", () => {
    expect(trendWords(nights(540, 552, 548, 612))).toBe("Rating over your last 4 meetups, from 540 to 612.");
  });

  it("names whose it is on someone else's card", () => {
    expect(trendWords(nights(700, 670), "Eli Ruiz")).toBe("Eli Ruiz's rating over their last 2 meetups, from 700 to 670.");
  });

  it("has nothing to say under two nights, when there is no line", () => {
    expect(trendWords(nights(400))).toBeNull();
  });
});

describe("where the trend line's points go", () => {
  it("runs oldest to newest, left to right, the highest rating at the top", () => {
    expect(trendPoints([400, 420, 410, 415])).toEqual([
      { x: 0, y: 100 },
      { x: 33.33, y: 0 },
      { x: 66.67, y: 50 },
      { x: 100, y: 25 },
    ]);
  });

  it("draws a rating that never moved as a level line across the middle", () => {
    expect(trendPoints([500, 500, 500]).map((point) => point.y)).toEqual([50, 50, 50]);
  });
});
