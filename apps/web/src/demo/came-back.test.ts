import { nightsIn, rateOf, totals } from "../came-back/came-back";
import { fourWeeksOn, workOutBoard, type Attended } from "./came-back";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID, DEMO_SEASON_ID } from "./demo-night";
import { DEMO_LAST_SEASON_ID } from "./last-season";
import { PEOPLE } from "./personas";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

/** No pauses: the tests are not looking at the loading line. */
const demoOn = () => demoBackend(fakeStorage(), 0);

describe("four weeks on the club's clock", () => {
  it("is 7 PM to 7 PM across the clocks going back, 673 hours", () => {
    expect(fourWeeksOn("2025-10-14T23:00:00.000Z")).toBe("2025-11-12T00:00:00.000Z");
  });

  it("is 7 PM to 7 PM across the clocks going forward, 671 hours", () => {
    expect(fourWeeksOn("2026-02-18T00:00:00.000Z")).toBe("2026-03-17T23:00:00.000Z");
  });

  it("is 672 hours when the clocks stay put", () => {
    expect(fourWeeksOn("2026-11-20T00:00:00.000Z")).toBe("2026-12-18T00:00:00.000Z");
  });
});

describe("the demo works the board out by the database's rules", () => {
  const at = (id: string, startsAt: string, came: string[], roundOne: string[] | null = came): Attended => ({
    id,
    name: id,
    startsAt,
    status: "closed",
    season: null,
    roundOne: roundOne && new Set(roundOne),
    came: new Set(came),
  });
  const nameOf = (id: string) => ({ name: id, former: false, heard: null });

  it("counts a first night once, and coming back within four weeks to the minute and no later", () => {
    const board = workOutBoard(
      [
        at("n1", "2025-10-14T23:00:00.000Z", ["ana", "bo"]),
        at("n2", "2025-11-12T00:00:00.000Z", ["ana"]),
        at("n3", "2025-11-12T00:01:00.000Z", ["bo", "cy"], null),
      ],
      nameOf,
      new Date("2026-01-01T00:00:00Z"),
    );
    expect(board.firstTimers.map(({ name, eventId, outcome }) => `${eventId} ${name} ${outcome}`)).toEqual(["n1 ana back", "n1 bo not-back", "n3 cy not-back"]);
    expect(board.nights.map(({ id, atRoundOne, came, newPlayers, cameBack, notBack }) => [id, atRoundOne, came, newPlayers, cameBack, notBack])).toEqual([
      ["n3", null, 2, 1, 0, 1],
      ["n2", 1, 1, 0, 0, 0],
      ["n1", 2, 2, 2, 1, 1],
    ]);
  });

  it("says not known while the four weeks are not up, and yes as soon as someone is back", () => {
    const now = new Date("2026-11-20T00:00:00Z");
    const board = workOutBoard([at("n1", "2026-11-06T00:00:00.000Z", ["ana", "bo"]), at("n2", "2026-11-13T00:00:00.000Z", ["ana"])], nameOf, now);
    expect(board.firstTimers.map(({ name, outcome }) => `${name} ${outcome}`)).toEqual(["ana back", "bo not-known"]);
  });
});

