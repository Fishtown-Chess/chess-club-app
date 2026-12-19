import {
  byesOf,
  requestedByesOf,
  sittingOutLater,
  fitQuads,
  fitRows,
  fitTiles,
  gamesOf,
  hereBySection,
  pageAt,
  pageLabel,
  screenDetail,
  screenNotice,
  screenPhase,
  screenQuads,
  screenResult,
  screenRound,
  screenUnsettled,
  TIERS,
} from "./big-screen";
import { tableIsUnsettled, type Attendee, type Board, type BoardPlayer, type Night, type Round, type Tonight } from "./events";

// Thursday 19 November 2026, 7:00 PM in Rookwood (UTC-5 in winter) is midnight UTC on the 20th.
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: "The back room",
  rounds: 3,
  timeControl: { minutes: 10, increment: 0 },
};
const at = (iso: string) => new Date(iso);
const DURING = at("2026-11-20T00:30:00Z");

const player = (name: string): BoardPlayer => ({ userId: `u-${name.toLowerCase()}`, displayName: name, rating: 1000 });
const [ana, ben, cal, dee, eve] = ["Ana", "Ben", "Cal", "Dee", "Eve"].map(player) as [BoardPlayer, BoardPlayer, BoardPlayer, BoardPlayer, BoardPlayer];
const board = (n: number, white: BoardPlayer, black: BoardPlayer | null, more: Partial<Board> = {}): Board => ({
  board: n,
  gameId: `g${n}`,
  white,
  black,
  result: null,
  status: "pending",
  reportedBy: null,
  noShowClaim: null,
  disputedAs: null,
  ratingChange: null,
  ...more,
});
const bye = (n: number, who: BoardPlayer) => board(n, who, null, { result: "+/-", status: "final" });
const here = (who: BoardPlayer, checkedIn = true): Attendee => ({ ...who, signedUp: true, checkedIn });

const tonight = (rounds: Round[] = [], more: Partial<Tonight> = {}): Tonight => ({
  night,
  attendees: [ana, ben, cal, dee, eve].map((who) => here(who)),
  rounds,
  final: null,
  ...more,
});
const playing: Round = { number: 1, boards: [board(1, ana, ben, { result: "1-0", status: "submitted" }), board(2, cal, dee), bye(3, eve)] };
const over = (number: number): Round => ({
  number,
  boards: [board(1, ana, ben, { result: "1-0", status: "final" }), board(2, cal, dee, { result: "1/2-1/2", status: "submitted" }), bye(3, eve)],
});
/** The same round once every result in it is final: the window passed, or the next round was paired. */
const done = (number: number): Round => ({ number, boards: over(number).boards.map((one) => ({ ...one, status: "final" as const })) });

describe("screenPhase", () => {
  it("is who is in the room until round 1 is paired", () => {
    expect(screenPhase(tonight())).toEqual({ kind: "before-round-1" });
  });

  it("is the round being played while any board has no result", () => {
    expect(screenPhase(tonight([playing]))).toEqual({ kind: "playing", round: playing });
  });

  it("holds the round open for a disputed board, as pairing the next round does", () => {
    const disputed: Round = { number: 1, boards: [board(1, ana, ben, { result: "1-0", status: "flagged" }), bye(2, eve)] };
    expect(screenPhase(tonight([disputed])).kind).toBe("playing");
  });

  // Rule 3: a result that can still change never looks final.
  it("keeps the round's boards up while a reported result can still be disputed", () => {
    expect(screenPhase(tonight([over(1)]))).toEqual({ kind: "playing", round: over(1) });
    expect(screenPhase(tonight([done(1), done(2), over(3)])).kind).toBe("playing");
  });

  it("is between rounds once every board has a final result, and rounds are left", () => {
    expect(screenPhase(tonight([done(1)]))).toEqual({ kind: "between-rounds", round: done(1) });
    expect(screenPhase(tonight([done(1), done(2)])).kind).toBe("between-rounds");
  });

  it("is the last round over when there is no round left to pair", () => {
    expect(screenPhase(tonight([done(1), done(2), done(3)])).kind).toBe("last-round-over");
  });

  it("is between rounds for a night that does not say how many rounds it has", () => {
    expect(screenPhase(tonight([done(1)], { night: { ...night, rounds: null } })).kind).toBe("between-rounds");
  });

  it("is closed or cancelled whatever was paired", () => {
    expect(screenPhase(tonight([playing], { night: { ...night, status: "closed" } }))).toEqual({ kind: "closed" });
    expect(screenPhase(tonight([playing], { night: { ...night, status: "cancelled" } }))).toEqual({ kind: "cancelled" });
  });
});

