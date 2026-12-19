// The organizer's map at a social meetup that keeps finding games.
import type { Attendee, Board, BoardPlayer, Night, Tonight } from "../../events/events";
import { canSitWith, doneOf, needsYou, needWords, notInAGame, placeOf, screenLines, tapLine, tilesOf, tileWords } from "./room-map";

const NOW = new Date("2027-01-17T22:00:00Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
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
  boards: 6,
};
const person = (userId: string, displayName: string, checkedIn = true): Attendee => ({ userId, displayName, rating: null, signedUp: true, checkedIn });
const player = (userId: string, displayName: string): BoardPlayer => ({ userId, displayName, rating: null });
const kofi = player("u-kofi", "Kofi Mensah");
const lena = player("u-lena", "Lena Wolf");
const jo = player("u-jo", "Jo Barnes");
const gus = player("u-gus", "Gus Fenn");
const game = (n: number, white: BoardPlayer, black: BoardPlayer, pairedAt: string | undefined): Board => ({
  board: n,
  gameId: `game-${n}`,
  white,
  black,
  result: null,
  status: "pending",
  ...(pairedAt === undefined ? {} : { pairedAt }),
  heldBy: null,
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
});
/** Six boards: Pia waiting at 1 for 2 minutes, a game on 2 for 34, Maya waiting at 3 for 6, 4 in use, a game just made on 5, 6 free. */
const room = (more: Partial<Tonight> = {}): Tonight => ({
  night,
  attendees: [
    person("u-kofi", "Kofi Mensah"),
    person("u-lena", "Lena Wolf"),
    person("u-jo", "Jo Barnes"),
    person("u-gus", "Gus Fenn"),
    person("u-maya", "Maya Lin"),
    person("u-pia", "Pia Lund"),
    person("u-zed", "Zed Moss"),
    person("u-ann", "Ann Lee"),
    person("u-ben", "Ben Ode", false),
  ],
  rounds: [{ number: 1, pairing: "casual", boards: [game(2, kofi, lena, ago(34)), game(5, jo, gus, ago(0))] }],
  final: null,
  looking: [
    { userId: "u-maya", board: 3, since: ago(6) },
    { userId: "u-pia", board: 1, since: ago(2) },
  ],
  inUse: [4],
  ...more,
});

describe("tilesOf", () => {
  it("has a tile for each board in the room, saying what is on it", () => {
    expect(tilesOf(room(), NOW)).toEqual([
      { board: 1, kind: "waiting", who: { userId: "u-pia", name: "Pia Lund" }, minutes: 2, long: false },
      { board: 2, kind: "playing", gameId: "game-2", white: { userId: "u-kofi", name: "Kofi Mensah" }, black: { userId: "u-lena", name: "Lena Wolf" }, minutes: 34 },
      { board: 3, kind: "waiting", who: { userId: "u-maya", name: "Maya Lin" }, minutes: 6, long: true },
      { board: 4, kind: "in-use" },
      { board: 5, kind: "playing", gameId: "game-5", white: { userId: "u-jo", name: "Jo Barnes" }, black: { userId: "u-gus", name: "Gus Fenn" }, minutes: 0 },
      { board: 6, kind: "free" },
    ]);
  });

  it("keeps a board above a lowered board count while a game, a wait or a mark is on it", () => {
    expect(tilesOf(room({ night: { ...night, boards: 3 } }), NOW).map((tile) => tile.board)).toEqual([1, 2, 3, 4, 5]);
    expect(tilesOf(room({ night: { ...night, boards: 3 }, rounds: [{ number: 1, boards: [] }], inUse: [] }), NOW).map((tile) => tile.board)).toEqual([1, 2, 3]);
    // An empty board above it is not shown, nor counted free: nobody is sent there.
    expect(tilesOf(room({ night: { ...night, boards: 3 }, inUse: [] }), NOW).map((tile) => tile.board)).toEqual([1, 2, 3, 5]);
  });

  it("says nothing of how long a game has been on where the store did not read when it was made", () => {
    expect(tilesOf(room({ rounds: [{ number: 1, boards: [game(2, kofi, lena, undefined)] }] }), NOW)[1]).toMatchObject({ kind: "playing", minutes: null });
  });
});