describe("the demo's came-back board", () => {
  it("shows the Warm-up season's first-timers, who came back and who did not, a removed one among them", async () => {
    const { demo, cameBack } = demoOn();
    demo.signInAs("organizer");
    const board = await cameBack!.load();
    const warmUp = nightsIn(board.nights, DEMO_LAST_SEASON_ID);
    expect(warmUp).toHaveLength(8);
    const now = new Date();
    expect(totals(warmUp, now)).toMatchObject({ newPlayers: 20, cameBack: 16, notBack: 4, notKnown: 0 });
    expect(rateOf(totals(warmUp, now))).toBeCloseTo(0.8);
    const night1 = warmUp.at(-1)!;
    expect(night1).toMatchObject({ name: "Warm-up night 1", atRoundOne: 14, newPlayers: 14, cameBack: 14 });
    const notBack = board.firstTimers.filter((player) => player.outcome === "not-back").map((player) => player.name);
    expect(notBack.sort()).toEqual(["Bea Sandoval", "Cal Moreno", "Dot Ferreira", "Ezra Quill"]);
    expect(board.firstTimers.find((player) => player.former)).toMatchObject({ name: "Former player 1", outcome: "back" });
  });

  it("shows this season's first-timers, most of them back already and the rest too soon to say", async () => {
    const { demo, cameBack } = demoOn();
    demo.signInAs("admin");
    const board = await cameBack!.load();
    const season = nightsIn(board.nights, DEMO_SEASON_ID);
    expect(season.map((night) => night.name)).toEqual(["Swiss night 4", "Swiss night 3", "Swiss night 2", "Swiss night 1"]);
    const sum = totals(season, new Date());
    expect(sum).toMatchObject({ newPlayers: 26, cameBack: 18, notBack: 0, notKnown: 8 });
    // No night of this season has had its four weeks yet.
    expect(rateOf(sum)).toBeNull();
    // Today is on the board with whoever is in the room, before round one is paired.
    expect(season[0]).toMatchObject({ id: DEMO_NIGHT_ID, status: "open", atRoundOne: null, came: 5, newPlayers: 0 });
  });

  it("counts somebody new tonight as a first-timer, not known yet", async () => {
    const { demo, cameBack, events } = demoOn();
    demo.signInAs("organizer");
    await events!.checkIn(DEMO_NIGHT_ID, PEOPLE.google.id);
    const board = await cameBack!.load();
    expect(board.firstTimers.find((player) => player.userId === PEOPLE.google.id)).toMatchObject({
      eventId: DEMO_NIGHT_ID,
      name: "Gina Okafor",
      outcome: "not-known",
    });
  });

  it("marks somebody new tonight on the check-in list, and nobody who came before", async () => {
    const { demo, organize, events } = demoOn();
    demo.signInAs("organizer");
    const tonight = { id: DEMO_NIGHT_ID, startsAt: (await events!.loadNight(DEMO_NIGHT_ID))!.night.startsAt };
    // The five in the room when check-in opens have all been before.
    expect(await organize!.firstNights!(tonight)).toEqual(new Set());
    await events!.checkIn(DEMO_NIGHT_ID, PEOPLE.google.id);
    expect(await organize!.firstNights!(tonight)).toEqual(new Set([PEOPLE.google.id]));
  });

  it("takes a newcomer's answer to how they heard from the first-run screen to the board, once", async () => {
    const { demo, profiles, organize, events, cameBack } = demoOn();
    demo.signInAs("google");
    await profiles!.save(PEOPLE.google.id, { displayName: "Gina Okafor", rating: null, ratingSource: null, ratingHidden: false });
    await profiles!.saveHeard!(PEOPLE.google.id, "reddit");
    // A second answer does not change the first.
    await profiles!.saveHeard!(PEOPLE.google.id, "instagram");
    demo.signInAs("organizer");
    await events!.checkIn(DEMO_NIGHT_ID, PEOPLE.google.id);
    const board = await cameBack!.load();
    expect(board.firstTimers.find((player) => player.userId === PEOPLE.google.id)?.heard).toBe("reddit");
    expect(board.nights.find((night) => night.id === DEMO_NIGHT_ID)?.heard.reddit).toBe(1);
    expect(organize).not.toBeNull();
  });

  it("has made-up answers on the Warm-up season, and none for the removed visitor", async () => {
    const { demo, cameBack } = demoOn();
    demo.signInAs("organizer");
    const board = await cameBack!.load();
    const warmUp = nightsIn(board.nights, DEMO_LAST_SEASON_ID);
    const answered = warmUp.reduce((sum, night) => sum + Object.values(night.heard).reduce((a, b) => a + b, 0), 0);
    expect(answered).toBeGreaterThan(0);
    expect(answered).toBeLessThan(20);
    expect(board.firstTimers.find((player) => player.former)?.heard).toBeNull();
  });

  it("refuses a player, as the database does", async () => {
    const { demo, cameBack } = demoOn();
    demo.signInAs("player");
    await expect(cameBack!.load()).rejects.toThrow("Only an organizer or an admin can see who was new and who came back.");
  });
});