describe("a round's boards and its bye", () => {
  it("keeps the boards with a game on them, in order, and names who sits out", () => {
    expect(gamesOf(playing).map((b) => b.board)).toEqual([1, 2]);
    expect(byesOf(playing)).toEqual([eve]);
    expect(byesOf({ number: 1, boards: [board(1, ana, ben)] })).toEqual([]);
  });

  it("tells a bye a player asked for from the odd-room bye", () => {
    const sat: Round = { ...playing, boards: [...playing.boards, board(4, cal, null, { result: "1/2-1/2", status: "final" })] };
    expect(byesOf(sat)).toEqual([eve]);
    expect(requestedByesOf(sat)).toEqual([cal]);
    expect(requestedByesOf(playing)).toEqual([]);
  });

  it("names who has asked to sit a round out that is not paired yet, by round", () => {
    const asked = [
      { userId: dee.userId, round: 3 },
      { userId: cal.userId, round: 2 },
      { userId: ana.userId, round: 1 },
      { userId: "u-gone", round: 2 },
    ];
    // Round 1 is paired, so Ana's is history; someone no longer in the list is still named.
    expect(sittingOutLater(tonight([playing], { byeRequests: asked }))).toEqual(["Cal, round 2", "A player, round 2", "Dee, round 3"]);
    expect(sittingOutLater(tonight([playing]))).toEqual([]);
  });

  it("shows a result as the boards list words it, and nothing while the game is played", () => {
    expect(screenResult(board(1, ana, ben))).toBeNull();
    expect(screenResult(board(1, ana, ben, { result: "1/2-1/2", status: "submitted" }))).toBe("½-½");
    expect(screenResult(board(1, ana, ben, { result: "0-1", status: "final" }))).toBe("0-1");
    expect(screenResult(board(1, ana, ben, { result: "+/-", status: "final" }))).toBe("Black didn't come");
    expect(screenResult(board(1, ana, ben, { result: "-/-", status: "final" }))).toBe("Neither came");
    expect(screenResult(board(1, ana, ben, { result: "1-0", status: "flagged" }))).toBe("Disputed");
  });

  // Rule 3: a result that can still change never looks final.
  it("says which results can still change, and why: waiting inside the window, or disputed", () => {
    expect(screenUnsettled(board(1, ana, ben, { result: "1/2-1/2", status: "submitted" }))).toBe("waiting");
    expect(screenUnsettled(board(1, ana, ben, { result: "1-0", status: "flagged" }))).toBe("disputed");
    expect(screenUnsettled(board(1, ana, ben, { result: "0-1", status: "final" }))).toBeNull();
    expect(screenUnsettled(board(1, ana, ben, { result: "+/-", status: "final" }))).toBeNull();
    // A game still being played has nothing in its cell to dim.
    expect(screenUnsettled(board(1, ana, ben))).toBeNull();
  });

  it("knows when the night's table rests on a result that can still change", () => {
    // A reported result counts as it stands; a disputed game is left out until it is settled.
    expect(tableIsUnsettled(tonight([playing]))).toBe(true);
    expect(tableIsUnsettled(tonight([over(1)]))).toBe(true);
    const disputed: Round = { number: 1, boards: [board(1, ana, ben, { result: "1-0", status: "flagged" }), board(2, cal, dee), bye(3, eve)] };
    expect(tableIsUnsettled(tonight([disputed]))).toBe(true);
    // Every result final, or none in yet; the bye is no result to wait for.
    const settled: Round = { number: 1, boards: [board(1, ana, ben, { result: "1-0", status: "final" }), board(2, cal, dee), bye(3, eve)] };
    expect(tableIsUnsettled(tonight([settled]))).toBe(false);
    expect(tableIsUnsettled(tonight([]))).toBe(false);
  });
});

