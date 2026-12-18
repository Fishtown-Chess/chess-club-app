// Which league a player sees first, a league's current season, when a night names its league, and
// the league form's rules.
import { describe, expect, it, vi } from "vitest";
import type { Season } from "../events/season";
import {
  leaguesIRun,
  RUNS_EVERY_LEAGUE,
  runsAnything,
  runsLeague,
  whatIRun,
  type LeagueStore,
  checkLeague,
  currentSeasonOf,
  draftOfLeague,
  firstLeague,
  LEAGUE_DESCRIPTION_MAX,
  LEAGUE_NAME_MAX,
  LEAGUE_PLACE_MAX,
  leagueName,
  leaguesLine,
  leaguePath,
  leagueSeasonPath,
  namesLeagues,
  seasonsOf,
  type League,
} from "./leagues";

const league = (id: string, name = id): League => ({ id, name, slug: id, place: null, description: null });
const club = league("club", "Rookwood Chess Club");
const kids = league("kids", "Saturday kids' league");
const meetup = league("meetup", "Kensington meetup");

const season = (id: string, leagueId: string, startsOn: string, endsOn: string): Season => ({ id, name: id, leagueId, startsOn, endsOn, scoringRule: "per_game" });

// Friday 20 November 2026, in the afternoon in Rookwood.
const NOW = new Date("2026-11-20T18:00:00Z");

describe("the league a player sees first", () => {
  const leagues = [club, kids, meetup];

  it("is the league of the next night they are signed up for", () => {
    expect(firstLeague(leagues, { nextNight: "kids", lastPlayed: "meetup", playedIn: ["kids", "meetup"] })).toBe(kids);
  });

  it("else the league they last played in", () => {
    expect(firstLeague(leagues, { nextNight: null, lastPlayed: "meetup", playedIn: ["meetup"] })).toBe(meetup);
  });

  it("else the club's first league", () => {
    expect(firstLeague(leagues, { nextNight: null, lastPlayed: null, playedIn: [] })).toBe(club);
    expect(firstLeague(leagues, null)).toBe(club);
  });

  it("passes over a league that is not in the list, and has none to give with no leagues", () => {
    expect(firstLeague(leagues, { nextNight: "gone", lastPlayed: "kids", playedIn: [] })).toBe(kids);
    expect(firstLeague(leagues, { nextNight: "gone", lastPlayed: "gone too", playedIn: [] })).toBe(club);
    expect(firstLeague([], { nextNight: "kids", lastPlayed: null, playedIn: [] })).toBeNull();
  });
});

describe("a league's seasons", () => {
  const seasons = [
    season("winter", "club", "2026-11-07", "2027-01-09"),
    season("autumn", "club", "2026-09-05", "2026-10-31"),
    season("spring term", "kids", "2026-12-05", "2027-01-30"),
  ];

  it("are its own", () => {
    expect(seasonsOf(seasons, club).map((one) => one.id)).toEqual(["winter", "autumn"]);
    expect(seasonsOf(seasons, kids).map((one) => one.id)).toEqual(["spring term"]);
    expect(seasonsOf(seasons, meetup)).toEqual([]);
  });

  it("and the current one is chosen among them alone, so each league has its own", () => {
    expect(currentSeasonOf(seasons, club, NOW)?.id).toBe("winter");
    // Not under way yet: the soonest to come, of the kids' league's only.
    expect(currentSeasonOf(seasons, kids, NOW)?.id).toBe("spring term");
    expect(currentSeasonOf(seasons, meetup, NOW)).toBeNull();
  });
});

describe("a night names its league", () => {
  it("for a player with nights in two leagues or more", () => {
    expect(namesLeagues([club, kids], { nextNight: "kids", lastPlayed: "club", playedIn: ["club", "kids"] })).toBe(true);
  });

  it("and not for a player in one, with one league, or with nothing known", () => {
    expect(namesLeagues([club, kids], { nextNight: "club", lastPlayed: "club", playedIn: ["club"] })).toBe(false);
    expect(namesLeagues([club], { nextNight: null, lastPlayed: null, playedIn: ["club", "kids"] })).toBe(false);
    expect(namesLeagues([club, kids], null)).toBe(false);
    // A league no longer in the list does not count.
    expect(namesLeagues([club, kids], { nextNight: null, lastPlayed: null, playedIn: ["club", "gone"] })).toBe(false);
  });

  it("by its name", () => {
    expect(leagueName([club, kids], "kids")).toBe("Saturday kids' league");
    expect(leagueName([club, kids], "gone")).toBeNull();
    expect(leagueName([club, kids], null)).toBeNull();
    expect(leagueName([club, kids], undefined)).toBeNull();
  });
});

