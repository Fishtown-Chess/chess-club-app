import { describe, expect, it } from "vitest";
import type { CasualPlayer } from "./casual.ts";
import {
  FIND_GAP_MS,
  SAY_IN_USE_LIMIT,
  SAY_NOBODY_LIMIT,
  changeBoards,
  closeRoom,
  endGame,
  findMeAGame,
  freeBoard,
  freeBoards,
  lastOpponent,
  leaveRoom,
  markInUse,
  saidInUseEnough,
  saidNobodyEnough,
  sayGameOnHere,
  sayNobody,
  seatWith,
  settleRoom,
  startRoom,
  stopLooking,
  tooSoonToEnd,
  whereIs,
  type CasualRoom,
} from "./casual-room.ts";

// Nine people, three boards and one evening. Eight check in a minute apart before the start; the
// ninth arrives late.
const id = (n: number) => `90000000-0000-4000-8000-00000000000${n}`;
const RATINGS = [1500, 1200, 1200, 900, 800, 700, 400, 400];
const at = (minute: number) => new Date(Date.UTC(2026, 11, 17, 21, minute)).toISOString();
const eight: CasualPlayer[] = RATINGS.map((rating, i) => ({ id: id(i + 1), rating, checkedInAt: at(i - 30) }));
const n = (player: string) => player.slice(-1);
const bySince = (a: { since: string; seq: number }, b: { since: string; seq: number }) =>
  Date.parse(a.since) - Date.parse(b.since) || a.seq - b.seq;

/** The room in words: a line a board in use, then the people with no board. */
function show(room: CasualRoom): string[] {
  const live = room.games.filter((game) => game.endedAt === null);
  const boards = new Set([...live.map((game) => game.board), ...room.waits.flatMap((wait) => wait.board ?? []), ...room.inUse]);
  const lines = [...boards]
    .sort((a, b) => a - b)
    .map((board) => {
      const game = live.find((g) => g.board === board);
      const wait = room.waits.find((w) => w.board === board);
      return game ? `${board}: ${n(game.white)} v ${n(game.black)}` : wait ? `${board}: ${n(wait.player)} waits` : `${board}: in use`;
    });
  const line = room.waits.filter((wait) => wait.board === null).sort(bySince);
  return line.length > 0 ? [...lines, `line: ${line.map((wait) => n(wait.player)).join(", ")}`] : lines;
}

/** What must always be true of a room. An empty answer is a sound room. */
function problems(room: CasualRoom): string[] {
  const found: string[] = [];
  const live = room.games.filter((game) => game.endedAt === null);
  const people = [...live.flatMap((game) => [game.white, game.black]), ...room.waits.map((wait) => wait.player)];
  if (new Set(people).size !== people.length) found.push("somebody is in two places");
  const held = [...live.map((game) => game.board), ...room.waits.flatMap((wait) => wait.board ?? []), ...room.inUse];
  if (new Set(held).size !== held.length) found.push("a board holds two things");
  if (held.some((board) => board < 1 || board > room.boards)) found.push("a board that is not in the room is in use");
  const free = freeBoards(room);
  if (free.length > 0 && room.waits.some((wait) => wait.board === null)) found.push("someone has no board while one is free");
  for (const a of room.waits) {
    for (const b of room.waits) {
      const mayPlay = lastOpponent(room, a.player) !== b.player && lastOpponent(room, b.player) !== a.player;
      if (a.seq < b.seq && mayPlay && (a.board ?? b.board ?? free[0]) !== undefined) found.push(`${n(a.player)} and ${n(b.player)} could be playing`);
    }
  }
  return found;
}

