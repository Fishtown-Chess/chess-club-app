import { describe, expect, it } from "vitest";
import type { CasualPlayer } from "./casual.ts";
import { SAY_IN_USE_LIMIT, SAY_NOBODY_LIMIT, findMeAGame, startRoom, whereIs, type CasualRoom } from "./casual-room.ts";
import { organizerTap, playerTap, takeBack, type Tapped } from "./casual-taps.ts";

// Five people who checked in a minute apart, at two boards: two games, and the fifth next in line.
const id = (n: number) => `90000000-0000-4000-8000-00000000000${n}`;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 17, 21, minute)).toISOString();
const five: CasualPlayer[] = [1500, 1200, 1200, 900, 800].map((rating, i) => ({ id: id(i + 1), rating, checkedInAt: at(i - 30) }));
const start = startRoom(five, 2, at(0));
const everyone = () => true;

const roomOf = (tapped: Tapped): CasualRoom => {
  if ("refused" in tapped) throw new Error(`refused: ${tapped.refused}`);
  return tapped.room;
};
const where = (room: CasualRoom, n: number) => {
  const found = whereIs(room, id(n), at(2));
  return found.kind === "playing" ? `board ${found.board} against ${found.opponent.slice(-1)}` : found.kind === "waiting" ? `waiting at ${found.board}` : "idle";
};

describe("a player's own taps", () => {
  it("Find me a game ends the game the tap names and finds the next", () => {
    const next = roomOf(playerTap(start, id(1), { kind: "find", ending: 1 }, at(2)));
    expect(where(next, 1)).toBe("board 1 against 5");
    expect(where(next, 2)).toBe("idle");
  });

  it("Find me a game sent twice, or late, leaves a game it did not name alone", () => {
    expect(playerTap(start, id(1), { kind: "find", ending: null }, at(2))).toEqual({ room: start });
    expect(playerTap(start, id(1), { kind: "find", ending: 7 }, at(2))).toEqual({ room: start });
  });

  it("Find me a game does not end a game made less than a minute ago", () => {
    expect(playerTap(start, id(1), { kind: "find", ending: 1 }, at(0))).toEqual({ refused: "FSK08" });
  });

  it("Find me a game from someone in no game puts them in line, and asked again changes nothing", () => {
    const idle = roomOf(playerTap(start, id(1), { kind: "find", ending: 1 }, at(2)));
    const looking = roomOf(playerTap(idle, id(2), { kind: "find", ending: null }, at(2)));
    expect(where(looking, 2)).toBe("waiting at null");
    expect(playerTap(looking, id(2), { kind: "find", ending: null }, at(2))).toEqual({ room: looking });
  });

  it("Stop looking takes them out of the line, and changes nothing for anyone else", () => {
    expect(where(roomOf(playerTap(start, id(5), { kind: "stop" }, at(2))), 5)).toBe("idle");
    expect(playerTap(start, id(1), { kind: "stop" }, at(2))).toEqual({ room: start });
  });

  it("Nobody is here undoes a pairing of the last 5 minutes, three times a meetup", () => {
    let room = roomOf(playerTap(start, id(1), { kind: "nobody" }, at(2)));
    expect(where(room, 1)).toBe("board 1 against 5");
    expect(where(room, 2)).toBe("idle");
    expect(playerTap(start, id(1), { kind: "nobody" }, at(6))).toEqual({ refused: "FSK06" });
    expect(playerTap(start, id(5), { kind: "nobody" }, at(2))).toEqual({ refused: "FSK06" });
    for (let said = 2; said <= SAY_NOBODY_LIMIT; said += 1) {
      room = roomOf(playerTap(room, id(1), { kind: "nobody" }, at(2)));
      room = findMeAGame(findMeAGame(room, id(2), at(2)), id(5), at(2));
    }
    expect(playerTap(room, id(1), { kind: "nobody" }, at(2))).toEqual({ refused: "FSK10" });
  });

  it("A game is already on here marks the board, three times a meetup", () => {
    // Three at six boards: the odd one out waits at a board of their own.
    let room = startRoom(five.slice(0, 3), 6, at(0));
    expect(playerTap(room, id(1), { kind: "in_use" }, at(6))).toEqual({ refused: "FSK06" });
    for (let said = 1; said <= SAY_IN_USE_LIMIT; said += 1) room = roomOf(playerTap(room, id(3), { kind: "in_use" }, at(2)));
    expect(room.inUse).toEqual([2, 3, 4]);
    expect(playerTap(room, id(3), { kind: "in_use" }, at(2))).toEqual({ refused: "FSK09" });
  });
});

