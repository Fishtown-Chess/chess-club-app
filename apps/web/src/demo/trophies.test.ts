// The demo's trophies and season awards: last season is over, an organizer awards it, and then
// everyone who sees members reads who won, on the season's page, on Home and on a player's card.
import { demoBackend } from "./demo";
import { DEMO_SEASON_ID } from "./demo-night";
import { DEMO_LAST_SEASON_ID } from "./last-season";
import { playPastNightsFirst } from "./past-nights-first";
import { AwardRefused, NOT_AWARDED } from "../trophies/trophies";
import { seasonPlaces } from "../events/season";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

/** No pauses: the tests are not looking at the loading line. */
const demoOn = () => demoBackend(fakeStorage(), 0);

const refusal = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => (error instanceof AwardRefused ? error.reason : error),
  );

describe("the demo's trophies", () => {
  it("has none until an organizer awards last season, and says who would get which", async () => {
    const { trophies, events, demo } = demoOn();
    demo.signInAs("player");
    expect(await trophies!.loadHonours(DEMO_LAST_SEASON_ID)).toBe(NOT_AWARDED);
    expect(await trophies!.loadLatestAwarded()).toBeNull();
    const podium = await trophies!.loadPodium(DEMO_LAST_SEASON_ID);
    // The top three of the season's own table, in its order.
    const table = seasonPlaces((await events!.loadSeason(DEMO_LAST_SEASON_ID))!.standings);
    expect(podium.map((row) => [row.userId, row.place, row.points])).toEqual(table.slice(0, 3).map((row) => [row.userId, row.place, row.points]));
    expect(await trophies!.loadPodium("no-such-season")).toEqual([]);
  });

  it("refuses a player, a season still under way, and a second time", async () => {
    const { trophies, demo } = demoOn();
    demo.signInAs("player");
    expect(await refusal(trophies!.award(DEMO_LAST_SEASON_ID))).toBe("not-yours");
    demo.signInAs("organizer");
    expect(await refusal(trophies!.award("no-such-season"))).toBe("not-yours");
    expect(await refusal(trophies!.award(DEMO_SEASON_ID))).toBe("not-over");
    await trophies!.award(DEMO_LAST_SEASON_ID);
    expect(await refusal(trophies!.award(DEMO_LAST_SEASON_ID))).toBe("already");
  });

  it("awards last season: three trophies, the four awards, the card on Home and the players' cards", async () => {
    const { trophies, demo } = demoOn();
    demo.signInAs("organizer");
    const podium = await trophies!.loadPodium(DEMO_LAST_SEASON_ID);
    await trophies!.award(DEMO_LAST_SEASON_ID);

    demo.signInAs("player");
    const honours = await trophies!.loadHonours(DEMO_LAST_SEASON_ID);
    expect(honours.awardedAt).not.toBeNull();
    expect(honours.trophies).toEqual(podium);
    expect(honours.trophies.map((trophy) => trophy.place)).toEqual([1, 2, 3]);
    expect([...new Set(honours.awards.map((award) => award.award))].sort()).toEqual(["games", "meetups", "nemesis", "rating_gain"]);
    const gain = honours.awards.find((award) => award.award === "rating_gain")!;
    expect(gain.award === "rating_gain" && gain.to > gain.from && gain.games >= 15).toBe(true);
    for (const award of honours.awards) {
      if (award.award === "nemesis") expect(award.pair[0].displayName.localeCompare(award.pair[1].displayName)).toBeLessThan(0);
    }
    // The season under way has none.
    expect(await trophies!.loadHonours(DEMO_SEASON_ID)).toBe(NOT_AWARDED);

    expect(await trophies!.loadLatestAwarded()).toMatchObject({ seasonId: DEMO_LAST_SEASON_ID, name: "Warm-up season" });

    const winner = await trophies!.loadPlayerHonours(podium[0]!.userId);
    expect(winner.trophies).toEqual([{ season: expect.objectContaining({ id: DEMO_LAST_SEASON_ID, name: "Warm-up season" }) as unknown, place: 1 }]);
    const pairOf = honours.awards.find((award) => award.award === "nemesis")!;
    const rival = pairOf.award === "nemesis" ? pairOf.pair[0].userId : "";
    expect((await trophies!.loadPlayerHonours(rival)).awards.filter((award) => award.award === "nemesis")).toHaveLength(1);
    expect(await trophies!.loadPlayerHonours("nobody")).toEqual({ trophies: [], awards: [] });
  });

  it("shows the organizer the awards before awarding, the same ones it then gives, and a player none", async () => {
    const { trophies, demo } = demoOn();
    demo.signInAs("player");
    expect(await trophies!.loadAwardsDue(DEMO_LAST_SEASON_ID)).toEqual([]);
    demo.signInAs("organizer");
    const due = await trophies!.loadAwardsDue(DEMO_LAST_SEASON_ID);
    expect([...new Set(due.map((award) => award.award))].sort()).toEqual(["games", "meetups", "nemesis", "rating_gain"]);
    expect(await trophies!.loadAwardsDue("no-such-season")).toEqual([]);
    await trophies!.award(DEMO_LAST_SEASON_ID);
    expect((await trophies!.loadHonours(DEMO_LAST_SEASON_ID)).awards).toEqual(due);
  });

  it("counts a meetup for everyone in its table, as the season's table does", async () => {
    const { trophies, events, demo } = demoOn();
    demo.signInAs("organizer");
    const most = (await trophies!.loadAwardsDue(DEMO_LAST_SEASON_ID)).filter((award) => award.award === "meetups");
    const table = (await events!.loadSeason(DEMO_LAST_SEASON_ID))!.standings;
    const top = Math.max(...table.map((row) => row.nightsPlayed));
    expect(most.map((award) => award.userId).sort()).toEqual(table.filter((row) => row.nightsPlayed === top).map((row) => row.userId).sort());
    for (const award of most) expect(award.award === "meetups" && award.meetups).toBe(top);
  });

  it("shows a new account none of it, as the database would", async () => {
    const { trophies, demo } = demoOn();
    demo.signInAs("organizer");
    await trophies!.award(DEMO_LAST_SEASON_ID);
    demo.signInAs("new");
    expect(await trophies!.loadHonours(DEMO_LAST_SEASON_ID)).toBe(NOT_AWARDED);
    expect(await trophies!.loadPodium(DEMO_LAST_SEASON_ID)).toEqual([]);
    expect(await trophies!.loadLatestAwarded()).toBeNull();
    const winner = (await (demo.signInAs("player"), trophies!.loadHonours(DEMO_LAST_SEASON_ID))).trophies[0]!.userId;
    demo.signInAs("new");
    expect(await trophies!.loadPlayerHonours(winner)).toEqual({ trophies: [], awards: [] });
  });
});