describe("what the big screen says", () => {
  it("names the round, or where the night is instead", () => {
    const say = (shown: Tonight) => screenRound(shown, screenPhase(shown));
    expect(say(tonight())).toBe("Before round 1");
    expect(say(tonight([playing]))).toBe("Round 1 of 3");
    expect(say(tonight([done(1), done(2)]))).toBe("Round 2 of 3");
    expect(say(tonight([playing], { night: { ...night, rounds: null } }))).toBe("Round 1");
    expect(say(tonight([over(1)], { night: { ...night, status: "closed" } }))).toBe("Final table");
    expect(say(tonight([], { night: { ...night, status: "cancelled" } }))).toBe("Cancelled");
  });

  it("says how far along that is", () => {
    const say = (shown: Tonight) => screenDetail(shown, screenPhase(shown));
    expect(say(tonight([], { attendees: [here(ana), here(ben), here(cal, false)] }))).toBe("2 checked in");
    // One board reported, one still being played; the bye is not a board.
    expect(say(tonight([playing]))).toBe("1 of 2 boards finished");
    expect(say(tonight([{ number: 1, boards: [board(1, ana, ben)] }]))).toBe("0 of 1 board finished");
    // A disputed board has a result on it, and is not finished.
    expect(say(tonight([{ number: 1, boards: [board(1, ana, ben, { result: "1-0", status: "flagged" }), board(2, cal, dee)] }]))).toBe(
      "0 of 2 boards finished",
    );
    // Every game is over, and a result is still inside its window: the boards stay up.
    expect(say(tonight([over(1)]))).toBe("2 of 2 boards finished");
    expect(say(tonight([done(1)]))).toBe("Every board finished");
    const final = [ana, ben].map((who, index) => ({ userId: who.userId, place: index + 1, gamePoints: 1, seasonPoints: 10 }));
    expect(say(tonight([over(1)], { night: { ...night, status: "closed" }, final }))).toBe("2 players");
    expect(say(tonight([over(1)], { night: { ...night, status: "closed" }, final: final.slice(0, 1) }))).toBe("1 player");
    expect(say(tonight([], { night: { ...night, status: "cancelled" } }))).toBeNull();
  });

  it("follows the check-in window by the clock before round 1", () => {
    const say = (now: Date) => screenNotice(tonight(), screenPhase(tonight()), now);
    expect(say(at("2026-11-19T22:00:00Z"))).toBe("Check-in opens at 6:00 PM.");
    expect(say(at("2026-11-19T23:30:00Z"))).toBe("Check-in is open until 7:00 PM. Check in on your phone when you're in the room.");
    expect(say(DURING)).toBe("Check-in has closed. Not on the list? Find an organizer. Pairings show up here when round 1 starts.");
  });

  it("tells the room what is happening once the night is under way", () => {
    const say = (shown: Tonight) => screenNotice(shown, screenPhase(shown), DURING);
    expect(say(tonight([playing]))).toBe("Round 1 is being played. When your game is over, report the result on your phone.");
    expect(say(tonight([over(1)]))).toBe("Round 1's results are in. A dimmed one can still change.");
    expect(say(tonight([done(1)]))).toBe("Round 1 is over. Round 2 shows up here when it's paired.");
    expect(say(tonight([done(1), done(2), done(3)]))).toBe("That was the last round. The table is final when an organizer closes the meetup.");
    expect(say(tonight([over(1)], { night: { ...night, status: "closed" } }))).toBe("This meetup is over. Here is how it finished.");
    expect(say(tonight([], { night: { ...night, status: "cancelled" } }))).toBe("This meetup is cancelled.");
  });

  it("keeps every line short enough for one line of the screen", () => {
    // The line is one line, cut short if it runs out. Looked at in a browser, the longest of these,
    // 101 characters, takes about 95% of it at every size of screen, so nothing longer may be added.
    const shown = [tonight(), tonight([playing]), tonight([over(1)]), tonight([done(1)]), tonight([done(1), done(2), done(3)])];
    for (const each of shown) {
      for (const now of [at("2026-11-19T22:00:00Z"), at("2026-11-19T23:30:00Z"), DURING]) {
        expect(screenNotice(each, screenPhase(each), now).length).toBeLessThanOrEqual(101);
      }
    }
  });
});

