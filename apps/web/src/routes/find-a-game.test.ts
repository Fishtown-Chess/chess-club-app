// The player's place at a social meetup that keeps finding games, and what their card says.
import { findsGames, type Attendee, type Board, type BoardPlayer, type Night, type Tonight } from "../events/events";
import { AFTER_THIS_GAME, FIND, ROOM_MOVED_ON, SAID_ENOUGH, SAID_NOBODY_ENOUGH, STOP, TOO_SOON, buttonFor, cardWords, refusalWords, sayOffer, seatOf, tapNote, type Seat } from "./find-a-game";

const ME = "u-ellie";
const night: Night = {
  id: "n1",
  name: "Social Sunday",
  status: "open",
  format: "casual",
  startsAt: "2027-01-17T21:00:00Z",
  checkinOpensAt: "2027-01-17T20:30:00Z",
  checkinClosesAt: "2027-01-18T01:00:00Z",
  location: "The back room",
  rounds: null,
  timeControl: { minutes: 10, increment: 0 },
  boards: 12,
};
const PAIRED = "2027-01-17T21:10:00Z";
const SOON_AFTER = new Date("2027-01-17T21:12:00Z");
const MUCH_LATER = new Date("2027-01-17T21:15:00Z");

const person = (userId: string, displayName: string, checkedIn = true): Attendee => ({ userId, displayName, rating: null, signedUp: true, checkedIn });
const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: null });
const ellie = player(ME, "Ellie Park");
const sam = player("u-sam", "Sam Okafor");
const board = (n: number, white: BoardPlayer, black: BoardPlayer, more: Partial<Board> = {}): Board => ({
  board: n,
  gameId: `game-${n}`,
  white,
  black,
  result: null,
  status: "pending",
  pairedAt: PAIRED,
  heldBy: null,
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
  ...more,
});
const room = (boards: Board[], more: Partial<Tonight> = {}): Tonight => ({
  night,
  attendees: [person(ME, "Ellie Park"), person("u-sam", "Sam Okafor"), person("u-ann", "Ann Lee")],
  rounds: [{ number: 1, pairing: "casual", boards }],
  final: null,
  looking: [],
  ...more,
});

describe("findsGames", () => {
  it("is a social meetup with a number of boards", () => {
    expect(findsGames(night)).toBe(true);
    expect(findsGames({ format: "casual", boards: null })).toBe(false);
    expect(findsGames({ format: "casual" })).toBe(false);
    expect(findsGames({ format: "swiss", boards: 12 })).toBe(false);
  });
});