describe("a social meetup with a board count", () => {
  let room: CasualRoom;
  const step = (next: CasualRoom) => {
    expect(problems(next)).toEqual([]);
    room = next;
  };

  it("rule 9: at the start the first to check in are paired as today, and the rest are next in line", () => {
    step(startRoom(eight, 3, at(0)));
    expect(show(room)).toEqual(["1: 2 v 1", "2: 4 v 3", "3: 6 v 5", "line: 7, 8"]);
  });

  it("rule 9: the last to check in wait, whatever their rating", () => {
    const strongLast = eight.map((player) => (player.id === id(8) ? { ...player, rating: 2000 } : player));
    expect(show(startRoom(strongLast, 3, at(0)))).toEqual(["1: 2 v 1", "2: 4 v 3", "3: 6 v 5", "line: 7, 8"]);
  });

  it("rule 9: two who checked in at the same moment are taken in the order of their ids", () => {
    const together = eight.map((player) => (player.id === id(7) ? { ...player, checkedInAt: eight[5]!.checkedInAt } : player));
    expect(show(startRoom([...together].reverse(), 3, at(0)))).toEqual(["1: 2 v 1", "2: 4 v 3", "3: 6 v 5", "line: 7, 8"]);
  });

  it("rule 9: an odd one out waits at a board of their own", () => {
    const five = startRoom(eight.slice(0, 5), 3, at(0));
    expect(problems(five)).toEqual([]);
    expect(show(five)).toEqual(["1: 2 v 1", "2: 4 v 3", "3: 5 waits"]);
  });

  it("rule 9: one player alone starts nothing", () => {
    expect(startRoom(eight.slice(0, 1), 3, at(0))).toEqual({ boards: 3, games: [], waits: [], inUse: [], saidInUse: [], saidNobody: [], made: 0 });
  });

  it("rules 1 and 4: Find me a game ends your game, and the board it frees goes to the line", () => {
    step(findMeAGame(room, id(1), at(20)));
    expect(show(room)).toEqual(["1: 7 v 8", "2: 4 v 3", "3: 6 v 5", "line: 1"]);
    expect(room.games[0]).toMatchObject({ white: id(2), black: id(1), endedAt: at(20) });
    expect(lastOpponent(room, id(1))).toBe(id(2));
    expect(lastOpponent(room, id(2))).toBe(id(1));
    expect(lastOpponent(room, id(9))).toBeNull();
    expect(whereIs(room, id(2), at(20))).toEqual({ kind: "idle" });
    expect(whereIs(room, id(1), at(20))).toEqual({ kind: "waiting", board: null, since: at(20) });
  });

  it("rule 2: you are sent to whoever has waited longest, and they have White", () => {
    step(findMeAGame(room, id(3), at(25)));
    expect(show(room)).toEqual(["1: 7 v 8", "2: 1 v 3", "3: 6 v 5"]);
    expect(whereIs(room, id(3), at(25))).toMatchObject({ kind: "playing", board: 2, opponent: id(1), color: "black", justPaired: true });
    expect(whereIs(room, id(1), at(31))).toMatchObject({ kind: "playing", board: 2, opponent: id(3), color: "white", justPaired: false });
  });

  it("rule 3: with nobody waiting you wait at the board you just played on", () => {
    step(findMeAGame(room, id(5), at(30)));
    expect(show(room)).toEqual(["1: 7 v 8", "2: 1 v 3", "3: 5 waits"]);
  });

  it("rule 2: never straight back to the person you just played, even when they are the only one waiting", () => {
    step(findMeAGame(room, id(6), at(31)));
    expect(show(room)).toEqual(["1: 7 v 8", "2: 1 v 3", "3: 5 waits", "line: 6"]);
  });

  it("a second tap while you wait changes nothing", () => {
    expect(findMeAGame(room, id(6), at(31))).toBe(room);
  });

  it("rule 2: the next person who taps is sent to the one who has waited longest", () => {
    step(findMeAGame(room, id(2), at(32)));
    expect(show(room)).toEqual(["1: 7 v 8", "2: 1 v 3", "3: 5 v 2", "line: 6"]);
  });

  it("rule 6: Nobody came removes the pairing, and the one who waited keeps their board and their wait", () => {
    step(sayNobody(room, id(5), at(34)));
    expect(show(room)).toEqual(["1: 7 v 8", "2: 1 v 3", "3: 5 waits", "line: 6"]);
    expect(whereIs(room, id(5), at(34))).toEqual({ kind: "waiting", board: 3, since: at(30) });
    expect(whereIs(room, id(2), at(34))).toEqual({ kind: "idle" });
    expect(lastOpponent(room, id(2))).toBe(id(1));
  });

  it("rule 6: a pairing that never happened is nobody's last opponent", () => {
    step(findMeAGame(room, id(2), at(35)));
    expect(show(room)).toEqual(["1: 7 v 8", "2: 1 v 3", "3: 5 v 2", "line: 6"]);
  });

  it("rule 6: Nobody is here leaves the one who said so at the board, and the next in line is sent to them", () => {
    step(sayNobody(room, id(2), at(36)));
    expect(show(room)).toEqual(["1: 7 v 8", "2: 1 v 3", "3: 6 v 2"]);
    expect(whereIs(room, id(5), at(36))).toEqual({ kind: "idle" });
  });

  it("rule 6: after 5 minutes it was a game, and someone in no game has nothing to say", () => {
    expect(sayNobody(room, id(6), at(41))).toBe(room);
    expect(sayNobody(room, id(5), at(41))).toBe(room);
  });

  it("rule 6: said of a pairing made at the start, the wait began at the start", () => {
    const five = startRoom(eight.slice(0, 5), 3, at(0));
    const said = sayNobody(five, id(2), at(3));
    expect(problems(said)).toEqual([]);
    expect(show(said)).toEqual(["2: 4 v 3", "3: 5 v 2"]);
    expect(said.games.at(-1)!.from.map((wait) => wait.since)).toEqual([at(0), at(0)]);
  });

  it("rules 6 and 8: the one left at a board waits there, even when a lower number is free", () => {
    const five = startRoom(eight.slice(0, 5), 3, at(0));
    const sent = findMeAGame(endGame(five, 1, at(1)), id(1), at(2));
    expect(show(sent)).toEqual(["2: 4 v 3", "3: 5 v 1"]);
    for (const left of [sayNobody(sent, id(1), at(3)), leaveRoom(sent, id(5), at(3), false)]) {
      expect(problems(left)).toEqual([]);
      expect(show(left)).toEqual(["2: 4 v 3", "3: 1 waits"]);
    }
    expect(whereIs(leaveRoom(sent, id(1), at(3), true), id(5), at(3))).toEqual({ kind: "waiting", board: 3, since: at(0) });
  });

  it("rule 4: with no board free you are next in line, even with someone to play", () => {
    step(findMeAGame(room, id(5), at(43)));
    step(findMeAGame(room, id(4), at(44)));
    expect(show(room)).toEqual(["1: 7 v 8", "2: 1 v 3", "3: 6 v 2", "line: 5, 4"]);
  });

  it("an organizer ends a game, and the board goes to the two next in line", () => {
    const sevenEight = room.games.find((game) => game.endedAt === null && game.board === 1)!;
    step(endGame(room, sevenEight.id, at(45)));
    expect(show(room)).toEqual(["1: 5 v 4", "2: 1 v 3", "3: 6 v 2"]);
    expect(endGame(room, sevenEight.id, at(45))).toBe(room);
  });

  it("rule 7: A game is already on here, said of a pairing, marks the board and puts the one who said so back in line", () => {
    step(sayGameOnHere(room, id(4), at(46)));
    expect(show(room)).toEqual(["1: in use", "2: 1 v 3", "3: 6 v 2", "line: 4"]);
    expect(whereIs(room, id(4), at(46))).toEqual({ kind: "waiting", board: null, since: at(44) });
    expect(whereIs(room, id(5), at(46))).toEqual({ kind: "idle" });
    expect(lastOpponent(room, id(5))).toBe(id(6));
  });

  it("rule 5: a board with a game or a mark on it is not free", () => {
    expect(freeBoards(room)).toEqual([]);
    expect(freeBoards({ ...room, boards: 5 })).toEqual([4, 5]);
  });

  it("an organizer frees a marked board, and it goes to the next in line", () => {
    step(freeBoard(room, 1, at(47)));
    expect(show(room)).toEqual(["1: 4 waits", "2: 1 v 3", "3: 6 v 2"]);
    expect(freeBoard(room, 1, at(47))).toBe(room);
  });

  it("rule 5: nor is a board someone waits at", () => {
    expect(freeBoards(room)).toEqual([]);
  });

  it("rule 7: said by someone waiting at the board, it marks the board and finds them another", () => {
    step(sayGameOnHere(room, id(4), at(48)));
    expect(show(room)).toEqual(["1: in use", "2: 1 v 3", "3: 6 v 2", "line: 4"]);
    expect(whereIs(room, id(4), at(48))).toEqual({ kind: "waiting", board: null, since: at(44) });
  });

  it("rule 7: someone with no board, or in a game for more than 5 minutes, has nothing to say", () => {
    expect(sayGameOnHere(room, id(4), at(48))).toBe(room);
    expect(sayGameOnHere(room, id(1), at(48))).toBe(room);
    step(freeBoard(room, 1, at(49)));
  });

  it("a late arrival is in line the moment they check in", () => {
    step(findMeAGame(room, id(9), at(50)));
    expect(show(room)).toEqual(["1: 4 v 9", "2: 1 v 3", "3: 6 v 2"]);
  });

  it("rule 8: a player who leaves within 5 minutes of their pairing undoes it, and the other waits where they sit", () => {
    step(leaveRoom(room, id(9), at(52), false));
    expect(show(room)).toEqual(["1: 4 waits", "2: 1 v 3", "3: 6 v 2"]);
    expect(whereIs(room, id(4), at(52))).toEqual({ kind: "waiting", board: 1, since: at(44) });
  });

  it("rule 8: after 5 minutes the game simply ends, and the one who remains is not in a game", () => {
    step(findMeAGame(room, id(9), at(53)));
    step(leaveRoom(room, id(9), at(58), false));
    expect(show(room)).toEqual(["2: 1 v 3", "3: 6 v 2"]);
    expect(whereIs(room, id(4), at(58))).toEqual({ kind: "idle" });
    expect(lastOpponent(room, id(4))).toBe(id(9));
  });

  it("rule 8: an organizer marking a player as left has 15 minutes", () => {
    step(findMeAGame(room, id(4), at(60)));
    step(findMeAGame(room, id(5), at(61)));
    expect(show(room)).toEqual(["1: 4 v 5", "2: 1 v 3", "3: 6 v 2"]);
    step(leaveRoom(room, id(5), at(70), true));
    expect(show(room)).toEqual(["1: 4 waits", "2: 1 v 3", "3: 6 v 2"]);
    expect(whereIs(room, id(4), at(70))).toEqual({ kind: "waiting", board: 1, since: at(60) });
    const later = leaveRoom(room, id(3), at(80), true);
    expect(show(later)).toEqual(["1: 4 waits", "3: 6 v 2"]);
    expect(whereIs(later, id(1), at(80))).toEqual({ kind: "idle" });
  });

  it("rule 8: a waiting player who leaves frees their board, and someone in nothing changes nothing", () => {
    expect(show(leaveRoom(room, id(4), at(70), false))).toEqual(["2: 1 v 3", "3: 6 v 2"]);
    expect(leaveRoom(room, id(5), at(70), false)).toBe(room);
  });

  it("an organizer seats a named player with someone waiting, who has White", () => {
    expect(seatWith(room, 2, id(8), id(4), at(71))).toBe(room);
    expect(seatWith(room, 1, id(1), id(4), at(71))).toBe(room);
    expect(seatWith(room, 1, id(4), id(4), at(71))).toBe(room);
    // The tap names who the organizer saw waiting there: anyone else there by now is refused.
    expect(seatWith(room, 1, id(8), id(3), at(71))).toBe(room);
    step(seatWith(room, 1, id(8), id(4), at(71)));
    expect(show(room)).toEqual(["1: 4 v 8", "2: 1 v 3", "3: 6 v 2"]);
  });

  it("only an organizer offers the rematch: two who have just played each other, each waiting at a board", () => {
    const fourEight = room.games.find((game) => game.endedAt === null && game.board === 1)!;
    const oneThree = room.games.find((game) => game.endedAt === null && game.board === 2)!;
    step(endGame(room, fourEight.id, at(90)));
    step(endGame(room, oneThree.id, at(90)));
    step(findMeAGame(room, id(4), at(91)));
    step(findMeAGame(room, id(8), at(92)));
    expect(show(room)).toEqual(["1: 4 waits", "2: 8 waits", "3: 6 v 2"]);
    expect(show(sayGameOnHere(room, id(8), at(92)))).toEqual(["1: 4 waits", "2: in use", "3: 6 v 2", "line: 8"]);
    step(seatWith(room, 1, id(8), id(4), at(93)));
    expect(show(room)).toEqual(["1: 4 v 8", "3: 6 v 2"]);
  });

  it("Stop looking takes you out of the line, and the board you held goes to the next in it", () => {
    step(findMeAGame(room, id(1), at(94)));
    step(findMeAGame(room, id(3), at(95)));
    expect(show(room)).toEqual(["1: 4 v 8", "2: 1 waits", "3: 6 v 2", "line: 3"]);
    expect(stopLooking(room, id(5), at(96))).toBe(room);
    step(stopLooking(room, id(1), at(96)));
    expect(show(room)).toEqual(["1: 4 v 8", "2: 3 waits", "3: 6 v 2"]);
    expect(whereIs(room, id(1), at(96))).toEqual({ kind: "idle" });
    step(stopLooking(room, id(3), at(97)));
    expect(show(room)).toEqual(["1: 4 v 8", "3: 6 v 2"]);
  });

  it("rule 3: you wait at the board you just played on, even when a lower number is free", () => {
    step(findMeAGame(room, id(6), at(98)));
    expect(show(room)).toEqual(["1: 4 v 8", "3: 6 waits"]);
  });

  it("an organizer marks a free board in use, and only a free one", () => {
    step(markInUse(room, 2));
    expect(show(room)).toEqual(["1: 4 v 8", "2: in use", "3: 6 waits"]);
    expect(markInUse(room, 2)).toBe(room);
    expect(markInUse(room, 3)).toBe(room);
    expect(markInUse(room, 4)).toBe(room);
  });

  it("rule 2: nor straight back to them when they have played someone else since", () => {
    step(findMeAGame(room, id(5), at(99)));
    expect(show(room)).toEqual(["1: 4 v 8", "2: in use", "3: 6 waits", "line: 5"]);
  });

  it("rule 4: the board a tap frees goes to the line, while the one who tapped is sent to someone waiting", () => {
    step(findMeAGame(room, id(8), at(100)));
    expect(show(room)).toEqual(["1: 5 waits", "2: in use", "3: 6 v 8"]);
  });

  it("rule 11: Find me a game does not end a game made less than a minute ago", () => {
    // Five at two boards: two games, and the last to check in next in line.
    const start = startRoom(eight.slice(0, 5), 2, at(0));
    const soon = new Date(Date.parse(at(0)) + FIND_GAP_MS - 1).toISOString();
    expect(tooSoonToEnd(start, id(1), soon)).toBe(true);
    expect(findMeAGame(start, id(1), soon)).toBe(start);
    // Someone in no game ends none, so they are found one whenever they ask.
    expect(tooSoonToEnd(start, id(5), soon)).toBe(false);
    expect(tooSoonToEnd(start, id(9), soon)).toBe(false);
    // A minute on it is a game, and it ends.
    expect(tooSoonToEnd(start, id(1), at(1))).toBe(false);
    const next = findMeAGame(start, id(1), at(1));
    expect(problems(next)).toEqual([]);
    expect(whereIs(next, id(1), at(1))).toMatchObject({ kind: "playing", opponent: id(5) });
    // So the one who tapped cannot take the next in line too by tapping again at once.
    expect(findMeAGame(next, id(1), at(1))).toBe(next);
  });

  it("rule 11: one player says a game is already on here of three boards, and no more", () => {
    // Three at six boards: one game, and the odd one out waits at a board of their own.
    let alone = startRoom(eight.slice(0, 3), 6, at(0));
    const waiter = alone.waits[0]!.player;
    for (let said = 1; said <= SAY_IN_USE_LIMIT; said += 1) {
      expect(saidInUseEnough(alone, waiter)).toBe(false);
      alone = sayGameOnHere(alone, waiter, at(said));
      expect(problems(alone)).toEqual([]);
      expect(alone.inUse).toHaveLength(said);
    }
    // They were given a board each time, and have one now: the fourth is not theirs to mark.
    expect(whereIs(alone, waiter, at(4))).toMatchObject({ kind: "waiting", board: 5 });
    expect(saidInUseEnough(alone, waiter)).toBe(true);
    expect(sayGameOnHere(alone, waiter, at(4))).toBe(alone);
    // The limit is each player's own, and an organizer's mark counts toward nobody's.
    expect(saidInUseEnough(markInUse(alone, 6), alone.games[0]!.white)).toBe(false);
    expect(markInUse(alone, 6).inUse).toHaveLength(SAY_IN_USE_LIMIT + 1);
  });

  it("rule 11: one player says nobody is here of three pairings, and no more", () => {
    // Three at six boards: one game, and the odd one out waits at a board of their own.
    let three = startRoom(eight.slice(0, 3), 6, at(0));
    for (let said = 1; said <= SAY_NOBODY_LIMIT; said += 1) {
      expect(saidNobodyEnough(three, id(1))).toBe(false);
      // Each time the other is out of the line; whoever taps next is sent to the one who said so.
      three = sayNobody(three, id(1), at(1));
      for (const other of [id(2), id(3)]) three = findMeAGame(three, other, at(1));
      expect(problems(three)).toEqual([]);
      expect(whereIs(three, id(1), at(1)).kind).toBe("playing");
    }
    expect(saidNobodyEnough(three, id(1))).toBe(true);
    expect(sayNobody(three, id(1), at(1))).toBe(three);
    // The limit is each player's own.
    expect(saidNobodyEnough(three, id(2))).toBe(false);
  });

  it("a board added while the meetup is on goes to the line at once", () => {
    const full = startRoom(eight.slice(0, 5), 2, at(0));
    expect(show(full)).toEqual(["1: 2 v 1", "2: 4 v 3", "line: 5"]);
    expect(changeBoards(full, 2, at(1))).toBe(full);
    const more = changeBoards(full, 3, at(1));
    expect(problems(more)).toEqual([]);
    expect(show(more)).toEqual(["1: 2 v 1", "2: 4 v 3", "3: 5 waits"]);
    // A room put together from parts is settled the same way.
    expect(show(settleRoom({ ...full, boards: 3 }, at(1)))).toEqual(show(more));
  });

  it("rule 10: closing the meetup ends every game and every wait", () => {
    step(closeRoom(room, at(240)));
    expect(show(room)).toEqual([]);
    expect(room.games.every((game) => game.endedAt !== null)).toBe(true);
    expect(room.games.at(-1)).toMatchObject({ white: id(6), black: id(8), endedAt: at(240) });
    expect(room.games.at(-2)).toMatchObject({ white: id(4), black: id(8), endedAt: at(100) });
  });
});

