import { describe, expect, it } from "vitest";
import { FORGET_AFTER_MS, MeetupRoom, Refused, type Database, type GameRow, type MeetupState, type Storage, type Tap, type Viewer } from "./room.ts";

// A made-up meetup held in memory: the database's side of it, a storage made of a Map, and a clock
// the test moves. Five people check in a minute apart at two boards, and the database pairs the
// first four, as pair_casual_night() does.
const EVENT = "e0000000-0000-4000-8000-000000000001";
const id = (n: number) => `90000000-0000-4000-8000-00000000000${n}`;
const START = Date.UTC(2026, 11, 17, 21, 0);
const MINUTE = 60_000;

function meetup() {
  const state: MeetupState = {
    finding: true,
    round: "r1",
    boards: 2,
    here: [1, 2, 3, 4, 5].map((n) => ({ id: id(n), checkedInAt: new Date(START - (30 - n) * MINUTE).toISOString() })),
    games: [
      { id: "g-1", board: 1, white: id(2), black: id(1), createdAt: new Date(START).toISOString(), endedAt: null },
      { id: "g-2", board: 2, white: id(4), black: id(3), createdAt: new Date(START).toISOString(), endedAt: null },
    ],
  };
  const kept = new Map<string, unknown>();
  const world = {
    state,
    kept,
    now: START + 2 * MINUTE,
    alarm: null as number | null,
    made: 0,
    changes: 0,
    writes: [] as GameRow[][],
    /** What the next write does instead of landing. */
    fail: null as Error | null,
    /** What else happens just after the room's next read of the meetup: the room has read the database without it. */
    meanwhile: null as (() => void) | null,
    reads: 0,
  };
  const db: Database = {
    state() {
      world.reads += 1;
      const read = structuredClone(world.state);
      const meanwhile = world.meanwhile;
      world.meanwhile = null;
      meanwhile?.();
      return Promise.resolve(read);
    },
    write(_event, rows) {
      if (world.fail) {
        const error = world.fail;
        world.fail = null;
        return Promise.reject(error);
      }
      world.writes.push(rows);
      for (const row of rows) {
        world.state.games = world.state.games.filter((game) => game.id !== row.id);
        if (!row.gone) world.state.games.push({ id: row.id, board: row.board, white: row.white, black: row.black, createdAt: row.createdAt, endedAt: row.endedAt });
      }
      return Promise.resolve();
    },
  };
  const done = Promise.resolve();
  const store: Storage = {
    get<T>(key: string) {
      return Promise.resolve(kept.has(key) ? (structuredClone(kept.get(key)) as T) : undefined);
    },
    put(entries) {
      for (const [key, value] of Object.entries(entries)) kept.set(key, structuredClone(value));
      return done;
    },
    delete(key) {
      kept.delete(key);
      return done;
    },
    forget() {
      kept.clear();
      world.alarm = null;
      return done;
    },
    setAlarm(at) {
      world.alarm = at;
      return done;
    },
  };
  const clock = { now: () => world.now, id: () => `made-${(world.made += 1)}` };
  /** A room over the same storage: the object as it is, or as it wakes after being put to sleep. */
  const wake = () => new MeetupRoom(EVENT, store, db, clock, () => (world.changes += 1));
  return { world, wake, room: wake() };
}

const player = (n: number): Viewer => ({ user: id(n), runs: false, sees: true });
const newcomer = (n: number): Viewer => ({ user: id(n), runs: false, sees: false });
const organizer: Viewer = { user: id(9), runs: true, sees: true };
const refusal = async (call: Promise<unknown>) => {
  try {
    await call;
  } catch (error) {
    if (error instanceof Refused) return error.code;
    throw error;
  }
  return "allowed";
};
const liveGames = (world: { state: MeetupState }) =>
  world.state.games
    .filter((game) => game.endedAt === null)
    .map((game) => `${game.board}: ${game.white.slice(-1)} v ${game.black.slice(-1)}`)
    .sort();
