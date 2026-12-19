// The meetup rooms' Worker, as the stores call it. A social meetup that keeps finding games has a
// room: who is looking for a game, which boards are marked in use, and the taps that change either.
// The room is not in the database. It is held, while the meetup is on, by the Worker in apps/room,
// whose address is VITE_ROOM_URL; this is the browser's side of that conversation.
//
// A screen that watches a meetup keeps a WebSocket open to its room and is sent the room again
// after every change, so reading it costs no request while the socket is up.

/** The room as the Worker shows it to this member: apps/room/src/room.ts has the same shape. */
export interface RoomView {
  rev: number;
  /** The round this is the room of. One the database no longer has means the room has not heard yet. */
  round: string;
  /** Who is looking, the longest wait first. Only their own wait for someone who does not see members. */
  looking: { userId: string; board: number | null; since: string }[];
  /** Boards marked in use without the app. */
  inUse: number[];
  /** For each game that is on, who was already waiting at its board when it was made. */
  heldBy: Record<string, string>;
}

/** A tap as the Worker takes it: a player's own, or an organizer's. */
export type RoomCall =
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

/** A call the room refused, with its code: FSK03 to FSK09, or 42501 for one that is not the caller's to make. */
export class RoomRefusedError extends Error {
  constructor(readonly code: string) {
    super(`The room refused: ${code}`);
    this.name = "RoomRefusedError";
  }
}

export interface RoomClient {
  /** The room, or null when the meetup is not finding games. */
  read(eventId: string): Promise<RoomView | null>;
  /** A tap. Answers its id for "Undo", or null when it changed nothing. Throws RoomRefusedError. */
  tap(eventId: string, tap: RoomCall): Promise<string | null>;
  /** "Undo" of a tap by the id it answered. Throws RoomRefusedError. */
  undo(tapId: string): Promise<void>;
  /** The meetup changed in the database: a check-in, the board count, the pairing, the close. `left` is someone whose check-in was just taken back. */
  sync(eventId: string, left?: string): Promise<void>;
  /** Calls `changed` whenever the room changes, until the function it answers is called. */
  watch(eventId: string, changed: () => void): () => void;
}

interface Deps {
  fetch: typeof fetch;
  WebSocket: new (url: string, protocols: string[]) => WebSocket;
}

/** How long to wait before a dropped socket is opened again, at most. */
const RETRY_MS = 15_000;

/**
 * The Worker at `url`, called with whatever sign-in `token` answers. A meetup's id is the first
 * part of every tap id the Worker answers, which is how "Undo" finds its room.
 */
export function roomClient(url: string, token: () => Promise<string | null>, deps: Deps = { fetch: (...args) => fetch(...args), WebSocket }): RoomClient {
  const base = url.replace(/\/$/, "");
  /** The latest room each open socket was sent. */
  const seen = new Map<string, RoomView | null>();

  async function call(path: string, body?: unknown): Promise<unknown> {
    const bearer = await token();
    const response = await deps.fetch(`${base}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer: unknown = await response.json().catch(() => null);
    if (response.ok) return answer;
    const code = (answer as { code?: unknown } | null)?.code;
    if (typeof code === "string") throw new RoomRefusedError(code);
    throw new Error(`The meetup room answered ${response.status}.`);
  }

  return {
    async read(eventId) {
      if (seen.has(eventId)) return seen.get(eventId) ?? null;
      return (await call(`/rooms/${eventId}`)) as RoomView | null;
    },

    async tap(eventId, tap) {
      const answer = (await call(`/rooms/${eventId}/taps`, tap)) as { tap?: unknown } | null;
      return typeof answer?.tap === "string" ? answer.tap : null;
    },

    async undo(tapId) {
      await call(`/rooms/${tapId.split(".")[0]}/undo`, { tapId });
    },

    async sync(eventId, left) {
      await call(`/rooms/${eventId}/sync`, left === undefined ? {} : { left });
    },

    watch(eventId, changed) {
      let stopped = false;
      let socket: WebSocket | null = null;
      let retry: ReturnType<typeof setTimeout> | undefined;
      let failures = 0;
      const open = async () => {
        const bearer = await token();
        if (stopped || !bearer) return;
        // A browser gives a WebSocket no headers, so the sign-in goes as its second subprotocol.
        socket = new deps.WebSocket(`${base.replace(/^http/, "ws")}/rooms/${eventId}`, ["room", bearer]);
        socket.onmessage = (message) => {
          failures = 0;
          seen.set(eventId, JSON.parse(String(message.data)) as RoomView | null);
          changed();
        };
        socket.onclose = () => {
          // Without the socket the room is asked for each time, so nothing stale is shown.
          seen.delete(eventId);
          socket = null;
          if (stopped) return;
          failures += 1;
          retry = setTimeout(() => void open(), Math.min(RETRY_MS, 1_000 * 2 ** (failures - 1)));
        };
      };
      void open();
      return () => {
        stopped = true;
        clearTimeout(retry);
        seen.delete(eventId);
        socket?.close();
      };
    },
  };
}
