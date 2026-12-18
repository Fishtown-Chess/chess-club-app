import { describe, expect, it } from "vitest";
import {
  comingLine,
  endOfNightCard,
  gamesMilestone,
  namesInWords,
  nextNightLine,
  ordinalOf,
  whoIsComing,
  yourNightLine,
  type EndOfNightInput,
  type NextNight,
} from "./end-of-night.ts";

const wednesday: NextNight = { day: "Wednesday 25 Nov", time: "7 PM", casual: false, you: { kind: "room" } };

// A regular: three nights this season before tonight, 14 games before tonight's 4.
const regular: EndOfNightInput = {
  on: true,
  nightsBefore: 7,
  seasonNightsBefore: 3,
  gamesBefore: 14,
  gamesTonight: 4,
  coming: ["Sam", "Priya"],
  next: wednesday,
};

// A first-timer: nothing before tonight, and none of tonight's opponents has counted in yet.
const firstTimer: EndOfNightInput = {
  on: true,
  nightsBefore: 0,
  seasonNightsBefore: 0,
  gamesBefore: 0,
  gamesTonight: 4,
  coming: [],
  next: wednesday,
};

/** Every line the card can say, for the checks every card must pass. */
const allText = (input: EndOfNightInput) => endOfNightCard(input)?.lines.join(" ") ?? "";