/**
 * Everyone the database has in a game that is on or the room has in line, once for each place they
 * are in, and every board one of those holds. Someone in two places, or a board with two things on
 * it, is in the list twice.
 */
const placed = (world: { state: MeetupState }, room: MeetupRoom) => {
  const on = world.state.games.filter((game) => game.endedAt === null);
  const line = room.view(organizer)!.looking;
  return {
    people: [...on.flatMap((game) => [game.white, game.black]), ...line.map((wait) => wait.userId)].sort(),
    boards: [...on.map((game) => game.board), ...line.flatMap((wait) => wait.board ?? [])].sort(),
  };
};

describe("a meetup's room", () => {
  it("starts from the database's games, with everyone who has none in line", async () => {
    const { world, room } = meetup();
    const view = await room.look(player(1));
    expect(view).toMatchObject({ rev: 1, round: world.state.round, inUse: [], looking: [{ userId: id(5), board: null }] });
    expect(world.writes).toEqual([]);
    expect(world.alarm).toBe(world.now + FORGET_AFTER_MS);
  });

  it("Find me a game ends the game in the database and writes the next before answering", async () => {
    const { world, room } = meetup();
    const tap = await room.tap(player(1), { kind: "find", endingGameId: "g-1" });
    expect(tap).toMatch(new RegExp(`^${EVENT}\\.made-`));
    expect(liveGames(world)).toEqual(["1: 5 v 1", "2: 4 v 3"]);
    const ended = world.state.games.find((game) => game.id === "g-1")!;
    expect(ended.endedAt).toBe(new Date(world.now).toISOString());
    expect(world.writes[0]!.find((row) => row.id === "g-1")).toMatchObject({ endedBy: id(1), gone: false });
    // The one who was already waiting has the board, and their opponent's screen can say so.
    const made = world.state.games.find((game) => game.endedAt === null && game.board === 1)!;
    expect(room.view(player(1))).toMatchObject({ looking: [], heldBy: {} });
    expect(made.white).toBe(id(5));
  });

  it("a tap that changes nothing answers no tap and writes nothing", async () => {
    const { world, room } = meetup();
    expect(await room.tap(player(1), { kind: "stop" })).toBeNull();
    expect(await room.tap(player(1), { kind: "find", endingGameId: "g-2" })).toBeNull();
    expect(await room.tap(player(1), { kind: "find", endingGameId: "not-a-game" })).toBeNull();
    expect(world.writes).toEqual([]);
  });

  it("refuses with the codes the screens read", async () => {
    const { world, room } = meetup();
    expect(await refusal(room.tap(player(8), { kind: "find", endingGameId: null }))).toBe("FSK04");
    expect(await refusal(room.tap(player(1), { kind: "mark", board: 2 }))).toBe("42501");
    expect(await refusal(room.tap(organizer, { kind: "find_for", playerId: id(8) }))).toBe("FSK04");
    expect(await refusal(room.tap(organizer, { kind: "end", gameId: "not-a-game" }))).toBe("FSK07");
    expect(await refusal(room.tap(player(5), { kind: "nobody" }))).toBe("FSK06");
    world.now = START + 30_000;
    expect(await refusal(room.tap(player(1), { kind: "find", endingGameId: "g-1" }))).toBe("FSK08");
    world.state.finding = false;
    expect(await refusal(room.tap(player(1), { kind: "stop" }))).toBe("FSK03");
    expect(await refusal(room.undo(player(1), `${EVENT}.x`))).toBe("FSK03");
  });

  it("an organizer's taps go through the same room", async () => {
    const { world, room } = meetup();
    await room.tap(organizer, { kind: "end", gameId: "g-1" });
    expect(liveGames(world)).toEqual(["2: 4 v 3"]);
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(5), board: 1 }]);
    await room.tap(organizer, { kind: "seat", board: 1, playerId: id(1), withId: id(5) });
    expect(liveGames(world)).toEqual(["1: 5 v 1", "2: 4 v 3"]);
    expect(room.view(organizer)!.heldBy).toEqual({ [world.state.games.at(-1)!.id]: id(5) });
    await room.tap(organizer, { kind: "find_for", playerId: id(2) });
    await room.tap(organizer, { kind: "drop", playerId: id(2) });
    expect(room.view(organizer)!.looking).toEqual([]);
    world.state.boards = 3;
    await room.tap(organizer, { kind: "mark", board: 3 });
    expect(room.view(organizer)!.inUse).toEqual([3]);
    await room.tap(organizer, { kind: "free", board: 3 });
    expect(room.view(organizer)!.inUse).toEqual([]);
  });

  it("what a player says at the board: nobody is here removes the game, a game is already on here marks the board", async () => {
    const { world, room } = meetup();
    await room.tap(player(1), { kind: "nobody" });
    // The pairing never happened: its game is gone from the database, and the next in line was sent to them.
    expect(world.writes[0]).toContainEqual(expect.objectContaining({ id: "g-1", gone: true }));
    expect(liveGames(world)).toEqual(["1: 1 v 5", "2: 4 v 3"]);
    await room.tap(player(3), { kind: "in_use" });
    expect(liveGames(world)).toEqual(["1: 1 v 5"]);
    expect(room.view(player(1))!.inUse).toEqual([2]);
  });

  it("shows someone who does not see members only their own wait, and no marks", async () => {
    const { world, room } = meetup();
    await room.tap(organizer, { kind: "end", gameId: "g-1" });
    await room.tap(player(1), { kind: "find", endingGameId: null });
    await room.tap(organizer, { kind: "end", gameId: "g-2" });
    await room.tap(organizer, { kind: "mark", board: 2 });
    const made = world.state.games.find((game) => game.endedAt === null)!.id;
    expect(room.view(organizer)).toMatchObject({ inUse: [2], heldBy: { [made]: id(5) } });
    expect(room.view(newcomer(3))).toMatchObject({ looking: [], inUse: [], heldBy: {} });
    expect(room.view(newcomer(1))).toMatchObject({ heldBy: { [made]: id(5) } });
    await room.tap(newcomer(3), { kind: "find", endingGameId: null });
    expect(room.view(newcomer(3))!.looking).toMatchObject([{ userId: id(3), board: null }]);
    expect(room.view(newcomer(4))!.looking).toEqual([]);
  });
});

