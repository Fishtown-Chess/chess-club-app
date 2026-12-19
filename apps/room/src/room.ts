/**
 * One social meetup's room while the meetup is on: who is looking for a game, which boards are
 * marked in use, and the taps of the last half minute for "Undo". The rule is `@fscc/rules`'s,
 * the same code the demo runs. This file is what holds a room between taps and keeps it in step
 * with the database, and it knows nothing of Cloudflare: `object.ts` gives it a Durable Object's
 * storage, and the tests give it one made of a Map.
 *
 * What lives where:
 *
 * - **Here**: the line, the marks, the taps. None of it is wanted once the meetup is over, and all
 *   of it is deleted when the meetup closes or, failing that, 12 hours after the last change.
 * - **The database**: who is checked in, who runs the meetup, the board count, and every game.
 *   Who played whom is kept, so a pairing made here is written there before anyone is told of it.
 *
 * Keeping the two in step:
 *
 * - Every tap first reads the meetup from the database (`refresh()`): someone who checked in
 *   since is put in line, someone who left is taken out, a changed board count moves the line, and
 *   a meetup that closed or lost its pairing ends the room.
 * - A change that makes, ends or removes a game is saved as `pending` before the database is
 *   asked, and becomes the room only once the database has the games. If this stops in between,
 *   the next call sends the same games again, which the database takes as often as they come.
 * - One call at a time: a second tap waits for the first, so the line has one order.
 */
import {
  TAKE_BACK_WINDOW_MS,
  changeBoards,
  findMeAGame,
  leaveRoom,
  organizerTap,
  playerTap,
  takeBack,
  type CasualRoom,
  type OrganizerTap,
  type PlayerTap,
  type RoomGame,
  type RoomWait,
} from "@fscc/rules";

/** The room forgets itself this long after its last change, if the meetup was never closed. */
export const FORGET_AFTER_MS = 12 * 60 * 60_000;
/** Someone the room does not know asks the database who is here no more often than this. */
const LOOK_AGAIN_MS = 5_000;

/** The meetup as the database has it: `casual_room_state()`. */
export interface MeetupState {
  /** An open social meetup with a board count that has been paired. */
  finding: boolean;
  /** Its one round. A new id means the pairing was taken back and made again. */
  round: string | null;
  boards: number | null;
  /** Everyone checked in and under no ban, the first to arrive first. */
  here: { id: string; checkedInAt: string }[];
  /** Every game of the meetup, oldest first. */
  games: { id: string; board: number; white: string; black: string; createdAt: string; endedAt: string | null }[];
}

/** A game as `casual_room_write()` takes it. */
export interface GameRow {
  id: string;
  board: number;
  white: string;
  black: string;
  createdAt: string;
  endedAt: string | null;
  /** Who ended it; null when nobody did, or it is on. */
  endedBy: string | null;
  /** The pairing never happened: the game is removed. */
  gone: boolean;
}

export interface Database {
  state(event: string): Promise<MeetupState>;
  /** Throws `Refused` when the database will not take the games, anything else when it cannot be reached. */
  write(event: string, games: GameRow[]): Promise<void>;
}

/** A Durable Object's storage, as much of it as a room needs. */
export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  /** All of them or none. */
  put(entries: Record<string, unknown>): Promise<void>;
  delete(key: string): Promise<void>;
  /** Everything, and the alarm with it. */
  forget(): Promise<void>;
  setAlarm(at: number): Promise<void>;
}

/** Who is asking, as the database says: `casual_room_me()`. */
export interface Viewer {
  user: string;
  /** Runs this meetup: an organizer's taps are theirs to make. */
  runs: boolean;
  /** Sees other members: the whole line and the marks, not only their own wait. */
  sees: boolean;
}

/** A tap as it arrives: a player's own or an organizer's, with games named by the database's ids. */
export type Tap =
  | { kind: "find"; endingGameId: string | null }
  | { kind: "stop" }
  | { kind: "nobody" }
  | { kind: "in_use" }
  | { kind: "find_for"; playerId: string }
  | { kind: "drop"; playerId: string }
  | { kind: "end"; gameId: string }
  | { kind: "seat"; board: number; playerId: string; withId: string }
  | { kind: "mark"; board: number }
  | { kind: "free"; board: number };

