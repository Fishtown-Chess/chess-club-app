// "Delete my account" in the demo, by the same rules as the database: who may ask, what asking
// takes, the one page until the account is kept, and what cancels a removal.
import { DeleteRefusedError } from "../account/account";
import { demoBackend } from "./demo";
import { PEOPLE } from "./personas";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

const demoOn = () => demoBackend(fakeStorage(), 0);
const ELLIE = PEOPLE.player.id;
const why = (error: unknown) => (error instanceof DeleteRefusedError ? error.why : error);

describe("a player's own account in the demo", () => {
  it("marks the account for 30 days and says so in the session once they sign in again", async () => {
    const { demo, account, source } = demoOn();
    demo.signInAs("player");
    const { removeAfter } = await account!.askToDelete("Ellie Park");
    const days = (Date.parse(removeAfter) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    await source.signOut();
    demo.signInAs("player");
    expect(await source.load()).toMatchObject({ leaving: { removeAfter } });
  });

  it("answers the date there was when asked again", async () => {
    const { demo, account } = demoOn();
    demo.signInAs("player");
    const first = await account!.askToDelete("Ellie Park");
    await expect(account!.askToDelete("anything")).resolves.toEqual(first);
  });

  it("refuses a name that is not theirs, an organizer and an admin", async () => {
    const { demo, account, source } = demoOn();
    demo.signInAs("player");
    expect(await account!.askToDelete("Ellie").catch(why)).toBe("name");
    demo.signInAs("organizer");
    expect(await account!.askToDelete("Priya Raman").catch(why)).toBe("staff");
    demo.signInAs("admin");
    expect(await account!.askToDelete("Marcus Bell").catch(why)).toBe("staff");
    demo.signInAs("player");
    expect(await source.load()).not.toHaveProperty("leaving");
  });

  it("refuses a suspended player: deleting an account is not a way round a ban", async () => {
    const { demo, account, bans } = demoOn();
    demo.signInAs("admin");
    await bans!.ban({ userId: ELLIE, endsAt: null, reason: "Test.", rule: null });
    demo.signInAs("player");
    expect(await account!.askToDelete("Ellie Park").catch(why)).toBe("suspended");
  });

  it("refuses a player who is checked in to today's meetup", async () => {
    const { demo, account, events } = demoOn();
    demo.signInAs("player");
    const tonight = await events!.loadTonight(new Date());
    await events!.checkIn(tonight!.night.id, ELLIE);
    expect(await account!.askToDelete("Ellie Park").catch(why)).toBe("in-meetup");
  });

  it("takes back their sign-up for the meetup to come", async () => {
    const { demo, account, events } = demoOn();
    demo.signInAs("player");
    const coming = async () => (await events!.loadTonight(new Date()))!.attendees.some((person) => person.userId === ELLIE && person.signedUp);
    const before = await events!.loadTonight(new Date());
    await events!.signUp(before!.night.id, ELLIE);
    expect(await coming()).toBe(true);
    await account!.askToDelete("Ellie Park");
    expect(await coming()).toBe(false);
  });

  it("keeps the account, and the session no longer says it is marked", async () => {
    const { demo, account, source } = demoOn();
    demo.signInAs("player");
    await account!.askToDelete("Ellie Park");
    await account!.keep();
    expect(await source.load()).not.toHaveProperty("leaving");
    // A second tap, or another phone: nothing to keep is not an error.
    await expect(account!.keep()).resolves.toBeUndefined();
  });

  it("shows an admin who is leaving, and nobody else", async () => {
    const { demo, account } = demoOn();
    demo.signInAs("player");
    const { removeAfter } = await account!.askToDelete("Ellie Park");
    expect(await account!.loadLeaving()).toEqual([]);
    demo.signInAs("organizer");
    expect(await account!.loadLeaving()).toEqual([]);
    demo.signInAs("admin");
    expect(await account!.loadLeaving()).toEqual([{ userId: ELLIE, displayName: "Ellie Park", removeAfter, heldUp: null }]);
  });

  it("cancels the removal when an admin bans the player, or makes them an organizer", async () => {
    const banned = demoOn();
    banned.demo.signInAs("player");
    await banned.account!.askToDelete("Ellie Park");
    banned.demo.signInAs("admin");
    await banned.bans!.ban({ userId: ELLIE, endsAt: null, reason: "Test.", rule: null });
    expect(await banned.account!.loadLeaving()).toEqual([]);

    const promoted = demoOn();
    promoted.demo.signInAs("player");
    await promoted.account!.askToDelete("Ellie Park");
    promoted.demo.signInAs("admin");
    await promoted.people!.setOrganizer(ELLIE, true, PEOPLE.admin.id);
    expect(await promoted.account!.loadLeaving()).toEqual([]);
  });
});
