// A season's trophies and awards as the app words and orders them, when "Award the trophies" is
// offered, how the reveal steps, and what this device remembers watching.
import type { SeasonTable } from "../events/season";
import {
  AWARD_REFUSALS,
  awardLine,
  awardOffered,
  awardsByKind,
  awardsToConfirm,
  gainPercent,
  hasWatched,
  homeCardDue,
  inOrder,
  metalOf,
  namesTogether,
  NOT_AWARDED,
  onStage,
  REFUSAL_WORDS,
  rememberWatched,
  resultInWords,
  REVEAL_AT,
  seasonPath,
  standingTogether,
  trophyName,
  type SeasonAward,
  type Trophy,
} from "./trophies";

const trophy = (displayName: string, place: 1 | 2 | 3, points: number): Trophy => ({ userId: `u-${displayName}`, displayName, place, points, nightsPlayed: 3 });

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), items };
}

describe("a trophy", () => {
  it("is gold for first, silver for second, bronze for third, and has a name", () => {
    expect([1, 2, 3].map((place) => metalOf(place as 1 | 2 | 3))).toEqual(["gold", "silver", "bronze"]);
    expect(trophyName("gold")).toBe("Gold trophy");
    expect(trophyName("bronze")).toBe("Bronze trophy");
  });

  it("stands with silver on the left, gold in the middle and bronze on the right", () => {
    const three = [trophy("Cy", 3, 96), trophy("Ana", 1, 124), trophy("Bo", 2, 110)];
    expect(inOrder(three).map((row) => row.displayName)).toEqual(["Ana", "Bo", "Cy"]);
    expect(standingTogether(three).map((row) => row.displayName)).toEqual(["Bo", "Ana", "Cy"]);
    // Two golds stand side by side, and there is no silver.
    const shared = [trophy("Cy", 3, 24), trophy("Bo", 1, 30), trophy("Ana", 1, 30)];
    expect(standingTogether(shared).map((row) => row.displayName)).toEqual(["Ana", "Bo", "Cy"]);
  });

  it("says the result in plain words, a shared place and a short season included", () => {
    expect(resultInWords([trophy("Cy Park", 3, 96), trophy("Ana Quinn", 1, 124), trophy("Bo Li", 2, 110.5)])).toBe(
      "First: Ana Quinn, 124 points. Second: Bo Li, 110½ points. Third: Cy Park, 96 points.",
    );
    expect(resultInWords([trophy("Bo", 1, 30), trophy("Ana", 1, 30), trophy("Cy", 3, 1)])).toBe("First: Ana and Bo, 30 points each. Third: Cy, 1 point.");
    expect(resultInWords([])).toBe("");
    expect(namesTogether(["Ana", "Bo", "Cy"])).toBe("Ana, Bo and Cy");
    expect(namesTogether([])).toBe("");
  });
});