describe("seatOf", () => {
  it("has nobody's place at a meetup that does not find games, before the start, once closed, or for someone not checked in", () => {
    expect(seatOf({ ...room([]), night: { ...night, boards: null } }, ME, SOON_AFTER)).toBeNull();
    expect(seatOf({ ...room([]), rounds: [] }, ME, SOON_AFTER)).toBeNull();
    expect(seatOf({ ...room([]), night: { ...night, status: "closed" } }, ME, SOON_AFTER)).toBeNull();
    expect(seatOf(room([]), "u-nobody", SOON_AFTER)).toBeNull();
    expect(seatOf({ ...room([]), attendees: [person(ME, "Ellie Park", false)] }, ME, SOON_AFTER)).toBeNull();
  });

  it("is the game the player is in, with who was already at the board while the pairing is five minutes young", () => {
    const sent = seatOf(room([board(7, sam, ellie, { heldBy: "u-sam" })]), ME, SOON_AFTER);
    expect(sent).toEqual({ kind: "playing", board: 7, gameId: "game-7", colour: "black", opponent: "Sam Okafor", met: "they-wait" });
    expect(seatOf(room([board(7, ellie, sam, { heldBy: ME })]), ME, SOON_AFTER)).toMatchObject({ colour: "white", met: "they-come" });
    expect(seatOf(room([board(7, ellie, sam)]), ME, SOON_AFTER)).toMatchObject({ met: "both-sent" });
  });

  it("says nothing of how they met once five minutes have passed, or where the time of the pairing was not read", () => {
    expect(seatOf(room([board(7, sam, ellie, { heldBy: "u-sam" })]), ME, MUCH_LATER)).toMatchObject({ kind: "playing", met: null });
    const unread = board(7, sam, ellie);
    delete unread.pairedAt;
    expect(seatOf(room([unread]), ME, SOON_AFTER)).toMatchObject({ kind: "playing", met: null });
  });

  it("is waiting at a board, next in line with how many are ahead, or in no game", () => {
    const others = [board(1, sam, player("u-ann", "Ann Lee"))];
    expect(seatOf(room(others, { looking: [{ userId: ME, board: 7, since: PAIRED }] }), ME, SOON_AFTER)).toEqual({ kind: "waiting", board: 7 });
    const line = [
      { userId: "u-sam", board: null, since: "2027-01-17T21:11:00Z" },
      { userId: "u-ann", board: 3, since: "2027-01-17T21:09:00Z" },
      { userId: ME, board: null, since: "2027-01-17T21:11:30Z" },
      { userId: "u-cy", board: null, since: "2027-01-17T21:11:40Z" },
    ];
    expect(seatOf(room([], { looking: line }), ME, SOON_AFTER)).toEqual({ kind: "next", ahead: 1 });
    expect(seatOf(room([], { looking: line }), "u-sam", SOON_AFTER)).toEqual({ kind: "next", ahead: 0 });
    expect(seatOf(room(others), ME, SOON_AFTER)).toEqual({ kind: "idle" });
    const unread = room(others);
    delete unread.looking;
    expect(seatOf(unread, ME, SOON_AFTER)).toEqual({ kind: "idle" });
  });

  it("counts who is ahead by the line's order, not the clock: the start puts several in line in the same instant", () => {
    const line = [
      { userId: "u-sam", board: null, since: PAIRED },
      { userId: ME, board: null, since: PAIRED },
    ];
    expect(seatOf(room([], { looking: line }), "u-sam", SOON_AFTER)).toEqual({ kind: "next", ahead: 0 });
    expect(seatOf(room([], { looking: line }), ME, SOON_AFTER)).toEqual({ kind: "next", ahead: 1 });
  });
});

const playing = (met: Extract<Seat, { kind: "playing" }>["met"], colour: "white" | "black" = "white"): Seat => ({
  kind: "playing",
  board: 7,
  gameId: "game-7",
  colour,
  opponent: "Sam Okafor",
  met,
});

describe("cardWords", () => {
  it("says the board, the colour and the opponent, and how they met while that is news", () => {
    expect(cardWords(playing(null))).toEqual({ board: 7, say: "You have White against Sam Okafor.", more: AFTER_THIS_GAME });
    expect(cardWords(playing("both-sent", "black"))).toEqual({ board: 7, say: "You have Black against Sam Okafor.", more: AFTER_THIS_GAME });
    expect(cardWords(playing("they-wait", "black"))).toEqual({ board: 7, say: "Sam Okafor is waiting for you there. You have Black.", more: null });
    expect(cardWords(playing("they-come"))).toEqual({ board: 7, say: "Sam Okafor is on the way to you. You have White.", more: null });
  });

  it("tells someone waiting to stay put, and someone with no board where they are in line", () => {
    expect(cardWords({ kind: "waiting", board: 7 })).toEqual({
      board: 7,
      say: "Wait here. The next person who wants a game is sent to you. You can put your phone away.",
      more: null,
    });
    expect(cardWords({ kind: "next", ahead: 0 })).toEqual({
      board: null,
      say: "Every board is in use.",
      more: "You're next: your board shows here when one frees up.",
    });
    expect(cardWords({ kind: "next", ahead: 1 }).more).toBe("You're in line, with 1 person ahead of you: your board shows here when one frees up.");
    expect(cardWords({ kind: "next", ahead: 3 }).more).toBe("You're in line, with 3 people ahead of you: your board shows here when one frees up.");
    expect(cardWords({ kind: "idle" })).toEqual({ board: null, say: "You're not in a game.", more: "Play whoever's free, or let the app find you someone." });
  });

  it("keeps a name written right to left apart from the words around it", () => {
    expect(cardWords({ ...playing(null), opponent: "يوسف الخطيب" } as Seat).say).toBe("You have White against \u2068يوسف الخطيب\u2069.");
  });
});

