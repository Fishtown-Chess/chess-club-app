// The demo's full night and its waitlist: the same rules the database keeps,
// thinly, so every state of the screens can be looked at in a preview.
import { NightFullError, spacesFree } from "../events/spaces";
import { StaleError, checkNight, draftOfNight } from "../organize/organize";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID, DEMO_SPACES, DEMO_WAITLIST } from "./demo-night";
import { DEMO_NEXT_NIGHT_ID } from "./end-of-night";
import { PEOPLE } from "./personas";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

/** No pauses, and the demo's night with check-in open. */
function demoOn() {
  const backend = demoBackend(fakeStorage(), 0);
  backend.demo.setNight("open");
  return backend;
}

const ELLIE = PEOPLE.player.id;
const NEW = PEOPLE.new.id;

async function spaces(events: ReturnType<typeof demoOn>["events"]) {
  return (await events!.loadTonight(new Date()))!.spaces!;
}

describe("the demo's full night", () => {
  it("is full, with three waiting in order, none of them among those coming", async () => {
    const { events } = demoOn();
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.night.spaces).toBe(DEMO_SPACES);
    expect(tonight.spaces).toMatchObject({ limit: 20, taken: 20, released: false });
    expect(tonight.spaces?.waiting.map((person) => person.displayName)).toEqual(["Ravi Patel", "Maya Johansson", "Zoe Whitfield"]);
    expect(tonight.attendees.filter((person) => DEMO_WAITLIST.includes(person.userId))).toEqual([]);
  });

  it("puts a newcomer at the back of the line, once however often they tap", async () => {
    const { events, demo } = demoOn();
    demo.signInAs("new");
    await events!.signUp(DEMO_NIGHT_ID, NEW);
    await events!.signUp(DEMO_NIGHT_ID, NEW);
    expect((await spaces(events)).waiting.map((person) => person.userId)).toEqual([...DEMO_WAITLIST, NEW]);
  });

  it("moves the first in line into a space when someone with one can't make it", async () => {
    const { events, demo } = demoOn();
    demo.signInAs("player");
    await events!.withdraw(DEMO_NIGHT_ID, ELLIE);
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.spaces?.waiting.map((person) => person.displayName)).toEqual(["Maya Johansson", "Zoe Whitfield"]);
    expect(tonight.attendees.find((person) => person.displayName === "Ravi Patel")).toMatchObject({ signedUp: true, movedIn: true });
    expect(tonight.spaces?.taken).toBe(20);
  });

  it("takes a waiting player off the line with one tap, and moves nobody else", async () => {
    const { events, demo } = demoOn();
    demo.signInAs("new");
    await events!.signUp(DEMO_NIGHT_ID, NEW);
    await events!.withdraw(DEMO_NIGHT_ID, NEW);
    expect((await spaces(events)).waiting.map((person) => person.userId)).toEqual(DEMO_WAITLIST);
  });

  it("refuses a waiting player's own check-in, and lets an organizer check them in over the limit", async () => {
    const { events, demo } = demoOn();
    demo.signInAs("new");
    await events!.signUp(DEMO_NIGHT_ID, NEW);
    await expect(events!.checkIn(DEMO_NIGHT_ID, NEW)).rejects.toBeInstanceOf(NightFullError);
    demo.signInAs("organizer");
    await events!.checkIn(DEMO_NIGHT_ID, NEW);
    const after = await spaces(events);
    expect(after.taken).toBe(21);
    expect(after.waiting.map((person) => person.userId)).toEqual(DEMO_WAITLIST);
  });

  it("lets an organizer move a waiting player up, over the limit, and says who they went ahead of", async () => {
    const { events, organize, demo } = demoOn();
    demo.signInAs("organizer");
    await expect(organize!.moveUp!(DEMO_NIGHT_ID, DEMO_WAITLIST[2]!)).resolves.toEqual({ overTheLimit: true, waitingAhead: 2 });
    expect((await spaces(events)).waiting.map((person) => person.displayName)).toEqual(["Ravi Patel", "Maya Johansson"]);
    // From another phone, a moment later: nothing to do.
    await expect(organize!.moveUp!(DEMO_NIGHT_ID, DEMO_WAITLIST[2]!)).rejects.toBeInstanceOf(StaleError);
  });

  it("does not let a player move anyone up", async () => {
    const { organize, demo } = demoOn();
    demo.signInAs("player");
    await expect(organize!.moveUp!(DEMO_NIGHT_ID, DEMO_WAITLIST[0]!)).rejects.toThrow("organizer");
  });

  it("moves the first in line into the space of a player an admin bans, as the database does", async () => {
    const { events, bans, demo } = demoOn();
    demo.signInAs("admin");
    await bans!.ban({ userId: ELLIE, endsAt: null, reason: "Took photos without asking.", rule: null });
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.attendees.find((person) => person.userId === ELLIE)).toBeUndefined();
    expect(tonight.spaces?.waiting.map((person) => person.displayName)).toEqual(["Maya Johansson", "Zoe Whitfield"]);
    expect(tonight.attendees.find((person) => person.displayName === "Ravi Patel")).toMatchObject({ signedUp: true, movedIn: true });
  });

  it("does the same when the demo strip suspends the player persona", async () => {
    const { events, demo } = demoOn();
    demo.signInAs("player");
    demo.suspendMe();
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.spaces?.waiting.map((person) => person.displayName)).toEqual(["Maya Johansson", "Zoe Whitfield"]);
    expect(tonight.attendees.find((person) => person.displayName === "Ravi Patel")).toMatchObject({ signedUp: true, movedIn: true });
  });
});