describe("a social meetup on the big screen", () => {
  const social: Night = { ...night, name: "Social Sunday", format: "casual", rounds: null, boards: 5 };
  const games: Round = { number: 1, boards: [board(1, ana, ben), board(2, cal, dee)] };
  const room = (more: Partial<Tonight> = {}) => tonight([games], { night: social, looking: [], inUse: [], ...more });
  const say = (shown: Tonight) => {
    const phase = screenPhase(shown);
    return { round: screenRound(shown, phase), detail: screenDetail(shown, phase), notice: screenNotice(shown, phase, DURING) };
  };

  it("is the map of its boards once it has started and while it is open", () => {
    expect(screenPhase(room())).toEqual({ kind: "room", round: games });
    expect(screenPhase(tonight([], { night: social }))).toEqual({ kind: "before-round-1" });
    expect(screenPhase(room({ night: { ...social, status: "closed" } }))).toEqual({ kind: "closed" });
    // One with no board count pairs once at the start, as before: the old path, to be removed.
    expect(screenPhase(tonight([games], { night: { ...social, boards: null } }))).toEqual({ kind: "playing", round: games });
  });

  it("counts the games on and who is waiting, and tells the room how to get a game", () => {
    const eveWaits = { userId: eve.userId, board: 3, since: "2026-11-20T00:20:00Z" };
    expect(say(room({ looking: [eveWaits] }))).toEqual({
      round: "2 games on",
      detail: "1 waiting",
      notice: "Want a game? Sit at a free board, or tap Find me a game on your phone.",
    });
    expect(say(room({ rounds: [{ number: 1, boards: [board(1, ana, ben)] }] }))).toMatchObject({ round: "1 game on", detail: null });
  });

  it("names no round before the start and no table after the close", () => {
    expect(say(tonight([], { night: social }))).toMatchObject({
      round: "Before the start",
      notice: "Check-in has closed. Not on the list? Find an organizer. Games show up here when the meetup starts.",
    });
    for (const boards of [5, null]) {
      expect(say(room({ night: { ...social, boards, status: "closed" }, final: [] }))).toEqual({
        round: "Over",
        detail: null,
        notice: "This meetup is over. Who played whom is on the meetup's page in the app.",
      });
    }
  });

  it("names no round, no boards finished and no result to report while one with no board count runs", () => {
    expect(say(tonight([games], { night: { ...social, boards: null } }))).toEqual({
      round: "Under way",
      detail: null,
      notice: "After your first game, play whoever's free, at whichever board opens up.",
    });
  });

  it("keeps its lines short enough for one line of the screen", () => {
    const old = tonight([games], { night: { ...social, boards: null } });
    for (const shown of [room(), old, tonight([], { night: social }), room({ night: { ...social, status: "closed" } })]) {
      for (const now of [at("2026-11-19T22:00:00Z"), at("2026-11-19T23:30:00Z"), DURING]) {
        expect(screenNotice(shown, screenPhase(shown), now).length).toBeLessThanOrEqual(101);
      }
    }
  });
});

describe("fitTiles", () => {
  it("sets the boards in a grid as many across as down, or one more across", () => {
    expect(fitTiles(25)).toEqual({ columns: 5, rows: 5 });
    expect(fitTiles(26)).toEqual({ columns: 6, rows: 5 });
    expect(fitTiles(12)).toEqual({ columns: 4, rows: 3 });
    expect(fitTiles(1)).toEqual({ columns: 1, rows: 1 });
    expect(fitTiles(0)).toEqual({ columns: 1, rows: 1 });
  });
});

