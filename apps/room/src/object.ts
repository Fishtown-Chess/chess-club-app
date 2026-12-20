/**
 * The Durable Object: one a meetup, named by the meetup's id. It gives `MeetupRoom` its storage and
 * its database, holds each screen's WebSocket, and sends every screen the room again after each
 * change. Open sockets do not keep it awake: it sleeps between taps and is woken by the next.
 *
 * Nothing here outlives the meetup. `MeetupRoom` deletes everything when the meetup closes, and
 * sets an alarm with every change that deletes everything 12 hours after the last one.
 */
import { DurableObject } from "cloudflare:workers";
import { MeetupRoom, Refused, type RoomView, type Tap, type Viewer } from "./room.ts";
import { database, type SupabaseEnv } from "./supabase.ts";

/** What a call answers: its value, or the code it was refused with. An error thrown across the call would lose the code. */
export type Answered<T> = { ok: true; value: T } | { ok: false; code: string };

async function answer<T>(call: Promise<T>): Promise<Answered<T>> {
  try {
    return { ok: true, value: await call };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, code: error.code };
    throw error;
  }
}

export class MeetupRoomObject extends DurableObject<SupabaseEnv> {
  private held: MeetupRoom | undefined;
  /**
   * The sign-in of the member being answered, which the database is asked with. The Worker checked
   * it a moment before every call here. Calls run one at a time, and where two arrive together
   * either one's sign-in is good for both.
   */
  private token = "";

  private room(event: string, token?: string): MeetupRoom {
    if (token !== undefined) this.token = token;
    const storage = this.ctx.storage;
    this.held ??= new MeetupRoom(
      event,
      {
        get: (key) => storage.get(key),
        put: (entries) => storage.put(entries),
        delete: async (key) => void (await storage.delete(key)),
        forget: async () => {
          await storage.deleteAlarm();
          await storage.deleteAll();
        },
        setAlarm: (at) => storage.setAlarm(at),
      },
      database(this.env, () => this.token),
      { now: () => Date.now(), id: () => crypto.randomUUID() },
      () => this.tell(),
    );
    return this.held;
  }

  /** Sends every open screen the room as its viewer may see it. */
  private tell(): void {
    for (const socket of this.ctx.getWebSockets()) {
      const viewer = socket.deserializeAttachment() as Viewer;
      try {
        socket.send(JSON.stringify(this.held?.view(viewer) ?? null));
      } catch {
        // A screen that went away between the change and now.
      }
    }
  }

  tap(event: string, viewer: Viewer, token: string, tap: Tap): Promise<Answered<string | null>> {
    return answer(this.room(event, token).tap(viewer, tap));
  }

  undo(event: string, viewer: Viewer, token: string, tapId: string): Promise<Answered<void>> {
    return answer(this.room(event, token).undo(viewer, tapId));
  }

  sync(event: string, viewer: Viewer, token: string, left?: string): Promise<Answered<void>> {
    return answer(this.room(event, token).sync(viewer, left));
  }

  look(event: string, viewer: Viewer, token: string): Promise<RoomView | null> {
    return this.room(event, token).look(viewer);
  }

  /** A screen's WebSocket. The Worker has checked the sign-in, says who it is and passes it on. */
  override async fetch(request: Request): Promise<Response> {
    const event = request.headers.get("x-room-event");
    const viewer = JSON.parse(request.headers.get("x-room-viewer") ?? "null") as Viewer | null;
    const token = request.headers.get("x-room-token");
    if (!event || !viewer || !token || request.headers.get("Upgrade") !== "websocket") return new Response(null, { status: 400 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment(viewer);
    pair[1].send(JSON.stringify(await this.room(event, token).look(viewer)));
    return new Response(null, { status: 101, webSocket: pair[0], headers: { "Sec-WebSocket-Protocol": "room" } });
  }

  /** A screen says nothing the room needs: it only listens. */
  override webSocketMessage(): void {}

  override webSocketClose(socket: WebSocket, code: number): void {
    try {
      socket.close(code === 1005 || code === 1006 ? 1000 : code);
    } catch {
      // Closed already.
    }
  }

  /** 12 hours after the last change: nothing is kept, and every screen is told the room is over. */
  override async alarm(): Promise<void> {
    await this.room("").expire();
    this.held = undefined;
  }
}
