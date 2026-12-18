import { CARD_PAGE_SIZE, shownTo } from "../profile/card";
import { ratingChange } from "../profile/history";
import { demoBackend } from "./demo";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

/** No pauses: the tests are not looking at "Loading" on the screen. */
const demoOn = () => demoBackend(fakeStorage(), 0);

const ELLIE = "a0000000-0000-4000-8000-000000000020";
const MARCUS = "a0000000-0000-4000-8000-000000000001";
const GINA = "600971e0-0000-4000-8000-000000000002";

describe("player cards in the demo", () => {
  it("has enough of a made-up player's history for the line, the record and two seasons", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const card = (await profiles!.loadCard!(ELLIE))!;
    expect(card.player).toEqual({ userId: ELLIE, displayName: "Ellie Park", removed: false });
    expect(card.nights.length).toBeGreaterThanOrEqual(5);
    expect(card.record.total.games).toBeGreaterThan(20);
    expect(card.record.white.games).toBeGreaterThan(0);
    expect(card.record.black.games).toBeGreaterThan(0);
    expect(card.seasons.map((season) => season.season.name)).toEqual(["Season 1", "Warm-up season"]);
    expect(card.gameCount).toBe(50);
  });

  it("puts one point on the line per night, at the rating the night ended on, ending on the rating", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const card = (await profiles!.loadCard!(ELLIE))!;
    const ids = card.nights.map((point) => point.night.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(card.nights.at(-1)!.rating).toBe(card.rating!.rating);
  });

  it("adds the record's change up from the games, and the games page fifty at a time", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("player");
    const card = (await profiles!.loadCard!(ELLIE))!;
    const first = await profiles!.loadCardGames!(ELLIE, 0);
    const rest = await profiles!.loadCardGames!(ELLIE, CARD_PAGE_SIZE);
    expect(first.games).toHaveLength(CARD_PAGE_SIZE);
    expect(first.total).toBe(50);
    expect(rest).toEqual({ games: [], total: 0 });
    const sum = first.games.reduce((total, game) => total + (ratingChange(game) ?? 0), 0);
    expect(card.record.total.change).toBe(sum);
    // Every game against someone has their rating at the time beside them; the bye has nobody.
    expect(first.games.filter((game) => game.opponent && game.rating).every((game) => game.opponentRating !== null)).toBe(true);
    expect(first.games.some((game) => game.nightResult !== null)).toBe(true);
  });

  it("keeps a hidden rating from another member, as the database does, and shows it to the player and staff", async () => {
    const { profiles, demo } = demoOn();
    demo.signInAs("organizer");
    expect((await profiles!.loadCard!(ELLIE))!.rating).not.toBeNull();
    demo.signInAs("player");
    expect((await profiles!.loadCard!(ELLIE))!.rating).not.toBeNull();
    // Gina, a member who is not staff, looks at Ellie, who hid hers: no rating, no line, no changes.
    demo.signInAs("google");
    const card = (await profiles!.loadCard!(ELLIE))!;
    expect(card).toMatchObject({ ratingHidden: true, rating: null, nights: [] });
    expect(card.record.total.change).toBe(0);
    expect(shownTo(card, { userId: GINA, staff: false }).hidden).toBe(true);
    expect((await profiles!.loadCardGames!(ELLIE, 0)).games.every((game) => game.rating === null)).toBe(true);
    // And beside her name on anyone else's card, nobody sees it.
    const theirs = await profiles!.loadCardGames!(MARCUS, 0);
    expect(theirs.games.filter((game) => game.opponent?.userId === ELLIE).every((game) => game.opponentRating === null)).toBe(true);
  });

  it("has no card for someone who is not there", async () => {
    const { profiles } = demoOn();
    await expect(profiles!.loadCard!("a0000000-0000-4000-8000-0000000000ff")).resolves.toBeNull();
  });
});
