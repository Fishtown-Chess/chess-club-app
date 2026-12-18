import { addHeard, HEARD_SOURCES, heardLine, NO_ANSWERS } from "./heard";

describe("how they heard about the club", () => {
  it("offers the brand guide's answers, in its order, and something else", () => {
    expect(HEARD_SOURCES.map((source) => source.label)).toEqual(["Instagram", "Reddit", "A friend", "Walked by", "Somewhere else"]);
  });

  it("says a night's answers, most first, and how many did not say", () => {
    expect(heardLine({ ...NO_ANSWERS, friend: 1, instagram: 2 }, 4)).toBe("How they heard: Instagram 2, a friend 1. 1 didn't say.");
    expect(heardLine({ ...NO_ANSWERS, walked_by: 1 }, 1)).toBe("How they heard: walked by 1.");
  });

  it("says when nobody said, and nothing when nobody was new", () => {
    expect(heardLine(NO_ANSWERS, 1)).toBe("How they heard: they didn't say.");
    expect(heardLine(NO_ANSWERS, 3)).toBe("How they heard: none of them said.");
    expect(heardLine(NO_ANSWERS, 0)).toBeNull();
  });

  it("adds nights up", () => {
    expect(addHeard([{ ...NO_ANSWERS, reddit: 1 }, { ...NO_ANSWERS, reddit: 2, other: 1 }])).toEqual({ ...NO_ANSWERS, reddit: 3, other: 1 });
  });
});