/** What a screen is shown of the room. */
export interface RoomView {
  /** Goes up with every change. */
  rev: number;
  /** The round this is the room of. A screen that reads another round from the database asks the room to look again. */
  round: string;
  /** Who is looking, the longest wait first. Only their own wait for someone who does not see members. */
  looking: { userId: string; board: number | null; since: string }[];
  /** Boards marked in use without the app. None for someone who does not see members. */
  inUse: number[];
  /** For each game that is on, who was already waiting at its board when it was made. */
  heldBy: Record<string, string>;
}

/**
 * A call that was refused, with the code the screens read: `FSK03` the meetup is not finding games,
 * `FSK04` the player is not checked in, `42501` not theirs to do, and the rule's own
 * (`FSK05` to `FSK10`).
 */
export class Refused extends Error {
  constructor(readonly code: string) {
    super(`refused: ${code}`);
    this.name = "Refused";
  }
}

interface Kept {
  round: string;
  room: CasualRoom;
  /** The database's id for each of the room's games. */
  ids: Record<number, string>;
  /** Everyone the room has put in line at least once and who is still checked in. */
  known: string[];
  rev: number;
}

interface KeptTap {
  id: string;
  by: string;
  at: number;
  organizer: boolean;
  /** Only what the tap changed, as it was and as it left it. */
  before: CasualRoom;
  after: CasualRoom;
  back: boolean;
}

interface Pending {
  kept: Kept;
  taps: KeptTap[];
  rows: GameRow[];
}

const ORGANIZERS = new Set<Tap["kind"]>(["find_for", "drop", "end", "seat", "mark", "free"]);
const bySince = (a: RoomWait, b: RoomWait) => Date.parse(a.since) - Date.parse(b.since) || a.seq - b.seq;
const live = (room: CasualRoom) => room.games.filter((game) => game.endedAt === null);
const inRoom = (room: CasualRoom) => [...live(room).flatMap((game) => [game.white, game.black]), ...room.waits.map((wait) => wait.player)];

/** Only the parts of two rooms that differ, which is all "Undo" reads. The rule leaves what it did not change as the same objects. */
function changedParts(before: CasualRoom, after: CasualRoom): [CasualRoom, CasualRoom] {
  const only = (room: CasualRoom, other: CasualRoom): CasualRoom => ({
    ...room,
    games: room.games.filter((game) => !other.games.includes(game)),
    waits: room.waits.filter((wait) => !other.waits.includes(wait)),
  });
  return [only(before, after), only(after, before)];
}

