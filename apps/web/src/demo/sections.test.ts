// A night in two rating sections in the demo: an organizer splits the demo's night
// on the night form, and the demo pairs, shows and closes it section by section, with the same rules
// code as the edge functions.
import { describe, expect, it } from "vitest";
import { nightStandings, sectionOfPlayer, sectionStandings, sectionsOf } from "../events/events";
import { lastSection } from "../events/season";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID, DEMO_SEASON_ID, demoRating } from "./demo-night";

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

const NOW = new Date();

async function sectionedDemo() {
  const backend = demoBackend(fakeStorage(), 0);
  const { demo, organize, events } = backend;
  demo.signInAs("organizer");
  const room = (await events!.loadTonight(NOW))!.attendees.filter((person) => person.checkedIn).map((person) => person.userId);
  // Split at the second highest rating in the room: the top two in Open, the rest under it.
  const split = [...room].map(demoRating).sort((a, b) => b - a)[1]!;
  const own = (await organize!.loadNight(DEMO_NIGHT_ID))!;
  await organize!.updateNight(DEMO_NIGHT_ID, {
    name: own.name,
    format: "swiss",
    autoRounds: true,
    accelerated: false,
    splitRating: split,
    seasonId: own.seasonId,
    leagueId: own.leagueId ?? null,
    location: own.location,
    address: null,
    startsAt: own.startsAt,
    checkinOpensAt: own.checkinOpensAt,
    checkinClosesAt: own.checkinClosesAt,
    rounds: own.rounds ?? 5,
    minutes: own.timeControl.minutes,
    increment: own.timeControl.increment,
    spaces: null,
    spacesGraceMinutes: 5,
    boards: null,
  });
  return { ...backend, room, split };
}