describe("a simulated meetup of 44", () => {
  // A seeded evening over four hours, a minute at a time. 40 are there at the start and
  // 4 arrive late. Six never tap when a game ends, one has no phone and is served by an organizer,
  // three times two people sit down at a free board by themselves, one pairing in twelve is a
  // no-show, and three games in ten are blitz.
  function evening(boards: number) {
    let seed = 20261217;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const everyone = Array.from({ length: 44 }, (_, i) => `91000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
    const neverTaps = new Set(everyone.slice(0, 6));
    const noPhone = everyone[6]!;

    let room = startRoom(
      everyone.slice(0, 40).map((player, i) => ({ id: player, rating: 400 + Math.floor(random() * 1400), checkedInAt: at(i - 60) })),
      boards,
      at(0),
    );
    expect(problems(room)).toEqual([]);
    const overAt = new Map<number, number>(); // the minute each game is really over, by the game's id
    const tapsAt = new Map<string, number>(); // the minute each player next looks for a game
    const saysAt = new Map<string, number>(); // the minute a player says nobody came
    const marked = new Map<number, number>(); // boards in use without the app, and the minute they free up
    const report = { games: 0, noShows: 0, startedWithoutTheApp: 0, organizerTaps: 0, longestWaitForAGame: 0, longestWaitWithNoBoard: 0 };
    let seen = 0;
    const act = (next: CasualRoom, byOrganizer = false) => {
      if (next === room) return;
      expect(problems(next)).toEqual([]);
      room = next;
      if (byOrganizer) report.organizerTaps += 1;
    };

    for (let m = 0; m <= 240; m += 1) {
      const now = at(m);
      // Four people arrive late, a quarter of an hour apart.
      if (m > 0 && m <= 60 && m % 15 === 0) act(findMeAGame(room, everyone[39 + m / 15]!, now));

      // A new pairing is a no-show one time in twelve; otherwise it is a blitz game or a longer one.
      for (const game of room.games.filter((g) => g.id > seen)) {
        seen = game.id;
        report.games += 1;
        if (game.from.length > 0 && random() < 1 / 12) {
          const stays = random() < 0.5 ? game.white : game.black;
          report.noShows += 1;
          saysAt.set(stays, m + 2);
          tapsAt.set(stays === game.white ? game.black : game.white, m + 10 + Math.floor(random() * 20));
        } else {
          overAt.set(game.id, m + (random() < 0.3 ? 4 + Math.floor(random() * 7) : 15 + Math.floor(random() * 26)));
        }
      }

      // The moment a game is over each player decides: tap soon, take a break first, or stop for the evening.
      for (const game of room.games) {
        if (game.endedAt !== null || overAt.get(game.id) !== m) continue;
        for (const player of [game.white, game.black]) {
          const roll = random();
          if (neverTaps.has(player) || roll < 0.1) continue;
          tapsAt.set(player, m + (roll < 0.75 ? Math.floor(random() * 3) : 5 + Math.floor(random() * 15)));
        }
      }

      for (const player of everyone) {
        if (saysAt.get(player) === m) act(sayNobody(room, player, now));
        if (tapsAt.get(player) === m && whereIs(room, player, now).kind !== "waiting") act(findMeAGame(room, player, now), player === noPhone);
      }

      // A game nobody ended ten minutes after it was over: an organizer walking past ends it.
      for (const game of room.games) {
        const over = overAt.get(game.id);
        if (game.endedAt === null && over !== undefined && m >= over + 10) act(endGame(room, game.id, now), true);
      }

      // Three times two people sit down at a free board by themselves, for 25 minutes.
      const free = freeBoards(room).at(-1);
      if ([50, 110, 170].includes(m) && free !== undefined) {
        act(markInUse(room, free), true);
        marked.set(free, m + 25);
        report.startedWithoutTheApp += 1;
      }
      for (const [board, until] of marked) {
        if (until === m) act(freeBoard(room, board, now), true);
      }

      for (const wait of room.waits) {
        const waited = (Date.parse(now) - Date.parse(wait.since)) / 60_000;
        report.longestWaitForAGame = Math.max(report.longestWaitForAGame, waited);
        if (wait.board === null) report.longestWaitWithNoBoard = Math.max(report.longestWaitWithNoBoard, waited);
      }
    }

    act(closeRoom(room, at(240)));
    expect(show(room)).toEqual([]);
    return report;
  }

  it("with 25 boards the room stays sound for four hours, and nobody stands without a board", () => {
    expect(evening(25)).toEqual({ games: 137, noShows: 13, startedWithoutTheApp: 3, organizerTaps: 22, longestWaitForAGame: 7, longestWaitWithNoBoard: 0 });
  });

  it("with 16 boards the line forms and keeps moving", () => {
    expect(evening(16)).toEqual({ games: 117, noShows: 7, startedWithoutTheApp: 3, organizerTaps: 11, longestWaitForAGame: 11, longestWaitWithNoBoard: 11 });
  });
});
