import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomRefusedError, roomClient, type RoomView } from "./room";

const view: RoomView = { rev: 1, round: "r1", looking: [{ userId: "u5", board: 4, since: "2026-11-20T00:35:00+00:00" }], inUse: [9], heldBy: {} };

/** A Worker that answers each request with the next of `answers`, and the sockets opened to it. */
function worker(...answers: { status?: number; body: unknown }[]) {
  const requests: { url: string; method: string; auth: string | null; body: unknown }[] = [];
  const sockets: FakeSocket[] = [];
  class FakeSocket {
    onmessage: ((message: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    closed = false;
    constructor(
      readonly url: string,
      readonly protocols: string[],
    ) {
      sockets.push(this);
    }
    close() {
      this.closed = true;
      this.onclose?.();
    }
  }
  const fetch = ((url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    requests.push({ url, method: init.method ?? "GET", auth: headers.get("Authorization"), body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined });
    const answer = answers.shift() ?? { body: null };
    return Promise.resolve(new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 }));
  }) as typeof globalThis.fetch;
  let token: string | null = "a-token";
  const client = roomClient("https://rooms.example.com/", () => Promise.resolve(token), { fetch, WebSocket: FakeSocket as unknown as new (url: string, protocols: string[]) => WebSocket });
  return { client, requests, sockets, signOut: () => (token = null) };
}

describe("the meetup rooms' Worker, from the browser", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reads a room with the member's sign-in", async () => {
    const { client, requests } = worker({ body: view });
    expect(await client.read("e1")).toEqual(view);
    expect(requests).toEqual([{ url: "https://rooms.example.com/rooms/e1", method: "GET", auth: "Bearer a-token", body: undefined }]);
  });

  it("sends a tap and answers its id, or nothing when it changed nothing", async () => {
    const { client, requests } = worker({ body: { tap: "e1.t1" } }, { body: { tap: null } });
    expect(await client.tap("e1", { kind: "find", endingGameId: "g9" })).toBe("e1.t1");
    expect(await client.tap("e1", { kind: "stop" })).toBeNull();
    expect(requests[0]).toMatchObject({ url: "https://rooms.example.com/rooms/e1/taps", method: "POST", body: { kind: "find", endingGameId: "g9" } });
  });

  it("finds a tap's room by the first part of its id", async () => {
    const { client, requests } = worker({ body: { takenBack: true } });
    await client.undo("e1.t1");
    expect(requests[0]).toMatchObject({ url: "https://rooms.example.com/rooms/e1/undo", body: { tapId: "e1.t1" } });
  });

  it("says the meetup changed, and who left when a check-in was taken back", async () => {
    const { client, requests } = worker();
    await client.sync("e1");
    await client.sync("e1", "u3");
    expect(requests.map((request) => request.body)).toEqual([{}, { left: "u3" }]);
  });

  it("throws the room's refusal with its code, and any other failure as a failure", async () => {
    const { client } = worker({ status: 409, body: { code: "FSK08" } }, { status: 503, body: { error: "the database could not be reached" } }, { status: 502, body: "not json" });
    const refused: unknown = await client.tap("e1", { kind: "stop" }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RoomRefusedError);
    expect(refused).toMatchObject({ code: "FSK08" });
    await expect(client.tap("e1", { kind: "stop" })).rejects.toThrow("The meetup room answered 503.");
    await expect(client.read("e1")).rejects.toThrow("The meetup room answered 502.");
  });

  it("asks without a sign-in when there is none, and opens no socket", async () => {
    const { client, requests, sockets, signOut } = worker({ status: 401, body: { error: "sign in to do this" } });
    signOut();
    await expect(client.read("e1")).rejects.toThrow("401");
    expect(requests[0]?.auth).toBeNull();
    client.watch("e1", () => undefined);
    await vi.runAllTimersAsync();
    expect(sockets).toHaveLength(0);
  });

  it("watches a room over a socket, and reads from what the socket was sent", async () => {
    const { client, requests, sockets } = worker();
    const changed = vi.fn();
    const stop = client.watch("e1", changed);
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets[0]).toMatchObject({ url: "wss://rooms.example.com/rooms/e1", protocols: ["room", "a-token"] });
    sockets[0]!.onmessage?.({ data: JSON.stringify(view) });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(await client.read("e1")).toEqual(view);
    // The meetup closed: the room is over, and that is an answer too.
    sockets[0]!.onmessage?.({ data: "null" });
    expect(await client.read("e1")).toBeNull();
    expect(requests).toEqual([]);
    stop();
    expect(sockets[0]!.closed).toBe(true);
    await vi.runAllTimersAsync();
    expect(sockets).toHaveLength(1);
  });

  it("opens a dropped socket again, waiting longer each time, and asks the Worker meanwhile", async () => {
    const { client, requests, sockets } = worker({ body: view });
    const stop = client.watch("e1", () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    sockets[0]!.onmessage?.({ data: JSON.stringify(view) });
    sockets[0]!.close();
    await client.read("e1");
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets).toHaveLength(2);
    sockets[1]!.close();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sockets).toHaveLength(3);
    stop();
    // Stopped while its sign-in was being read: no socket is opened after all.
    const late = client.watch("e1", () => undefined);
    late();
    await vi.runAllTimersAsync();
    expect(sockets).toHaveLength(3);
  });
});