describe("the demo's night holds its spaces for a grace period", () => {
  const MINUTE = 60_000;

  /** The demo night's form saved by an organizer with these minutes, as the night form saves it. */
  async function holdFor(backend: ReturnType<typeof demoOn>, minutes: number) {
    backend.demo.signInAs("organizer");
    const night = (await backend.organize!.loadNight(DEMO_NIGHT_ID))!;
    const checked = checkNight({ ...draftOfNight(night), spacesGrace: String(minutes) });
    if (!checked.ok) throw new Error("The demo meetup's form did not check.");
    await backend.organize!.updateNight(DEMO_NIGHT_ID, checked.fields);
  }

  it("carries five minutes, and releases its spaces that long after its start", async () => {
    const { events, organize, demo } = demoOn();
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.night.spacesGraceMinutes).toBe(5);
    expect(tonight.spaces?.released).toBe(false);
    expect(Date.parse(tonight.spaces!.releasesAt)).toBe(Date.parse(tonight.night.startsAt) + 5 * MINUTE);
    // The night form starts from it.
    demo.signInAs("organizer");
    expect(draftOfNight((await organize!.loadNight(DEMO_NIGHT_ID))!).spacesGrace).toBe("5");
  });

  it("counts only the room once the start and the five minutes have passed", async () => {
    const backend = demoOn();
    // "Check-in closed": the night started at least a quarter of an hour ago.
    backend.demo.setNight("closed");
    const tonight = (await backend.events!.loadTonight(new Date()))!;
    expect(tonight.spaces?.released).toBe(true);
    expect(Date.parse(tonight.spaces!.releasesAt)).toBe(Date.parse(tonight.night.startsAt) + 5 * MINUTE);
    expect(tonight.spaces?.taken).toBe(tonight.attendees.filter((person) => person.checkedIn).length);
    expect(tonight.spaces?.taken).toBeLessThan(DEMO_SPACES);
  });

  it("holds the spaces after the start for as long as the night form says, as before the start", async () => {
    const backend = demoOn();
    backend.demo.setNight("closed");
    // An hour: the night started less than half an hour ago, so it is inside its grace.
    await holdFor(backend, 60);
    const { events, organize } = backend;
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.night.spacesGraceMinutes).toBe(60);
    expect(Date.parse(tonight.spaces!.releasesAt)).toBe(Date.parse(tonight.night.startsAt) + 60 * MINUTE);
    expect(tonight.spaces).toMatchObject({ limit: 20, taken: 20, released: false });
    // A player with a space, checked in by the organizer, takes their own: still 20 of 20.
    const coming = tonight.attendees.find((person) => person.signedUp && !person.checkedIn)!;
    await events!.checkIn(DEMO_NIGHT_ID, coming.userId);
    expect((await spaces(events)).taken).toBe(20);
    // The waitlist still moves by itself, and an organizer still moves a player up.
    const other = tonight.attendees.find((person) => person.signedUp && !person.checkedIn && person.userId !== coming.userId)!;
    await events!.withdraw(DEMO_NIGHT_ID, other.userId);
    expect((await spaces(events)).waiting.map((person) => person.displayName)).toEqual(["Maya Johansson", "Zoe Whitfield"]);
    await expect(organize!.moveUp!(DEMO_NIGHT_ID, DEMO_WAITLIST[2]!)).resolves.toEqual({ overTheLimit: true, waitingAhead: 1 });
  });

  it("releases them at the start with a grace of 0, and moves nobody up after it", async () => {
    const backend = demoOn();
    backend.demo.setNight("closed");
    await holdFor(backend, 0);
    const { events, organize } = backend;
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.night.spacesGraceMinutes).toBe(0);
    expect(tonight.spaces?.releasesAt).toBe(new Date(tonight.night.startsAt).toISOString());
    expect(tonight.spaces?.released).toBe(true);
    await expect(organize!.moveUp!(DEMO_NIGHT_ID, DEMO_WAITLIST[0]!)).rejects.toThrow("The night has started: check them in instead.");
    // Nothing moves by itself: a sign-up taken back leaves the line as it was.
    const coming = tonight.attendees.find((person) => person.signedUp && !person.checkedIn)!;
    await events!.withdraw(DEMO_NIGHT_ID, coming.userId);
    expect((await spaces(events)).waiting.map((person) => person.userId)).toEqual(DEMO_WAITLIST);
  });

  it("lets a player whose space is still held check themselves in after check-in has closed, and nobody else", async () => {
    const backend = demoOn();
    backend.demo.setNight("closed");
    await holdFor(backend, 60);
    const { events, demo } = backend;
    // Ellie has a space and has not checked in; check-in closed when the night started.
    demo.signInAs("player");
    const before = (await events!.loadTonight(new Date()))!;
    expect(before.attendees.find((person) => person.userId === ELLIE)).toMatchObject({ signedUp: true, checkedIn: false });
    await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
    const after = (await events!.loadTonight(new Date()))!;
    expect(after.attendees.find((person) => person.userId === ELLIE)).toMatchObject({ checkedIn: true });
    // Her own space: still 20 of 20.
    expect(after.spaces?.taken).toBe(20);
    // A newcomer with no sign-up is not let past the window, and neither is one who then waits.
    demo.signInAs("new");
    await expect(events!.checkIn(DEMO_NIGHT_ID, NEW)).rejects.toThrow("Check-in is not open");
    await events!.signUp(DEMO_NIGHT_ID, NEW);
    expect((await spaces(events)).waiting.map((person) => person.userId)).toContain(NEW);
    await expect(events!.checkIn(DEMO_NIGHT_ID, NEW)).rejects.toThrow("Check-in is not open");
  });

  it("sends a player with a space to an organizer once the five minutes are over, and at once with a grace of 0", async () => {
    const backend = demoOn();
    backend.demo.setNight("closed");
    backend.demo.signInAs("player");
    await expect(backend.events!.checkIn(DEMO_NIGHT_ID, ELLIE)).rejects.toThrow("Check-in is not open");
    await holdFor(backend, 0);
    backend.demo.signInAs("player");
    await expect(backend.events!.checkIn(DEMO_NIGHT_ID, ELLIE)).rejects.toThrow("Check-in is not open");
  });

  it("keeps the minutes of a night an organizer makes", async () => {
    const backend = demoOn();
    backend.demo.signInAs("organizer");
    const night = (await backend.organize!.loadNight(DEMO_NIGHT_ID))!;
    const checked = checkNight({ ...draftOfNight(night), name: "A night with a long grace", spaces: "8", spacesGrace: "30" });
    if (!checked.ok) throw new Error("The form did not check.");
    const id = await backend.organize!.createNight(checked.fields);
    expect(await backend.organize!.loadNight(id)).toMatchObject({ spaces: 8, spacesGraceMinutes: 30 });
  });
});