describe("keeping in step with the database", () => {
  it("someone who checks in after the start is in line the first time the room looks", async () => {
    const { world, room } = meetup();
    await room.look(player(1));
    world.state.here.push({ id: id(6), checkedInAt: new Date(world.now).toISOString() });
    world.now += 10_000;
    await room.look(newcomer(6));
    // Paired at once with the one who was waiting; no board is free, so both wait for one.
    expect(room.view(organizer)!.looking.map((wait) => wait.userId)).toEqual([id(5), id(6)]);
    await room.tap(organizer, { kind: "end", gameId: "g-1" });
    expect(liveGames(world)).toEqual(["1: 5 v 6", "2: 4 v 3"]);
  });

  it("a check-in and a tap at once, the check-in in the database first: the late arrival is ahead of the one who tapped", async () => {
    // Told of the check-in before the tap or after it, the room reads the same meetup: a tap looks for itself.
    for (const toldFirst of [true, false]) {
      const { world, room } = meetup();
      await room.look(player(1));
      world.state.here.push({ id: id(6), checkedInAt: new Date(world.now).toISOString() });
      const told = () => room.sync(newcomer(6));
      const tapped = () => room.tap(player(1), { kind: "find", endingGameId: "g-1" });
      await Promise.all(toldFirst ? [told(), tapped()] : [tapped(), told()]);
      // The board the tap freed goes to the two who were in line before it, and the one who tapped is next.
      expect(liveGames(world)).toEqual(["1: 5 v 6", "2: 4 v 3"]);
      expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(1), board: null }]);
      // Nobody is in two places, no board holds two things, and the one whose game ended is in neither.
      expect(placed(world, room)).toEqual({ people: [1, 3, 4, 5, 6].map(id), boards: [1, 2] });
    }
  });

  it("a check-in and a tap at once, the tap reading the meetup first: the one who tapped is ahead of the late arrival", async () => {
    const { world, room } = meetup();
    await room.look(player(1));
    // The tap has just read the meetup, without the late arrival, when they check in and the room is told.
    const told: Promise<void>[] = [];
    world.meanwhile = () => {
      world.state.here.push({ id: id(6), checkedInAt: new Date(world.now).toISOString() });
      told.push(room.sync(newcomer(6)));
    };
    await room.tap(player(1), { kind: "find", endingGameId: "g-1" });
    expect(told).toHaveLength(1);
    await Promise.all(told);
    // The one who tapped was sent to the one in line, as if nobody had arrived, and the late arrival is next.
    expect(liveGames(world)).toEqual(["1: 5 v 1", "2: 4 v 3"]);
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(6), board: null }]);
    expect(placed(world, room)).toEqual({ people: [1, 3, 4, 5, 6].map(id), boards: [1, 2] });
    // The next board to free up is theirs.
    await room.tap(organizer, { kind: "end", gameId: "g-2" });
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(6), board: 2 }]);
  });

  it("a late arrival whose check-in, first look and first tap arrive together is in line once", async () => {
    const { world, room } = meetup();
    await room.look(player(1));
    world.state.here.push({ id: id(6), checkedInAt: new Date(world.now).toISOString() });
    const [, tap, view] = await Promise.all([room.sync(newcomer(6)), room.tap(newcomer(6), { kind: "find", endingGameId: null }), room.look(newcomer(6))]);
    // Checking in was their tap: asking again changed nothing, so there is nothing to take back.
    expect(tap).toBeNull();
    expect(view!.looking).toMatchObject([{ userId: id(6), board: null }]);
    expect(room.view(organizer)!.looking.map((wait) => wait.userId)).toEqual([id(5), id(6)]);
    expect(placed(world, room)).toEqual({ people: [1, 2, 3, 4, 5, 6].map(id), boards: [1, 2] });
    expect(world.writes).toEqual([]);
  });

  it("does not ask the database for every look from someone it does not know", async () => {
    const { world, room } = meetup();
    await room.look(player(8));
    await room.look(player(8));
    expect(world.reads).toBe(1);
    world.now += 6_000;
    await room.look(player(8));
    expect(world.reads).toBe(2);
    await room.look(player(1));
    expect(world.reads).toBe(2);
  });

  it("a player who leaves inside 5 minutes of a pairing undoes it; an organizer's no-show has 15", async () => {
    const { world, room } = meetup();
    await room.look(player(1));
    world.state.here = world.state.here.filter((one) => one.id !== id(1));
    await room.sync(player(1), id(1));
    // The one who remains waits where they sit, and the next in line is sent to them.
    expect(liveGames(world)).toEqual(["1: 2 v 5", "2: 4 v 3"]);
    expect(world.state.games.some((game) => game.id === "g-1")).toBe(false);

    world.now = START + 10 * MINUTE;
    world.state.here = world.state.here.filter((one) => one.id !== id(3));
    await room.sync(organizer, id(3));
    expect(world.state.games.some((game) => game.id === "g-2")).toBe(false);
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(4), board: 2 }]);
  });

  it("after the window a leave ends the game, and it stays in who played whom", async () => {
    const { world, room } = meetup();
    await room.look(player(1));
    world.now = START + 10 * MINUTE;
    world.state.here = world.state.here.filter((one) => one.id !== id(1));
    // Told by someone who does not run the meetup, or not told who left: the shorter window.
    await room.sync(player(2), id(1));
    expect(world.state.games.find((game) => game.id === "g-1")!.endedAt).not.toBeNull();
    expect(world.writes[0]![0]).toMatchObject({ endedBy: null });
    // Back again, they are put in line as any arrival is.
    world.state.here.push({ id: id(1), checkedInAt: new Date(world.now).toISOString() });
    await room.sync(player(1));
    expect(liveGames(world)).toEqual(["1: 5 v 1", "2: 4 v 3"]);
  });

  it("a board added goes to the line at once", async () => {
    const { world, room } = meetup();
    await room.look(player(1));
    world.state.boards = 3;
    await room.sync(organizer);
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(5), board: 3 }]);
  });

  it("forgets everything when the meetup closes, and starts again when the pairing is made again", async () => {
    const { world, room } = meetup();
    await room.tap(player(1), { kind: "find", endingGameId: "g-1" });
    world.state.finding = false;
    await room.sync(organizer);
    expect(await room.look(player(1))).toBeNull();
    expect(world.kept.size).toBe(0);
    expect(world.alarm).toBeNull();
    // Nothing to forget a second time.
    const changes = world.changes;
    await room.sync(organizer);
    expect(world.changes).toBe(changes);

    world.state = { ...world.state, finding: true, round: "r2", games: [] };
    world.now += 10_000;
    const view = await room.look(player(1));
    // The database had no games yet, so the room made them: the longest here first, the fifth next in line.
    expect(view!.looking).toMatchObject([{ userId: id(5), board: null }]);
    expect(liveGames(world)).toEqual(["1: 1 v 2", "2: 3 v 4"]);
  });

  it("a pairing taken back and made again while the room was up starts the room again", async () => {
    const { world, room } = meetup();
    await room.tap(organizer, { kind: "mark", board: 2 }).catch(() => undefined);
    world.state.round = "r2";
    world.state.games = [];
    await room.sync(organizer);
    expect(liveGames(world)).toEqual(["1: 1 v 2", "2: 3 v 4"]);
    expect(room.view(organizer)!.inUse).toEqual([]);
  });

  it("the alarm forgets a meetup nobody closed", async () => {
    const { world, room } = meetup();
    await room.look(player(1));
    expect(world.kept.size).toBeGreaterThan(0);
    await room.expire();
    expect(world.kept.size).toBe(0);
    expect(room.view(player(1))).toBeNull();
  });
});