describe("a night in two sections in the demo", () => {
  it("keeps the split on the night, and says who is in each section before round 1", async () => {
    const { functions, organize, room, split } = await sectionedDemo();
    expect((await organize!.loadNight(DEMO_NIGHT_ID))!.splitRating).toBe(split);
    const status = await functions!.nightStatus(DEMO_NIGHT_ID);
    expect(status.nextBye).toBeNull();
    expect(status.roundRobin).toBeNull();
    const [open, under] = status.sections!;
    expect(open!.label).toBe("Open");
    expect(under!.label).toBe(`Under ${split}`);
    expect([...open!.players, ...under!.players].sort()).toEqual([...room].sort());
    expect(open!.players.every((id) => demoRating(id) >= split)).toBe(true);
    expect(under!.players.every((id) => demoRating(id) < split)).toBe(true);
  });

  it("pairs each section on its own, shows each one's boards and table, and closes with a table for each", async () => {
    const { functions, events, demo } = await sectionedDemo();
    const paired = await functions!.pairRound(DEMO_NIGHT_ID, 1);
    expect(paired.round.boards.every((board) => board.section === 1 || board.section === 2)).toBe(true);
    const tonight = (await events!.loadTonight(NOW))!;
    expect(sectionsOf(tonight)?.map((section) => section.label)).toEqual(["Open", `Under ${tonight.night.splitRating}`]);
    for (const board of tonight.rounds[0]!.boards) {
      expect(sectionOfPlayer(tonight, board.white.userId)).toBe(board.section);
      if (board.black) expect(sectionOfPlayer(tonight, board.black.userId)).toBe(board.section);
    }

    // From round 2 each section pairs its own.
    for (let round = 1; round <= 3; round += 1) {
      demo.playRoundOut();
      demo.playRoundOut();
      if (round < 3) for (const section of [1, 2]) await functions!.pairRound(DEMO_NIGHT_ID, round + 1, { section });
    }
    const played = (await events!.loadTonight(NOW))!;
    const tables = sectionStandings(played)!;
    expect(tables).toHaveLength(2);
    // Each section's table holds only its own players, and together they are the whole night's.
    expect(tables.flatMap((table) => table.rows.map((row) => row.userId)).sort()).toEqual(nightStandings(played).map((row) => row.userId).sort());
    for (const table of tables) {
      for (const row of table.rows) expect(sectionOfPlayer(played, row.userId)).toBe(table.section.number);
    }

    const closed = await functions!.closeNight(DEMO_NIGHT_ID);
    expect(closed.results.every((result) => result.section === 1 || result.section === 2)).toBe(true);
    expect(closed.results.filter((result) => result.place === 1).map((result) => result.section).sort()).toEqual([1, 2]);
    const after = (await events!.loadTonight(NOW))!;
    expect(sectionStandings(after)!.map((table) => table.rows[0]!.place)).toEqual([1, 1]);

    // The season's table says which section each of tonight's players played in, as their last night.
    const season = (await events!.loadSeason(DEMO_SEASON_ID))!;
    const labels = new Map(sectionsOf(after)!.map((section) => [section.number, section.label]));
    for (const result of closed.results) {
      const standing = season.standings.find((row) => row.userId === result.userId)!;
      expect(lastSection(standing)).toBe(labels.get(result.section!));
    }
  });

  it("pairs a section's next round while the other is still playing, and takes it back on its own", async () => {
    const { functions, events, demo } = await sectionedDemo();
    await functions!.pairRound(DEMO_NIGHT_ID, 1);
    // The demo bar plays the section furthest behind first: Open, then Under.
    demo.playRoundOut();
    const status = await functions!.nightStatus(DEMO_NIGHT_ID);
    expect(status.canPair).toBe(false);
    expect(status.blockers).toEqual([{ kind: "paired-by-section" }]);
    expect(status.sections!.map((section) => [section.roundsPaired, section.nextRound, section.canPair])).toEqual([
      [1, 2, true],
      [1, 2, false],
    ]);
    await expect(functions!.pairRound(DEMO_NIGHT_ID, 2)).rejects.toMatchObject({ code: "cannot-pair" });
    await expect(functions!.pairRound(DEMO_NIGHT_ID, 2, { section: 2 })).rejects.toMatchObject({ code: "cannot-pair" });
    const open2 = await functions!.pairRound(DEMO_NIGHT_ID, 2, { section: 1 });
    expect(open2.round.section).toBe(1);
    expect(open2.round.boards.every((board) => board.section === 1)).toBe(true);
    expect(open2.round.boards[0]!.board).toBe(1);

    const tonight = (await events!.loadTonight(NOW))!;
    expect(tonight.rounds.map((round) => round.number)).toEqual([1, 2]);
    expect(tonight.rounds[1]!.boards.every((board) => board.section === 1)).toBe(true);

    await expect(functions!.unpairRound(DEMO_NIGHT_ID, 1)).rejects.toMatchObject({ code: "wrong-round" });
    await expect(functions!.unpairRound(DEMO_NIGHT_ID, 2)).rejects.toMatchObject({ code: "bad-request" });
    expect(await functions!.unpairRound(DEMO_NIGHT_ID, 2, 1)).toEqual({ eventId: DEMO_NIGHT_ID, round: 2, deleted: true, section: 1 });
  });

  it("says in a player's game history which section they played tonight in", async () => {
    const { functions, events, demo, profiles } = await sectionedDemo();
    await functions!.pairRound(DEMO_NIGHT_ID, 1);
    demo.playRoundOut();
    const tonight = (await events!.loadTonight(NOW))!;
    const labels = new Map(sectionsOf(tonight)!.map((section) => [section.number, section.label]));
    let checked = 0;
    for (const role of ["player", "organizer"] as const) {
      demo.signInAs(role);
      const page = await profiles!.loadHistory({ season: null, from: null, to: null, page: 1 });
      const tonights = page.games.filter((game) => game.night.id === tonight.night.id);
      const theirs = tonight.rounds[0]!.boards.find((board) => tonights.some((game) => game.gameId === board.gameId));
      if (!theirs) continue;
      expect(tonights.map((game) => game.section)).toEqual(tonights.map(() => labels.get(theirs.section!)));
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
    // A night of one section names none.
    const past = (await profiles!.loadHistory({ season: null, from: null, to: null, page: 1 })).games.filter((game) => game.night.id !== tonight.night.id);
    expect(past.every((game) => game.section === undefined)).toBe(true);
  });

  it("refuses a round robin on a night in sections", async () => {
    const { functions } = await sectionedDemo();
    await expect(functions!.pairRound(DEMO_NIGHT_ID, 1, { roundRobin: true })).rejects.toMatchObject({ code: "cannot-pair" });
  });
});
