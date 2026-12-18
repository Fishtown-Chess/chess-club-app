// The calendar's pieces in the demo: the season sign-up as its
// triggers make it, the feed's made-up address and a new one, the unsubscribe page's button, and a
// sample email whose "Stop calendar emails" opens this app's own page. No request leaves the tab.
import { isCalendarToken } from "../calendar/calendar";
import { SeasonOverError, SuspendedError } from "../events/season";
import { DEMO_SUPABASE_URL, demoLinkToken } from "./calendar";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID, DEMO_SEASON_ID, DEMO_WAITLIST } from "./demo-night";
import { DEMO_LAST_SEASON_ID } from "./last-season";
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
const NEW = PEOPLE.new.id;

describe("the season sign-up in the demo", () => {
  it("signs a player up for the demo's night, a full one on its waitlist, and the table says who signed up", async () => {
    const { events, demo } = demoBefore();
    demo.signInAs("new");
    await events!.signUpForSeason!(DEMO_SEASON_ID, NEW);
    // Twice is no failure, and no second place.
    await events!.signUpForSeason!(DEMO_SEASON_ID, NEW);
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.spaces?.waiting.map((person) => person.userId)).toEqual([...DEMO_WAITLIST, NEW]);
    expect((await events!.loadSeason(DEMO_SEASON_ID))!.signUps).toEqual([NEW]);
  });

  it("leaves a night the player said they can't make as it is", async () => {
    const { events, demo } = demoBefore();
    demo.signInAs("player");
    await events!.withdraw(DEMO_NIGHT_ID, ELLIE);
    await events!.signUpForSeason!(DEMO_SEASON_ID, ELLIE);
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.notComing).toBe(true);
    expect(tonight.attendees.some((person) => person.userId === ELLIE && person.signedUp)).toBe(false);
  });

  it("takes a player who leaves off the night still to come, and the first in line has the space", async () => {
    const { events, demo } = demoBefore();
    demo.signInAs("player");
    await events!.signUpForSeason!(DEMO_SEASON_ID, ELLIE);
    await events!.leaveSeason!(DEMO_SEASON_ID, ELLIE);
    const tonight = (await events!.loadTonight(new Date()))!;
    expect(tonight.attendees.some((person) => person.userId === ELLIE && person.signedUp)).toBe(false);
    expect(tonight.spaces?.waiting.map((person) => person.userId)).toEqual(DEMO_WAITLIST.slice(1));
    expect((await events!.loadSeason(DEMO_SEASON_ID))!.signUps).toEqual([]);
    // Off already is no failure.
    await expect(events!.leaveSeason!(DEMO_SEASON_ID, ELLIE)).resolves.toBeUndefined();
  });

  it("refuses a banned player, and a season that is over", async () => {
    const { events, demo, bans } = demoBefore();
    demo.signInAs("admin");
    await bans!.ban({ userId: ELLIE, endsAt: null, reason: "Rude.", rule: null });
    demo.signInAs("player");
    await expect(events!.signUpForSeason!(DEMO_SEASON_ID, ELLIE)).rejects.toBeInstanceOf(SuspendedError);
    demo.signInAs("new");
    await expect(events!.signUpForSeason!(DEMO_LAST_SEASON_ID, NEW)).rejects.toBeInstanceOf(SeasonOverError);
  });
});

describe("the calendar feed and the unsubscribe page in the demo", () => {
  it("gives each persona a made-up feed on a host nobody can reach, and a new one on asking", async () => {
    const { calendar, demo } = demoBefore();
    demo.signInAs("player");
    const first = await calendar!.loadFeed();
    expect(first.web.startsWith(`${DEMO_SUPABASE_URL}/functions/v1/calendar?token=`)).toBe(true);
    expect(first.webcal.startsWith("webcal://calendar.demo.invalid/")).toBe(true);
    expect(await calendar!.loadFeed()).toEqual(first);
    const made = await calendar!.newFeed();
    expect(made.web).not.toBe(first.web);
    expect(isCalendarToken(new URL(made.web).searchParams.get("token"))).toBe(true);
    expect(await calendar!.loadFeed()).toEqual(made);
  });

  it("turns a persona's calendar emails off by their link's secret, signed in or out", async () => {
    const { calendar, demo, profiles } = demoBefore();
    expect(isCalendarToken(demoLinkToken(ELLIE))).toBe(true);
    await expect(calendar!.unsubscribe("0".repeat(64))).resolves.toBe("bad-link");
    await expect(calendar!.unsubscribe(demoLinkToken(ELLIE))).resolves.toBe("off");
    demo.signInAs("player");
    expect((await profiles!.load(ELLIE)).calendarEmails).toBe(false);
  });

  it("shows a sample confirmation whose way out is this app's /unsubscribe page", async () => {
    const { calendar, demo } = demoBefore();
    demo.signInAs("player");
    const email = await calendar!.sampleEmail!("https://demo.example");
    expect(email.subject).toMatch(/^You're signed up: Swiss night 4, /);
    expect(email.text).toContain(`Stop calendar emails: https://demo.example/unsubscribe?token=${demoLinkToken(ELLIE)}`);
    expect(email.text).toContain("Add to calendar: data:text/calendar");
  });
});
