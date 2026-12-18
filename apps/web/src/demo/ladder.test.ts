// The demo's Ladder: the demo bar makes tonight a seated Ladder night of the
// Ladder season, and seat-quads, its undo and close-night work in the tab with the rules' own code.
import { FunctionError } from "../functions/functions";
import { closedQuads, quadOf, yourLadderGame } from "../ladder/ladder";
import { demoBackend } from "./demo";
import { DEMO_NIGHT_ID, DEMO_SEASON_ID } from "./demo-night";
import { DEMO_LADDER_PAST_NIGHT_ID, DEMO_LADDER_SEASON_ID } from "./ladder";
import { playPastNightsFirst } from "./past-nights-first";
import { PEOPLE } from "./personas";

playPastNightsFirst();

function fakeStorage() {
  const items = new Map<string, string>();
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

/** No pauses, the organizer looking, and tonight a Ladder night. */
function ladderOn() {
  const backend = demoBackend(fakeStorage(), 0);
  backend.demo.signInAs("organizer");
  backend.demo.setLadder(true);
  return { ...backend, events: backend.events!, functions: backend.functions!, organize: backend.organize! };
}

/** Every game of the night reported, round by round, as the room and an organizer would. */
function playEverything(backend: ReturnType<typeof ladderOn>) {
  for (let guard = 0; guard < 10 && backend.demo.get().roundToPlay !== null; guard++) backend.demo.playRoundOut();
}

describe("the demo's Ladder night", () => {
  it("is a seated Ladder night of the Ladder season, with everyone who signed up in a quad", async () => {
    const { events, functions, demo, organize } = ladderOn();
    expect(demo.get().ladder).toBe(true);
    const tonight = (await events.loadTonight(new Date()))!;
    expect(tonight.night.format).toBe("ladder");
    expect(tonight.night.name).toBe("Ladder night 2");
    const quads = tonight.quads!;
    expect(quads.flatMap((quad) => quad.players)).toHaveLength(20);
    expect(quads[0]!.label).toBe("Quad 1");
    // Every game is there at once, each in its quad, and the player persona has one.
    expect(tonight.rounds.every((round) => round.boards.every((board) => board.quad !== undefined))).toBe(true);
    expect(quadOf(tonight, PEOPLE.player.id)).not.toBeNull();
    expect(yourLadderGame(tonight, PEOPLE.player.id)?.round).toBe(1);
    const status = await functions.nightStatus(DEMO_NIGHT_ID);
    expect(status.ladder?.seated).toBe(true);
    expect(status.ladder?.canUnseat).toBe(true);
    expect(status.ladder?.quads).toHaveLength(quads.length);
    expect((await organize.loadNight(DEMO_NIGHT_ID))?.seasonId).toBe(DEMO_LADDER_SEASON_ID);
    const seasons = await events.loadSeasons();
    expect(seasons.find((season) => season.id === DEMO_LADDER_SEASON_ID)?.format).toBe("ladder");
  });

  it("takes the seating back and seats it again, from who is checked in", async () => {
    const { events, functions } = ladderOn();
    await expect(functions.unseatQuads!(DEMO_NIGHT_ID)).resolves.toEqual({ eventId: DEMO_NIGHT_ID, deleted: true });
    expect((await events.loadTonight(new Date()))!.rounds).toEqual([]);
    const before = (await functions.nightStatus(DEMO_NIGHT_ID)).ladder!;
    expect(before.seated).toBe(false);
    expect(before.canSeat).toBe(true);
    expect(before.ifSeatedNow?.flat()).toHaveLength(20);
    await expect(functions.unseatQuads!(DEMO_NIGHT_ID)).resolves.toEqual({ eventId: DEMO_NIGHT_ID, deleted: false });
    const seated = await functions.seatQuads!(DEMO_NIGHT_ID);
    expect(seated.created).toBe(true);
    expect(seated.quads.map((quad) => quad.players)).toEqual(before.ifSeatedNow);
    // Asked again: the same quads, nothing changed.
    expect((await functions.seatQuads!(DEMO_NIGHT_ID)).created).toBe(false);
  });

  it("keeps the seating once somebody has played, and won't close before every game is in", async () => {
    const { functions, demo } = ladderOn();
    demo.playRoundOut();
    const refused = await functions.unseatQuads!(DEMO_NIGHT_ID).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(FunctionError);
    expect((refused as FunctionError).code).toBe("cannot-unseat");
    expect((refused as FunctionError).details.games?.length).toBeGreaterThan(0);
    const early = await functions.closeLadderNight!(DEMO_NIGHT_ID, []).catch((error: unknown) => error);
    expect((early as FunctionError).code).toBe("cannot-close");
  });

  it("closes once every game is in: the quads ranked, the ladder moved, and the season's table", async () => {
    const backend = ladderOn();
    const { events, functions, demo } = backend;
    playEverything(backend);
    const status = (await functions.nightStatus(DEMO_NIGHT_ID)).ladder!;
    // Any quad tied for first is given its armageddon winner, as the organizer's page sends it.
    const armageddon = status.quads.filter((quad) => quad.table.needsPick).map((quad) => ({ quad: quad.number, winner: quad.table.tied[0]! }));
    const closed = await functions.closeLadderNight!(DEMO_NIGHT_ID, armageddon);
    expect(closed.closed).toBe(true);
    expect(closed.results).toHaveLength(20);
    expect(closed.ladder.map((place) => place.rank)).toEqual(closed.ladder.map((_, index) => index + 1));
    expect(demo.get().canClose).toBe(false);
    // Asked again: the same table, nothing changed.
    expect((await functions.closeLadderNight!(DEMO_NIGHT_ID, [])).closed).toBe(false);
    expect((await events.loadTonight(new Date()))!.night.status).toBe("closed");

    const ladder = (await events.loadLadder!(DEMO_LADDER_SEASON_ID))!;
    expect(ladder.lastNight?.name).toBe("Ladder night 2");
    expect(ladder.rows.some((row) => row.move === "up")).toBe(true);
    expect(ladder.rows.some((row) => row.move === "new")).toBe(true);
    const season = (await events.loadSeason(DEMO_LADDER_SEASON_ID))!;
    expect(season.season.format).toBe("ladder");
    expect(season.standings.find((row) => row.userId === PEOPLE.player.id)?.nightsPlayed).toBe(1);
    // Season 1 does not count tonight while it is a Ladder night.
    const swiss = (await events.loadSeason(DEMO_SEASON_ID))!;
    expect(swiss.standings.every((row) => row.nights.every((night) => night.eventId !== DEMO_NIGHT_ID))).toBe(true);
  });

  it("shows the first night's ladder before tonight closes: who moved, and everyone else in their first week", async () => {
    const { events } = ladderOn();
    const ladder = (await events.loadLadder!(DEMO_LADDER_SEASON_ID))!;
    expect(ladder.lastNight?.name).toBe("Ladder night 1");
    // Tonight's newcomers are on it from the seating, with the sixteen from the first night.
    expect(ladder.rows).toHaveLength(20);
    // Sixteen played the first night: four quads, so three moved up, three down, and the other ten are in their first week, not new.
    expect(ladder.rows.filter((row) => row.move === "up")).toHaveLength(3);
    expect(ladder.rows.filter((row) => row.move === "down")).toHaveLength(3);
    expect(ladder.rows.filter((row) => row.move === "first")).toHaveLength(10);
    expect(ladder.rows.filter((row) => row.move === "new")).toHaveLength(0);
    await expect(events.loadLadder!(DEMO_SEASON_ID)).resolves.toBeNull();
  });

  it("opens the first night's page quad by quad, and lists it with the past nights", async () => {
    const { events } = ladderOn();
    const past = (await events.loadNight(DEMO_LADDER_PAST_NIGHT_ID))!;
    expect(past.night).toMatchObject({ name: "Ladder night 1", status: "closed", format: "ladder" });
    expect(past.quads).toHaveLength(4);
    expect(past.final).toHaveLength(16);
    expect(past.final!.every((row) => row.section !== undefined)).toBe(true);
    // Every quad's games are on it, each marked with its quad.
    expect(past.rounds.flatMap((round) => round.boards)).toHaveLength(24);
    expect(past.rounds.every((round) => round.boards.every((board) => board.quad !== undefined && board.status === "final"))).toBe(true);
    const quads = closedQuads(past);
    expect(quads.map((quad) => quad.rows.length)).toEqual([4, 4, 4, 4]);
    expect(quads.flatMap((quad) => quad.rows.filter((row) => row.move !== null))).toHaveLength(6);
    expect((await events.loadPastNights()).map((night) => night.name)).toContain("Ladder night 1");
  });

  it("rates the first night's games, so a first-night player's rating moved by them", async () => {
    const backend = ladderOn();
    const firstNighter = "a0000000-0000-4000-8000-000000000001";
    const on = await backend.profiles!.loadRating(firstNighter);
    expect(on.recent.some((game) => game.night.id === DEMO_LADDER_PAST_NIGHT_ID)).toBe(true);
    backend.demo.setLadder(false);
    const off = await backend.profiles!.loadRating(firstNighter);
    expect(off.recent.some((game) => game.night.id === DEMO_LADDER_PAST_NIGHT_ID)).toBe(false);
    expect(on.gamesPlayed).toBe(off.gamesPlayed + 3);
  });

  it("shows tonight's results quad by quad once it closes", async () => {
    const backend = ladderOn();
    playEverything(backend);
    const status = (await backend.functions.nightStatus(DEMO_NIGHT_ID)).ladder!;
    const armageddon = status.quads.filter((quad) => quad.table.needsPick).map((quad) => ({ quad: quad.number, winner: quad.table.tied[0]! }));
    await backend.functions.closeLadderNight!(DEMO_NIGHT_ID, armageddon);
    const tonight = (await backend.events.loadTonight(new Date()))!;
    expect(closedQuads(tonight).flatMap((quad) => quad.rows)).toHaveLength(20);
  });

  it("goes back to a Swiss night of Season 1", async () => {
    const { events, demo, organize } = ladderOn();
    demo.setLadder(false);
    const tonight = (await events.loadTonight(new Date()))!;
    expect(tonight.night.format).toBe("swiss");
    expect(tonight.rounds).toEqual([]);
    expect(tonight).not.toHaveProperty("quads");
    expect((await organize.loadNight(DEMO_NIGHT_ID))?.seasonId).toBe(DEMO_SEASON_ID);
    await expect(events.loadLadder!(DEMO_LADDER_SEASON_ID)).resolves.toBeNull();
  });
});
