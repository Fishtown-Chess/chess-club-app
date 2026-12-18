// Coming back after "I'm leaving" in the demo: a player who has played tonight
// checks themselves back in while the night is open, though check-in has closed; one who hasn't can't.
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID } from "./demo-night";
import { PEOPLE } from "./personas";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

const ELLIE = PEOPLE.player.id;

describe("coming back in the demo", () => {
  it("lets a player who played round 1 and left check back in after check-in has closed", async () => {
    const { events, demo } = demoBackend(fakeStorage(), 0);
    // Check-in has closed; an organizer checked Ellie in, and round 1 is played out.
    demo.setNight("closed");
    demo.signInAs("organizer");
    await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
    demo.pairNextRound();
    demo.playRoundOut();
    demo.signInAs("player");
    await events!.undoCheckIn(DEMO_NIGHT_ID, ELLIE);
    const before = (await events!.loadTonight(new Date()))!;
    expect(before.attendees.find((person) => person.userId === ELLIE)).toMatchObject({ checkedIn: false, leftAfterRound: 1 });
    await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
    const after = (await events!.loadTonight(new Date()))!;
    expect(after.attendees.find((person) => person.userId === ELLIE)).toMatchObject({ checkedIn: true, leftAfterRound: null });
  });

  it("still keeps out someone who hasn't played tonight once check-in has closed", async () => {
    const { events, demo } = demoBackend(fakeStorage(), 0);
    demo.setNight("closed");
    demo.signInAs("player");
    await expect(events!.checkIn(DEMO_NIGHT_ID, ELLIE)).rejects.toThrow("Check-in is not open");
  });
});
