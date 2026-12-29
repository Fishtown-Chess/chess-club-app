/**
 * The Worker in front of the meetup rooms. It checks who is calling against the club's database,
 * then hands the call to that meetup's Durable Object.
 *
 *   GET  /rooms/<meetup id>            the room as the caller may see it, or null
 *   GET  /rooms/<meetup id>            as a WebSocket: the same, sent again after every change
 *   POST /rooms/<meetup id>/taps       a tap: { "kind": "find", "endingGameId": "<uuid>" | null }, ...
 *   POST /rooms/<meetup id>/undo       { "tapId": "<id a tap answered>" }
 *   POST /rooms/<meetup id>/sync       the meetup changed in the database; { "left": "<uuid>" } when a check-in was taken back
 *
 * The caller's Supabase sign-in comes as `Authorization: Bearer <token>`, or for a WebSocket, which
 * a browser cannot give headers, as the second of two subprotocols: `["room", "<token>"]`.
 *
 * Answers: 200 with JSON; 401 for a sign-in the database does not accept; 409 `{ "code": "FSK0x" }`
 * for a tap the room refuses, 403 `{ "code": "42501" }` for one that is not the caller's to make;
 * 503 when the database cannot be reached, in which case nothing changed.
 */
import type { Answered, MeetupRoomObject } from "./object.ts";
import type { Tap } from "./room.ts";
import { whoIs, type SupabaseEnv } from "./supabase.ts";

export { MeetupRoomObject } from "./object.ts";

interface Env extends SupabaseEnv {
  ROOMS: DurableObjectNamespace<MeetupRoomObject>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROUTE = /^\/rooms\/([0-9a-f-]{36})(?:\/(taps|undo|sync))?$/;
// The sign-in is a header, not a cookie, so any site may ask: without the token it gets nothing.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Max-Age": "86400" };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const refused = (code: string) => json({ code }, code === "42501" ? 403 : 409);
const answered = <T>(result: Answered<T>, body: (value: T) => unknown) => (result.ok ? json(body(result.value)) : refused(result.code));

const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
const isBoard = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 99;

/** The tap a request's body asks for, or null when it is not one. */
export function readTap(body: unknown): Tap | null {
  if (typeof body !== "object" || body === null) return null;
  const tap = body as Record<string, unknown>;
  switch (tap.kind) {
    case "find":
      return tap.endingGameId === null || isId(tap.endingGameId) ? { kind: "find", endingGameId: tap.endingGameId } : null;
    case "stop":
    case "nobody":
    case "in_use":
      return { kind: tap.kind };
    case "find_for":
    case "drop":
      return isId(tap.playerId) ? { kind: tap.kind, playerId: tap.playerId } : null;
    case "end":
      return isId(tap.gameId) ? { kind: "end", gameId: tap.gameId } : null;
    case "seat":
      return isBoard(tap.board) && isId(tap.playerId) && isId(tap.withId) ? { kind: "seat", board: tap.board, playerId: tap.playerId, withId: tap.withId } : null;
    case "mark":
    case "free":
      return isBoard(tap.board) ? { kind: tap.kind, board: tap.board } : null;
    default:
      return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const route = ROUTE.exec(new URL(request.url).pathname);
    const event = route?.[1];
    if (!event || !UUID.test(event)) return json({ error: "not found" }, 404);
    const action = route[2];
    const socket = request.headers.get("Upgrade") === "websocket";
    const offered = (request.headers.get("Sec-WebSocket-Protocol") ?? "").split(",").map((part) => part.trim());
    const token = socket ? offered[1] : /^Bearer (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
    if (!token) return json({ error: "sign in to do this" }, 401);

    try {
      const viewer = await whoIs(env, event, token);
      if (!viewer) return json({ error: "sign in to do this" }, 401);
      const room = env.ROOMS.get(env.ROOMS.idFromName(event));

      if (action === undefined && request.method === "GET") {
        if (!socket) return json(await room.look(event, viewer, token));
        return room.fetch(new Request(request.url, { headers: { Upgrade: "websocket", "x-room-event": event, "x-room-viewer": JSON.stringify(viewer), "x-room-token": token } }));
      }
      if (request.method !== "POST" || action === undefined) return json({ error: "not found" }, 404);
      const body: unknown = await request.json().catch(() => null);
      if (action === "taps") {
        const tap = readTap(body);
        if (!tap) return json({ error: "not a tap" }, 400);
        return answered(await room.tap(event, viewer, token, tap), (tapId) => ({ tap: tapId }));
      }
      if (action === "undo") {
        const tapId = (body as { tapId?: unknown } | null)?.tapId;
        if (typeof tapId !== "string") return json({ error: "not a tap" }, 400);
        return answered(await room.undo(event, viewer, token, tapId), () => ({ takenBack: true }));
      }
      const left = (body as { left?: unknown } | null)?.left;
      if (left !== undefined && !isId(left)) return json({ error: "not a player" }, 400);
      return answered(await room.sync(event, viewer, token, left), () => ({ synced: true }));
    } catch (error) {
      console.error(error);
      return json({ error: "the database could not be reached" }, 503);
    }
  },
} satisfies ExportedHandler<Env>;