describe("fitRows", () => {
  it("sets a short list in the biggest type, in one column", () => {
    expect(fitRows(0, 1)).toEqual({ tier: 8, columns: 1, rows: 1, perPage: 1, pages: 1 });
    expect(fitRows(5, 1)).toEqual({ tier: 8, columns: 1, rows: 5, perPage: 5, pages: 1 });
    expect(fitRows(8, 3)).toEqual({ tier: 8, columns: 1, rows: 8, perPage: 8, pages: 1 });
  });

  it("goes to smaller type as one column fills", () => {
    expect(fitRows(9, 1)).toMatchObject({ tier: 12, columns: 1, rows: 9, pages: 1 });
    expect(fitRows(12, 1)).toMatchObject({ tier: 12, pages: 1 });
    expect(fitRows(13, 1)).toMatchObject({ tier: 16, pages: 1 });
    // Fifteen boards, a room of thirty: the smallest size, and still one page.
    expect(fitRows(15, 1)).toEqual({ tier: 16, columns: 1, rows: 15, perPage: 15, pages: 1 });
    expect(fitRows(16, 1)).toMatchObject({ tier: 16, pages: 1 });
  });

  it("takes another column before it takes smaller type", () => {
    expect(fitRows(9, 3)).toEqual({ tier: 8, columns: 2, rows: 5, perPage: 9, pages: 1 });
    expect(fitRows(24, 3)).toEqual({ tier: 8, columns: 3, rows: 8, perPage: 24, pages: 1 });
    // Thirty players across the screen: three columns of ten.
    expect(fitRows(30, 3)).toEqual({ tier: 12, columns: 3, rows: 10, perPage: 30, pages: 1 });
    expect(fitRows(37, 3)).toEqual({ tier: 16, columns: 3, rows: 13, perPage: 37, pages: 1 });
    expect(fitRows(48, 3)).toMatchObject({ tier: 16, columns: 3, rows: 16, pages: 1 });
    // Thirty names before round 1: four columns of eight, in the biggest type.
    expect(fitRows(30, 4)).toEqual({ tier: 8, columns: 4, rows: 8, perPage: 30, pages: 1 });
  });

  it("turns pages of equal length when the smallest type is not enough, each as big as it can be", () => {
    // Thirty players beside the boards: two pages of fifteen.
    expect(fitRows(30, 1)).toEqual({ tier: 16, columns: 1, rows: 15, perPage: 15, pages: 2 });
    // Seventeen boards: two pages of nine, in bigger type than one page of sixteen and one of one.
    expect(fitRows(17, 1)).toEqual({ tier: 12, columns: 1, rows: 9, perPage: 9, pages: 2 });
    expect(fitRows(33, 1)).toEqual({ tier: 12, columns: 1, rows: 11, perPage: 11, pages: 3 });
    expect(fitRows(49, 3)).toEqual({ tier: 12, columns: 3, rows: 9, perPage: 25, pages: 2 });
  });

  it("leaves a row spare for the line under the boards", () => {
    // Fourteen boards and the bye: fifteen rows of the sixteen.
    expect(fitRows(14, 1, 1)).toMatchObject({ tier: 16, pages: 1 });
    expect(fitRows(15, 1, 1)).toMatchObject({ tier: 16, rows: 15, pages: 1 });
    // Sixteen boards and a bye do not fit on one page: two pages of eight, with the bye under each.
    expect(fitRows(16, 1, 1)).toEqual({ tier: 12, columns: 1, rows: 8, perPage: 8, pages: 2 });
    expect(fitRows(7, 1, 1)).toMatchObject({ tier: 8 });
    expect(fitRows(8, 1, 1)).toMatchObject({ tier: 12 });
  });

  it("never puts more on a page than the page holds, whatever the list", () => {
    for (const maxColumns of [1, 2, 3, 4]) {
      for (const spare of [0, 1]) {
        for (let length = 0; length <= 200; length++) {
          const fit = fitRows(length, maxColumns, spare);
          expect(TIERS).toContain(fit.tier);
          expect(fit.columns).toBeLessThanOrEqual(maxColumns);
          // A column holds no more rows than its size of type allows, less the spare line.
          expect(fit.rows).toBeLessThanOrEqual(fit.tier - (fit.columns === 1 ? spare : 0));
          expect(fit.perPage).toBeLessThanOrEqual(fit.rows * fit.columns);
          expect(fit.perPage * fit.pages).toBeGreaterThanOrEqual(length);
        }
      }
    }
  });
});