describe("Undo", () => {
  it("takes a tap back for 30 seconds: the game it ended is on again and the one it made is gone", async () => {
    const { world, room } = meetup();
    const tap = (await room.tap(player(1), { kind: "find", endingGameId: "g-1" }))!;
    await room.undo(player(1), tap);
    expect(liveGames(world)).toEqual(["1: 2 v 1", "2: 4 v 3"]);
    expect(world.state.games).toHaveLength(2);
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(5) }]);
    // Taken back twice is taken back once.
    const writes = world.writes.length;
    await room.undo(player(1), tap);
    expect(world.writes).toHaveLength(writes);
  });

  it("takes back each of an organizer's taps: the line, the marks and the database's games are as the tap found them", async () => {
    const { world, room } = meetup();
    await room.look(organizer);
    const seen = () => {
      const { looking, inUse, heldBy } = room.view(organizer)!;
      return structuredClone({ looking, inUse, heldBy, games: [...world.state.games].sort((a, b) => a.id.localeCompare(b.id)) });
    };
    /** The tap changes what an organizer sees or what the database has, and Undo puts all of it back. */
    const takenBack = async (tap: Tap) => {
      const before = seen();
      const made = await room.tap(organizer, tap);
      expect(seen()).not.toEqual(before);
      await room.undo(organizer, made!);
      expect(seen()).toEqual(before);
    };
    await takenBack({ kind: "drop", playerId: id(5) });
    await takenBack({ kind: "end", gameId: "g-1" });
    // The first game is over: its two are in no game, and the fifth waits at its board.
    await room.tap(organizer, { kind: "end", gameId: "g-1" });
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(5), board: 1 }]);
    await takenBack({ kind: "seat", board: 1, playerId: id(1), withId: id(5) });
    await takenBack({ kind: "find_for", playerId: id(2) });
    // A third board, which nobody is waiting for.
    world.state.boards = 3;
    await room.sync(organizer);
    await takenBack({ kind: "mark", board: 3 });
    await room.tap(organizer, { kind: "mark", board: 3 });
    await takenBack({ kind: "free", board: 3 });
  });

  it("is refused for someone else's tap, a late one, an unknown one, and once the room has moved on", async () => {
    const { world, room } = meetup();
    const tap = (await room.tap(player(1), { kind: "find", endingGameId: "g-1" }))!;
    expect(await refusal(room.undo(player(2), tap))).toBe("42501");
    expect(await refusal(room.undo(player(1), "another-meetup.tap"))).toBe("42501");
    const marked = (await room.tap(organizer, { kind: "mark", board: 2 }).catch(() => null)) ?? (await room.tap(organizer, { kind: "end", gameId: "g-2" }))!;
    expect(await refusal(room.undo({ ...organizer, runs: false }, marked))).toBe("42501");
    await room.tap(organizer, { kind: "end", gameId: world.state.games.find((game) => game.endedAt === null && game.board === 1)!.id });
    expect(await refusal(room.undo(player(1), tap))).toBe("FSK05");
    world.now += 31_000;
    expect(await refusal(room.undo(organizer, marked))).toBe("FSK05");
    // Its record is gone after the next change, and it reads as too late all the same.
    await room.tap(player(1), { kind: "find", endingGameId: null });
    expect(await refusal(room.undo(organizer, marked))).toBe("FSK05");
  });

  it("is refused when it is 30 seconds old but nothing has changed since", async () => {
    const { world, room } = meetup();
    const tap = (await room.tap(player(5), { kind: "stop" }))!;
    world.now += 31_000;
    expect(await refusal(room.undo(player(5), tap))).toBe("FSK05");
  });
});