export class MeetupRoom {
  private loaded = false;
  private kept: Kept | undefined;
  private taps: KeptTap[] = [];
  private pending: Pending | undefined;
  private lastLook = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly event: string,
    private readonly store: Storage,
    private readonly db: Database,
    private readonly clock: { now(): number; id(): string },
    /** Called after every change, so whoever shows the room shows it again. */
    private readonly changed: () => void,
  ) {}

  /** One call at a time, in the order they came. */
  private one<T>(call: () => Promise<T>): Promise<T> {
    const result = this.queue.then(call, call);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** Reads the room from storage once, and finishes a change that was cut short. */
  private async ready(): Promise<void> {
    if (!this.loaded) {
      this.kept = await this.store.get<Kept>("kept");
      this.taps = (await this.store.get<KeptTap[]>("taps")) ?? [];
      this.pending = await this.store.get<Pending>("pending");
      this.loaded = true;
    }
    if (this.pending) await this.finish(this.pending);
  }

  /** Sends a pending change's games to the database, then makes it the room. */
  private async finish(pending: Pending): Promise<void> {
    try {
      await this.db.write(this.event, pending.rows);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      // The database will not have them: the meetup closed, or someone is gone. The change never
      // happened, and the next call reads the meetup again.
      this.pending = undefined;
      await this.store.delete("pending");
      throw error;
    }
    await this.save(pending.kept, pending.taps);
    this.pending = undefined;
    await this.store.delete("pending");
  }

  private async save(kept: Kept, taps: KeptTap[]): Promise<void> {
    const since = this.clock.now() - TAKE_BACK_WINDOW_MS;
    this.taps = taps.filter((tap) => tap.at >= since);
    this.kept = kept;
    await this.store.put({ kept, taps: this.taps });
    await this.store.setAlarm(this.clock.now() + FORGET_AFTER_MS);
    this.changed();
  }

  /** The room is over: nothing of it is kept. */
  private async forget(): Promise<void> {
    this.kept = undefined;
    this.taps = [];
    this.pending = undefined;
    await this.store.forget();
    this.changed();
  }

  /** Makes `room` the room. Games it made, ended or removed go to the database first. */
  private async commit(from: Kept, room: CasualRoom, known: string[], by: string | null, tap?: Omit<KeptTap, "before" | "after" | "back">): Promise<void> {
    if (room === from.room && known.join() === from.known.join() && this.kept === from) return;
    const ids = { ...from.ids };
    const rows: GameRow[] = [];
    const row = (game: RoomGame, gone: boolean): GameRow => ({
      id: (ids[game.id] ??= this.clock.id()),
      board: game.board,
      white: game.white,
      black: game.black,
      createdAt: game.createdAt,
      endedAt: game.endedAt,
      endedBy: game.endedAt === null ? null : by,
      gone,
    });
    for (const game of room.games) {
      const was = from.room.games.find((one) => one.id === game.id);
      if (was === undefined || was.endedAt !== game.endedAt) rows.push(row(game, false));
    }
    for (const was of from.room.games) {
      if (!room.games.some((game) => game.id === was.id)) {
        rows.push(row(was, true));
        delete ids[was.id];
      }
    }
    const kept: Kept = { round: from.round, room, ids, known, rev: (this.kept?.rev ?? 0) + 1 };
    const [before, after] = changedParts(from.room, room);
    const taps = tap ? [...this.taps, { ...tap, before, after, back: false }] : this.taps;
    if (rows.length === 0) return this.save(kept, taps);
    this.pending = { kept, taps, rows };
    await this.store.put({ pending: this.pending });
    await this.finish(this.pending);
  }

  /** The room as the database's games make it, before anyone is put in line. */
  private begin(state: MeetupState & { round: string; boards: number }): Kept {
    const games: RoomGame[] = state.games.map((game, i) => ({ id: i + 1, board: game.board, white: game.white, black: game.black, createdAt: game.createdAt, endedAt: game.endedAt, from: [] }));
    const room: CasualRoom = { boards: state.boards, games, waits: [], inUse: [], saidInUse: [], saidNobody: [], made: games.length };
    return { round: state.round, room, ids: Object.fromEntries(state.games.map((game, i) => [i + 1, game.id])), known: [], rev: this.kept?.rev ?? 0 };
  }

  /**
   * Reads the meetup from the database and brings the room in step with it. `left` is someone
   * whose check-in was just taken back, and `byOrganizer` whether someone else took it: an
   * organizer's no-show has the longer window in which the pairing never happened.
   */
  private async refresh(left?: string, byOrganizer = false): Promise<void> {
    await this.ready();
    const state = await this.db.state(this.event);
    this.lastLook = this.clock.now();
    if (!state.finding || state.round === null || state.boards === null) {
      if (this.kept) await this.forget();
      return;
    }
    const now = new Date(this.clock.now()).toISOString();
    const here = new Set(state.here.map((one) => one.id));
    // A first look, or the pairing was taken back and made again: the room starts from the games
    // the database has, and everyone with no game is in line in the order they arrived.
    const from = this.kept && this.kept.round === state.round ? this.kept : this.begin({ ...state, round: state.round, boards: state.boards });
    let room = from.room;
    for (const player of inRoom(room)) {
      if (!here.has(player)) room = leaveRoom(room, player, now, player === left && byOrganizer);
    }
    const known = from.known.filter((player) => here.has(player));
    for (const { id } of state.here) {
      if (known.includes(id)) continue;
      known.push(id);
      if (!inRoom(room).includes(id)) room = findMeAGame(room, id, now);
    }
    room = changeBoards(room, state.boards, now);
    await this.commit(from, room, known, null);
  }

  /** A player's own tap or an organizer's. Answers the tap's id for "Undo", or null when nothing changed. */
  tap(viewer: Viewer, tap: Tap): Promise<string | null> {
    return this.one(async () => {
      await this.refresh();
      const kept = this.kept;
      if (!kept) throw new Refused("FSK03");
      const organizer = ORGANIZERS.has(tap.kind);
      if (organizer && !viewer.runs) throw new Refused("42501");
      const who = "playerId" in tap ? tap.playerId : organizer ? null : viewer.user;
      if (who !== null && !kept.known.includes(who)) throw new Refused("FSK04");
      // The room's own number for a game the tap names; 0, which no game has, for one it does not know.
      const game = (id: string | null) => (id === null ? null : Number(Object.keys(kept.ids).find((n) => kept.ids[Number(n)] === id) ?? 0));
      const now = new Date(this.clock.now()).toISOString();
      const tapped = ((): ReturnType<typeof playerTap> => {
        switch (tap.kind) {
          case "find":
            return playerTap(kept.room, viewer.user, { kind: "find", ending: game(tap.endingGameId) }, now);
          case "stop":
          case "nobody":
          case "in_use":
            return playerTap(kept.room, viewer.user, tap satisfies PlayerTap, now);
          case "find_for":
          case "drop":
            return organizerTap(kept.room, { kind: tap.kind, player: tap.playerId }, now);
          case "end":
            return organizerTap(kept.room, { kind: "end", game: game(tap.gameId)! }, now);
          case "seat":
            return organizerTap(kept.room, { kind: "seat", board: tap.board, player: tap.playerId, with: tap.withId }, now);
          case "mark":
          case "free":
            return organizerTap(kept.room, tap satisfies OrganizerTap, now);
        }
      })();
      if ("refused" in tapped) throw new Refused(tapped.refused);
      if (tapped.room === kept.room) return null;
      const id = `${this.event}.${this.clock.id()}`;
      await this.commit(kept, tapped.room, kept.known, viewer.user, { id, by: viewer.user, at: this.clock.now(), organizer });
      return id;
    });
  }

  /** "Undo": for 30 seconds, by whoever made the tap, while what it changed is as it left it. */
  undo(viewer: Viewer, tapId: string): Promise<void> {
    return this.one(async () => {
      await this.refresh();
      const kept = this.kept;
      if (!kept) throw new Refused("FSK03");
      const tap = this.taps.find((one) => one.id === tapId);
      if (!tap) throw new Refused(tapId.startsWith(`${this.event}.`) ? "FSK05" : "42501");
      if (tap.by !== viewer.user || (tap.organizer && !viewer.runs)) throw new Refused("42501");
      if (tap.back) return;
      if (this.clock.now() - tap.at > TAKE_BACK_WINDOW_MS) throw new Refused("FSK05");
      const room = takeBack(kept.room, tap.before, tap.after, (player) => kept.known.includes(player), new Date(this.clock.now()).toISOString());
      if (room === null) throw new Refused("FSK05");
      await this.commit(kept, room, kept.known, viewer.user);
      this.taps = this.taps.map((one) => (one === tap ? { ...tap, back: true } : one));
      await this.store.put({ taps: this.taps });
    });
  }

  /**
   * Something about the meetup changed in the database: a check-in, a leave, the board count, the
   * pairing, the close. `left` names someone whose check-in the caller just took back.
   */
  sync(viewer: Viewer, left?: string): Promise<void> {
    return this.one(() => this.refresh(left, left !== undefined && left !== viewer.user && viewer.runs));
  }

  /**
   * The room as this viewer may see it, or null when the meetup is not finding games. Someone the
   * room has not met has it look at the database first: checking in is their tap.
   */
  look(viewer: Viewer): Promise<RoomView | null> {
    return this.one(async () => {
      await this.ready();
      if ((!this.kept || !this.kept.known.includes(viewer.user)) && this.clock.now() - this.lastLook >= LOOK_AGAIN_MS) await this.refresh();
      return this.view(viewer);
    });
  }

  /** The room as it stands, with nothing read: what is sent to every screen after a change. */
  view(viewer: Viewer): RoomView | null {
    const kept = this.kept;
    if (!kept) return null;
    const mine = (player: string) => viewer.sees || player === viewer.user;
    const held = live(kept.room).flatMap((game) => {
      const waited = game.from.find((wait) => wait.board === game.board);
      return waited && (mine(game.white) || mine(game.black)) ? [[kept.ids[game.id]!, waited.player] as const] : [];
    });
    return {
      rev: kept.rev,
      round: kept.round,
      looking: [...kept.room.waits]
        .sort(bySince)
        .filter((wait) => mine(wait.player))
        .map((wait) => ({ userId: wait.player, board: wait.board, since: wait.since })),
      inUse: viewer.sees ? [...kept.room.inUse].sort((a, b) => a - b) : [],
      heldBy: Object.fromEntries(held),
    };
  }

  /** The alarm: 12 hours after the last change nothing is kept, whether or not the meetup was closed. */
  expire(): Promise<void> {
    return this.one(async () => {
      this.loaded = true;
      await this.forget();
    });
  }
}