describe("buttonFor", () => {
  it("is the way out of the line for someone in it, and the way in for everyone else", () => {
    expect(buttonFor({ kind: "waiting", board: 7 })).toEqual({ label: STOP, tap: { kind: "stop" } });
    expect(buttonFor({ kind: "next", ahead: 0 })).toEqual({ label: STOP, tap: { kind: "stop" } });
    expect(buttonFor({ kind: "idle" })).toEqual({ label: FIND, tap: { kind: "find", endingGameId: null } });
    expect(buttonFor(playing(null))).toEqual({ label: FIND, tap: { kind: "find", endingGameId: "game-7" } });
  });
});

describe("sayOffer", () => {
  it("offers nothing where the app has not just pointed the player at a board", () => {
    expect(sayOffer(playing(null))).toBeNull();
    expect(sayOffer({ kind: "next", ahead: 0 })).toBeNull();
    expect(sayOffer({ kind: "idle" })).toBeNull();
  });

  it("lets someone waiting at a board say a game is already on it", () => {
    expect(sayOffer({ kind: "waiting", board: 7 })).toEqual({
      board: 7,
      statement: "You are waiting here for a game.",
      choices: [{ seen: "in_use", label: "A game is already on here" }],
      hint: "The board is marked in use and you wait for another. You keep your place in line.",
    });
  });

  it("lets someone sent to a board say nobody is there, or that a game is already on", () => {
    const either = [
      { seen: "nobody", label: "Nobody is here" },
      { seen: "in_use", label: "A game is already on here" },
    ];
    const hint = "With nobody here, you wait at board 7. With a game on it, the board is marked in use and you wait for another. You keep your place in line. Sam Okafor has to tap again to be found a game.";
    expect(sayOffer(playing("they-wait"))).toEqual({ board: 7, statement: "Sam Okafor should be waiting here for you.", choices: either, hint });
    expect(sayOffer(playing("both-sent"))).toEqual({ board: 7, statement: "Sam Okafor was sent here to play you.", choices: either, hint });
  });

  it("lets someone an opponent was sent to say nobody came", () => {
    expect(sayOffer(playing("they-come"))).toEqual({
      board: 7,
      statement: "Sam Okafor was sent here to play you.",
      choices: [{ seen: "nobody", label: "Nobody came" }],
      hint: "You stay at board 7 and keep your place in line. Sam Okafor has to tap again to be found a game.",
    });
  });
});

describe("refusalWords", () => {
  it("says which limit a tap met, and of any other refusal that the room changed first", () => {
    expect(refusalWords("FSK08")).toBe(TOO_SOON);
    expect(refusalWords("FSK09")).toBe(SAID_ENOUGH);
    expect(refusalWords("FSK10")).toBe(SAID_NOBODY_ENOUGH);
    expect(refusalWords("FSK05")).toBe(ROOM_MOVED_ON);
    // The copy rules: no em dash in either.
    expect(TOO_SOON + SAID_ENOUGH + SAID_NOBODY_ENOUGH).not.toMatch(/\u2014/);
  });
});

describe("tapNote", () => {
  it("says what the tap was, for the line that offers to undo it", () => {
    expect(tapNote({ kind: "find", endingGameId: "game-7" }, playing(null))).toBe("Your game with Sam Okafor is over.");
    expect(tapNote({ kind: "find", endingGameId: null }, { kind: "idle" })).toBe("You asked for a game.");
    expect(tapNote({ kind: "stop" }, { kind: "waiting", board: 7 })).toBe("You stopped looking.");
    expect(tapNote({ kind: "say", seen: "nobody" }, playing("they-wait"))).toBe("You said nobody is here.");
    expect(tapNote({ kind: "say", seen: "nobody" }, playing("they-come"))).toBe("You said nobody came.");
    expect(tapNote({ kind: "say", seen: "in_use" }, { kind: "waiting", board: 7 })).toBe("You said a game is already on at board 7.");
    expect(tapNote({ kind: "say", seen: "in_use" }, { kind: "idle" })).toBe("You said a game is already on there.");
  });
});