describe("turning pages", () => {
  it("goes round the pages in order, and stays put when there is one", () => {
    expect([0, 1, 2, 3, 4].map((turn) => pageAt(turn, 2))).toEqual([0, 1, 0, 1, 0]);
    expect([0, 1, 2, 3].map((turn) => pageAt(turn, 3))).toEqual([0, 1, 2, 0]);
    expect(pageAt(7, 1)).toBe(0);
    expect(pageAt(7, 0)).toBe(0);
  });

  it("says which rows the page showing holds", () => {
    const fit = fitRows(30, 1);
    expect(pageLabel(0, fit, 30)).toBe("1 to 15 of 30");
    expect(pageLabel(1, fit, 30)).toBe("16 to 30 of 30");
    const boards = fitRows(17, 1, 1);
    expect(pageLabel(1, boards, 17)).toBe("10 to 17 of 17");
    // A last page with one row on it.
    expect(pageLabel(2, { tier: 16, columns: 1, rows: 16, perPage: 16, pages: 3 }, 33)).toBe("33 of 33");
  });
});

describe("a Ladder night on the big screen", () => {
  const ladderNight: Night = { ...night, name: "Ladder night 2", format: "ladder", rounds: null };
  const [fay, gus, hal] = ["Fay", "Gus", "Hal"].map(player) as [BoardPlayer, BoardPlayer, BoardPlayer];
  const quadBoard = (n: number, quad: number, white: BoardPlayer, black: BoardPlayer, result: Board["result"] = null) =>
    board(n, white, black, { quad, gameId: `g-${white.displayName}-${black.displayName}`, result, status: result === null ? "pending" : "final" });
  // Quad 1 of four on boards 1 and 2; Quad 2 of three on board 3, where one sits out each round.
  const ladderRounds = (results: Board["result"][]): Round[] => [
    { number: 1, boards: [quadBoard(1, 1, ana, dee, results[0]), quadBoard(2, 1, ben, cal, results[1]), quadBoard(3, 2, eve, hal, results[6])] },
    { number: 2, boards: [quadBoard(1, 1, cal, ana, results[2]), quadBoard(2, 1, dee, ben, results[3]), quadBoard(3, 2, gus, eve, results[7])] },
    { number: 3, boards: [quadBoard(1, 1, ana, ben, results[4]), quadBoard(2, 1, cal, dee, results[5]), quadBoard(3, 2, hal, gus, results[8])] },
  ];
  const quads = [
    { number: 1, label: "Quad 1", players: [ana, ben, cal, dee].map((who) => who.userId), pick: null },
    { number: 2, label: "Quad 2", players: [eve, gus, hal].map((who) => who.userId), pick: null },
  ];
  const ladder = (results: Board["result"][], more: Partial<Tonight> = {}): Tonight =>
    tonight(ladderRounds(results), { night: ladderNight, quads, attendees: [ana, ben, cal, dee, eve, fay, gus, hal].map((who) => here(who)), ...more });
  const none = Array<Board["result"]>(9).fill(null);

  it("shows who is in the room until the quads are seated, and then every quad, not one round", () => {
    const before = tonight([], { night: ladderNight });
    expect(screenPhase(before)).toEqual({ kind: "before-round-1" });
    expect(screenRound(before, screenPhase(before))).toBe("Before seating");
    expect(screenNotice(before, screenPhase(before), DURING)).toBe(
      "Check-in has closed. Not on the list? Find an organizer. Quads show up here when they're seated.",
    );
    const seated = ladder(none);
    expect(screenPhase(seated)).toEqual({ kind: "quads" });
    expect(screenRound(seated, screenPhase(seated))).toBe("2 quads");
    expect(screenRound({ ...seated, quads: [quads[0]!] }, { kind: "quads" })).toBe("1 quad");
    expect(screenRound({ ...seated, quads: [] }, { kind: "quads" })).toBe("0 quads");
    expect(screenDetail(seated, screenPhase(seated))).toBe("0 of 2 quads finished");
    expect(screenNotice(seated, screenPhase(seated), DURING)).toBe(
      "Find your quad and its boards. Each quad plays at its own pace: report each result on your phone.",
    );
  });

  it("puts each quad on the round it is on, with its boards, its games and who sits out", () => {
    // Quad 1 has played round 1; Quad 2 is still on its first game.
    const [first, second] = screenQuads(ladder(["1-0", "1/2-1/2", null, null, null, null, null, null, null]));
    expect(first).toMatchObject({ label: "Quad 1", boards: "Boards 1 and 2", round: 2, rounds: 3, sittingOut: [], done: false, note: null });
    expect(first!.games.map((game) => game.board)).toEqual([1, 2]);
    expect(first!.rows.map((row) => [row.displayName, row.place, row.points])).toEqual([
      ["Ana", 1, 1],
      ["Ben", 2, 0.5],
      ["Cal", 3, 0.5],
      ["Dee", 4, 0],
    ]);
    expect(second).toMatchObject({ label: "Quad 2", boards: "Board 3", round: 1, sittingOut: ["Gus"] });
  });

  it("says a quad is finished once every game has a result, and asks for an armageddon game on a tie for first", () => {
    // Quad 2 goes round in a circle: every player one win and one loss, so all three are tied.
    const results: Board["result"][] = ["1-0", "1-0", "1-0", "1-0", "1-0", "1-0", "1-0", "1-0", "1-0"];
    const seated = ladder(results);
    const [first, second] = screenQuads(seated);
    expect(first).toMatchObject({ round: null, games: [], sittingOut: [], done: true });
    expect(second!.note).toMatch(/are tied for first\. They play one armageddon game/);
    expect(screenDetail(seated, { kind: "quads" })).toBe("2 of 2 quads finished");
    expect(screenNotice(seated, { kind: "quads" }, DURING)).toBe("Every quad has finished. The tables are final when an organizer closes the meetup.");
  });

  it("shows each quad's final table as close-night wrote it once the night is closed, with who moved", () => {
    const results: Board["result"][] = ["1-0", "1-0", "1-0", "1-0", "1-0", "1-0", "1-0", "1-0", "1-0"];
    const final = [
      { userId: ana.userId, place: 1, gamePoints: 3, seasonPoints: 30, section: 1 },
      { userId: ben.userId, place: 2, gamePoints: 1, seasonPoints: 14, section: 1 },
      { userId: cal.userId, place: 3, gamePoints: 1, seasonPoints: 14, section: 1 },
      { userId: dee.userId, place: 4, gamePoints: 1, seasonPoints: 14, section: 1 },
      { userId: hal.userId, place: 1, gamePoints: 1, seasonPoints: 12, section: 2 },
      { userId: eve.userId, place: 2, gamePoints: 1, seasonPoints: 12, section: 2 },
      { userId: gus.userId, place: 3, gamePoints: 1, seasonPoints: 12, section: 2 },
    ];
    const closed = ladder(results, {
      night: { ...ladderNight, status: "closed" },
      final,
      quads: [quads[0]!, { ...quads[1]!, pick: hal.userId }],
    });
    expect(screenRound(closed, screenPhase(closed))).toBe("Final tables");
    expect(screenNotice(closed, screenPhase(closed), DURING)).toBe("This meetup is over. Here is how each quad finished.");
    const [first, second] = screenQuads(closed);
    expect(first!.rows.map((row) => [row.displayName, row.move])).toEqual([
      ["Ana", null],
      ["Ben", null],
      ["Cal", null],
      ["Dee", "down"],
    ]);
    expect(second).toMatchObject({ boards: "Board 3", round: null, rounds: 3, done: true, note: "Hal won the armageddon game for first." });
    expect(second!.rows[0]).toMatchObject({ displayName: "Hal", move: "up" });
    expect(first!.note).toBeNull();
    // Results that do not say their quad are shown as one table, as before.
    const unsaid = { ...closed, final: final.map(({ userId, place, gamePoints, seasonPoints }) => ({ userId, place, gamePoints, seasonPoints })) };
    expect(screenNotice(unsaid, screenPhase(unsaid), DURING)).toBe("This meetup is over. Here is how it finished.");
  });

  it("keeps every Ladder line short enough for one line of the screen", () => {
    const shown = [tonight([], { night: ladderNight }), ladder(none), ladder(Array<Board["result"]>(9).fill("1-0"))];
    for (const each of shown) {
      for (const now of [at("2026-11-19T22:00:00Z"), at("2026-11-19T23:30:00Z"), DURING]) {
        expect(screenNotice(each, screenPhase(each), now).length).toBeLessThanOrEqual(101);
      }
    }
  });
});

