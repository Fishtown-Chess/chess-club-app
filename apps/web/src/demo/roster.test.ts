// The demo's roster: the made-up members, as the database's reads give them.
import { byName } from "../roster/roster";
import { demoBackend } from "./demo";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

/** No pauses: the tests are not looking at the loading line. */
const demoOn = () => demoBackend(fakeStorage(), 0);

const ELLIE = "a0000000-0000-4000-8000-000000000020";
const MARCUS = "a0000000-0000-4000-8000-000000000001";
const GINA = "600971e0-0000-4000-8000-000000000002";

describe("the demo's roster", () => {
  it("is everyone who has saved a name, each with a club rating", async () => {
    const { roster, people, demo } = demoOn();
    demo.signInAs("player");
    const members = await roster!.loadRoster();
    // The same people the admin's screen has: one list of who is in the club.
    demo.signInAs("admin");
    expect(members.map((member) => member.userId).sort()).toEqual((await people!.loadPeople()).map((person) => person.userId).sort());
    expect(members.length).toBeGreaterThan(30);
    const marcus = members.find((member) => member.userId === MARCUS)!;
    expect(marcus).toMatchObject({ displayName: "Marcus Bell", ratingHidden: false });
    expect(marcus.rating).toBeGreaterThan(0);
    expect(byName(members)[0]!.displayName).toBe("Aisha Rahman");
  });

  it("leaves out an account whose owner has not saved a name yet", async () => {
    const { roster, demo } = demoOn();
    demo.signInAs("player");
    expect((await roster!.loadRoster()).some((member) => member.userId === GINA)).toBe(false);
  });

  it.each(["player", "organizer", "admin"] as const)("never has a hidden rating's number, whoever looks: the %s", async (viewer) => {
    const { roster, demo } = demoOn();
    demo.signInAs(viewer);
    const ellie = (await roster!.loadRoster()).find((member) => member.userId === ELLIE)!;
    expect(ellie).toEqual({ userId: ELLIE, displayName: "Ellie Park", rating: null, ratingHidden: true });
  });
});
