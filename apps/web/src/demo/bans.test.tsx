// Bans in the demo: the Banned group's made-up ban, the suspended page from
// the demo bar, and the same rules as the database.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { BanChangedError, inForce } from "../bans/bans";
import { demoBackend } from "./demo";
import { DemoBar } from "./DemoBar";
import { DEMO_BANNED, DEMO_FLAGGED } from "./bans";
import { DEMO_NIGHT_ID } from "./demo-night";
import { PEOPLE } from "./personas";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

const demoOn = () => demoBackend(fakeStorage(), 0);
const ELLIE = PEOPLE.player.id;

describe("bans in the demo", () => {
  it("starts with one ban in force, for the Banned group, and one that ended, with a concern since", async () => {
    const { demo, bans } = demoOn();
    demo.signInAs("admin");
    const all = await bans!.loadBans();
    const now = new Date();
    const inForceNow = all.filter((ban) => inForce(ban, now));
    expect(inForceNow.map((ban) => ban.player)).toEqual([{ userId: DEMO_BANNED, displayName: "Desmond Hale" }]);
    expect(inForceNow[0]).toMatchObject({ by: { displayName: "Marcus Bell" }, rule: "no-coaching" });
    // Thirty days in all, a week of them gone.
    const days = (Date.parse(inForceNow[0]!.endsAt!) - Date.parse(inForceNow[0]!.startsAt)) / 86_400_000;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThan(31);
    expect(all.find((ban) => ban.player.userId === DEMO_FLAGGED && !inForce(ban, now))).toBeDefined();
    expect((await bans!.loadConcerns()).map((concern) => [concern.player.displayName, concern.by?.displayName])).toEqual([["Reuben Marsh", "Priya Raman"]]);
  });

  it("keeps bans and concerns from anyone but an admin, as the database does", async () => {
    const { demo, bans } = demoOn();
    demo.signInAs("organizer");
    await expect(bans!.loadBans()).rejects.toThrow("Only an admin");
    await expect(bans!.loadConcerns()).rejects.toThrow("Only an admin");
    demo.signInAs("player");
    await expect(bans!.raiseConcern(DEMO_BANNED, "x")).rejects.toThrow("Only an organizer");
  });

  it("bans the player persona, which suspends them and takes their place tonight, then lifts it", async () => {
    const { demo, bans, events, source } = demoOn();
    demo.signInAs("player");
    await events!.signUp(DEMO_NIGHT_ID, ELLIE);
    demo.signInAs("admin");
    await bans!.ban({ userId: ELLIE, endsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), reason: "Rude.", rule: null });
    const tonight = await events!.loadTonight(new Date());
    expect(tonight?.attendees.find((person) => person.userId === ELLIE)).toBeUndefined();
    demo.signInAs("player");
    expect((await source.load())?.suspended?.until).toEqual(expect.any(String));
    await expect(events!.signUp(DEMO_NIGHT_ID, ELLIE)).rejects.toThrow("A banned player");

    demo.signInAs("admin");
    await expect(bans!.ban({ userId: ELLIE, endsAt: null, reason: "Again.", rule: null })).rejects.toBeInstanceOf(BanChangedError);
    const ban = (await bans!.loadBans()).find((candidate) => candidate.player.userId === ELLIE)!;
    await bans!.lift(ban.id);
    await expect(bans!.lift(ban.id)).rejects.toBeInstanceOf(BanChangedError);
    demo.signInAs("player");
    expect((await source.load())?.suspended).toBeUndefined();
  });

  it("bans only a player: not an organizer or an admin", async () => {
    const { demo, bans } = demoOn();
    demo.signInAs("admin");
    await expect(bans!.ban({ userId: PEOPLE.organizer.id, endsAt: null, reason: "x", rule: null })).rejects.toBeInstanceOf(BanChangedError);
    await expect(bans!.ban({ userId: PEOPLE.admin.id, endsAt: null, reason: "x", rule: null })).rejects.toBeInstanceOf(BanChangedError);
  });

  it("flags a concern from an organizer, which an admin then reads", async () => {
    const { demo, bans } = demoOn();
    demo.signInAs("organizer");
    await bans!.raiseConcern(DEMO_BANNED, "  Back at the bar on Tuesday.  ");
    demo.signInAs("admin");
    expect((await bans!.loadConcerns())[0]).toMatchObject({ player: { displayName: "Desmond Hale" }, by: { displayName: "Priya Raman" }, note: "Back at the bar on Tuesday." });
  });

  it("marks the banned guest at the door, and nobody else", async () => {
    const { demo, organize } = demoOn();
    demo.signInAs("organizer");
    await expect(organize!.bannedAmong!([DEMO_BANNED, DEMO_FLAGGED, ELLIE])).resolves.toEqual(new Set([DEMO_BANNED]));
  });

  it("will not make a banned player an organizer", async () => {
    const { demo, people } = demoOn();
    demo.signInAs("admin");
    await expect(people!.setOrganizer(DEMO_BANNED, true, PEOPLE.admin.id)).rejects.toThrow("not changed");
  });
});

describe("the demo bar's suspension", () => {
  it("suspends the player persona for 30 days, so the suspended page can be seen, and lifts it again", async () => {
    const { demo, source } = demoOn();
    render(<DemoBar demo={demo} reload={vi.fn()} />);
    const bar = within(screen.getByRole("complementary", { name: "Demo controls" }));
    expect(bar.queryByRole("button", { name: "Suspend me for 30 days" })).toBeNull();
    act(() => demo.signInAs("organizer"));
    expect(bar.queryByRole("button", { name: "Suspend me for 30 days" })).toBeNull();
    act(() => demo.signInAs("player"));
    fireEvent.click(bar.getByRole("button", { name: "Suspend me for 30 days" }));
    const until = (await source.load())?.suspended?.until;
    const days = (Date.parse(until!) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThanOrEqual(31);
    fireEvent.click(bar.getByRole("button", { name: "Lift my suspension" }));
    expect((await source.load())?.suspended).toBeUndefined();
    expect(bar.getByRole("button", { name: "Suspend me for 30 days" })).toBeInTheDocument();
  });
});
