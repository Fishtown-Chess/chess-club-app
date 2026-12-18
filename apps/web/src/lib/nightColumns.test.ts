import { nightCells } from "./nightColumns";

describe("a meetup's columns on a wide screen (#236)", () => {
  it("names a Swiss meetup's format and says its rounds in full", () => {
    expect(nightCells({ format: "swiss", rounds: 5 })).toEqual([
      { key: "format", text: "Swiss" },
      { key: "rounds", text: "5", said: "rounds", number: true },
    ]);
  });

  it("says Social for a casual meetup, which has no rounds (#414)", () => {
    expect(nightCells({ format: "casual", rounds: null }, "6 coming")).toEqual([
      { key: "format", text: "Social" },
      { key: "players", text: "6 coming" },
      { key: "rounds", text: "", number: true },
    ]);
  });
});