describe("an organizer's taps", () => {
  it("finds a game for someone who is in none", () => {
    const idle = roomOf(organizerTap(start, { kind: "end", game: 1 }, at(2)));
    expect(where(roomOf(organizerTap(idle, { kind: "find_for", player: id(1) }, at(2))), 1)).toBe("board 1 against 5");
    expect(organizerTap(start, { kind: "find_for", player: id(1) }, at(2))).toEqual({ refused: "FSK07" });
  });

  it("takes someone out of the line", () => {
    expect(where(roomOf(organizerTap(start, { kind: "drop", player: id(5) }, at(2))), 5)).toBe("idle");
  });

  it("ends a game that is on, and no other", () => {
    const ended = roomOf(organizerTap(start, { kind: "end", game: 1 }, at(2)));
    expect(where(ended, 1)).toBe("idle");
    expect(where(ended, 5)).toBe("waiting at 1");
    expect(organizerTap(ended, { kind: "end", game: 1 }, at(2))).toEqual({ refused: "FSK07" });
  });

  it("seats someone with whoever waits at a board, when it is who they saw there", () => {
    const ended = roomOf(organizerTap(start, { kind: "end", game: 1 }, at(2)));
    expect(where(roomOf(organizerTap(ended, { kind: "seat", board: 1, player: id(1), with: id(5) }, at(2))), 1)).toBe("board 1 against 5");
    expect(organizerTap(ended, { kind: "seat", board: 1, player: id(1), with: id(2) }, at(2))).toEqual({ refused: "FSK07" });
  });

  it("marks a free board in use and frees it again", () => {
    const three = startRoom(five.slice(0, 3), 6, at(0));
    const marked = roomOf(organizerTap(three, { kind: "mark", board: 6 }, at(2)));
    expect(marked.inUse).toEqual([6]);
    expect(organizerTap(marked, { kind: "mark", board: 6 }, at(2))).toEqual({ refused: "FSK07" });
    expect(roomOf(organizerTap(marked, { kind: "free", board: 6 }, at(2))).inUse).toEqual([]);
    expect(organizerTap(three, { kind: "free", board: 6 }, at(2))).toEqual({ refused: "FSK07" });
  });
});