describe("who is here before round 1 of a night in sections", () => {
  const rated = (name: string, rating: number | null, more: Partial<Attendee> = {}): Attendee => ({
    ...here({ userId: `u-${name.toLowerCase()}`, displayName: name, rating }),
    ...more,
  });
  const split = { ...night, splitRating: 1000 };

  it("puts each player checked in under the section their club rating gives, exactly on the split in Open", () => {
    const parts = hereBySection(
      tonight([], { night: split, attendees: [rated("Ana", 1500), rated("Bo", 1000), rated("Cy", 999), rated("Di", 1200, { checkedIn: false })] }),
    )!;
    expect(parts.sections.map((part) => [part.section.label, part.people.map((person) => person.displayName)])).toEqual([
      ["Open", ["Ana", "Bo"]],
      ["Under 1000", ["Cy"]],
    ]);
    expect(parts.unplaced).toEqual([]);
  });

  it("places a player with no rating at the starting rating, a hidden one by it where it can be read, and leaves the rest", () => {
    const parts = hereBySection(
      tonight([], {
        night: { ...night, splitRating: 300 },
        attendees: [rated("New", null), rated("Hid", null, { hiddenRating: 200 }), rated("Unread", null, { hiddenRating: null })],
      }),
    )!;
    expect(parts.sections.map((part) => part.people.map((person) => person.displayName))).toEqual([["New"], ["Hid"]]);
    expect(parts.unplaced.map((person) => person.displayName)).toEqual(["Unread"]);
  });

  it("names who of each section has asked to sit a round out", () => {
    const parts = hereBySection(
      tonight([], {
        night: split,
        attendees: [rated("Ana", 1500), rated("Cy", 900)],
        byeRequests: [{ userId: "u-cy", round: 2 }],
      }),
    )!;
    expect(parts.sections.map((part) => part.later)).toEqual([[], ["Cy, round 2"]]);
  });

  it("has nothing to say for a night of one section", () => {
    expect(hereBySection(tonight())).toBeNull();
  });
});

describe("fitQuads", () => {
  it("sets up to three quads in a row, then two rows, then pages of equal length", () => {
    const layout = (n: number) => {
      const fit = fitQuads(n);
      return [fit.columns, fit.rows, fit.perPage, fit.pages];
    };
    expect(layout(0)).toEqual([1, 1, 1, 1]);
    expect(layout(1)).toEqual([1, 1, 1, 1]);
    expect(layout(3)).toEqual([3, 1, 3, 1]);
    expect(layout(4)).toEqual([2, 2, 4, 1]);
    expect(layout(5)).toEqual([3, 2, 5, 1]);
    expect(layout(6)).toEqual([3, 2, 6, 1]);
    expect(layout(8)).toEqual([4, 2, 8, 1]);
    expect(layout(9)).toEqual([3, 2, 5, 2]);
    expect(layout(16)).toEqual([4, 2, 8, 2]);
    expect(layout(17)).toEqual([3, 2, 6, 3]);
  });
});