// Once the spaces are released, a waiting player in the room checks themselves
// in though check-in has closed, while a space is free. "Check-in closed" is the demo's released night.
describe("a waiting player checks in once the demo's spaces are released", () => {
  /** The demo's night past its release, and the newcomer on its waitlist, behind the three already waiting. */
  async function newcomerWaits() {
    const backend = demoOn();
    backend.demo.setNight("closed");
    backend.demo.signInAs("new");
    await backend.events!.signUp(DEMO_NIGHT_ID, NEW);
    return backend;
  }

  it("lets them in while a space is free, though check-in has closed, and takes them off the waitlist", async () => {
    const { events } = await newcomerWaits();
    const before = await spaces(events);
    expect(before.released).toBe(true);
    expect(before.waiting.map((person) => person.userId)).toEqual([...DEMO_WAITLIST, NEW]);
    expect(spacesFree(before)).toBeGreaterThan(0);
    await events!.checkIn(DEMO_NIGHT_ID, NEW);
    const after = (await events!.loadTonight(new Date()))!;
    expect(after.attendees.find((person) => person.userId === NEW)).toMatchObject({ checkedIn: true });
    // Last in line and first in the room: the others still wait, and nobody moved by itself.
    expect(after.spaces!.waiting.map((person) => person.userId)).toEqual(DEMO_WAITLIST);
    expect(after.spaces!.taken).toBe(before.taken + 1);
  });

  it("refuses them once the room is full, as the database does, and lets them in when a space opens", async () => {
    const backend = await newcomerWaits();
    const { events, demo } = backend;
    // An organizer checks in those who said they were coming until the room is full.
    demo.signInAs("organizer");
    const tonight = (await events!.loadTonight(new Date()))!;
    const late = tonight.attendees.filter((person) => person.signedUp && !person.checkedIn);
    const free = spacesFree(tonight.spaces!);
    expect(late.length).toBeGreaterThanOrEqual(free);
    for (const person of late.slice(0, free)) await events!.checkIn(DEMO_NIGHT_ID, person.userId);
    expect(spacesFree(await spaces(events))).toBe(0);
    demo.signInAs("new");
    await expect(events!.checkIn(DEMO_NIGHT_ID, NEW)).rejects.toBeInstanceOf(NightFullError);
    expect((await spaces(events)).waiting.map((person) => person.userId)).toContain(NEW);
    // One of them leaves: the organizer takes their check-in back.
    demo.signInAs("organizer");
    await events!.undoCheckIn(DEMO_NIGHT_ID, late[0]!.userId);
    demo.signInAs("new");
    await events!.checkIn(DEMO_NIGHT_ID, NEW);
    expect((await spaces(events)).waiting.map((person) => person.userId)).not.toContain(NEW);
  });

  it("still sends someone with no sign-up to an organizer", async () => {
    const backend = demoOn();
    backend.demo.setNight("closed");
    backend.demo.signInAs("new");
    await expect(backend.events!.checkIn(DEMO_NIGHT_ID, NEW)).rejects.toThrow("Check-in is not open");
  });
});