describe("the organizer's fold of leagues", () => {
  it("says how many there are", () => {
    expect(leaguesLine([])).toBe("Leagues · none yet");
    expect(leaguesLine([club, kids])).toBe("Leagues · 2");
  });
});

describe("a league's addresses", () => {
  it("are its page and the Season page opened on it", () => {
    expect(leaguePath("saturday-kids-league")).toBe("/leagues/saturday-kids-league");
    expect(leagueSeasonPath("saturday-kids-league")).toBe("/season?league=saturday-kids-league");
  });
});

describe("the league form", () => {
  it("starts empty, or from the league and who runs it", () => {
    expect(draftOfLeague(null)).toEqual({ name: "", place: "", description: "", organizers: [] });
    expect(
      draftOfLeague({
        league: { ...kids, place: "The back room", description: "Saturday mornings." },
        organizers: [{ userId: "u-priya", displayName: "Priya Raman" }],
      }),
    ).toEqual({ name: "Saturday kids' league", place: "The back room", description: "Saturday mornings.", organizers: ["u-priya"] });
  });

  it("saves a tidied name, a blank place and description as none, and each organizer once", () => {
    expect(checkLeague({ name: "  Kids   league ", place: "  ", description: " \n ", organizers: ["u1", "u2", "u1"] })).toEqual({
      ok: true,
      fields: { name: "Kids league", place: null, description: null, organizers: ["u1", "u2"] },
    });
    expect(checkLeague({ name: "Kids", place: " The   back room ", description: " Saturdays.\nBring a board. ", organizers: [] })).toEqual({
      ok: true,
      fields: { name: "Kids", place: "The back room", description: "Saturdays.\nBring a board.", organizers: [] },
    });
  });

  it("says what is wrong, inside what the database accepts", () => {
    expect(checkLeague({ name: " ", place: "", description: "", organizers: [] })).toEqual({ ok: false, problems: { name: "name-length" } });
    expect(checkLeague({ name: "x".repeat(LEAGUE_NAME_MAX + 1), place: "", description: "", organizers: [] })).toMatchObject({ ok: false, problems: { name: "name-length" } });
    expect(checkLeague({ name: "x".repeat(LEAGUE_NAME_MAX), place: "", description: "", organizers: [] }).ok).toBe(true);
    expect(checkLeague({ name: "Kids", place: "x".repeat(LEAGUE_PLACE_MAX + 1), description: "x".repeat(LEAGUE_DESCRIPTION_MAX + 1), organizers: [] })).toEqual({
      ok: false,
      problems: { place: "place-length", description: "description-length" },
    });
  });

  it("refuses a name another league has, whatever the capitals and spaces, and keeps a league's own", () => {
    const leagues = [club, kids];
    expect(checkLeague({ name: "SATURDAY  kids' LEAGUE", place: "", description: "", organizers: [] }, { leagues })).toEqual({
      ok: false,
      problems: { name: "name-taken" },
    });
    expect(checkLeague({ name: "Saturday Kids' League", place: "", description: "", organizers: [] }, { id: "kids", leagues }).ok).toBe(true);
  });
});

describe("what an organizer runs", () => {
  const listed = { admin: false, leagueIds: ["kids"] };
  it("is the leagues they are listed for, and a night in no league", () => {
    expect(runsLeague(listed, "kids")).toBe(true);
    expect(runsLeague(listed, "club")).toBe(false);
    expect(runsLeague(listed, null)).toBe(true);
    expect(runsLeague(listed, undefined)).toBe(true);
    expect(leaguesIRun([{ id: "club" }, { id: "kids" }], listed)).toEqual([{ id: "kids" }]);
    expect(runsAnything(listed)).toBe(true);
    expect(runsAnything({ admin: false, leagueIds: [] })).toBe(false);
  });

  it("is every league for an admin", () => {
    expect(runsLeague(RUNS_EVERY_LEAGUE, "club")).toBe(true);
    expect(runsAnything(RUNS_EVERY_LEAGUE)).toBe(true);
  });

  it("asks the store only about an organizer", async () => {
    const loadLeaguesIRun = vi.fn(() => Promise.resolve(["kids"]));
    const store = { loadLeaguesIRun } as unknown as LeagueStore;
    expect(await whatIRun(store, { userId: "u-olu", admin: false })).toEqual(listed);
    expect(await whatIRun(store, { userId: "u-marcus", admin: true })).toBe(RUNS_EVERY_LEAGUE);
    expect(await whatIRun(null, { userId: "u-olu", admin: false })).toBe(RUNS_EVERY_LEAGUE);
    expect(loadLeaguesIRun).toHaveBeenCalledTimes(1);
  });
});
