import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_CLUB, demoClub } from "../demo/club";
import { clockTime, clubDate } from "../events/events";
import { asClub, CLUB_KEY, clubTimeZone, keepClub, keptClub, sameClub, setClub, startClub, theClub, UNNAMED_CLUB, watchClub, type Club, type ClubStore } from "./club";

const RIVERSIDE: Club = {
  name: "Riverside Chess & Tea",
  contactEmail: "hello@riverside.example",
  timeZone: "Europe/London",
  timeZoneName: "London",
  siteUrl: "https://riverside.example",
};

/** A browser's storage, as far as the club reads it. */
function storageOf(start: Record<string, string> = {}) {
  const kept = new Map(Object.entries(start));
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

// The tests' own club, as test-setup.ts set it, back in place for the next file's screens.
afterEach(() => {
  setClub(DEMO_CLUB);
  vi.restoreAllMocks();
});

describe("the club the page is for", () => {
  it("is the one that was set, and its clock is the one every time is told on", () => {
    expect(theClub()).toEqual(DEMO_CLUB);
    expect(clubTimeZone()).toBe("America/New_York");
    // Midnight UTC on 20 November is 7:00 PM on the 19th in Rookwood, and midnight on the 20th in London.
    expect(clockTime("2026-11-20T00:00:00Z")).toBe("7:00 PM");
    expect(clubDate(new Date("2026-11-20T00:00:00Z"))).toBe("2026-11-19");
    setClub(RIVERSIDE);
    expect(theClub()).toEqual(RIVERSIDE);
    expect(clockTime("2026-11-20T00:00:00Z")).toBe("12:00 AM");
    expect(clubDate(new Date("2026-11-20T00:00:00Z"))).toBe("2026-11-20");
  });

  it("says so when it is asked for before it was set, rather than showing another club's clock", async () => {
    vi.resetModules();
    const fresh = await import("./club");
    expect(() => fresh.theClub()).toThrow("The club was asked for before it was set.");
    expect(() => fresh.clubTimeZone()).toThrow();
  });

  it("tells whoever is watching when it changes, and only then", () => {
    const told = vi.fn();
    const stop = watchClub(told);
    setClub({ ...DEMO_CLUB });
    expect(told).not.toHaveBeenCalled();
    setClub(RIVERSIDE);
    expect(told).toHaveBeenCalledTimes(1);
    stop();
    setClub(DEMO_CLUB);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("is the same club only when every value is", () => {
    expect(sameClub(DEMO_CLUB, { ...DEMO_CLUB })).toBe(true);
    for (const field of ["name", "contactEmail", "timeZone", "timeZoneName", "siteUrl"] as const) {
      expect(sameClub(DEMO_CLUB, { ...DEMO_CLUB, [field]: RIVERSIDE[field] })).toBe(false);
    }
  });

  it("has a club nobody has named yet, the same as a new database's row", () => {
    expect(UNNAMED_CLUB).toEqual({ name: "Chess Club", contactEmail: "club@example.com", timeZone: "UTC", timeZoneName: "UTC", siteUrl: "https://example.com" });
    expect(asClub(UNNAMED_CLUB)).toEqual(UNNAMED_CLUB);
  });
});

describe("the club between visits", () => {
  it("is kept and read back", () => {
    const storage = storageOf();
    expect(keptClub(storage)).toBeNull();
    keepClub(storage, RIVERSIDE);
    expect(JSON.parse(storage.kept.get(CLUB_KEY)!)).toEqual(RIVERSIDE);
    expect(keptClub(storage)).toEqual(RIVERSIDE);
  });

  it("is asked for again when the kept copy is damaged, short, or names a zone the browser doesn't know", () => {
    expect(keptClub(storageOf({ [CLUB_KEY]: "{not json" }))).toBeNull();
    expect(keptClub(storageOf({ [CLUB_KEY]: "null" }))).toBeNull();
    expect(keptClub(storageOf({ [CLUB_KEY]: '"a club"' }))).toBeNull();
    expect(keptClub(storageOf({ [CLUB_KEY]: JSON.stringify({ ...RIVERSIDE, name: "  " }) }))).toBeNull();
    expect(keptClub(storageOf({ [CLUB_KEY]: JSON.stringify({ ...RIVERSIDE, siteUrl: 7 }) }))).toBeNull();
    expect(keptClub(storageOf({ [CLUB_KEY]: JSON.stringify({ ...RIVERSIDE, timeZone: "Mars/Olympus" }) }))).toBeNull();
    expect(keptClub(storageOf({ [CLUB_KEY]: JSON.stringify({ ...RIVERSIDE, contactEmail: undefined }) }))).toBeNull();
    // Anything else a copy holds is dropped.
    expect(keptClub(storageOf({ [CLUB_KEY]: JSON.stringify({ ...RIVERSIDE, senderEmail: "x@y.example" }) }))).toEqual(RIVERSIDE);
  });

  it("goes without when the browser closes storage to the page", () => {
    const closed = {
      getItem: () => {
        throw new Error("storage is closed");
      },
      setItem: () => {
        throw new Error("storage is closed");
      },
    };
    expect(keptClub(closed)).toBeNull();
    expect(() => keepClub(closed, RIVERSIDE)).not.toThrow();
  });
});

describe("starting the page", () => {
  it("waits for the database on a first visit, and keeps the answer for the next", async () => {
    const storage = storageOf();
    let answer: (club: Club) => void = () => undefined;
    const store: ClubStore = { load: () => new Promise((resolve) => (answer = resolve)) };
    let started = false;
    const starting = startClub(store, storage).then(() => (started = true));
    await Promise.resolve();
    expect(started).toBe(false);
    answer(RIVERSIDE);
    await starting;
    expect(theClub()).toEqual(RIVERSIDE);
    expect(keptClub(storage)).toEqual(RIVERSIDE);
  });

  it("fails on a first visit when the database can't say who the club is", async () => {
    const store: ClubStore = { load: () => Promise.reject(new Error("offline")) };
    await expect(startClub(store, storageOf())).rejects.toThrow("offline");
    expect(theClub()).toEqual(DEMO_CLUB);
  });

  it("starts a returning visitor at once from the last visit, then follows the database", async () => {
    const storage = storageOf({ [CLUB_KEY]: JSON.stringify(RIVERSIDE) });
    const renamed = { ...RIVERSIDE, name: "Riverside Chess" };
    let answer: (club: Club) => void = () => undefined;
    const store: ClubStore = { load: () => new Promise((resolve) => (answer = resolve)) };
    await startClub(store, storage);
    // Nothing has answered yet, and the page has its club.
    expect(theClub()).toEqual(RIVERSIDE);
    const told = vi.fn();
    const stop = watchClub(told);
    answer(renamed);
    await vi.waitFor(() => expect(theClub()).toEqual(renamed));
    expect(told).toHaveBeenCalledTimes(1);
    expect(keptClub(storage)).toEqual(renamed);
    stop();
  });

  it("keeps the last visit's club when the database can't be asked", async () => {
    const storage = storageOf({ [CLUB_KEY]: JSON.stringify(RIVERSIDE) });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await startClub({ load: () => Promise.reject(new Error("offline")) }, storage);
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(theClub()).toEqual(RIVERSIDE);
    expect(keptClub(storage)).toEqual(RIVERSIDE);
  });

  it("is the demo's own club in a demo", async () => {
    expect(await demoClub.load()).toEqual(DEMO_CLUB);
    expect(asClub(DEMO_CLUB)).toEqual(DEMO_CLUB);
  });
});