describe("when the database cannot be reached, or will not have a game", () => {
  it("a tap whose games did not reach the database changed nothing yet, and lands on the next call", async () => {
    const { world, room } = meetup();
    await room.look(player(1));
    world.fail = new Error("connection lost");
    await expect(room.tap(player(1), { kind: "find", endingGameId: "g-1" })).rejects.toThrow("connection lost");
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(5) }]);
    expect(liveGames(world)).toEqual(["1: 2 v 1", "2: 4 v 3"]);
    // The next call, from anyone, sends the same games again before it does anything else.
    await room.look(player(2));
    expect(liveGames(world)).toEqual(["1: 5 v 1", "2: 4 v 3"]);
    expect(room.view(organizer)!.looking).toEqual([]);
  });

  it("an object that went to sleep in between wakes, sends the games again and carries on", async () => {
    const { world, room, wake } = meetup();
    await room.look(player(1));
    world.fail = new Error("connection lost");
    await expect(room.tap(player(1), { kind: "find", endingGameId: "g-1" })).rejects.toThrow();
    const woken = wake();
    await woken.look(player(2));
    expect(liveGames(world)).toEqual(["1: 5 v 1", "2: 4 v 3"]);
    // And what it knew before it slept is still there: the game it made can be ended by its id.
    await woken.tap(organizer, { kind: "end", gameId: world.state.games.find((game) => game.endedAt === null && game.board === 1)!.id });
    expect(liveGames(world)).toEqual(["2: 4 v 3"]);
  });

  it("games the database refuses never happened", async () => {
    const { world, room } = meetup();
    await room.look(player(1));
    world.fail = new Refused("FSK03");
    expect(await refusal(room.tap(player(1), { kind: "find", endingGameId: "g-1" }))).toBe("FSK03");
    expect(world.kept.has("pending")).toBe(false);
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(5) }]);
    // The same tap again goes through.
    await room.tap(player(1), { kind: "find", endingGameId: "g-1" });
    expect(liveGames(world)).toEqual(["1: 5 v 1", "2: 4 v 3"]);
  });

  it("two taps at once land one after the other", async () => {
    const { world, room } = meetup();
    await Promise.all([room.tap(player(1), { kind: "find", endingGameId: "g-1" }), room.tap(player(3), { kind: "find", endingGameId: "g-2" })]);
    // The first is sent to the one in line; the second waits at the board they played on.
    expect(liveGames(world)).toEqual(["1: 5 v 1"]);
    expect(room.view(organizer)!.looking).toMatchObject([{ userId: id(3), board: 2 }]);
  });
});
