// The demo's leagues: the club's and a kids' league, by the database's rules.
import { demoBackend } from "./demo";
import { DEMO_KIDS_LEAGUE_ID, DEMO_KIDS_SEASON_ID, DEMO_LEAGUE_ID, DEMO_SEASON_ID } from "./demo-night";
import { playPastNightsFirst } from "./past-nights-first";
import { PEOPLE } from "./personas";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

/** No pauses: the tests are not looking at the loading line. */
function demoOn() {
  const backend = demoBackend(fakeStorage(), 0);
  backend.demo.setNight("open");
  return backend;
}

const JAMAL = "a0000000-0000-4000-8000-000000000007";

describe("the demo's leagues", () => {
  it("are the club's first, then a kids' league, so the picker shows", async () => {
    const { leagues } = demoOn();
    expect((await leagues!.loadLeagues()).map((league) => [league.id, league.slug])).toEqual([
      [DEMO_LEAGUE_ID, "rookwood-chess-club"],
      [DEMO_KIDS_LEAGUE_ID, "saturday-kids-league"],
    ]);
  });

  it("each have a page with who runs it, by name, and their own seasons", async () => {
    const { leagues } = demoOn();
    const club = (await leagues!.loadLeague("rookwood-chess-club"))!;
    expect(club.organizers.map((person) => person.displayName)).toEqual(["Jamal Carter", "Priya Raman"]);
    expect(club.seasons.map((season) => season.id)).toEqual([DEMO_SEASON_ID]);
    const kids = (await leagues!.loadLeague("saturday-kids-league"))!;
    expect(kids.seasons.map((season) => season.id)).toEqual([DEMO_KIDS_SEASON_ID]);
    expect(await leagues!.loadLeague("nowhere")).toBeNull();
  });

  it("say a player who played the club's nights plays in the club's league", async () => {
    const { leagues } = demoOn();
    const ellie = await leagues!.loadPlayerLeagues(PEOPLE.player.id, new Date());
    expect(ellie.lastPlayed).toBe(DEMO_LEAGUE_ID);
    expect(ellie.playedIn).toEqual([DEMO_LEAGUE_ID]);
    expect(await leagues!.loadPlayerLeagues("nobody", new Date())).toEqual({ nextNight: null, lastPlayed: null, playedIn: [] });
  });

  it("take no change from a player", async () => {
    const { leagues, demo } = demoOn();
    demo.signInAs("player");
    await expect(leagues!.loadStaff()).rejects.toMatchObject({ code: "42501" });
    await expect(leagues!.createLeague({ name: "Mine", place: null, description: null, organizers: [] })).rejects.toMatchObject({ code: "42501" });
  });

  it("are made by an admin and changed by their own organizers, by the database's rules", async () => {
    const { leagues, demo } = demoOn();
    demo.signInAs("organizer");
    expect((await leagues!.loadStaff()).map((person) => person.userId)).toContain(JAMAL);
    // Priya runs both leagues, Jamal only the club's.
    expect((await leagues!.loadLeaguesIRun(PEOPLE.organizer.id)).sort()).toEqual([DEMO_LEAGUE_ID, DEMO_KIDS_LEAGUE_ID].sort());
    expect(await leagues!.loadLeaguesIRun(JAMAL)).toEqual([DEMO_LEAGUE_ID]);
    expect(await leagues!.loadLeaguesIRun(PEOPLE.player.id)).toEqual([]);
    // An organizer makes no league.
    await expect(leagues!.createLeague({ name: "Priya's league", place: null, description: null, organizers: [] })).rejects.toMatchObject({ code: "42501" });
    demo.signInAs("admin");
    // A name another league has is refused, whatever the capitals.
    await expect(leagues!.createLeague({ name: "SATURDAY kids' league", place: null, description: null, organizers: [] })).rejects.toMatchObject({ code: "FSN01" });
    // A slug taken is numbered; only staff are listed.
    const made = await leagues!.createLeague({ name: "Saturday kids league!", place: "The library", description: null, organizers: [JAMAL, PEOPLE.player.id] });
    expect(made.slug).toBe("saturday-kids-league-2");
    expect((await leagues!.loadLeague("saturday-kids-league-2"))!.organizers.map((person) => person.userId)).toEqual([JAMAL]);
    // Priya does not run the new league, so she cannot change it; she runs the kids' league, so she can.
    demo.signInAs("organizer");
    await expect(leagues!.updateLeague(made.id, { name: "Mine now", place: null, description: null, organizers: [] })).rejects.toMatchObject({ code: "42501" });
    await leagues!.updateLeague(DEMO_KIDS_LEAGUE_ID, { name: "Kids on Saturdays", place: null, description: "Mornings.", organizers: [] });
    const kids = (await leagues!.loadLeague("saturday-kids-league"))!;
    expect(kids.league).toMatchObject({ name: "Kids on Saturdays", place: null, description: "Mornings." });
    expect(kids.organizers).toEqual([]);
    demo.signInAs("admin");
    await expect(leagues!.updateLeague("nowhere", { name: "X", place: null, description: null, organizers: [] })).rejects.toThrow("No such league.");
  });

  it("hold their seasons and nights: a season with nights keeps its league, and a night is in its season's", async () => {
    const { leagues, organize, demo } = demoOn();
    demo.signInAs("organizer");
    const season = (await leagues!.loadLeague("rookwood-chess-club"))!.seasons[0]!;
    await expect(organize!.updateSeason(DEMO_SEASON_ID, { name: season.name, leagueId: DEMO_KIDS_LEAGUE_ID, startsOn: season.startsOn, endsOn: season.endsOn })).rejects.toMatchObject({
      code: "FSN01",
    });
    const made = await organize!.createSeason({ name: "Kids winter", leagueId: DEMO_KIDS_LEAGUE_ID, startsOn: "2027-01-01", endsOn: "2027-03-31" });
    expect((await leagues!.loadLeague("saturday-kids-league"))!.seasons.map((one) => one.id)).toContain(made);
    // A season with no nights can move.
    await organize!.updateSeason(made, { name: "Kids winter", leagueId: DEMO_LEAGUE_ID, startsOn: "2027-01-01", endsOn: "2027-03-31" });
    expect((await leagues!.loadLeague("saturday-kids-league"))!.seasons.map((one) => one.id)).not.toContain(made);
    const night = {
      name: "Kids' warm-up",
      format: "casual" as const,
      autoRounds: true,
      accelerated: false,
      seasonId: null,
      leagueId: DEMO_KIDS_LEAGUE_ID,
      location: null,
      address: null,
      startsAt: "2027-01-09T15:00:00.000Z",
      checkinOpensAt: "2027-01-09T14:00:00.000Z",
      checkinClosesAt: "2027-01-09T15:00:00.000Z",
      rounds: 1,
      minutes: 10,
      increment: 0,
      spaces: null,
      spacesGraceMinutes: 5,
      boards: null,
    };
    const casual = await organize!.createNight(night);
    expect((await organize!.loadNight(casual))!.leagueId).toBe(DEMO_KIDS_LEAGUE_ID);
    const swiss = await organize!.createNight({ ...night, name: "Kids night 1", format: "swiss", seasonId: DEMO_KIDS_SEASON_ID, leagueId: DEMO_LEAGUE_ID });
    expect((await organize!.loadNight(swiss))!.leagueId).toBe(DEMO_KIDS_LEAGUE_ID);
  });
});
