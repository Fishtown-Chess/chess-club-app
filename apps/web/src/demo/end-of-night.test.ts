// The end-of-night card in the demo: Ellie's nights before tonight, a casual
// next night a week on with some of the seed counted in, "Count me in" that puts her on its list,
// and the switch on her profile that turns the card off.
import { cardFor, type EndOfNightFacts } from "../end-of-night/end-of-night";
import type { Tonight } from "../events/events";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID, demoNight } from "./demo-night";
import { DEMO_NEXT_NIGHT_COMING, DEMO_NEXT_NIGHT_ID } from "./end-of-night";
import { PEOPLE } from "./personas";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

const ELLIE = PEOPLE.player.id;
const NEWCOMER = PEOPLE.new.id;
const night = () => demoNight("open", new Date())!;

async function factsFor(userId: string, signedInAs: "player" | "new" = "player") {
  const backend = demoBackend(fakeStorage(), 0);
  backend.demo.signInAs(signedInAs);
  const { events } = backend;
  const facts = await events!.loadEndOfNight!({ id: DEMO_NIGHT_ID, startsAt: night().startsAt }, userId);
  return { backend, events: events!, facts };
}

/** Tonight as if Ellie had played two of the seed's players, one coming next time and one not. */
function playedTonight(facts: EndOfNightFacts): Tonight {
  const coming = DEMO_NEXT_NIGHT_COMING[0]!;
  const notComing = "a0000000-0000-4000-8000-000000000003";
  const name = (userId: string) => facts.next!.attendees.find((person) => person.userId === userId)?.displayName ?? "Dmitri Volkov";
  const board = (white: string, black: string) => ({
    board: 1,
    gameId: `${white}-${black}`,
    white: { userId: white, displayName: white === ELLIE ? "Ellie Park" : name(white), rating: null },
    black: { userId: black, displayName: black === ELLIE ? "Ellie Park" : name(black), rating: null },
    result: "1-0" as const,
    status: "final" as const,
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
  });
  return {
    night: night(),
    attendees: [],
    rounds: [
      { number: 1, boards: [board(ELLIE, coming)] },
      { number: 2, boards: [board(notComing, ELLIE)] },
    ],
    final: null,
  };
}

describe("the end-of-night card in the demo", () => {
  it("counts Ellie's nights this season, and offers a casual night a week on", async () => {
    const { facts } = await factsFor(ELLIE);
    expect(facts).toMatchObject({ on: true, nightsBefore: 10, seasonNightsBefore: 3 });
    expect(facts.gamesBefore).toBeGreaterThan(20);
    expect(facts.next!.night).toMatchObject({ id: DEMO_NEXT_NIGHT_ID, name: "Social meetup", format: "casual", status: "open" });
    const card = cardFor(playedTonight(facts), facts, ELLIE)!;
    // Her 4th night of the season, unless tonight takes her past a round number of games.
    expect(card.lines[0]).toMatch(/^(Your 4th meetup this season|That makes \d+ games at the club)\.$/);
    expect(card.lines[1]).toMatch(/^Marcus Bell, who you played today, is coming on \w+ \d+ \w+\.$/);
    expect(card.lines[2]).toMatch(/Social meetup: play whoever's free\.$/);
    expect(card.button).toBe("Count me in");
  });

  it("gives a newcomer their first night", async () => {
    const { facts } = await factsFor(NEWCOMER, "new");
    expect(facts).toMatchObject({ nightsBefore: 0, seasonNightsBefore: 0, gamesBefore: 0 });
  });

  it("puts Ellie on the next night's list from the card, and leaves the demo's own night alone", async () => {
    const { events, facts } = await factsFor(ELLIE);
    const before = (await events.loadTonight(new Date()))!.attendees.length;
    await events.signUp(DEMO_NEXT_NIGHT_ID, ELLIE);
    await events.signUp(DEMO_NEXT_NIGHT_ID, ELLIE);
    const after = await events.loadEndOfNight!({ id: DEMO_NIGHT_ID, startsAt: night().startsAt }, ELLIE);
    expect(after.next!.attendees.filter((person) => person.userId === ELLIE)).toHaveLength(1);
    expect(after.next!.attendees).toHaveLength(facts.next!.attendees.length + 1);
    expect(cardFor(playedTonight(after), after, ELLIE)!.button).toBeNull();
    expect((await events.loadTonight(new Date()))!.attendees).toHaveLength(before);
  });

  it("has the next night on its own page, and takes Ellie off its list again", async () => {
    const { events } = await factsFor(ELLIE);
    await events.signUp(DEMO_NEXT_NIGHT_ID, ELLIE);
    const listed = (await events.loadNight(DEMO_NEXT_NIGHT_ID))!;
    expect(listed.night).toMatchObject({ id: DEMO_NEXT_NIGHT_ID, status: "open" });
    expect(listed.attendees.some((person) => person.userId === ELLIE)).toBe(true);
    const tonightBefore = (await events.loadTonight(new Date()))!.attendees;
    await events.withdraw(DEMO_NEXT_NIGHT_ID, ELLIE);
    expect((await events.loadNight(DEMO_NEXT_NIGHT_ID))!.attendees.some((person) => person.userId === ELLIE)).toBe(false);
    // The demo's own night is another list: nothing there moved.
    expect((await events.loadTonight(new Date()))!.attendees).toEqual(tonightBefore);
  });

  it("is off once Ellie turns it off on her profile", async () => {
    const { backend, events } = await factsFor(ELLIE);
    const profile = await backend.profiles!.load(ELLIE);
    await backend.profiles!.save(ELLIE, { displayName: profile.displayName, ratingHidden: profile.ratingHidden, endOfNightCard: false });
    const facts = await events.loadEndOfNight!({ id: DEMO_NIGHT_ID, startsAt: night().startsAt }, ELLIE);
    expect(facts.on).toBe(false);
    expect(cardFor(playedTonight(facts), facts, ELLIE)).toBeNull();
  });
});
