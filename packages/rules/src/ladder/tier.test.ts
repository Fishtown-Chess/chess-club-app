import { describe, expect, it } from "vitest";
import { insertByTier, onEdge, tierFor, tierOptions } from "./tier.ts";

describe("tierFor", () => {
  it("follows the rating table in the-ladder.md", () => {
    expect(tierFor(2200)).toBe(1);
    expect(tierFor(1500)).toBe(1);
    expect(tierFor(1499)).toBe(2);
    expect(tierFor(1000)).toBe(2);
    expect(tierFor(999)).toBe(3);
    expect(tierFor(500)).toBe(3);
    expect(tierFor(499)).toBe(4);
    expect(tierFor(0)).toBe(4);
  });

  it("starts players with no rating in Quad 4 (FAQ: no rating yet)", () => {
    expect(tierFor(null)).toBe(4);
    expect(tierFor(undefined)).toBe(4);
    expect(tierFor(Number.NaN)).toBe(4);
  });
});

describe("onEdge", () => {
  it("is true exactly on 500, 1000 and 1500", () => {
    expect(onEdge(500)).toBe(true);
    expect(onEdge(1000)).toBe(true);
    expect(onEdge(1500)).toBe(true);
    expect(onEdge(1501)).toBe(false);
    expect(onEdge(999)).toBe(false);
    expect(onEdge(null)).toBe(false);
  });
});

describe("tierOptions", () => {
  it("lets a player exactly on a line choose either quad (the-ladder.md: right on a line)", () => {
    expect(tierOptions(1500)).toEqual([1, 2]);
    expect(tierOptions(1000)).toEqual([2, 3]);
    expect(tierOptions(500)).toEqual([3, 4]);
  });

  it("gives one choice otherwise", () => {
    expect(tierOptions(1700)).toEqual([1]);
    expect(tierOptions(750)).toEqual([3]);
    expect(tierOptions(null)).toEqual([4]);
  });
});

describe("insertByTier", () => {
  const tiers = { a: 1, b: 2, c: 2, d: 4 } as const;

  it("places a new player below everyone in the same or a higher tier", () => {
    expect(insertByTier(["a", "b", "c", "d"], tiers, "x", 2)).toEqual(["a", "b", "c", "x", "d"]);
    expect(insertByTier(["a", "b", "c", "d"], tiers, "x", 1)).toEqual(["a", "x", "b", "c", "d"]);
    expect(insertByTier(["a", "b", "c", "d"], tiers, "x", 3)).toEqual(["a", "b", "c", "x", "d"]);
    expect(insertByTier(["a", "b", "c", "d"], tiers, "x", 4)).toEqual(["a", "b", "c", "d", "x"]);
  });

  it("treats players with no recorded tier as Quad 4 and does not modify its input", () => {
    const ladder = ["a", "zz"];
    expect(insertByTier(ladder, { a: 1 }, "x", 3)).toEqual(["a", "x", "zz"]);
    expect(ladder).toEqual(["a", "zz"]);
    expect(insertByTier([], {}, "x", 2)).toEqual(["x"]);
  });
});
