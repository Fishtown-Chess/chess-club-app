import type { Attendee, Board, BoardPlayer, Night, Round, Tonight } from "../events/events";
import { cardFor, countedIn, dayWords, endOfNightDue, opponentsTonight, placeFor, timeWords, type EndOfNightFacts } from "./end-of-night";

// Ellie plays three rounds: Sam, then a bye, then Priya. Jo plays elsewhere.
const ME = "ellie";
const player = (userId: string, displayName: string, rating: number | null = 1200): BoardPlayer => ({ userId, displayName, rating });
const ELLIE = player(ME, "Ellie Park", null);
const SAM = player("sam", "Sam Okafor");
const PRIYA = player("priya", "Priya Raman");
const JO = player("jo", "Jo March");
const ALEX = player("alex", "Alex Kim");

let gameNumber = 0;
const board = (white: BoardPlayer, black: BoardPlayer | null, result: Board["result"] = "1-0", status: Board["status"] = "final"): Board => ({
  board: 1,
  gameId: `g${++gameNumber}`,
  white,
  black,
  result,
  status,
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});

const NIGHT: Night = {
  id: "n4",
  name: "Swiss night 4",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-19T00:00:00Z",
  checkinOpensAt: "2026-11-18T23:30:00Z",
  checkinClosesAt: "2026-11-19T00:15:00Z",
  location: null,
  rounds: 3,
  timeControl: { minutes: 10, increment: 0 },
};

const attendee = (userId: string, done: Partial<Attendee> = {}): Attendee => ({
  userId,
  displayName: userId,
  rating: null,
  signedUp: true,
  checkedIn: true,
  ...done,
});

function tonightWith(rounds: Round[], night: Partial<Night> = {}, me: Partial<Attendee> = {}): Tonight {
  return { night: { ...NIGHT, ...night }, attendees: [attendee(ME, me), attendee("sam"), attendee("priya"), attendee("jo")], rounds, final: null };
}

const round1: Round = { number: 1, boards: [board(ELLIE, SAM, "0-1"), board(JO, ALEX)] };
const round2: Round = { number: 2, boards: [board(SAM, JO), board(ELLIE, null, "+/-")] };
const round3 = (result: Board["result"] = "1/2-1/2", status: Board["status"] = "final"): Round => ({
  number: 3,
  boards: [board(PRIYA, ELLIE, result, status), board(SAM, ALEX)],
});
const played = tonightWith([round1, round2, round3()]);

// Wednesday 25 Nov, 7 PM in Rookwood (midnight UTC).
const NEXT_NIGHT: Night = {
  ...NIGHT,
  id: "n5",
  name: "Swiss night 5",
  startsAt: "2026-11-26T00:00:00Z",
  checkinOpensAt: "2026-11-25T23:30:00Z",
  checkinClosesAt: "2026-11-26T00:15:00Z",
};
const nextNight = (attendees: Attendee[], night: Partial<Night> = {}, spaces: Tonight["spaces"] = null): Tonight => ({
  night: { ...NEXT_NIGHT, ...night },
  attendees,
  rounds: [],
  final: null,
  spaces,
});
const coming = (...ids: string[]) => ids.map((id) => attendee(id, { checkedIn: false }));

const regular: EndOfNightFacts = {
  on: true,
  nightsBefore: 6,
  seasonNightsBefore: 2,
  gamesBefore: 20,
  next: nextNight(coming("sam", "priya", "jo")),
};
const firstTimer: EndOfNightFacts = { on: true, nightsBefore: 0, seasonNightsBefore: 0, gamesBefore: 0, next: nextNight(coming("jo")) };

describe("endOfNightDue", () => {
  it("is due once the player's game in the night's last round has a result", () => {
    expect(endOfNightDue(played, ME)).toBe(true);
    expect(endOfNightDue(tonightWith([round1, round2, round3(null, "pending")]), ME)).toBe(false);
  });

  it("is not due while rounds are still to come", () => {
    expect(endOfNightDue(tonightWith([round1, round2]), ME)).toBe(false);
    expect(endOfNightDue(tonightWith([round1, round2, round3()], { rounds: null }), ME)).toBe(false);
  });

  it("waits while the player's last game has a no-show claim on it", () => {
    const claimed = round3();
    claimed.boards[0] = { ...claimed.boards[0]!, noShowClaim: { id: "c", claimedBy: ME, absentUserId: "priya" } };
    expect(endOfNightDue(tonightWith([round1, round2, claimed]), ME)).toBe(false);
  });

  it("is due when the player sits out the last round, or has its bye", () => {
    const withoutMe: Round = { number: 3, boards: [board(PRIYA, SAM)] };
    expect(endOfNightDue(tonightWith([round1, round2, withoutMe]), ME)).toBe(true);
    const myBye: Round = { number: 3, boards: [board(PRIYA, SAM), board(ELLIE, null, "+/-")] };
    expect(endOfNightDue(tonightWith([round1, round2, myBye]), ME)).toBe(true);
  });

  it("is due when the player has said they're leaving, or the organizer closed the night", () => {
    expect(endOfNightDue(tonightWith([round1], {}, { checkedIn: false, leftAfterRound: 1 }), ME)).toBe(true);
    expect(endOfNightDue(tonightWith([round1], { status: "closed" }), ME)).toBe(true);
  });

  it("is never due for someone who did not play, or on a cancelled night", () => {
    expect(endOfNightDue(played, "nobody")).toBe(false);
    expect(endOfNightDue(tonightWith([round1, round2, round3()], { status: "cancelled" }), ME)).toBe(false);
    // A player who checked in but was never paired leaves with no card about a night they did not play.
    expect(endOfNightDue(tonightWith([], { status: "closed" }), ME)).toBe(false);
  });

  it("waits on a casual night for the player to leave or the night to close", () => {
    const casual: Round = { number: 1, boards: [board(ELLIE, SAM, null, "pending")] };
    expect(endOfNightDue(tonightWith([casual], { format: "casual", rounds: 1 }), ME)).toBe(false);
    expect(endOfNightDue(tonightWith([casual], { format: "casual", status: "closed" }), ME)).toBe(true);
  });
});