describe("the season awards", () => {
  const gain: SeasonAward = { award: "rating_gain", userId: "u1", displayName: "Iris Bellamy", from: 1000, to: 1100, games: 18 };
  const nemesis = (a: number, b: number, games: number): SeasonAward => ({
    award: "nemesis",
    pair: [
      { userId: "u2", displayName: "Priya Raman", wins: a },
      { userId: "u3", displayName: "Sam Okafor", wins: b },
    ],
    games,
  });

  it("says who won each and with what", () => {
    expect(gainPercent(1000, 1100)).toBe("10%");
    expect(awardLine(gain)).toBe("Iris Bellamy, up 10%: 1000 to 1100 over 18 rated games");
    expect(awardLine({ award: "meetups", userId: "u1", displayName: "Iris Bellamy", meetups: 8 })).toBe("Iris Bellamy, 8 meetups");
    expect(awardLine({ award: "meetups", userId: "u1", displayName: "Iris Bellamy", meetups: 1 })).toBe("Iris Bellamy, 1 meetup");
    expect(awardLine({ award: "games", userId: "u1", displayName: "Iris Bellamy", games: 38 })).toBe("Iris Bellamy, 38 games");
    expect(awardLine(nemesis(2, 2, 5))).toBe("Priya Raman and Sam Okafor, 2 wins each over 5 games");
    expect(awardLine(nemesis(1, 1, 3))).toBe("Priya Raman and Sam Okafor, 1 win each over 3 games");
    expect(awardLine(nemesis(2, 3, 6))).toBe("Sam Okafor and Priya Raman, 3 wins to 2 over 6 games");
    expect(awardLine(nemesis(3, 2, 6))).toBe("Priya Raman and Sam Okafor, 3 wins to 2 over 6 games");
  });

  it("lists them in the page's order, leaves out one nobody won, and puts players who share a count on one line", () => {
    const listed = awardsByKind([
      { award: "games", userId: "u1", displayName: "Iris Bellamy", games: 38 },
      { award: "meetups", userId: "u4", displayName: "Zed Young", meetups: 8 },
      { award: "meetups", userId: "u1", displayName: "Iris Bellamy", meetups: 8 },
      gain,
      { ...gain, userId: "u5", displayName: "Abe Stone", from: 500, to: 550, games: 16 },
    ]);
    expect(listed).toEqual([
      { kind: "rating_gain", title: "Highest rating gain", lines: ["Abe Stone, up 10%: 500 to 550 over 16 rated games", "Iris Bellamy, up 10%: 1000 to 1100 over 18 rated games"] },
      { kind: "meetups", title: "Most meetups attended", lines: ["Iris Bellamy and Zed Young, 8 meetups each"] },
      { kind: "games", title: "Most rated games", lines: ["Iris Bellamy, 38 games"] },
    ]);
    expect(
      awardsByKind([
        { award: "games", userId: "u1", displayName: "Iris Bellamy", games: 1 },
        { award: "games", userId: "u4", displayName: "Zed Young", games: 1 },
        nemesis(2, 2, 5),
      ]).map((row) => row.lines),
    ).toEqual([["Iris Bellamy and Zed Young, 1 game each"], ["Priya Raman and Sam Okafor, 2 wins each over 5 games"]]);
    expect(awardsByKind([])).toEqual([]);
  });
});

describe("the awards in the sheet that asks first", () => {
  it("lists all four in the page's order and words, with a plain line for one nobody qualifies for", () => {
    expect(awardsToConfirm([{ award: "games", userId: "u1", displayName: "Iris Bellamy", games: 38 }])).toEqual([
      { kind: "rating_gain", title: "Highest rating gain", lines: ["Nobody qualifies this season."] },
      { kind: "meetups", title: "Most meetups attended", lines: ["Nobody qualifies this season."] },
      { kind: "games", title: "Most rated games", lines: ["Iris Bellamy, 38 games"] },
      { kind: "nemesis", title: "Arch nemesis", lines: ["Nobody qualifies this season."] },
    ]);
  });
});

describe("Award the trophies", () => {
  // Rookwood is on New York's clock: Saturday 31 October 2026 there.
  const lastDay = new Date("2026-10-31T16:00:00Z");
  const table: Pick<SeasonTable, "season" | "standings" | "openNights"> = {
    season: { id: "autumn", name: "Autumn season", startsOn: "2026-09-05", endsOn: "2026-10-31", scoringRule: "per_game", leagueId: "club" },
    standings: [{ userId: "u1", displayName: "Ana", points: 30, nightsPlayed: 3, wins: 3, draws: 0, losses: 0, rating: null, nights: [] }],
    openNights: [],
  };

  it("is offered to whoever runs the league once the season's last day has come", () => {
    expect(awardOffered(table, NOT_AWARDED, true, lastDay)).toBe(true);
    expect(awardOffered(table, NOT_AWARDED, true, new Date("2026-10-30T16:00:00Z"))).toBe(false);
    expect(awardOffered(table, NOT_AWARDED, false, lastDay)).toBe(false);
  });

  it("is not offered twice, while a meetup is open, for a Ladder season, or with nobody on points", () => {
    expect(awardOffered(table, { awardedAt: "2026-11-01T00:00:00Z", trophies: [], awards: [] }, true, lastDay)).toBe(false);
    expect(awardOffered({ ...table, openNights: [{ id: "e", name: "Night", startsAt: "2026-10-31T23:00:00Z", paired: false }] }, NOT_AWARDED, true, lastDay)).toBe(false);
    expect(awardOffered({ ...table, season: { ...table.season, format: "ladder" } }, NOT_AWARDED, true, lastDay)).toBe(false);
    expect(awardOffered({ ...table, season: { ...table.season, format: "swiss" } }, NOT_AWARDED, true, lastDay)).toBe(true);
    expect(awardOffered({ ...table, standings: table.standings.map((row) => ({ ...row, points: 0 })) }, NOT_AWARDED, true, lastDay)).toBe(false);
  });

  it("has words for every refusal the database makes", () => {
    for (const reason of Object.values(AWARD_REFUSALS)) expect(REFUSAL_WORDS[reason]).toMatch(/\.$/);
    expect(AWARD_REFUSALS.FSN13).toBe("meetup-not-closed");
  });
});