describe("tileWords", () => {
  const [, two, maya, four, five, six] = tilesOf(room(), NOW);
  it("words each kind of board as the mockup does", () => {
    expect(tileWords(maya!)).toEqual({ sub: "6 min", label: "Board 3, Maya Lin waiting for 6 minutes", line: "Maya Lin has waited 6 minutes for a game." });
    expect(tileWords(two!)).toEqual({ sub: "", label: "Board 2, Kofi Mensah and Lena Wolf playing", line: "Kofi Mensah and Lena Wolf, playing for 34 minutes." });
    expect(tileWords(five!).line).toBe("Jo Barnes and Gus Fenn, just sat down.");
    expect(tileWords(four!)).toEqual({ sub: "in use", label: "Board 4, in use without the app", line: "In use without the app. Nobody is sent here." });
    expect(tileWords(six!)).toEqual({ sub: "free", label: "Board 6, free", line: "Free, as far as the app knows." });
    expect(tileWords({ board: 1, kind: "waiting", who: { userId: "u-pia", name: "Pia Lund" }, minutes: 1, long: false }).label).toBe("Board 1, Pia Lund waiting for 1 minute");
    // A wait in its first minute has not been a wait of any length yet.
    expect(tileWords({ board: 1, kind: "waiting", who: { userId: "u-pia", name: "Pia Lund" }, minutes: 0, long: false })).toEqual({
      sub: "0 min",
      label: "Board 1, Pia Lund waiting",
      line: "Pia Lund is waiting for a game.",
    });
    const game2 = { board: 2, kind: "playing", gameId: "game-2", white: { userId: "u-kofi", name: "Kofi Mensah" }, black: { userId: "u-lena", name: "Lena Wolf" } } as const;
    expect(tileWords({ ...game2, minutes: null }).line).toBe("Kofi Mensah and Lena Wolf, playing.");
  });
});

describe("screenLines", () => {
  // The big screen's two lines under each board's number, from across the room.
  it("names who plays and who waits, says a wait of 5 minutes or more in words, and asks people to sit at a free board", () => {
    expect(tilesOf(room(), NOW).map(screenLines)).toEqual([
      ["Pia Lund", "wants a game"],
      ["Kofi Mensah", "Lena Wolf"],
      ["Maya Lin", "waiting 6 min"],
      ["In use", ""],
      ["Jo Barnes", "Gus Fenn"],
      ["Free", "Sit down"],
    ]);
  });
});

describe("needsYou", () => {
  it("asks for someone who has waited 5 minutes at a board, the longest wait first", () => {
    const need = needsYou(room(), NOW);
    expect(need).toEqual({ kind: "waited", name: "Maya Lin", board: 3, minutes: 6 });
    expect(needWords(need!)).toEqual({ label: "Waited 6 min", line: "Maya Lin, board 3", hint: null });
  });

  it("asks first for whoever has no board, however short the wait", () => {
    const looking = [...room().looking!, { userId: "u-zed", board: null, since: ago(4) }, { userId: "u-ann", board: null, since: ago(1) }];
    const need = needsYou(room({ looking }), NOW);
    expect(need).toEqual({ kind: "no-board", name: "Zed Moss", minutes: 4, more: 1 });
    expect(needWords(need!)).toEqual({ label: "No board · 4 min", line: "Zed Moss and 1 more", hint: "End a finished game and the board is theirs." });
    expect(needWords({ kind: "no-board", name: "Zed Moss", minutes: 4, more: 0 }).line).toBe("Zed Moss");
  });

  it("is calm while nobody has waited 5 minutes or is without a board", () => {
    expect(needsYou(room({ looking: [{ userId: "u-maya", board: 3, since: ago(4) }] }), NOW)).toBeNull();
  });
});

describe("who is where", () => {
  const looking = [...room().looking!, { userId: "u-zed", board: null, since: ago(4) }];
  it("lists who is checked in, in no game and not looking, by name", () => {
    expect(notInAGame(room({ looking }))).toEqual([{ userId: "u-ann", name: "Ann Lee" }]);
  });

  it("offers to seat with someone waiting whoever else waits, then whoever is next in line, then whoever is in no game", () => {
    expect(canSitWith(room({ looking }), 3)).toEqual([
      { userId: "u-pia", name: "Pia Lund", note: "waiting at 1" },
      { userId: "u-zed", name: "Zed Moss", note: "next in line" },
      { userId: "u-ann", name: "Ann Lee", note: null },
    ]);
  });

  it("says where a player is, for the line after a tap and the check-in list", () => {
    expect(placeOf(room({ looking }), "u-lena", NOW)).toBe("plays Kofi Mensah at board 2");
    expect(placeOf(room({ looking }), "u-maya", NOW)).toBe("waits at board 3");
    expect(placeOf(room({ looking }), "u-zed", NOW)).toBe("is next in line for a board");
    expect(placeOf(room({ looking }), "u-ann", NOW)).toBeNull();
    expect(placeOf(room({ night: { ...night, boards: null } }), "u-lena", NOW)).toBeNull();
  });
});

