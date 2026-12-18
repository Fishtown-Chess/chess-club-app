import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { supabaseCalendar } from "./supabase-calendar";

const URL = "https://ref.supabase.co";
const FEED = "f".repeat(64);
const NEW = "e".repeat(64);
const LINK = "a".repeat(64);

function fakeClient(answers: { row?: unknown; rotated?: unknown } = {}) {
  const calls: unknown[] = [];
  const from = (table: string) => ({
    select: (columns: string) => ({
      single: () => {
        calls.push({ table, columns, single: true });
        return Promise.resolve(answers.row ?? { data: { feed_token: FEED, link_token: LINK, feed_rotated_at: "2026-11-20T12:00:00Z" }, error: null });
      },
    }),
  });
  const rpc = (name: string) => {
    calls.push({ rpc: name });
    return Promise.resolve(answers.rotated ?? { data: NEW, error: null });
  };
  return { client: { from, rpc } as unknown as SupabaseClient<Database>, calls };
}

describe("supabaseCalendar", () => {
  it("reads the player's own feed token and gives its two addresses", async () => {
    const fake = fakeClient();
    await expect(supabaseCalendar(fake.client, URL).loadFeed()).resolves.toEqual({
      webcal: `webcal://ref.supabase.co/functions/v1/calendar?token=${FEED}`,
      web: `https://ref.supabase.co/functions/v1/calendar?token=${FEED}`,
    });
    expect(fake.calls).toEqual([{ table: "calendar_tokens", columns: "feed_token, link_token, feed_rotated_at", single: true }]);
    const failing = fakeClient({ row: { data: null, error: { message: "offline" } } });
    await expect(supabaseCalendar(failing.client, URL).loadFeed()).rejects.toEqual({ message: "offline" });
  });

  it("makes a new address with rotate_calendar_feed()", async () => {
    const fake = fakeClient();
    await expect(supabaseCalendar(fake.client, URL).newFeed()).resolves.toMatchObject({ web: `${URL}/functions/v1/calendar?token=${NEW}` });
    expect(fake.calls).toEqual([{ rpc: "rotate_calendar_feed" }]);
    const failing = fakeClient({ rotated: { data: null, error: { message: "offline" } } });
    await expect(supabaseCalendar(failing.client, URL).newFeed()).rejects.toEqual({ message: "offline" });
  });

  it("POSTs the link's secret to the unsubscribe function, with nothing a preflight would ask about", async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(new Response("<p>off</p>", { status: 200 })));
    await expect(supabaseCalendar(fakeClient().client, URL, fetcher).unsubscribe(LINK)).resolves.toBe("off");
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(`${URL}/functions/v1/unsubscribe?token=${LINK}`, { method: "POST" });
  });

  it("says a secret that is nobody's is a bad link, and any other answer a failure", async () => {
    const answering = (status: number) => vi.fn<typeof fetch>(() => Promise.resolve(new Response("", { status })));
    await expect(supabaseCalendar(fakeClient().client, URL, answering(404)).unsubscribe(LINK)).resolves.toBe("bad-link");
    await expect(supabaseCalendar(fakeClient().client, URL, answering(500)).unsubscribe(LINK)).rejects.toThrow("answered 500");
  });

  it("throws when the request doesn't go through, so the page says so", async () => {
    const offline = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(supabaseCalendar(fakeClient().client, URL, offline).unsubscribe(LINK)).rejects.toThrow("Failed to fetch");
    expect(offline).toHaveBeenCalledTimes(1);
  });
});
