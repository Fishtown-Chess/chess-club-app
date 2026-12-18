// "Can't make it" in the demo: kept, as event_declines keeps
// it, so a preview shows the quiet card and no strip or dot; taken back by a sign-up, a check-in or
// a new place; and the organizer's count of members who haven't said, with made-up members in it.
import { notOnList } from "../lib/useNotOnList";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID, DEMO_WAITLIST } from "./demo-night";
import { PEOPLE } from "./personas";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

/** No pauses, and the demo's night before check-in opens. */
function demoBefore() {
  const backend = demoBackend(fakeStorage(), 0);
  backend.demo.setNight("before");
  return backend;
}

const ELLIE = PEOPLE.player.id;

describe("\"Can't make it\" in the demo", () => {
  it("is kept: the player is off the list, said no, and is not asked again", async () => {
    const { events, demo } = demoBefore();
    demo.signInAs("player");
    await events!.withdraw(DEMO_NIGHT_ID, ELLIE);
    const now = new Date();
    const tonight = (await events!.loadTonight(now))!;
    expect(tonight.notComing).toBe(true);
    expect(tonight.attendees.find((person) => person.userId === ELLIE)).toBeUndefined();
    expect(notOnList(tonight, ELLIE, now)).toBe(false);
    // Only the player reads their own: the organizer's view of the night carries none of it.
    demo.signInAs("organizer");
    expect((await events!.loadTonight(now))!).not.toHaveProperty("notComing");
  });

  it("moves the first in line into the space, and is never moved up itself", async () => {
    const { events, demo } = demoBefore();
    demo.signInAs("player");
    await events!.withdraw(DEMO_NIGHT_ID, ELLIE);
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.spaces?.waiting.map((person) => person.userId)).toEqual(DEMO_WAITLIST.slice(1));
    expect(tonight.spaces?.waiting.some((person) => person.userId === ELLIE)).toBe(false);
  });

  // From the red card, by someone who never said they were coming. Nothing to take
  // away and nobody moved: the no is kept, and the strip and the dot stop asking.
  it("is kept for a member who never said they were coming, and moves nobody", async () => {
    const { events, demo } = demoBefore();
    const NEW = PEOPLE.new.id;
    demo.signInAs("new");
    const before = (await events!.loadTonight(new Date()))!;
    expect(notOnList(before, NEW, new Date())).toBe(true);
    await events!.withdraw(DEMO_NIGHT_ID, NEW);
    const now = new Date();
    const tonight = (await events!.loadTonight(now))!;
    expect(tonight.notComing).toBe(true);
    expect(notOnList(tonight, NEW, now)).toBe(false);
    expect(tonight.attendees.find((person) => person.userId === NEW)).toBeUndefined();
    expect(tonight.spaces?.waiting.map((person) => person.userId)).toEqual(DEMO_WAITLIST);
    expect(tonight.spaces?.taken).toBe(before.spaces?.taken);
  });

  it("is taken back by saying they're coming after all: on a full night, at the back of the waitlist", async () => {
    const { events, demo } = demoBefore();
    demo.signInAs("player");
    await events!.withdraw(DEMO_NIGHT_ID, ELLIE);
    await events!.signUp(DEMO_NIGHT_ID, ELLIE);
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight).not.toHaveProperty("notComing");
    expect(tonight.spaces?.waiting.at(-1)?.userId).toBe(ELLIE);
  });

  it("is taken back by a check-in, and refused once checked in, as the database does", async () => {
    const { events, demo } = demoBefore();
    demo.setNight("open");
    demo.signInAs("player");
    await events!.withdraw(DEMO_NIGHT_ID, ELLIE);
    demo.signInAs("organizer");
    await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
    demo.signInAs("player");
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight).not.toHaveProperty("notComing");
    expect(tonight.attendees.find((person) => person.userId === ELLIE)).toMatchObject({ checkedIn: true });
    await expect(events!.withdraw(DEMO_NIGHT_ID, ELLIE)).rejects.toMatchObject({ code: "42501" });
  });

  it("is taken back when an organizer gives the night a new place, and kept for any other change", async () => {
    const { events, demo, organize } = demoBefore();
    demo.signInAs("player");
    await events!.withdraw(DEMO_NIGHT_ID, ELLIE);
    demo.signInAs("organizer");
    const night = (await organize!.loadNight(DEMO_NIGHT_ID))!;
    const fields = {
      name: "Swiss night 4, renamed",
      location: night.location,
      address: night.address ?? null,
      startsAt: night.startsAt,
      checkinOpensAt: night.checkinOpensAt,
      checkinClosesAt: night.checkinClosesAt,
      rounds: night.rounds,
      minutes: night.timeControl.minutes,
      increment: night.timeControl.increment,
      spaces: night.spaces ?? null,
      seasonId: night.seasonId,
    } as Parameters<NonNullable<typeof organize>["updateNight"]>[1];
    await organize!.updateNight(DEMO_NIGHT_ID, fields);
    demo.signInAs("player");
    expect((await events!.loadTonight(new Date()))!.notComing).toBe(true);
    // With an address, the venue's name alone is not the place: a new spelling keeps the answer.
    demo.signInAs("organizer");
    await organize!.updateNight(DEMO_NIGHT_ID, { ...fields, location: "The Back Room" });
    demo.signInAs("player");
    expect((await events!.loadTonight(new Date()))!.notComing).toBe(true);
    demo.signInAs("organizer");
    await organize!.updateNight(DEMO_NIGHT_ID, { ...fields, address: "41 Elm St, Rookwood, PA 19000" });
    demo.signInAs("player");
    expect((await events!.loadTonight(new Date()))!).not.toHaveProperty("notComing");
  });
});

describe("the organizer's count of who hasn't said, in the demo", () => {
  it("counts the made-up members who have neither said they're coming, nor are waiting, nor said no, nor are banned", async () => {
    const { events, demo, organize } = demoBefore();
    demo.signInAs("organizer");
    // The seed's 24 and the 16 guests: 20 coming, 3 waiting, Desmond Hale banned. Ben Castellano and
    // 15 guests haven't said.
    expect(await organize!.unanswered!(DEMO_NIGHT_ID)).toBe(16);
    demo.signInAs("player");
    await events!.withdraw(DEMO_NIGHT_ID, ELLIE);
    demo.signInAs("organizer");
    // Ellie said no: she has said, and the first in line moved into her space, so nothing changes.
    expect(await organize!.unanswered!(DEMO_NIGHT_ID)).toBe(16);
    // A player cannot ask, as night_unanswered() refuses one.
    demo.signInAs("player");
    await expect(organize!.unanswered!(DEMO_NIGHT_ID)).rejects.toMatchObject({ code: "42501" });
  });
});