describe("the line a tap leaves", () => {
  const before = room();
  it("says what the tap did until the page has looked again", () => {
    expect(tapLine(doneOf({ kind: "find_for", playerId: "u-ann" }, before), before, NOW)).toBe("Finding Ann Lee a game.");
    expect(tapLine(doneOf({ kind: "end", gameId: "game-2" }, before), before, NOW)).toBe("Board 2's game is over.");
    expect(tapLine(doneOf({ kind: "drop", playerId: "u-maya" }, before), before, NOW)).toBe("Maya Lin is not waiting any more.");
    expect(tapLine(doneOf({ kind: "seat", board: 3, playerId: "u-ann", withId: "u-maya" }, before), before, NOW)).toBe("Ann Lee plays Maya Lin at board 3.");
    // The one the tap names: the database seats them or refuses the tap.
    expect(tapLine(doneOf({ kind: "seat", board: 3, playerId: "u-ann", withId: "u-zed" }, before), before, NOW)).toBe("Ann Lee plays Zed Moss at board 3.");
    expect(tapLine(doneOf({ kind: "mark", board: 6 }, before), before, NOW)).toBe("Board 6 is marked in use.");
    expect(tapLine(doneOf({ kind: "free", board: 4 }, before), before, NOW)).toBe("Board 4 is free again.");
  });

  it("then says where the player went, and where a board that came free went", () => {
    const sent = room({ rounds: [{ number: 1, boards: [game(2, kofi, lena, ago(34)), game(3, player("u-maya", "Maya Lin"), player("u-ann", "Ann Lee"), ago(0))] }] });
    expect(tapLine(doneOf({ kind: "find_for", playerId: "u-ann" }, before), sent, NOW)).toBe("Ann Lee plays Maya Lin at board 3.");
    const waits = room({ looking: [{ userId: "u-ann", board: 6, since: ago(0) }] });
    expect(tapLine(doneOf({ kind: "find_for", playerId: "u-ann" }, before), waits, NOW)).toBe("Ann Lee waits at board 6.");
    const ended = (more: Partial<Tonight>) => tapLine(doneOf({ kind: "end", gameId: "game-2" }, before), room({ rounds: [{ number: 1, boards: [] }], ...more }), NOW);
    expect(ended({ looking: [] })).toBe("Board 2 is free.");
    expect(ended({ looking: [{ userId: "u-zed", board: 2, since: ago(0) }] })).toBe("Board 2 goes to Zed Moss, who was next in line.");
    expect(ended({ rounds: [{ number: 1, boards: [game(2, player("u-zed", "Zed Moss"), player("u-ann", "Ann Lee"), ago(0))] }] })).toBe(
      "Board 2: Zed Moss plays Ann Lee. They were next in line.",
    );
    const dropped = tapLine(doneOf({ kind: "drop", playerId: "u-maya" }, before), room({ looking: [{ userId: "u-pia", board: 1, since: ago(2) }] }), NOW);
    expect(dropped).toBe("Maya Lin is not waiting. Board 3 is free.");
    const moved = tapLine(doneOf({ kind: "seat", board: 3, playerId: "u-pia", withId: "u-maya" }, before), room({ looking: [] }), NOW);
    expect(moved).toBe("Pia Lund plays Maya Lin at board 3. Board 1 is free.");
    expect(tapLine(doneOf({ kind: "mark", board: 6 }, before), room(), NOW)).toBe("Board 6 is marked in use.");
  });

  it("says nothing of where a board above a lowered board count went: nobody is sent there", () => {
    const three = room({ night: { ...night, boards: 3 } });
    const ended = room({ night: { ...night, boards: 3 }, rounds: [{ number: 1, boards: [game(2, kofi, lena, ago(34))] }] });
    expect(tapLine(doneOf({ kind: "end", gameId: "game-5" }, three), ended, NOW)).toBe("Board 5's game is over.");
  });
});