describe("the demo's homepage", () => {
  it("lists the demo's open night as full, with how many are coming and never who", async () => {
    const { events } = demoOn();
    const nights = await events!.loadUpcoming!();
    // The demo's own night, then the casual night a week on, so there is a second meetup to see.
    expect(nights).toHaveLength(2);
    expect(nights[0]).toMatchObject({ id: DEMO_NIGHT_ID, format: "swiss", coming: 20, spaces: DEMO_SPACES, spacesLeft: 0 });
    expect(nights[1]).toMatchObject({ id: DEMO_NEXT_NIGHT_ID, format: "casual", spaces: null, spacesLeft: null });
    expect(Object.keys(nights[0]!).sort()).toEqual(["coming", "format", "id", "location", "name", "rounds", "spaces", "spacesLeft", "startsAt", "timeControl"]);
  });

  it("has a space left once someone can't make it and the waitlist is empty", async () => {
    const { events } = demoOn();
    for (const id of DEMO_WAITLIST) await events!.withdraw(DEMO_NIGHT_ID, id);
    const coming = (await events!.loadTonight(new Date()))!.attendees.find((person) => person.signedUp && !person.checkedIn)!;
    await events!.withdraw(DEMO_NIGHT_ID, coming.userId);
    const [night] = await events!.loadUpcoming!();
    expect(night).toMatchObject({ coming: 19, spacesLeft: 1 });
  });

  it("lists no night that is cancelled, and none when there is no night", async () => {
    const backend = demoOn();
    backend.demo.setNight("cancelled");
    expect(await backend.events!.loadUpcoming!()).toEqual([]);
    backend.demo.setNight("none");
    expect(await backend.events!.loadUpcoming!()).toEqual([]);
  });
});