describe("the reveal", () => {
  it("brings on bronze, then silver, then gold, then has all three standing, in about six seconds", () => {
    expect(REVEAL_AT.map(({ step }) => step)).toEqual(["bronze", "silver", "gold", "together"]);
    expect(REVEAL_AT.at(-1)!.at).toBeGreaterThan(5000);
    expect(REVEAL_AT.at(-1)!.at).toBeLessThanOrEqual(6500);
    expect((["start", "bronze", "silver", "gold", "together"] as const).map((step) => (["bronze", "silver", "gold"] as const).filter((metal) => onStage(metal, step)))).toEqual([
      [],
      ["bronze"],
      ["bronze", "silver"],
      ["bronze", "silver", "gold"],
      ["bronze", "silver", "gold"],
    ]);
  });

  it("is remembered as watched on the device, season by season", () => {
    const storage = fakeStorage();
    expect(hasWatched(storage, "autumn")).toBe(false);
    rememberWatched(storage, "autumn");
    rememberWatched(storage, "autumn");
    rememberWatched(storage, "spring");
    expect(hasWatched(storage, "autumn")).toBe(true);
    expect(hasWatched(storage, "winter")).toBe(false);
    expect(JSON.parse(storage.items.get("fscc-trophies-watched")!)).toEqual(["autumn", "spring"]);
  });

  it("copes with a browser that keeps nothing, or kept something else", () => {
    expect(hasWatched(null, "autumn")).toBe(false);
    expect(() => rememberWatched(null, "autumn")).not.toThrow();
    const broken = { getItem: () => "{not json", setItem: () => undefined };
    expect(hasWatched(broken, "autumn")).toBe(false);
    expect(hasWatched({ getItem: () => '{"autumn":true}', setItem: () => undefined }, "autumn")).toBe(false);
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(() => rememberWatched(full, "autumn")).not.toThrow();
  });
});

describe("the card on Home", () => {
  const latest = { seasonId: "autumn", name: "Autumn season", awardedAt: "2026-11-01T02:00:00Z" };

  it("points to the newest awarded season until this device has watched it", () => {
    const storage = fakeStorage();
    expect(homeCardDue(latest, storage, new Date("2026-11-02T00:00:00Z"))).toBe(true);
    rememberWatched(storage, "autumn");
    expect(homeCardDue(latest, storage, new Date("2026-11-02T00:00:00Z"))).toBe(false);
    expect(homeCardDue(null, fakeStorage(), new Date("2026-11-02T00:00:00Z"))).toBe(false);
  });

  it("stops after thirty days, so a new phone is not sent to a season long over", () => {
    expect(homeCardDue(latest, fakeStorage(), new Date("2026-11-30T00:00:00Z"))).toBe(true);
    expect(homeCardDue(latest, fakeStorage(), new Date("2026-12-02T00:00:00Z"))).toBe(false);
  });

  it("links to the season's page", () => {
    expect(seasonPath("autumn")).toBe("/season/autumn");
    expect(seasonPath({ id: "autumn" })).toBe("/season/autumn");
  });
});
