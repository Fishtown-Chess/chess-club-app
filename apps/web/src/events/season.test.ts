import {
  clubDate,
  howPointsAreEarned,
  lastSection,
  nightsUnderWay,
  pickSeason,
  seasonDates,
  seasonPlaces,
  seasonState,
  takesSignUps,
  type Season,
  type SeasonStanding,
  type SeasonTable,
} from "./season";

const season = (id: string, startsOn: string, endsOn: string): Season => ({
  id,
  name: id,
  startsOn,
  endsOn,
  scoringRule: "per_game",
  leagueId: "club",
});
const autumn = season("autumn", "2026-09-05", "2026-10-31");
const winter = season("winter", "2026-11-07", "2027-01-09");
const spring = season("spring", "2027-02-06", "2027-04-03");

describe("the club's day", () => {
  it("is the day in Rookwood, whatever the phone says", () => {
    // 3:30 AM in London on the 20th is still the 19th in Rookwood.
    expect(clubDate(new Date("2026-11-20T03:30:00Z"))).toBe("2026-11-19");
    expect(clubDate(new Date("2026-11-20T05:30:00Z"))).toBe("2026-11-20");
  });
});

describe("which season the page opens on", () => {
  it("is the one under way today", () => {
    expect(pickSeason([autumn, spring, winter], new Date("2026-12-01T18:00:00Z"))?.id).toBe("winter");
  });

  it("is the latest that has started, between seasons", () => {
    expect(pickSeason([autumn, winter, spring], new Date("2027-01-20T18:00:00Z"))?.id).toBe("winter");
  });

  it("is the one starting soonest, before the first", () => {
    expect(pickSeason([spring, winter], new Date("2026-10-01T18:00:00Z"))?.id).toBe("winter");
  });

  it("is nothing when there is no season", () => {
    expect(pickSeason([], new Date())).toBeNull();
  });

  it("says whether a season is under way, finished or still to come", () => {
    const at = (iso: string) => seasonState(winter, new Date(iso));
    expect([at("2026-11-01T18:00:00Z"), at("2026-11-07T18:00:00Z"), at("2027-01-09T18:00:00Z"), at("2027-01-10T18:00:00Z")]).toEqual([
      "to-come",
      "under-way",
      "under-way",
      "finished",
    ]);
  });

  it("takes season sign-ups until its last day is over, in the club's time", () => {
    const at = (iso: string) => takesSignUps(winter, new Date(iso));
    // Before it starts, on its last evening in Rookwood (past midnight in UTC), and not the day after.
    expect([at("2026-11-01T18:00:00Z"), at("2027-01-10T03:00:00Z"), at("2027-01-10T18:00:00Z")]).toEqual([true, true, false]);
  });
});

describe("the season's table", () => {
  const row = (userId: string, points: number): SeasonStanding => ({
    userId,
    displayName: userId,
    points,
    nightsPlayed: 1,
    wins: 0,
    draws: 0,
    losses: 0,
    rating: null,
    nights: [],
  });

  it("puts the most points first, with players level on points sharing a place, then by name", () => {
    const places = seasonPlaces([row("Cy", 20), row("Ana", 34), row("Dee", 20), row("Ben", 34), row("Eve", 6)]);
    expect(places.map((p) => [p.displayName, p.place])).toEqual([
      ["Ana", 1],
      ["Ben", 1],
      ["Cy", 3],
      ["Dee", 3],
      ["Eve", 5],
    ]);
  });

  it("puts the more meetups played first between players level on points, as the season's trophies go", () => {
    const places = seasonPlaces([{ ...row("Cy", 20), nightsPlayed: 3 }, { ...row("Ana", 20), nightsPlayed: 3 }, { ...row("Dee", 20), nightsPlayed: 2 }, row("Ben", 34)]);
    expect(places.map((p) => [p.displayName, p.place])).toEqual([
      ["Ben", 1],
      ["Ana", 2],
      ["Cy", 2],
      ["Dee", 4],
    ]);
  });

  it("writes the dates plainly, with both years across a new year", () => {
    expect(seasonDates(autumn)).toBe("September 5 to October 31, 2026");
    expect(seasonDates(winter)).toBe("November 7, 2026 to January 9, 2027");
  });

  it("says how points are earned under the rule it knows, and nothing for one it does not", () => {
    expect(howPointsAreEarned("per_game")).toBe(
      // The bye for an odd room now counts as a win the first time a night and nothing after.
      "Every game earns season points: 10 for a win, 6 for a draw, 2 for a loss. Your first free round of a meetup counts as a win: a bye for an odd number in the room, or an opponent who didn't come. A second free round at that meetup earns nothing, and neither does a bye you asked for or a round you weren't there for. Ratings are separate.",
    );
    expect(howPointsAreEarned("ladder_v1")).toBeNull();
  });

  it("names the nights that have started: the start time has passed, or a round is paired", () => {
    // Both start at 7:00 PM in Rookwood, a week apart.
    const table: SeasonTable = {
      season: winter,
      standings: [],
      openNights: [
        { id: "n4", name: "Swiss night 4", startsAt: "2026-11-20T00:00:00Z", paired: false },
        { id: "n5", name: "Swiss night 5", startsAt: "2026-11-27T00:00:00Z", paired: false },
      ],
    };
    const started = (at: string, nights = table) => nightsUnderWay(nights, new Date(at)).map((night) => night.name);
    // Two hours before, with check-in long open, and a second before: not yet.
    expect(started("2026-11-19T22:00:00Z")).toEqual([]);
    expect(started("2026-11-19T23:59:59Z")).toEqual([]);
    expect(started("2026-11-20T00:00:00Z")).toEqual(["Swiss night 4"]);
    // Still open the next morning: it has started, and still counts only once it is closed.
    expect(started("2026-11-20T14:00:00Z")).toEqual(["Swiss night 4"]);
    // Round 1 paired ten minutes early: it has started, whatever the clock says.
    const early = { ...table, openNights: table.openNights.map((night) => ({ ...night, paired: night.id === "n4" })) };
    expect(started("2026-11-19T23:50:00Z", early)).toEqual(["Swiss night 4"]);
  });
});

describe("the section a player played in last", () => {
  const night = (eventId: string, startsAt: string, section?: string) => ({
    eventId,
    name: eventId,
    startsAt,
    place: 1,
    gamePoints: 1,
    seasonPoints: 10,
    ...(section === undefined ? {} : { section }),
  });

  it("is their latest night's section, whatever order the nights come in", () => {
    expect(lastSection({ nights: [night("e1", "2026-11-06T00:00:00Z", "Open"), night("e2", "2026-11-13T00:00:00Z", "Under 1000")] })).toBe("Under 1000");
  });

  it("is none when their latest night was not in sections, or they have no night", () => {
    expect(lastSection({ nights: [night("e1", "2026-11-06T00:00:00Z", "Open"), night("e2", "2026-11-13T00:00:00Z")] })).toBeNull();
    expect(lastSection({ nights: [] })).toBeNull();
  });
});
