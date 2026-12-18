import { answeredLine, askQuestion, cleanLine, commentsOf, countChoices, nightsToList, type Answer, type NightAnswers } from "./feedback";

const night = { name: "Swiss night 4", startsAt: "2026-11-15T21:00:00Z" };

describe("the card's question", () => {
  it("asks about tonight while the home screen still shows the night as tonight's", () => {
    expect(askQuestion(night, new Date("2026-11-16T01:30:00Z"))).toBe("How was the meetup?");
    expect(askQuestion(night, new Date("2026-11-16T02:59:00Z"))).toBe("How was the meetup?");
  });

  it("names the night once six hours have passed since it started", () => {
    expect(askQuestion(night, new Date("2026-11-16T03:00:00Z"))).toBe("How was Swiss night 4?");
    expect(askQuestion(night, new Date("2026-11-22T22:00:00Z"))).toBe("How was Swiss night 4?");
  });

  // Under another night's card, "tonight" read as that night.
  it("names the night when the home screen shows another one, however recent", () => {
    const asked = { ...night, eventId: "n4" };
    expect(askQuestion(asked, new Date("2026-11-16T01:30:00Z"), "n5")).toBe("How was Swiss night 4?");
    expect(askQuestion(asked, new Date("2026-11-16T01:30:00Z"), "n4")).toBe("How was the meetup?");
    expect(askQuestion(asked, new Date("2026-11-16T01:30:00Z"), null)).toBe("How was the meetup?");
  });
});

describe("a player's line", () => {
  it("is kept as one line with nothing at either end, as the database keeps it", () => {
    expect(cleanLine("  A longer break\n between   rounds.  ")).toBe("A longer break between rounds.");
    expect(cleanLine(" \n\t ")).toBe("");
  });
});

describe("a night's answers", () => {
  const answers: Answer[] = [
    { choice: "not_great", comment: "Too loud by the bar." },
    { choice: "great", comment: null },
    { choice: "fine", comment: "More clocks." },
    { choice: "great", comment: "Five rounds is right." },
    { choice: "great", comment: "A good room." },
    { choice: "fine", comment: null },
  ];

  it("counts how many gave each answer", () => {
    expect(countChoices(answers)).toEqual({ great: 3, fine: 2, not_great: 1 });
    expect(countChoices([])).toEqual({ great: 0, fine: 0, not_great: 0 });
  });

  it("lists the lines by answer and then by their words, never in the order they came", () => {
    expect(commentsOf(answers)).toEqual([
      { choice: "great", comment: "A good room." },
      { choice: "great", comment: "Five rounds is right." },
      { choice: "fine", comment: "More clocks." },
      { choice: "not_great", comment: "Too loud by the bar." },
    ]);
    // The same answers arriving in another order read the same.
    expect(commentsOf([...answers].reverse())).toEqual(commentsOf(answers));
  });

  it("says how many of those who played answered", () => {
    expect(answeredLine(7, 12)).toBe("7 of 12 players answered.");
    expect(answeredLine(1, 1)).toBe("1 of 1 player answered.");
    expect(answeredLine(0, 12)).toBe("Nobody has answered yet. 12 played.");
    expect(answeredLine(0, 0)).toBe("Nobody has answered.");
  });

  it("gives the count alone when a correction left fewer players than answers", () => {
    expect(answeredLine(5, 4)).toBe("5 answered.");
  });
});

describe("the nights the organizer's screen lists", () => {
  const of = (id: string, count: number): NightAnswers => ({
    night: { id, name: id, startsAt: "2026-11-15T21:00:00Z" },
    played: 12,
    answers: Array.from({ length: count }, () => ({ choice: "great" as const, comment: null })),
  });

  it("lists the latest night even when nobody has answered, and the others only when somebody has", () => {
    expect(nightsToList([of("n4", 0), of("n3", 2), of("n2", 0), of("n1", 1)]).map((n) => n.night.id)).toEqual(["n4", "n3", "n1"]);
  });

  it("lists nothing when no night has closed", () => {
    expect(nightsToList([])).toEqual([]);
  });
});