describe("endOfNightCard", () => {
  it("gives a regular three lines and Count me in", () => {
    expect(endOfNightCard(regular)).toEqual({
      lines: [
        "Your 4th meetup this season.",
        "Sam and Priya, who you played today, are coming on Wednesday 25 Nov.",
        "Next meetup: Wednesday 25 Nov, 7 PM.",
      ],
      button: "Count me in",
    });
  });

  it("gives a first-timer their first night, and never an empty line about who is coming", () => {
    expect(endOfNightCard(firstTimer)).toEqual({
      lines: ["Your first meetup at the club.", "Next meetup: Wednesday 25 Nov, 7 PM."],
      button: "Count me in",
    });
  });

  it("names a first-timer's opponent who has counted in", () => {
    expect(endOfNightCard({ ...firstTimer, coming: ["Priya"] })?.lines).toEqual([
      "Your first meetup at the club.",
      "Priya, who you played today, is coming on Wednesday 25 Nov.",
      "Next meetup: Wednesday 25 Nov, 7 PM.",
    ]);
  });

  it("says no number about anyone's rating, so a hidden rating stays hidden", () => {
    // The card reads no rating at all: the player's own hidden one, or an opponent's, has nowhere to show.
    const hidden = { ...regular, coming: ["Ellie Park"] };
    const text = allText(hidden);
    expect(text).toBe("Your 4th meetup this season. Ellie Park, who you played today, is coming on Wednesday 25 Nov. Next meetup: Wednesday 25 Nov, 7 PM.");
    // The only figures are the night's ordinal and the date and time.
    expect(text.match(/\d+/g)).toEqual(["4", "25", "25", "7"]);
  });

  it("says when no next night is open yet, with no button and nobody named", () => {
    expect(endOfNightCard({ ...regular, coming: [], next: null })).toEqual({
      lines: ["Your 4th meetup this season.", "The next meetup isn't open yet. It shows up here when an organizer opens it."],
      button: null,
    });
    // Names without a night to come to are left out, too.
    expect(endOfNightCard({ ...regular, next: null })?.lines).toHaveLength(2);
  });

  it("offers the waitlist on a full next night", () => {
    expect(endOfNightCard({ ...regular, next: { ...wednesday, you: { kind: "full" } } })).toEqual({
      lines: [
        "Your 4th meetup this season.",
        "Sam and Priya, who you played today, are coming on Wednesday 25 Nov.",
        "Next meetup: Wednesday 25 Nov, 7 PM. It's full, so counting in puts you on the waitlist.",
      ],
      button: "Join the waitlist",
    });
  });

  it("says where the player stands once they have counted in, with no button", () => {
    expect(nextNightLine({ ...wednesday, you: { kind: "in" } })).toEqual({
      line: "Next meetup: Wednesday 25 Nov, 7 PM. You're on the list.",
      button: null,
    });
    expect(nextNightLine({ ...wednesday, you: { kind: "waiting", place: 2 } })).toEqual({
      line: "Next meetup: Wednesday 25 Nov, 7 PM. You're 2nd on the waitlist.",
      button: null,
    });
  });

  it("names a casual next night's kind in words", () => {
    expect(nextNightLine({ ...wednesday, time: "7:30 PM", casual: true })).toEqual({
      line: "Next meetup: Wednesday 25 Nov, 7:30 PM. Social meetup: play whoever's free.",
      button: "Count me in",
    });
  });

  it("is not there at all when the player turned it off", () => {
    expect(endOfNightCard({ ...regular, on: false })).toBeNull();
    expect(endOfNightCard({ ...firstTimer, on: false })).toBeNull();
  });

  it("never has more than three lines, an exclamation mark or a streak", () => {
    const cards = [regular, firstTimer, { ...regular, coming: ["A", "B", "C", "D", "E"] }, { ...regular, next: null }];
    for (const input of cards) {
      const card = endOfNightCard(input)!;
      expect(card.lines.length).toBeLessThanOrEqual(3);
      const text = card.lines.join(" ");
      expect(text).not.toMatch(/!|streak|in a row|don't miss|only \d/i);
    }
  });
});

describe("yourNightLine", () => {
  it("counts the season's nights, tonight's included", () => {
    expect(yourNightLine({ nightsBefore: 4, seasonNightsBefore: 0, gamesBefore: 12, gamesTonight: 4 })).toBe("Your first meetup this season.");
    expect(yourNightLine({ nightsBefore: 4, seasonNightsBefore: 1, gamesBefore: 12, gamesTonight: 4 })).toBe("Your 2nd meetup this season.");
  });

  it("counts the club's nights when tonight is in no season", () => {
    expect(yourNightLine({ nightsBefore: 2, seasonNightsBefore: null, gamesBefore: 3, gamesTonight: 3 })).toBe("Your 3rd meetup at the club.");
  });

  it("says a round number of games, the night it is reached", () => {
    expect(yourNightLine({ nightsBefore: 2, seasonNightsBefore: 2, gamesBefore: 8, gamesTonight: 4 })).toBe("That makes 10 games at the club.");
    // A first night is said first, whatever else is true.
    expect(yourNightLine({ nightsBefore: 0, seasonNightsBefore: 0, gamesBefore: 0, gamesTonight: 10 })).toBe("Your first meetup at the club.");
  });
});

describe("gamesMilestone", () => {
  it("is 10, 25 and 50, then every hundred, on the night it is crossed", () => {
    expect(gamesMilestone(9, 1)).toBe(10);
    expect(gamesMilestone(10, 4)).toBeNull();
    expect(gamesMilestone(22, 5)).toBe(25);
    expect(gamesMilestone(48, 4)).toBe(50);
    expect(gamesMilestone(97, 5)).toBe(100);
    expect(gamesMilestone(120, 5)).toBeNull();
    expect(gamesMilestone(198, 3)).toBe(200);
    expect(gamesMilestone(3, 0)).toBeNull();
  });
});

describe("comingLine and namesInWords", () => {
  it("joins names as people say them", () => {
    expect(namesInWords([])).toBe("");
    expect(namesInWords(["Sam"])).toBe("Sam");
    expect(namesInWords(["Sam", "Priya"])).toBe("Sam and Priya");
    expect(namesInWords(["Sam", "Priya", "Alex"])).toBe("Sam, Priya and Alex");
    expect(namesInWords(["Sam", "Priya", "Alex", "Jo", "Mo"])).toBe("Sam, Priya, Alex and 2 more");
  });

  it("is left out with nobody to name, or no night to come to", () => {
    expect(comingLine([], wednesday)).toBeNull();
    expect(comingLine(["Sam"], null)).toBeNull();
  });
});

describe("whoIsComing", () => {
  const met = [
    { id: "sam", name: "Sam" },
    { id: "jo", name: "Jo" },
    { id: "priya", name: "Priya" },
    { id: "sam", name: "Sam" },
    { id: "me", name: "Me" },
  ];

  it("names only those who counted in, once each, in the order they were played", () => {
    expect(whoIsComing(met, new Set(["priya", "sam", "me"]), "me")).toEqual(["Sam", "Priya"]);
  });

  it("names nobody when none of them counted in", () => {
    expect(whoIsComing(met, new Set(["someone-else"]), "me")).toEqual([]);
  });
});

describe("ordinalOf", () => {
  it("words a count as a place", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinalOf)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th",
    ]);
  });
});