describe("what the card is made of", () => {
  it("lists the people the player met, in order, with no one for a bye", () => {
    expect(opponentsTonight(played, ME)).toEqual([
      { id: "sam", name: "Sam Okafor" },
      { id: "priya", name: "Priya Raman" },
    ]);
  });

  it("counts in whoever is on the next night's list or its waitlist", () => {
    const waiting = { limit: 2, taken: 2, releasesAt: NEXT_NIGHT.startsAt, released: false, waiting: [SAM] };
    expect([...countedIn(nextNight([attendee("priya", { checkedIn: false }), attendee("jo", { signedUp: false, checkedIn: false })], {}, waiting))]).toEqual([
      "priya",
      "sam",
    ]);
  });

  it("puts the player where Tonight's card would", () => {
    expect(placeFor(nextNight(coming("sam")), ME)).toEqual({ kind: "room" });
    expect(placeFor(nextNight(coming(ME)), ME)).toEqual({ kind: "in" });
    expect(placeFor(nextNight([attendee(ME)]), ME)).toEqual({ kind: "in" });
    const full = { limit: 1, taken: 1, releasesAt: NEXT_NIGHT.startsAt, released: false, waiting: [SAM] };
    expect(placeFor(nextNight(coming("priya"), { spaces: 1 }, full), ME)).toEqual({ kind: "full" });
    expect(placeFor(nextNight(coming("priya"), { spaces: 1 }, { ...full, waiting: [SAM, ELLIE] }), ME)).toEqual({ kind: "waiting", place: 2 });
    expect(placeFor(nextNight(coming(ME), { spaces: 1 }, full), ME)).toEqual({ kind: "in" });
    expect(placeFor(nextNight([attendee(ME)], { spaces: 1 }, full), ME)).toEqual({ kind: "in" });
    expect(placeFor(nextNight([], { spaces: 4 }, { ...full, limit: 4, waiting: [] }), ME)).toEqual({ kind: "room" });
  });

  it("words the date and time in the club's time", () => {
    expect(dayWords(NEXT_NIGHT.startsAt)).toBe("Wednesday 25 Nov");
    expect(timeWords(NEXT_NIGHT.startsAt)).toBe("7 PM");
    expect(timeWords("2026-11-26T00:30:00Z")).toBe("7:30 PM");
  });
});

describe("cardFor", () => {
  it("gives a regular their night, who they played that's coming, and the next night", () => {
    expect(cardFor(played, regular, ME)).toEqual({
      lines: [
        "Your 3rd meetup this season.",
        "Sam Okafor and Priya Raman, who you played today, are coming on Wednesday 25 Nov.",
        "Next meetup: Wednesday 25 Nov, 7 PM.",
      ],
      button: "Count me in",
    });
  });

  it("gives a first-timer their first night and no empty line about who is coming", () => {
    expect(cardFor(played, firstTimer, ME)).toEqual({
      lines: ["Your first meetup at the club.", "Next meetup: Wednesday 25 Nov, 7 PM."],
      button: "Count me in",
    });
  });

  it("shows no rating, the player's hidden one or anyone else's", () => {
    // Ellie hides her rating: her boards carry none. Her opponents' ratings are on the boards, and
    // the card still says none of them.
    const text = cardFor(played, regular, ME)!.lines.join(" ");
    expect(text).not.toMatch(/1200|\(\d+\)/);
  });

  it("says when no next night is open yet, with no button", () => {
    expect(cardFor(played, { ...regular, next: null }, ME)).toEqual({
      lines: ["Your 3rd meetup this season.", "The next meetup isn't open yet. It shows up here when an organizer opens it."],
      button: null,
    });
  });

  it("offers the waitlist when the next night is full", () => {
    const full = { limit: 2, taken: 2, releasesAt: NEXT_NIGHT.startsAt, released: false, waiting: [] };
    const card = cardFor(played, { ...regular, next: nextNight(coming("sam", "priya"), { spaces: 2 }, full) }, ME)!;
    expect(card.lines.at(-1)).toBe("Next meetup: Wednesday 25 Nov, 7 PM. It's full, so counting in puts you on the waitlist.");
    expect(card.button).toBe("Join the waitlist");
  });

  it("names a casual next night's kind", () => {
    const card = cardFor(played, { ...regular, next: nextNight(coming(), { format: "casual" }) }, ME)!;
    expect(card.lines).toEqual(["Your 3rd meetup this season.", "Next meetup: Wednesday 25 Nov, 7 PM. Casual meetup: play whoever's free."]);
  });

  it("is not there when the player turned it off", () => {
    expect(cardFor(played, { ...regular, on: false }, ME)).toBeNull();
  });
});