describe("Undo", () => {
  it("puts back the game a tap ended and takes away the one it made", () => {
    const after = roomOf(playerTap(start, id(1), { kind: "find", ending: 1 }, at(2)));
    const back = takeBack(after, start, after, everyone, at(2));
    expect(back).not.toBeNull();
    expect(where(back!, 1)).toBe("board 1 against 2");
    expect(where(back!, 5)).toBe("waiting at null");
    expect(back!.games.map((game) => game.id)).toEqual([1, 2]);
  });

  it("still lands after a tap at another board", () => {
    const after = roomOf(playerTap(start, id(5), { kind: "stop" }, at(2)));
    const other = roomOf(organizerTap(after, { kind: "end", game: 2 }, at(2)));
    const back = takeBack(other, start, after, everyone, at(2));
    // Back in line with the wait they had, which is older than the two whose game ended: sent to nobody, as before.
    expect(where(back!, 5)).toBe("waiting at 2");
    expect(where(back!, 3)).toBe("idle");
  });

  it("is refused once a game the tap made has ended", () => {
    const after = roomOf(playerTap(start, id(1), { kind: "find", ending: 1 }, at(2)));
    const moved = roomOf(organizerTap(after, { kind: "end", game: after.games.at(-1)!.id }, at(3)));
    expect(takeBack(moved, start, after, everyone, at(3))).toBeNull();
  });

  it("is refused once someone the tap took out of the line is looking again", () => {
    const after = roomOf(playerTap(start, id(5), { kind: "stop" }, at(2)));
    const again = findMeAGame(after, id(5), at(3));
    expect(takeBack(again, start, after, everyone, at(3))).toBeNull();
  });

  it("puts nobody back who has left since: not in a game, and not in the line", () => {
    const ended = roomOf(playerTap(start, id(1), { kind: "find", ending: 1 }, at(2)));
    expect(takeBack(ended, start, ended, (player) => player !== id(2), at(2))).toBeNull();
    const stopped = roomOf(playerTap(start, id(5), { kind: "stop" }, at(2)));
    expect(takeBack(stopped, start, stopped, (player) => player !== id(5), at(2))).toBeNull();
  });

  it("takes a mark off again, and what was said counts against nobody", () => {
    const three = startRoom(five.slice(0, 3), 6, at(0));
    const said = roomOf(playerTap(three, id(3), { kind: "in_use" }, at(2)));
    const back = takeBack(said, three, said, everyone, at(2))!;
    expect(back.inUse).toEqual([]);
    expect(back.saidInUse).toEqual([]);
    expect(where(back, 3)).toBe("waiting at 2");
    // Freed by an organizer since: there is no mark to take off.
    const freed = roomOf(organizerTap(said, { kind: "free", board: 2 }, at(2)));
    expect(takeBack(freed, three, said, everyone, at(2))).toBeNull();
  });

  it("takes someone out of the line a tap put them in, and leaves marks and says it did not make", () => {
    const three = startRoom(five.slice(0, 3), 6, at(0));
    const said = roomOf(playerTap(three, id(3), { kind: "in_use" }, at(2)));
    const alone = roomOf(organizerTap(said, { kind: "drop", player: id(3) }, at(2)));
    const ended = roomOf(organizerTap(alone, { kind: "end", game: 1 }, at(2)));
    const looking = roomOf(playerTap(ended, id(1), { kind: "find", ending: null }, at(2)));
    expect(where(looking, 1)).toBe("waiting at 1");
    const back = takeBack(looking, ended, looking, everyone, at(2))!;
    expect(where(back, 1)).toBe("idle");
    expect(back.inUse).toEqual([2]);
    expect(back.saidInUse).toEqual([id(3)]);
  });

  it("puts a mark back that an organizer took off", () => {
    const three = startRoom(five.slice(0, 3), 6, at(0));
    const marked = roomOf(organizerTap(three, { kind: "mark", board: 6 }, at(2)));
    const freed = roomOf(organizerTap(marked, { kind: "free", board: 6 }, at(2)));
    expect(takeBack(freed, marked, freed, everyone, at(2))!.inUse).toEqual([6]);
  });

  it("gives back the say of a pairing that never happened", () => {
    const said = roomOf(playerTap(start, id(1), { kind: "nobody" }, at(2)));
    const back = takeBack(said, start, said, everyone, at(2))!;
    expect(back.saidNobody).toEqual([]);
    expect(where(back, 1)).toBe("board 1 against 2");
  });

  it("is refused when what it puts back would share a board with what is there now", () => {
    const three = startRoom(five.slice(0, 3), 6, at(0));
    const stopped = roomOf(playerTap(three, id(3), { kind: "stop" }, at(2)));
    // The board they waited at is marked in use since.
    const marked = roomOf(organizerTap(stopped, { kind: "mark", board: 2 }, at(2)));
    expect(takeBack(marked, three, stopped, everyone, at(2))).toBeNull();
  });
});
