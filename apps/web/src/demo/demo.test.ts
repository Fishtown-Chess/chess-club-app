import { pairCasualNight, pairSwissRound } from "@fscc/rules";
import { checkNight, draftOfNight, StaleError, type OrganizerStore } from "../organize/organize";
import { SignInError, type Session } from "../auth/auth";
import {
  type Board,
  CheckInKeptError,
  ClaimTooSoonError,
  type EventStore,
  GameChangedError,
  nightStandings,
  RoomTapRefusedError,
  timeOddsOn,
  type Tonight,
} from "../events/events";
import { seatOf } from "../routes/find-a-game";
import { PEOPLE } from "./personas";
import { nightsUnderWay, seasonPlaces } from "../events/season";
import { isDefaultName } from "../profile/profile";
import { NameTakenError } from "../profile/profile";
import { FunctionError } from "../functions/functions";
import { demoBackend } from "./demo";
import { DEMO_LEAGUE_ID, DEMO_NIGHT_ID, DEMO_PAST_NIGHT_ID, DEMO_SEASON_ID, demoRating } from "./demo-night";
import { DEMO_LAST_SEASON_ID } from "./last-season";
import { playPastNightsFirst } from "./past-nights-first";

playPastNightsFirst();

function fakeStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    items,
  };
}

/** No pauses: the tests are not looking at "Sending" on a button. */
const demoOn = (storage = fakeStorage()) => ({ ...demoBackend(storage, 0), storage });

/** Six minutes on, past when a player's no-show claim opens after pairing: the clock alone moves. */
function afterTheBreak() {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 6 * 60_000 });
}
afterEach(() => vi.useRealTimers());

/** The demo night's form saved with a format and its round settings, the rest as it is. */
async function saveNight(organize: NonNullable<ReturnType<typeof demoOn>["organize"]>, part: { format: "swiss" | "casual"; autoRounds?: boolean; accelerated?: boolean }) {
  const own = (await organize.loadNight(DEMO_NIGHT_ID))!;
  await organize.updateNight(DEMO_NIGHT_ID, {
    name: own.name,
    format: part.format,
    autoRounds: part.autoRounds ?? true,
    accelerated: part.accelerated ?? false,
    seasonId: part.format === "casual" ? null : own.seasonId,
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
}

describe("the demo backend", () => {
  it("starts signed out, with Google on and no link waiting", async () => {
    const { source, signIn, demo } = demoOn();
    await expect(source.load()).resolves.toBeNull();
    await expect(signIn!.googleAvailable()).resolves.toBe(true);
    // Five are in the room, so round 1 can be paired from the demo bar.
    expect(demo.get()).toEqual({
      signedInAs: null,
      googleOn: true,
      linkWaitingFor: null,
      codeWaiting: null,
      night: "open",
      // A Swiss night until the demo bar makes it a Ladder night.
      ladder: false,
      casual: false,
      casualCanStart: false,
      lateArrival: null,
      boards: null,
      boardsCanChange: false,
      canWantAGame: false,
      canEndAGame: false,
      nextRound: 1,
      roundToPlay: null,
      roomCanReport: false,
      canClose: false,
      opponent: null,
      canAskAboutTerms: false,
      suspension: null,
      // The demo's night is full, until the demo bar changes its limit.
      spaces: 20,
      canTakeMyRole: false,
    });
  });

  it("holds a sign-in link until someone opens it, then signs in a newcomer with that address", async () => {
    const { source, signIn, demo } = demoOn();
    const seen: (Session | null)[] = [];
    source.subscribe((session) => seen.push(session));

    await signIn!.sendMagicLink("rosa@example.com");
    expect(demo.get().linkWaitingFor).toBe("rosa@example.com");
    expect(seen).toEqual([]); // asking for a link signs nobody in

    demo.openEmailLink();
    expect(demo.get()).toMatchObject({ signedInAs: "new", linkWaitingFor: null });
    expect(seen).toHaveLength(1);
    const session = seen[0]!;
    expect(session.user.email).toBe("rosa@example.com");
    expect(session.roles).toEqual(["player"]);
    // The newcomer is on the database's made-up name, so the app sends them to /me.
    expect(isDefaultName(session.profile!.displayName, session.user.id)).toBe(true);
  });

  it("signs the newcomer in with the code from the pretend email", async () => {
    const { source, signIn, demo } = demoOn();
    const seen: (Session | null)[] = [];
    source.subscribe((session) => seen.push(session));
    await signIn!.sendMagicLink("rosa@example.com");
    const code = demo.get().codeWaiting!;
    expect(code).toMatch(/^\d{6}$/);

    await signIn!.verifyEmailCode("rosa@example.com", code);
    expect(demo.get()).toMatchObject({ signedInAs: "new", linkWaitingFor: null, codeWaiting: null });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.user.email).toBe("rosa@example.com");
  });

  it("turns down a wrong code, a code for another address and a code from an older email", async () => {
    const { signIn, demo } = demoOn();
    await signIn!.sendMagicLink("rosa@example.com");
    const first = demo.get().codeWaiting!;
    const wrong = first === "000000" ? "000001" : "000000";
    await expect(signIn!.verifyEmailCode("rosa@example.com", wrong)).rejects.toMatchObject({ problem: "wrong-code" });
    await expect(signIn!.verifyEmailCode("sam@example.com", first)).rejects.toMatchObject({ problem: "wrong-code" });

    // A new email replaces the code in the last one, as on the Auth server.
    do await signIn!.sendMagicLink("rosa@example.com");
    while (demo.get().codeWaiting === first);
    await expect(signIn!.verifyEmailCode("rosa@example.com", first)).rejects.toBeInstanceOf(SignInError);
    expect(demo.get().signedInAs).toBeNull();
  });

  it("does nothing when asked to open a link nobody asked for", () => {
    const { source, demo } = demoOn();
    const seen: (Session | null)[] = [];
    source.subscribe((session) => seen.push(session));
    demo.openEmailLink();
    expect(seen).toEqual([]);
    expect(demo.get().signedInAs).toBeNull();
  });

  // The newcomer sees no other member until they check in; a member always does.
  it("says the newcomer is new here until they check in, and a member never is", async () => {
    const { source, events, demo } = demoOn();
    demo.signInAs("new");
    const fresh = (await source.load())!;
    expect(fresh.newHere).toBe(true);
    // Check-in is open: 6:30 PM in Rookwood on the demo's Thursday.
    const NOW = new Date("2026-11-19T23:30:00Z");
    // The night's numbers are there for them, in place of the names.
    await expect(events!.loadTonight(NOW)).resolves.toMatchObject({ counts: { coming: expect.any(Number) as number } });
    // The demo's night has a limit and is full; with none, a walk-in checks straight in.
    demo.setSpaces(null);
    await events!.checkIn("night", fresh.user.id);
    await expect(source.refresh()).resolves.not.toHaveProperty("newHere");
    demo.signInAs("player");
    await expect(source.load()).resolves.not.toHaveProperty("newHere");
  });

  it("saves a profile and shows the new name at the next refresh", async () => {
    const { source, signIn, profiles, demo } = demoOn();
    await signIn!.sendMagicLink("rosa@example.com");
    demo.openEmailLink();
    const { user } = (await source.load())!;

    await profiles!.save(user.id, { displayName: "Rosa Rookie", rating: 1432, ratingSource: "lichess_rapid", ratingHidden: false });
    await expect(source.refresh()).resolves.toMatchObject({ profile: { displayName: "Rosa Rookie" } });
    // Saving it is what confirms it.
    await expect(profiles!.load(user.id)).resolves.toEqual({
      displayName: "Rosa Rookie",
      rating: 1432,
      ratingSource: "lichess_rapid",
      ratingHidden: false,
      confirmed: true,
    });
  });

  it("starts the newcomer afresh each time a link is opened", async () => {
    const { source, signIn, profiles, demo } = demoOn();
    await signIn!.sendMagicLink("rosa@example.com");
    demo.openEmailLink();
    const { user } = (await source.load())!;
    await profiles!.save(user.id, { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false });

    await signIn!.sendMagicLink("sam@example.com");
    demo.openEmailLink();
    const again = (await source.load())!;
    expect(again.user.email).toBe("sam@example.com");
    expect(isDefaultName(again.profile!.displayName, again.user.id)).toBe(true);
  });

  it.each([
    ["player", "Ellie Park", ["player"]],
    ["organizer", "Priya Raman", ["organizer"]],
    ["admin", "Marcus Bell", ["admin"]],
  ] as const)("can be looked at as the %s", async (person, name, roles) => {
    const { source, demo } = demoOn();
    const seen: (Session | null)[] = [];
    source.subscribe((session) => seen.push(session));
    demo.signInAs(person);
    expect(seen.at(-1)).toMatchObject({ profile: { displayName: name }, roles });
    await expect(source.load()).resolves.toMatchObject({ profile: { displayName: name } });
  });

  it("signs out, from the app or from the demo bar", async () => {
    const { source, demo } = demoOn();
    const seen: (Session | null)[] = [];
    source.subscribe((session) => seen.push(session));
    demo.signInAs("admin");
    await source.signOut();
    demo.signInAs("player");
    demo.signInAs(null);
    expect(seen.map((session) => session?.profile?.displayName ?? null)).toEqual(["Marcus Bell", null, "Ellie Park", null]);
  });

  it("signs up a new account with a name from Google when Google is pressed, without leaving the page", async () => {
    const { source, signIn, demo } = demoOn();
    await signIn!.signInWithGoogle();
    expect(demo.get().signedInAs).toBe("google");
    const session = (await source.load())!;
    expect(session.profile).toEqual({ displayName: "Gina Okafor", confirmed: false, termsVersion: null });
    expect(isDefaultName(session.profile!.displayName, session.user.id)).toBe(false);
  });

  it("refuses a name another member already goes by, whatever the capitals, as the real store does", async () => {
    const { source, signIn, profiles } = demoOn();
    await signIn!.signInWithGoogle();
    const { user } = (await source.load())!;
    // Jamal Carter is one of the seed's players.
    await expect(profiles!.save(user.id, { displayName: "jamal  CARTER", rating: null, ratingSource: null, ratingHidden: false })).rejects.toThrow(
      "Another member already goes by that name",
    );
    await expect(profiles!.load(user.id)).resolves.toMatchObject({ displayName: "Gina Okafor", confirmed: false });
    // Her own name, and it stays hers on a second save.
    await profiles!.save(user.id, { displayName: "Gina Okafor", rating: null, ratingSource: null, ratingHidden: false });
    await profiles!.save(user.id, { displayName: "Gina Okafor", rating: 900, ratingSource: "other", ratingHidden: false });
    await expect(profiles!.load(user.id)).resolves.toMatchObject({ rating: 900, confirmed: true });
  });

  it("confirms a profile when the player saves it, as the database does, and not before", async () => {
    const { source, signIn, profiles } = demoOn();
    await signIn!.signInWithGoogle();
    const { user } = (await source.load())!;
    await expect(profiles!.load(user.id)).resolves.toMatchObject({ displayName: "Gina Okafor", confirmed: false });

    await profiles!.save(user.id, { displayName: "Gina Okafor", rating: null, ratingSource: null, ratingHidden: false });
    await expect(profiles!.load(user.id)).resolves.toMatchObject({ confirmed: true });
    await expect(source.refresh()).resolves.toMatchObject({ profile: { displayName: "Gina Okafor", confirmed: true } });
  });

  it("makes every press of Google a first sign-up again", async () => {
    const { source, signIn, profiles } = demoOn();
    await signIn!.signInWithGoogle();
    const { user } = (await source.load())!;
    await profiles!.save(user.id, { displayName: "Gina O", rating: 900, ratingSource: "other", ratingHidden: false });
    await source.signOut();

    await signIn!.signInWithGoogle();
    await expect(source.load()).resolves.toMatchObject({ profile: { displayName: "Gina Okafor", confirmed: false } });
  });

  // The profile shows both: the newcomer's outside rating is a field, Ellie's a line once she has played.
  it("has Ellie with rated games behind her, and keeps her outside rating through a save that leaves it out", async () => {
    const { source, profiles, demo } = demoOn();
    demo.signInAs("player");
    const { user } = (await source.load())!;
    expect((await profiles!.loadRating(user.id)).gamesPlayed).toBeGreaterThan(0);
    await profiles!.save(user.id, { displayName: "Ellie P.", ratingHidden: true });
    await expect(profiles!.load(user.id)).resolves.toMatchObject({ displayName: "Ellie P.", rating: 1180, ratingSource: "lichess_rapid" });
  });

  it("has the seeded people already confirmed, and the email newcomer not", async () => {
    const { source, demo } = demoOn();
    for (const person of ["player", "organizer", "admin"] as const) {
      demo.signInAs(person);
      expect((await source.load())?.profile?.confirmed).toBe(true);
    }
    demo.signInAs("new");
    expect((await source.load())?.profile?.confirmed).toBe(false);
  });

  it("can have Google switched off", async () => {
    const { signIn, demo } = demoOn();
    demo.setGoogle(false);
    await expect(signIn!.googleAvailable()).resolves.toBe(false);
    await expect(signIn!.signInWithGoogle()).rejects.toBeInstanceOf(SignInError);
  });

  it("tells the demo bar when anything changes, until it stops listening", async () => {
    const { signIn, demo } = demoOn();
    const changed = vi.fn();
    const stop = demo.subscribe(changed);
    await signIn!.sendMagicLink("rosa@example.com");
    demo.openEmailLink();
    demo.setGoogle(false);
    expect(changed).toHaveBeenCalledTimes(3);
    stop();
    demo.signInAs(null);
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it("stops telling the app about the session once it unsubscribes", () => {
    const { source, demo } = demoOn();
    const seen: (Session | null)[] = [];
    source.subscribe((session) => seen.push(session))();
    demo.signInAs("admin");
    expect(seen).toEqual([]);
  });

  it("remembers who was signed in, their saved profile and the Google switch across a reload", async () => {
    const first = demoOn();
    await first.signIn!.sendMagicLink("rosa@example.com");
    first.demo.openEmailLink();
    const { user } = (await first.source.load())!;
    await first.profiles!.save(user.id, { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false });
    first.demo.setGoogle(false);

    const reloaded = demoOn(first.storage);
    await expect(reloaded.source.load()).resolves.toMatchObject({
      user: { email: "rosa@example.com" },
      profile: { displayName: "Rosa Rookie" },
    });
    expect(reloaded.demo.get().googleOn).toBe(false);
  });

  it("starts again when what it remembered cannot be read", async () => {
    const { source, demo } = demoOn(fakeStorage({ "fscc-demo": "{not json" }));
    await expect(source.load()).resolves.toBeNull();
    expect(demo.get().googleOn).toBe(true);
  });

  it("refuses to load a profile for someone who is not in the demo", async () => {
    const { profiles } = demoOn();
    await expect(profiles!.load("nobody")).rejects.toThrow("No such demo player");
  });

  describe("the made-up night", () => {
    const NOW = new Date("2026-11-19T23:30:00Z");

    it("has check-in open to begin with, with the seed's twenty coming and five already here", async () => {
      const { events } = demoOn();
      const tonight = (await events!.loadTonight(NOW))!;
      expect(tonight.night).toMatchObject({ name: "Swiss night 4", status: "open", rounds: 5, location: "The back room" });
      expect(Date.parse(tonight.night.checkinOpensAt)).toBeLessThan(NOW.getTime());
      expect(Date.parse(tonight.night.checkinClosesAt)).toBeGreaterThan(NOW.getTime());
      expect(tonight.attendees).toHaveLength(20);
      expect(tonight.attendees.filter((person) => person.checkedIn).map((person) => person.displayName)).toEqual([
        "Dmitri Volkov",
        "Jamal Carter",
        "Marcus Bell",
        "Owen Fitzgerald",
        "Priya Raman",
      ]);
      // By name, as the real store returns them.
      expect(tonight.attendees.map((p) => p.displayName)).toEqual([...tonight.attendees.map((p) => p.displayName)].sort());
    });

    it("gives a report three minutes to be answered, as the database gives a Swiss night", async () => {
      const { events } = demoOn();
      // What the home screen tells a player whose opponent has reported: it stands after this long.
      expect((await events!.loadTonight(NOW))!.night.confirmWindowSeconds).toBe(180);
    });

    it("moves the check-in window with the demo bar, and tells the screen to look again", async () => {
      const { events, demo } = demoOn();
      const changed = vi.fn();
      const off = events!.onChange!(changed);

      demo.setNight("before");
      expect(changed).toHaveBeenCalledOnce();
      expect(demo.get().night).toBe("before");
      const before = (await events!.loadTonight(NOW))!;
      expect(Date.parse(before.night.checkinOpensAt)).toBeGreaterThan(NOW.getTime());
      expect(before.attendees.some((person) => person.checkedIn)).toBe(false);

      demo.setNight("closed");
      const closed = (await events!.loadTonight(NOW))!;
      expect(Date.parse(closed.night.checkinClosesAt)).toBeLessThan(NOW.getTime());
      expect(closed.night.status).toBe("open");

      demo.setNight("cancelled");
      expect((await events!.loadTonight(NOW))!.night.status).toBe("cancelled");

      demo.setNight("none");
      await expect(events!.loadTonight(NOW)).resolves.toBeNull();

      off();
      demo.setNight("open");
      expect(changed).toHaveBeenCalledTimes(4);
    });

    it("lets the seeded player check in and undo it, and remembers across a reload", async () => {
      const first = demoOn();
      first.demo.signInAs("player");
      const { user } = (await first.source.load())!;
      const mine = async (events = first.events!) =>
        (await events.loadTonight(NOW))!.attendees.find((person) => person.userId === user.id);
      // Ellie is one of the seed's twenty: coming, not here yet.
      await expect(mine()).resolves.toMatchObject({ displayName: "Ellie Park", signedUp: true, checkedIn: false });

      await first.events!.checkIn("night", user.id);
      await expect(mine()).resolves.toMatchObject({ checkedIn: true });

      const reloaded = demoOn(first.storage);
      await expect(mine(reloaded.events!)).resolves.toMatchObject({ checkedIn: true });

      await reloaded.events!.undoCheckIn("night", user.id);
      await reloaded.events!.withdraw("night", user.id);
      // Not coming and not here: off the list altogether.
      await expect(mine(reloaded.events!)).resolves.toBeUndefined();
    });

    it("adds a newcomer who was never on the list, under the name they chose", async () => {
      const { events, signIn, demo, source, profiles, organize } = demoOn();
      await signIn!.sendMagicLink("rosa@example.com");
      demo.openEmailLink();
      const { user } = (await source.load())!;
      await profiles!.save(user.id, { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false });
      expect((await events!.loadTonight(NOW))!.attendees).toHaveLength(20);

      // The demo's night is full: saying they're coming puts them at the back of the waitlist.
      await events!.signUp("night", user.id);
      expect((await events!.loadTonight(NOW))!.spaces?.waiting.at(-1)).toEqual({ userId: user.id, displayName: "Rosa Rookie", rating: 400 });
      // With the limit cleared by an organizer there is room for everyone, and they are coming.
      demo.signInAs("organizer");
      const own = (await organize!.loadNight(DEMO_NIGHT_ID))!;
      await organize!.updateNight(DEMO_NIGHT_ID, {
        name: own.name,
        format: "swiss",
        autoRounds: true,
        accelerated: false,
        seasonId: own.seasonId,
        leagueId: own.leagueId ?? null,
        location: own.location,
        address: own.address ?? null,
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
      const tonight = (await events!.loadTonight(NOW))!;
      expect(tonight).not.toHaveProperty("spaces");
      // A new limit is no change its calendar entry shows.
      expect(tonight.night.sequence).toBe(0);
      expect(tonight.attendees).toHaveLength(24);
      expect(tonight.attendees.find((person) => person.userId === user.id)).toEqual({
        userId: user.id,
        displayName: "Rosa Rookie",
        // A newcomer with no outside rating starts at 400, and has played nothing yet.
        rating: 400,
        signedUp: true,
        // They waited for it.
        movedIn: true,
        checkedIn: false,
        // So the organizer's list marks them, to ask before round 1.
        ratingGiven: false,
        leftAfterRound: null,
      });
    });

    it("has Owen Fitzgerald leave once round 1 is played out, his game standing", async () => {
      const { events, demo } = demoOn();
      demo.signInAs("organizer");
      demo.setNight("open");
      demo.pairNextRound();
      demo.playRoundOut();
      const tonight = (await events!.loadTonight(NOW))!;
      const owen = tonight.attendees.find((person) => person.displayName === "Owen Fitzgerald");
      expect(owen).toMatchObject({ checkedIn: false, leftAfterRound: 1 });
      expect(tonight.rounds[0]!.boards.some((board) => board.white.displayName === "Owen Fitzgerald" || board.black?.displayName === "Owen Fitzgerald")).toBe(true);
      demo.pairNextRound();
      const round2 = (await events!.loadTonight(NOW))!.rounds[1]!;
      expect(round2.boards.some((board) => board.white.displayName === "Owen Fitzgerald" || board.black?.displayName === "Owen Fitzgerald")).toBe(false);
    });

    it("suggests time odds on a board once the organizer checks the room in", async () => {
      const { events, demo } = demoOn();
      demo.signInAs("organizer");
      demo.setNight("open");
      const before = (await events!.loadTonight(NOW))!;
      for (const person of before.attendees) if (!person.checkedIn) await events!.checkIn(before.night.id, person.userId);
      demo.pairNextRound();
      const tonight = (await events!.loadTonight(NOW))!;
      const suggested = tonight.rounds[0]!.boards.filter((board) => timeOddsOn(tonight.night, board) !== null);
      // Owen Fitzgerald against Sam Okafor, both settled, more than 400 apart, Sam under 800.
      expect(suggested.map((board) => [board.white.displayName, board.black?.displayName])).toEqual([["Owen Fitzgerald", "Sam Okafor"]]);
      expect(timeOddsOn(tonight.night, suggested[0]!)).toEqual({ lower: "black", white: 5, black: 10 });
      // Ellie Park hides her rating: her board has none.
      const ellies = tonight.rounds[0]!.boards.find((board) => board.white.displayName === "Ellie Park" || board.black?.displayName === "Ellie Park");
      expect(timeOddsOn(tonight.night, ellies!)).toBeNull();
    });

    it("refuses a check-in outside the window, as the database does", async () => {
      const { events, demo, source } = demoOn();
      demo.signInAs("player");
      const { user } = (await source.load())!;
      demo.setNight("before");
      await expect(events!.checkIn("night", user.id)).rejects.toThrow("Check-in is not open");
      demo.setNight("closed");
      await expect(events!.checkIn("night", user.id)).rejects.toThrow("Check-in is not open");
      await expect(events!.undoCheckIn("night", user.id)).rejects.toThrow("Check-in is not open");
      // Saying you are coming is allowed before the window.
      demo.setNight("before");
      await expect(events!.withdraw("night", user.id)).resolves.toBeUndefined();
    });

    it("shows a seeded person's changed name in the list", async () => {
      const { events, demo, source, profiles } = demoOn();
      demo.signInAs("organizer");
      const { user } = (await source.load())!;
      await profiles!.save(user.id, { displayName: "Priya R.", rating: 1640, ratingSource: "uscf", ratingHidden: false });
      const names = (await events!.loadTonight(NOW))!.attendees.map((person) => person.displayName);
      expect(names).toContain("Priya R.");
      expect(names).not.toContain("Priya Raman");
    });
  });

  describe("the made-up edge functions", () => {
    it("tell an organizer or an admin whether round 1 can be paired, counting who is checked in", async () => {
      const { functions, demo } = demoOn();
      for (const staff of ["organizer", "admin"] as const) {
        demo.signInAs(staff);
        await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toEqual({
          eventId: DEMO_NIGHT_ID,
          name: "Swiss night 4",
          status: "open",
          format: "swiss",
          rounds: 5,
          roundsPaired: 0,
          nextRound: 1,
          checkedIn: 5,
          canPair: true,
          blockers: [],
          // Five in the room: the lowest rated, Owen Fitzgerald, would sit out.
          nextBye: "a0000000-0000-4000-8000-000000000009",
          // Five fit a round robin in five rounds, where the top seed, Marcus Bell, sits out first.
          roundRobin: { state: "offered", players: 5, rounds: 5, bye: "a0000000-0000-4000-8000-000000000001" },
          // Nobody has asked to sit a round out.
          byeRequests: [],
        });
      }
    });

    it("count a check-in made in the demo", async () => {
      const { functions, events, demo, source } = demoOn();
      demo.signInAs("player");
      const { user } = (await source.load())!;
      await events!.checkIn(DEMO_NIGHT_ID, user.id);
      demo.signInAs("organizer");
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ checkedIn: 6 });
    });

    it("say why round 1 cannot be paired before check-in or on a cancelled night", async () => {
      const { functions, demo } = demoOn();
      demo.signInAs("organizer");
      demo.setNight("before");
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        canPair: false,
        blockers: [{ kind: "too-few-players", checkedIn: 0 }],
      });
      demo.setNight("cancelled");
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        canPair: false,
        blockers: [
          { kind: "not-open", status: "cancelled" },
          { kind: "too-few-players", checkedIn: 0 },
        ],
      });
    });

    it("refuse a player, a signed-out visitor and a night that is not there, as the real ones do", async () => {
      const { functions, demo } = demoOn();
      const refusal = (promise: Promise<unknown>) =>
        promise.then(
          () => null,
          (error: unknown) => (error instanceof FunctionError ? error.code : error),
        );
      await expect(refusal(functions!.nightStatus(DEMO_NIGHT_ID))).resolves.toBe("not-signed-in");
      demo.signInAs("player");
      await expect(refusal(functions!.nightStatus(DEMO_NIGHT_ID))).resolves.toBe("not-staff");
      demo.signInAs("organizer");
      await expect(refusal(functions!.nightStatus("c0000000-0000-4000-8000-000000000099"))).resolves.toBe("not-found");
      demo.setNight("none");
      await expect(refusal(functions!.nightStatus(DEMO_NIGHT_ID))).resolves.toBe("not-found");
    });
  });

  describe("pairing in the demo", () => {
    it("pairs round 1 from the room with the rules code, the bye last, and says round 2 must wait", async () => {
      const { functions, demo } = demoOn();
      demo.signInAs("organizer");
      const first = await functions!.pairRound(DEMO_NIGHT_ID, 1);
      expect(first.created).toBe(true);
      expect(first.round.number).toBe(1);
      // Five in the room: two boards and a bye, the bye last.
      expect(first.round.boards.map((board) => [board.board, board.bye])).toEqual([
        [1, false],
        [2, false],
        [3, true],
      ]);
      // Seeded by rating: the top seed, Marcus Bell (1810), plays on board 1.
      const top = "a0000000-0000-4000-8000-000000000001";
      expect([first.round.boards[0]!.whiteId, first.round.boards[0]!.blackId]).toContain(top);
      // The lowest rated, Owen Fitzgerald (1310), sits out with the point.
      expect(first.round.boards[2]!.whiteId).toBe("a0000000-0000-4000-8000-000000000009");

      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        roundsPaired: 1,
        nextRound: 2,
        canPair: false,
        blockers: [{ kind: "unreported", boards: [1, 2] }],
      });
      await expect(functions!.pairRound(DEMO_NIGHT_ID, 1)).resolves.toEqual({ ...first, created: false });
      const refusal = await functions!.pairRound(DEMO_NIGHT_ID, 2).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(FunctionError);
      expect((refusal as FunctionError).code).toBe("cannot-pair");
      expect((refusal as FunctionError).details).toEqual({
        blockers: [{ kind: "unreported", boards: [1, 2] }],
        nextRound: 2,
      });
    });

    it("names the bye before each round, and pairing gives that bye, through all five rounds", async () => {
      const { functions, events, demo } = demoOn();
      demo.signInAs("organizer");
      const byes: string[] = [];
      for (let number = 1; number <= 5; number++) {
        if (number === 2) {
          // Owen leaves once round 1 is played out and Ellie arrives, so the room stays odd.
          demo.signInAs("player");
          await events!.checkIn(DEMO_NIGHT_ID, "a0000000-0000-4000-8000-000000000020");
          demo.signInAs("organizer");
        }
        const before = await functions!.nightStatus(DEMO_NIGHT_ID);
        expect(before).toMatchObject({ nextRound: number, checkedIn: 5, canPair: true });
        const paired = await functions!.pairRound(DEMO_NIGHT_ID, number);
        const bye = paired.round.boards.find((board) => board.bye)?.whiteId;
        expect(before.nextBye).toBe(bye);
        byes.push(bye!);
        await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ canPair: false, nextBye: null });
        demo.playRoundOut();
      }
      expect(new Set(byes).size).toBe(5);
    });

    it("names no bye when the count is even", async () => {
      const { functions, events, demo } = demoOn();
      demo.signInAs("player");
      await events!.checkIn(DEMO_NIGHT_ID, "a0000000-0000-4000-8000-000000000020");
      demo.signInAs("organizer");
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ checkedIn: 6, canPair: true, nextBye: null });
    });

    it("refuses round 2 before round 1, and anyone but staff", async () => {
      const { functions, demo } = demoOn();
      demo.signInAs("admin");
      const wrong = await functions!.pairRound(DEMO_NIGHT_ID, 2).catch((error: unknown) => error);
      expect((wrong as FunctionError).code).toBe("wrong-round");
      expect((wrong as FunctionError).details).toEqual({ nextRound: 1 });
      demo.signInAs("player");
      const player = await functions!.pairRound(DEMO_NIGHT_ID, 1).catch((error: unknown) => error);
      expect((player as FunctionError).code).toBe("not-staff");
      const unpair = await functions!.unpairRound(DEMO_NIGHT_ID, 1).catch((error: unknown) => error);
      expect((unpair as FunctionError).code).toBe("not-staff");
    });

    it("refuses a write about a game whose round was taken back, the way it refuses one about a game that moved on", async () => {
      const { functions, events, demo } = demoOn();
      const ellie = "a0000000-0000-4000-8000-000000000020";
      demo.signInAs("player");
      await events!.checkIn(DEMO_NIGHT_ID, ellie);
      demo.signInAs("organizer");
      await functions!.pairRound(DEMO_NIGHT_ID, 1);
      demo.signInAs("player");
      const paired = (await events!.loadTonight(new Date()))!;
      const game = paired.rounds[0]!.boards.find((board) => board.white.userId === ellie || board.black?.userId === ellie)!;
      const opponent = game.white.userId === ellie ? game.black!.userId : game.white.userId;

      // The organizer takes the round back while Ellie still has her board on screen.
      demo.signInAs("organizer");
      await functions!.unpairRound(DEMO_NIGHT_ID, 1);
      demo.signInAs("player");
      await expect(events!.reportResult(game.gameId, ellie, "1-0")).rejects.toBeInstanceOf(GameChangedError);
      await expect(events!.claimNoShow(game.gameId, ellie, opponent)).rejects.toBeInstanceOf(GameChangedError);
      // The night read again has no such game, which is how the screen knows to say the round was taken back.
      expect((await events!.loadTonight(new Date()))!.rounds).toEqual([]);
    });

    it("takes the round back, pairs a late arrival in, and starts afresh when the evening moves", async () => {
      const { functions, events, demo, source } = demoOn();
      demo.signInAs("organizer");
      await functions!.pairRound(DEMO_NIGHT_ID, 1);
      await expect(functions!.unpairRound(DEMO_NIGHT_ID, 1)).resolves.toEqual({
        eventId: DEMO_NIGHT_ID,
        round: 1,
        deleted: true,
      });
      await expect(functions!.unpairRound(DEMO_NIGHT_ID, 1)).resolves.toMatchObject({ deleted: false });

      // Ellie arrives: six in the room, three boards, no bye.
      demo.signInAs("player");
      const { user } = (await source.load())!;
      await events!.checkIn(DEMO_NIGHT_ID, user.id);
      demo.signInAs("organizer");
      const again = await functions!.pairRound(DEMO_NIGHT_ID, 1);
      expect(again.round.boards).toHaveLength(3);
      expect(again.round.boards.some((board) => board.bye)).toBe(false);
      expect(again.round.boards.flatMap((board) => [board.whiteId, board.blackId])).toContain(user.id);

      demo.setNight("closed");
      demo.setNight("open");
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ roundsPaired: 0, canPair: true });
    });

    // "Send back to no result" works on any round of an open night. Used on round 1 once round 2 is
    // played, it holds round 3 up by the server's rule, in an odd room too, where the status also
    // works out the bye with the pairing code.
    it("holds the next round up for an earlier round's game sent back, and pairs once it is set again", async () => {
      const { functions, events, organize, demo } = demoOn();
      demo.signInAs("organizer");
      const first = await functions!.pairRound(DEMO_NIGHT_ID, 1);
      demo.playRoundOut();
      // Owen leaves once round 1 is played out and Ellie arrives, so the room stays odd.
      demo.signInAs("player");
      await events!.checkIn(DEMO_NIGHT_ID, "a0000000-0000-4000-8000-000000000020");
      demo.signInAs("organizer");
      await functions!.pairRound(DEMO_NIGHT_ID, 2);
      demo.playRoundOut();
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ nextRound: 3, checkedIn: 5, canPair: true });

      const sentBack = first.round.boards[1]!;
      const rounds = async () => (await events!.loadTonight(new Date()))!.rounds;
      const asSeen = (await rounds())[0]!.boards.find((board) => board.gameId === sentBack.gameId)!;
      await organize!.reopenGame(sentBack.gameId, { status: asSeen.status, result: asSeen.result });

      const blockers = [{ kind: "unreported", round: 1, boards: [2] }];
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ nextRound: 3, canPair: false, blockers, nextBye: null });
      const refusal = await functions!.pairRound(DEMO_NIGHT_ID, 3).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(FunctionError);
      expect((refusal as FunctionError).code).toBe("cannot-pair");
      expect((refusal as FunctionError).details).toEqual({ blockers, nextRound: 3 });
      // The demo bar reads the same status: it offers no round to pair, and pairs none.
      expect(demo.get()).toMatchObject({ nextRound: null });
      demo.pairNextRound();
      expect(await rounds()).toHaveLength(2);

      // Set again, it was the last result round 3 waited for: round 3 is paired with it.
      await organize!.setResult(sentBack.gameId, "1-0", { status: "pending", result: null });
      expect((await rounds()).map((round) => round.number)).toEqual([1, 2, 3]);
      const third = await functions!.pairRound(DEMO_NIGHT_ID, 3);
      expect(third.created).toBe(false);
    });

    // The checks are meant to catch everything the rules refuse. A saved night no screen can make,
    // one player on two boards of round 1, gets past them: every game has a result.
    it("answers a pairing the rules refuse in words, as the server does, and still answers the status", async () => {
      const seat = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
      const boards = [
        { board: 1, white: seat(1), black: seat(2), result: "1-0", rematch: false },
        { board: 2, white: seat(1), black: seat(3), result: "0-1", rematch: false },
        { board: 3, white: seat(7), black: seat(9), result: "1-0", rematch: false },
      ];
      const saved = { signedInAs: "organizer", night: "open", rounds: [{ number: 1, boards }] };
      const { functions, events } = demoOn(fakeStorage({ "fscc-demo": JSON.stringify(saved) }));
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

      // Five in the room, so the status works out the bye with the pairing code, which refuses.
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ checkedIn: 5, nextRound: 2, canPair: true, nextBye: null });
      expect(logged).toHaveBeenCalledTimes(1);
      const refusal = await functions!.pairRound(DEMO_NIGHT_ID, 2).catch((error: unknown) => error);
      expect(refusal).toBeInstanceOf(FunctionError);
      expect([(refusal as FunctionError).code, (refusal as FunctionError).message, (refusal as FunctionError).details]).toEqual([
        "cannot-pair",
        "Round 2 cannot be paired: a player is on two boards in an earlier round.",
        { blockers: [], nextRound: 2 },
      ]);
      expect((await events!.loadTonight(new Date()))!.rounds).toHaveLength(1);
    });
  });

  // A round robin for a small room. The demo's room is five, the top five
  // by rating being Marcus Bell (1), Priya Raman (2), Dmitri Volkov (3), Jamal Carter (7) and Owen
  // Fitzgerald (9), so it shows a small-room night as it stands.
  describe("a round robin in the demo", () => {
    const seat = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const ELLIE = seat(20);
    const refusal = (promise: Promise<unknown>) =>
      promise.then(
        () => null,
        (error: unknown) => (error instanceof FunctionError ? [error.code, error.message, error.details] : error),
      );

    it("pairs round 1 from the schedule when the organizer chooses it: the top seed sits out, top plays bottom", async () => {
      const { functions, demo } = demoOn();
      demo.signInAs("organizer");
      const first = await functions!.pairRound(DEMO_NIGHT_ID, 1, { roundRobin: true });
      expect([first.created, first.round.pairing]).toEqual([true, "round_robin"]);
      expect(first.round.boards.map((board) => [board.board, board.whiteId, board.blackId, board.rematch])).toEqual([
        [1, seat(2), seat(9), false],
        [2, seat(7), seat(3), false],
        [3, seat(1), null, false],
      ]);
      // The night is a round robin now, and says so while round 1 is being played.
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        canPair: false,
        roundRobin: { state: "scheduled", players: 5, round: 2, rounds: 5 },
      });
      // Asked for again as a Swiss, on another phone: the round that is there.
      await expect(functions!.pairRound(DEMO_NIGHT_ID, 1)).resolves.toEqual({ ...first, created: false });
    });

    it("plays the whole schedule from the demo bar: nobody meets twice, everyone sits out once, and nobody goes home", async () => {
      const { functions, events, demo } = demoOn();
      demo.signInAs("organizer");
      await functions!.pairRound(DEMO_NIGHT_ID, 1, { roundRobin: true });
      const met: string[] = [];
      const byes: string[] = [];
      for (let number = 1; number <= 5; number++) {
        // The demo bar pairs the next round as an organizer would: it follows the night.
        if (number > 1) {
          const before = await functions!.nightStatus(DEMO_NIGHT_ID);
          expect(before.roundRobin).toEqual({ state: "scheduled", players: 5, round: number, rounds: 5 });
          demo.pairNextRound();
          expect((await functions!.pairRound(DEMO_NIGHT_ID, number)).round.boards.find((board) => board.bye)?.whiteId).toBe(before.nextBye);
        }
        const paired = await functions!.pairRound(DEMO_NIGHT_ID, number);
        expect([paired.created, paired.round.pairing]).toEqual([false, "round_robin"]);
        for (const board of paired.round.boards) {
          if (board.blackId === null) byes.push(board.whiteId);
          else met.push([board.whiteId, board.blackId].sort().join("|"));
        }
        demo.playRoundOut();
      }
      expect(new Set(met).size).toBe(10);
      expect(met).toHaveLength(10);
      // The top seed first, then down the seeding.
      expect(byes).toEqual([seat(1), seat(2), seat(3), seat(7), seat(9)]);
      // Owen Fitzgerald, who leaves a Swiss night after round 1, stays for a round robin.
      const tonight = (await events!.loadTonight(new Date()))!;
      expect(tonight.attendees.filter((person) => person.checkedIn)).toHaveLength(5);
      expect(tonight.attendees.find((person) => person.userId === seat(9))).toMatchObject({ checkedIn: true, leftAfterRound: null });

      // Closed as any night is: four games and one bye each.
      const closed = await functions!.closeNight(DEMO_NIGHT_ID);
      expect(closed.results.map((result) => [result.gamesPlayed, result.byes])).toEqual(Array(5).fill([4, 1]));
    });

    it("says before the tap that a leaver ends it, carries on if they are put back, and pairs a Swiss round if not", async () => {
      const { functions, events, demo } = demoOn();
      demo.signInAs("organizer");
      await functions!.pairRound(DEMO_NIGHT_ID, 1, { roundRobin: true });
      demo.playRoundOut();

      await events!.undoCheckIn(DEMO_NIGHT_ID, seat(9));
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        canPair: true,
        roundRobin: { state: "ended", reason: "room-changed", arrived: [], left: [seat(9)] },
      });
      await events!.checkIn(DEMO_NIGHT_ID, seat(9));
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        roundRobin: { state: "scheduled", players: 5, round: 2, rounds: 5 },
      });

      await events!.undoCheckIn(DEMO_NIGHT_ID, seat(9));
      const second = await functions!.pairRound(DEMO_NIGHT_ID, 2);
      expect(second.round.pairing).toBe("swiss");
      // Four left: two boards, nobody sitting out, and Owen on neither.
      expect(second.round.boards.map((board) => board.bye)).toEqual([false, false]);
      expect(second.round.boards.flatMap((board) => [board.whiteId, board.blackId])).not.toContain(seat(9));
      demo.playRoundOut();
      // Back in after a Swiss round: the night stays with Swiss pairing.
      await events!.checkIn(DEMO_NIGHT_ID, seat(9));
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        roundRobin: { state: "ended", reason: "paired-as-swiss", since: 2 },
      });
      expect((await functions!.pairRound(DEMO_NIGHT_ID, 3)).round.pairing).toBe("swiss");
    });

    it("pairs a Swiss round for a late arrival, who is named first", async () => {
      const { functions, events, demo } = demoOn();
      demo.signInAs("organizer");
      await functions!.pairRound(DEMO_NIGHT_ID, 1, { roundRobin: true });
      demo.playRoundOut();
      await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        checkedIn: 6,
        roundRobin: { state: "ended", reason: "room-changed", arrived: [ELLIE], left: [] },
      });
      const second = await functions!.pairRound(DEMO_NIGHT_ID, 2);
      expect(second.round.pairing).toBe("swiss");
      expect(second.round.boards.flatMap((board) => [board.whiteId, board.blackId])).toContain(ELLIE);
      expect(second.round.boards.some((board) => board.rematch)).toBe(false);
    });

    it("gives the choice back when round 1 is taken back", async () => {
      const { functions, demo } = demoOn();
      demo.signInAs("organizer");
      await functions!.pairRound(DEMO_NIGHT_ID, 1, { roundRobin: true });
      await functions!.unpairRound(DEMO_NIGHT_ID, 1);
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        roundRobin: { state: "offered", players: 5, rounds: 5, bye: seat(1) },
      });
      const swiss = await functions!.pairRound(DEMO_NIGHT_ID, 1);
      expect([swiss.created, swiss.round.pairing]).toEqual([true, "swiss"]);
      // A Swiss night has nothing to say about a round robin.
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ roundRobin: null });
    });

    it("refuses a round robin after round 1, and one the room does not fit, and pairs nothing instead", async () => {
      const { functions, events, demo } = demoOn();
      demo.signInAs("organizer");
      // Two more check in: seven would need seven rounds, and the night has five.
      await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
      await events!.checkIn(DEMO_NIGHT_ID, seat(4));
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ checkedIn: 7, canPair: true, roundRobin: null });
      await expect(refusal(functions!.pairRound(DEMO_NIGHT_ID, 1, { roundRobin: true }))).resolves.toEqual([
        "cannot-pair",
        "Round 1 cannot be paired: a round robin needs three or more players, and few enough that everyone can play everyone within the meetup's rounds.",
        { blockers: [], nextRound: 1 },
      ]);
      expect((await events!.loadTonight(new Date()))!.rounds).toEqual([]);

      const first = await functions!.pairRound(DEMO_NIGHT_ID, 1);
      expect([first.created, first.round.pairing]).toEqual([true, "swiss"]);
      demo.playRoundOut();
      await expect(refusal(functions!.pairRound(DEMO_NIGHT_ID, 2, { roundRobin: true }))).resolves.toEqual([
        "cannot-pair",
        "Round 2 cannot be paired: a round robin is chosen when round 1 is paired.",
        { blockers: [], nextRound: 2 },
      ]);
      expect((await events!.loadTonight(new Date()))!.rounds).toHaveLength(1);
    });

    it("reads a round saved before rounds said how they were paired as a Swiss round", async () => {
      const boards = [
        { board: 1, white: seat(1), black: seat(7), result: "1-0", rematch: false },
        { board: 2, white: seat(3), black: seat(2), result: "0-1", rematch: false },
        { board: 3, white: seat(9), black: null, result: "+/-", rematch: false },
      ];
      const saved = { signedInAs: "organizer", night: "open", rounds: [{ number: 1, boards }] };
      const { functions } = demoOn(fakeStorage({ "fscc-demo": JSON.stringify(saved) }));
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ nextRound: 2, canPair: true, roundRobin: null });
      const again = await functions!.pairRound(DEMO_NIGHT_ID, 1);
      expect([again.created, again.round.pairing]).toEqual([false, "swiss"]);
      expect((await functions!.pairRound(DEMO_NIGHT_ID, 2)).round.pairing).toBe("swiss");
    });
  });

  describe("closing a night in the demo", () => {
    const seat = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    /** The demo as saved after round 1 was played out: 1 beat 2, 3 drew 7, 9 had the bye. */
    function playedOut() {
      const storage = fakeStorage({
        "fscc-demo": JSON.stringify({
          signedInAs: "organizer",
          night: "open",
          rounds: [
            {
              number: 1,
              boards: [
                { board: 1, white: seat(1), black: seat(2), result: "1-0", rematch: false },
                { board: 2, white: seat(3), black: seat(7), result: "1/2-1/2", rematch: false },
                { board: 3, white: seat(9), black: null, result: "+/-", rematch: false },
              ],
            },
          ],
        }),
      });
      return demoOn(storage);
    }
    const refusal = (promise: Promise<unknown>) =>
      promise.then(
        () => null,
        (error: unknown) => (error instanceof FunctionError ? [error.code, error.details] : error),
      );

    it("refuses as the server does: nothing paired, then boards with no result", async () => {
      const { functions, demo } = demoOn();
      demo.signInAs("organizer");
      await expect(refusal(functions!.closeNight(DEMO_NIGHT_ID))).resolves.toEqual([
        "cannot-close",
        { blockers: [{ kind: "no-rounds" }] },
      ]);
      await functions!.pairRound(DEMO_NIGHT_ID, 1);
      await expect(refusal(functions!.closeNight(DEMO_NIGHT_ID))).resolves.toEqual([
        "cannot-close",
        { blockers: [{ kind: "unreported", round: 1, boards: [1, 2] }] },
      ]);
      await expect(refusal(functions!.recomputeStandings(DEMO_NIGHT_ID))).resolves.toEqual([
        "cannot-recompute",
        { status: "open" },
      ]);
      demo.signInAs("player");
      await expect(refusal(functions!.closeNight(DEMO_NIGHT_ID))).resolves.toEqual(["not-staff", {}]);
    });

    it("closes a played-out night with the rules' table, and then refuses to pair", async () => {
      const { functions } = playedOut();
      const closed = await functions!.closeNight(DEMO_NIGHT_ID);
      expect([closed.closed, closed.rounds, closed.results.length]).toEqual([true, 1, 5]);
      const of = (n: number) => closed.results.find((result) => result.userId === seat(n))!;
      expect([of(1).gamePoints, of(1).seasonPoints, of(1).wins]).toEqual([1, 10, 1]);
      // A first bye earns what a win does.
      expect([of(9).gamePoints, of(9).seasonPoints, of(9).byes]).toEqual([1, 10, 1]);
      expect([of(3).place, of(7).place, of(3).seasonPoints]).toEqual([3, 3, 6]);
      expect([of(2).place, of(2).gamePoints, of(2).seasonPoints]).toEqual([5, 0, 2]);
      expect([of(1).place, of(9).place].sort()).toEqual([1, 2]);

      await expect(functions!.closeNight(DEMO_NIGHT_ID)).resolves.toEqual({ ...closed, closed: false });
      await expect(functions!.recomputeStandings(DEMO_NIGHT_ID)).resolves.toMatchObject({ changed: false });
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        status: "closed",
        canPair: false,
        blockers: [{ kind: "not-open", status: "closed" }],
      });
    });

    it("counts, beside each night on the organizer's list, who is coming, here and played, as the database does", async () => {
      const { organize, events, functions } = playedOut();
      const countsOf = async (id: string) => (await organize!.loadNights()).find((night) => night.id === id)?.counts;
      const room = (await events!.loadNight(DEMO_NIGHT_ID))!.attendees;
      expect(room.filter((person) => person.checkedIn).length).toBeGreaterThan(0);
      expect(await countsOf(DEMO_NIGHT_ID)).toEqual({
        coming: room.filter((person) => person.signedUp || person.checkedIn).length,
        here: room.filter((person) => person.checkedIn).length,
        played: 0,
      });
      const past = (await events!.loadNight(DEMO_PAST_NIGHT_ID))!;
      expect((await countsOf(DEMO_PAST_NIGHT_ID))?.played).toBe(past.final!.length);
      // Once tonight's night is closed, it counts its final table.
      const closed = await functions!.closeNight(DEMO_NIGHT_ID);
      expect((await countsOf(DEMO_NIGHT_ID))?.played).toBe(closed.results.length);
    });

    it("forgets the closed table when the evening moves", async () => {
      const { functions, demo } = playedOut();
      await functions!.closeNight(DEMO_NIGHT_ID);
      demo.setNight("before");
      demo.setNight("open");
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ status: "open", roundsPaired: 0 });
    });
  });

  describe("a night in progress, from the demo bar", () => {
    const NOW = new Date();

    it("pairs a round, puts its boards on Tonight with names and ratings, then plays it out", async () => {
      const { demo, events } = demoOn();
      demo.pairNextRound();
      expect(demo.get()).toMatchObject({ nextRound: null, roundToPlay: 1 });
      const paired = (await events!.loadTonight(NOW))!;
      expect(paired.rounds).toHaveLength(1);
      const [first, , bye] = paired.rounds[0]!.boards;
      expect(first).toMatchObject({ board: 1, result: null, status: "pending" });
      expect(first!.white.displayName).toMatch(/\w/);
      expect([first!.white.rating, first!.black!.rating].every((rating) => typeof rating === "number")).toBe(true);
      // Five in the room: the bye is the last board, already a point.
      expect(bye).toMatchObject({ board: 3, black: null, result: "+/-", status: "final" });

      demo.playRoundOut();
      expect(demo.get()).toMatchObject({ nextRound: 2, roundToPlay: null });
      const played = (await events!.loadTonight(NOW))!;
      expect(played.rounds[0]!.boards.every((board) => board.status === "final" && board.result !== null)).toBe(true);
      demo.pairNextRound();
      expect((await events!.loadTonight(NOW))!.rounds.map((round) => round.number)).toEqual([1, 2]);
    });

    it("plays a round out the same way every time: every third board drawn, the higher rated winning the rest", async () => {
      const { demo, events } = demoOn();
      // Ellie arrives, so six play and nobody has the bye.
      demo.signInAs("player");
      await events!.checkIn(DEMO_NIGHT_ID, "a0000000-0000-4000-8000-000000000020");
      demo.pairNextRound();
      demo.playRoundOut();
      const round = (await events!.loadTonight(NOW))!.rounds[0]!;
      for (const board of round.boards) {
        if (board.board % 3 === 0) expect(board.result).toBe("1/2-1/2");
        // By the ratings the players started the season on, which the made-up results go by.
        else expect(board.result).toBe(demoRating(board.white.userId) >= demoRating(board.black!.userId) ? "1-0" : "0-1");
      }
    });

    it("does nothing when there is no night, or nothing to play", async () => {
      const { demo, events } = demoOn();
      demo.playRoundOut();
      expect((await events!.loadTonight(NOW))!.rounds).toEqual([]);
      demo.setNight("none");
      demo.pairNextRound();
      expect(demo.get()).toMatchObject({ nextRound: null, roundToPlay: null });
      demo.setNight("before");
      // Nobody is in the room before check-in opens, so there is nothing to pair.
      expect(demo.get().nextRound).toBeNull();
    });

    it("shows a newcomer's chosen name on the boards", async () => {
      const { demo, events, signIn, source, profiles } = demoOn();
      await signIn!.sendMagicLink("rosa@example.com");
      demo.openEmailLink();
      const { user } = (await source.load())!;
      await profiles!.save(user.id, { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false });
      // The night is full, so an organizer lets her in over the limit.
      demo.signInAs("organizer");
      await events!.checkIn(DEMO_NIGHT_ID, user.id);
      demo.pairNextRound();
      const boards = (await events!.loadTonight(NOW))!.rounds[0]!.boards;
      const rosa = boards.flatMap((board) => [board.white, board.black]).find((p) => p?.userId === user.id);
      expect(rosa).toEqual({ userId: user.id, displayName: "Rosa Rookie", rating: 400 });
    });
  });

  describe("taking a round back in the demo", () => {
    it("refuses an earlier round, and a round that has been played", async () => {
      const { functions, demo } = demoOn();
      demo.signInAs("organizer");
      demo.pairNextRound();
      demo.playRoundOut();
      demo.pairNextRound();
      const earlier = await functions!.unpairRound(DEMO_NIGHT_ID, 1).catch((error: unknown) => error);
      expect([(earlier as FunctionError).code, (earlier as FunctionError).details]).toEqual([
        "wrong-round",
        { latestRound: 2 },
      ]);
      demo.playRoundOut();
      const played = await functions!.unpairRound(DEMO_NIGHT_ID, 2).catch((error: unknown) => error);
      expect((played as FunctionError).code).toBe("cannot-unpair");
      expect((played as FunctionError).details.boards!.length).toBeGreaterThan(0);
    });
  });

  describe("a player's result in the demo", () => {
    const NOW = new Date();
    const ELLIE = "a0000000-0000-4000-8000-000000000020";
    const caught = (promise: Promise<unknown>) =>
      promise.then(
        () => null,
        (error: unknown) => error,
      );

    /** Ellie in the room and round 1 paired: six play, so she is on a board. */
    async function ellieOnABoard() {
      const backend = demoOn();
      backend.demo.signInAs("player");
      await backend.events!.checkIn(DEMO_NIGHT_ID, ELLIE);
      backend.demo.pairNextRound();
      const boards = async () => (await backend.events!.loadTonight(NOW))!.rounds.at(-1)!.boards;
      const isHers = (board: Board) => board.white.userId === ELLIE || board.black?.userId === ELLIE;
      const mine = async () => (await boards()).find(isHers)!;
      const first = await mine();
      const opponent = first.white.userId === ELLIE ? first.black!.userId : first.white.userId;
      const others = (await boards()).filter((board) => !isHers(board));
      return { ...backend, boards, mine, gameId: first.gameId, opponent, others, ellieIsWhite: first.white.userId === ELLIE };
    }

    it("keeps the first report, and refuses a second as the database does", async () => {
      const { events, mine, gameId, opponent } = await ellieOnABoard();
      await events!.reportResult(gameId, ELLIE, "1-0");
      // Final the moment it is made.
      expect(await mine()).toMatchObject({ result: "1-0", status: "final", reportedBy: ELLIE });
      expect(await caught(events!.reportResult(gameId, opponent, "0-1"))).toBeInstanceOf(GameChangedError);
      expect((await mine()).result).toBe("1-0");
    });

    it("offers no way to confirm a report: one nobody disputes stands", async () => {
      const { events, mine, gameId } = await ellieOnABoard();
      expect(events).not.toHaveProperty("confirmResult");
      await events!.reportResult(gameId, ELLIE, "0-1");
      expect(await mine()).toMatchObject({ result: "0-1", status: "final" });
    });

    it("lets either player dispute a result that counts, once, and the result still counts", async () => {
      const { events, mine, gameId, opponent } = await ellieOnABoard();
      // Nothing reported: nothing to dispute.
      expect(await caught(events!.disputeResult(gameId, ELLIE, "1-0"))).toBeInstanceOf(GameChangedError);
      await events!.reportResult(gameId, opponent, "1-0");
      // The reporter may say their own report is wrong.
      await events!.disputeResult(gameId, opponent, "0-1");
      expect(await mine()).toMatchObject({ result: "1-0", status: "final", reportedBy: opponent, disputedBy: opponent });
      // One live dispute a game.
      expect(await caught(events!.disputeResult(gameId, ELLIE, "1/2-1/2"))).toBeInstanceOf(GameChangedError);
    });

    it("takes one claim that the opponent isn't here, against the opponent, on a game not yet settled", async () => {
      const { events, mine, gameId, opponent, others } = await ellieOnABoard();
      expect(await caught(events!.claimNoShow(gameId, ELLIE, others[0]!.white.userId))).toBeInstanceOf(GameChangedError);
      // Not in the five minutes after pairing, when the players take their break.
      const early = await caught(events!.claimNoShow(gameId, ELLIE, opponent));
      expect(early).toBeInstanceOf(ClaimTooSoonError);
      expect((early as ClaimTooSoonError).opensAt!.getTime()).toBeGreaterThan(Date.now());
      afterTheBreak();
      await events!.claimNoShow(gameId, ELLIE, opponent);
      const claim = (await mine()).noShowClaim;
      expect(claim).toMatchObject({ claimedBy: ELLIE, absentUserId: opponent });
      // An organizer settles a claim by its id.
      expect(claim?.id).toMatch(/^claim-/);
      expect(await caught(events!.claimNoShow(gameId, opponent, ELLIE))).toBeInstanceOf(GameChangedError);

      const settled = await ellieOnABoard();
      await settled.events!.reportResult(settled.gameId, ELLIE, "1-0");
      expect(await caught(settled.events!.claimNoShow(settled.gameId, ELLIE, settled.opponent))).toBeInstanceOf(GameChangedError);
    });

    it("refuses a write about a game that isn't the player's, or once the night is over", async () => {
      const { events, demo, gameId, others } = await ellieOnABoard();
      expect(await caught(events!.reportResult("no-such-game", ELLIE, "1-0"))).toBeInstanceOf(GameChangedError);
      expect(await caught(events!.reportResult(others[0]!.gameId, ELLIE, "1-0"))).toBeInstanceOf(GameChangedError);
      demo.setNight("cancelled");
      expect(await caught(events!.reportResult(gameId, ELLIE, "1-0"))).toBeInstanceOf(GameChangedError);

      const closed = await ellieOnABoard();
      closed.demo.playRoundOut();
      closed.demo.signInAs("organizer");
      await closed.functions!.closeNight(DEMO_NIGHT_ID);
      expect(await caught(closed.events!.claimNoShow(closed.gameId, ELLIE, closed.opponent))).toBeInstanceOf(GameChangedError);
    });

    it("shows who reported, and any claim, to the game's two players and to staff, in the latest round", async () => {
      const { events, demo, gameId, others, boards } = await ellieOnABoard();
      const other = others[0]!;
      await events!.reportResult(gameId, ELLIE, "1-0");
      await events!.reportResult(other.gameId, other.white.userId, "1-0");
      afterTheBreak();
      await events!.claimNoShow(others[1]!.gameId, others[1]!.white.userId, others[1]!.black!.userId);
      const seen = async () => (await boards()).map((board) => [board.reportedBy !== null, board.noShowClaim !== null]);
      // Ellie sees her own report; the other two games are not hers to see into.
      expect((await boards()).find((board) => board.gameId === gameId)!.reportedBy).toBe(ELLIE);
      expect((await seen()).filter(([reported, claimed]) => reported || claimed)).toHaveLength(1);
      demo.signInAs("organizer");
      expect((await seen()).filter(([reported, claimed]) => reported || claimed)).toHaveLength(3);
    });

    it("lets the made-up opponent report first, and answer the viewer's report either way", async () => {
      const first = await ellieOnABoard();
      const told = vi.fn();
      first.events!.onChange!(told);
      expect(first.demo.get().opponent).toEqual({
        name: expect.stringMatching(/\w/) as string,
        moves: ["report", "race"],
        racing: false,
      });
      first.demo.opponentMoves("report");
      // Final at once: nothing to let stand.
      expect(await first.mine()).toMatchObject({ status: "final", reportedBy: first.opponent });
      expect(told).toHaveBeenCalled();
      // The opponent can still say their own report is wrong, and only that.
      expect(first.demo.get().opponent?.moves).toEqual(["dispute"]);

      const disputes = await ellieOnABoard();
      await disputes.events!.reportResult(disputes.gameId, ELLIE, "1-0");
      expect(disputes.demo.get().opponent?.moves).toEqual(["dispute"]);
      disputes.demo.opponentMoves("dispute");
      expect(await disputes.mine()).toMatchObject({ result: "1-0", status: "final", disputedBy: disputes.opponent });
      // Disputed once, there is nothing more for the opponent to do.
      expect(disputes.demo.get().opponent).toBeNull();
    });

    it("has the rest of the room report, final at once", async () => {
      const { events, demo, mine, boards, others } = await ellieOnABoard();
      expect(others.length).toBeGreaterThan(0);
      expect(demo.get().roomCanReport).toBe(true);
      const before = Date.now();
      demo.roomReports();
      const now = await boards();
      for (const board of others) {
        const reported = now.find((each) => each.board === board.board)!;
        // Reported by White, and final.
        expect(reported).toMatchObject({ status: "final", result: expect.stringMatching(/^(1-0|0-1|1\/2-1\/2)$/) as string });
      }
      expect(Date.now()).toBeGreaterThanOrEqual(before);
      // Ellie's own board is hers and her opponent's to report.
      expect(await mine()).toMatchObject({ status: "pending", result: null });
      expect(demo.get().roomCanReport).toBe(false);
      await events!.reportResult((await mine()).gameId, "a0000000-0000-4000-8000-000000000020", "1-0");
      // The round is over, and every result is final.
      demo.playRoundOut();
      expect((await boards()).every((board) => board.status === "final")).toBe(true);
      expect((await boards()).some((board) => "reportedAt" in board)).toBe(false);
    });

    it("plays the race: the opponent's report lands a moment before the viewer's, which is refused", async () => {
      const { events, demo, mine, gameId, opponent } = await ellieOnABoard();
      demo.opponentMoves("race");
      expect(demo.get().opponent?.racing).toBe(true);
      demo.opponentMoves("race");
      expect(demo.get().opponent?.racing).toBe(false);
      demo.opponentMoves("race");
      const refused = await caught(events!.reportResult(gameId, ELLIE, "1-0"));
      expect(refused).toBeInstanceOf(GameChangedError);
      expect(await mine()).toMatchObject({ status: "final", reportedBy: opponent });
      // The made-up result, as the opponent sees it: every third board drawn, the higher rated winning.
      expect((await mine()).result).toMatch(/^(1-0|0-1|1\/2-1\/2)$/);
      expect(demo.get().opponent?.moves).toEqual(["dispute"]);
    });

    it("forgets a race nobody ran when the round moves on", async () => {
      const { demo, events, mine, gameId } = await ellieOnABoard();
      demo.opponentMoves("race");
      demo.playRoundOut();
      demo.pairNextRound();
      const next = (await events!.loadTonight(NOW))!.rounds.at(-1)!;
      const hers = next.boards.find((board) => board.white.userId === ELLIE || board.black?.userId === ELLIE)!;
      await events!.reportResult(hers.gameId, ELLIE, "1-0");
      expect((await mine()).reportedBy).toBe(ELLIE);
      expect(gameId).not.toBe(hers.gameId);
    });

    it("pairs the next round over a disputed result, and waits to close until an organizer settles it", async () => {
      const { events, demo, functions, organize, gameId, opponent, others, boards } = await ellieOnABoard();
      // Paired by hand, so the round stays as it is to be looked at (the last result would otherwise pair the next one).
      demo.signInAs("organizer");
      await saveNight(organize!, { format: "swiss", autoRounds: false });
      demo.signInAs("player");
      for (const other of others) await events!.reportResult(other.gameId, other.white.userId, "1-0");
      await events!.reportResult(gameId, opponent, "1-0");
      await events!.disputeResult(gameId, ELLIE, "0-1");
      const hersAt = async () => (await boards()).find((board) => board.gameId === gameId)!.board;
      demo.signInAs("organizer");
      // The dispute holds up nothing but closing.
      expect(demo.get()).toMatchObject({ nextRound: 2, canClose: false });
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({ canPair: true, blockers: [] });
      const refused = await caught(Promise.resolve().then(() => functions!.closeNight(DEMO_NIGHT_ID)));
      expect(refused).toMatchObject({ code: "cannot-close", details: { blockers: [{ kind: "disputed", round: 1, boards: [await hersAt()] }] } });
      // Played out, the dispute is settled the way it was reported, and the night can close.
      demo.playRoundOut();
      expect(demo.get()).toMatchObject({ canClose: true });
      expect((await boards()).find((board) => board.gameId === gameId)).toMatchObject({ result: "1-0", disputedBy: null });
    });

    it("settles a claim as a forfeit when the round is played out", async () => {
      const { events, demo, functions, mine, gameId, opponent, ellieIsWhite } = await ellieOnABoard();
      afterTheBreak();
      await events!.claimNoShow(gameId, ELLIE, opponent);
      demo.signInAs("organizer");
      await expect(functions!.nightStatus(DEMO_NIGHT_ID)).resolves.toMatchObject({
        blockers: [expect.objectContaining({ kind: "unreported" }), expect.objectContaining({ kind: "no-show-claim" })],
      });
      const unpair = await caught(functions!.unpairRound(DEMO_NIGHT_ID, 1));
      expect((unpair as FunctionError).code).toBe("cannot-unpair");
      demo.playRoundOut();
      expect(await mine()).toMatchObject({ result: ellieIsWhite ? "+/-" : "-/+", status: "final", noShowClaim: null });
    });

    it("closes a night over the last round's reported results, making them final", async () => {
      const { events, demo, functions, organize, gameId, opponent, others, boards } = await ellieOnABoard();
      demo.signInAs("organizer");
      await saveNight(organize!, { format: "swiss", autoRounds: false });
      demo.signInAs("player");
      for (const other of others) await events!.reportResult(other.gameId, other.white.userId, "1-0");
      await events!.reportResult(gameId, opponent, "1/2-1/2");
      demo.signInAs("organizer");
      const closed = await functions!.closeNight(DEMO_NIGHT_ID);
      expect(closed.closed).toBe(true);
      expect((await boards()).every((board) => board.status === "final")).toBe(true);
    });

    it("reads a round saved before boards had a status: a result was final, no result pending", async () => {
      const seat = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
      const storage = fakeStorage({
        "fscc-demo": JSON.stringify({
          signedInAs: "player",
          night: "open",
          rounds: [
            {
              number: 1,
              boards: [
                { board: 1, white: seat(1), black: seat(2), result: "1-0", rematch: false },
                { board: 2, white: seat(3), black: ELLIE, result: null, rematch: false },
              ],
            },
          ],
        }),
      });
      const { events, demo } = demoOn(storage);
      const [played, open] = (await events!.loadTonight(NOW))!.rounds[0]!.boards;
      expect([played!.status, open!.status, open!.reportedBy, open!.noShowClaim]).toEqual(["final", "pending", null, null]);
      expect(demo.get().opponent?.moves).toEqual(["report", "race"]);
    });
  });

  describe("the nights before, and a closed night", () => {
    const NOW = new Date();
    afterEach(() => {
      vi.useRealTimers();
    });

    it("has the season's three nights before tonight's, a week apart, newest first", async () => {
      // Tonight starts on a quarter hour worked out from the clock, and the past nights are read on
      // the demo's own clock: both on NOW, or a quarter hour struck in between moves tonight.
      vi.useFakeTimers({ toFake: ["Date"], now: NOW });
      const { events } = demoOn();
      const nights = await events!.loadPastNights();
      expect(nights.map((night) => [night.name, night.status])).toEqual([
        ["Swiss night 3", "closed"],
        ["Swiss night 2", "closed"],
        ["Swiss night 1", "closed"],
      ]);
      expect(nights[2]!.id).toBe(DEMO_PAST_NIGHT_ID);
      const tonight = (await events!.loadTonight(NOW))!.night;
      expect(tonight.name).toBe("Swiss night 4");
      const week = 7 * 24 * 3_600_000;
      expect(nights.map((night) => (Date.parse(tonight.startsAt) - Date.parse(night.startsAt)) / week)).toEqual([1, 2, 3]);
    });

    it("shows the past night with thirty players, five rounds and the table it closed with", async () => {
      const { events } = demoOn();
      const past = (await events!.loadNight(DEMO_PAST_NIGHT_ID))!;
      expect(past.rounds).toHaveLength(5);
      expect(past.rounds.every((round) => round.boards.length === 15)).toBe(true);
      expect(past.rounds.flatMap((round) => round.boards).every((board) => board.status === "final")).toBe(true);
      const rows = nightStandings(past);
      expect(rows).toHaveLength(30);
      expect(rows[0]!.place).toBe(1);
      expect(rows.every((row) => row.seasonPoints !== null && row.rounds.length === 5)).toBe(true);
      // Every name is a made-up one the demo knows, the guests included.
      expect(rows.some((row) => row.displayName === "A player")).toBe(false);
      expect(rows.map((row) => row.displayName)).toContain("Iris Bellamy");
      // The same night every time it is asked for.
      expect(nightStandings((await events!.loadNight(DEMO_PAST_NIGHT_ID))!)).toEqual(rows);
    });

    it("closes tonight's night onto the home screen with its table, and lists it first", async () => {
      const { demo, events, functions } = demoOn();
      demo.pairNextRound();
      demo.playRoundOut();
      demo.signInAs("organizer");
      await functions!.closeNight(DEMO_NIGHT_ID);
      const tonight = (await events!.loadTonight(NOW))!;
      expect(tonight.night.status).toBe("closed");
      expect(tonight.final!.map((row) => row.place)[0]).toBe(1);
      expect(tonight.final).toHaveLength(5);
      const past = (await events!.loadPastNights()).map((night) => night.id);
      expect([past[0], past.at(-1), past.length]).toEqual([DEMO_NIGHT_ID, DEMO_PAST_NIGHT_ID, 4]);
      expect((await events!.loadNight(DEMO_NIGHT_ID))!.final).toEqual(tonight.final);
    });

    it("closes the night from the demo bar once every game is settled, and not before", async () => {
      const { demo, events } = demoOn();
      expect(demo.get().canClose).toBe(false);
      demo.closeNight();
      expect((await events!.loadTonight(NOW))!.night.status).toBe("open");
      demo.pairNextRound();
      expect(demo.get().canClose).toBe(false);
      demo.playRoundOut();
      // Closing early is allowed: one round played, four planned.
      expect(demo.get()).toMatchObject({ canClose: true, nextRound: 2 });
      demo.closeNight();
      expect((await events!.loadTonight(NOW))!.final).toHaveLength(5);
      expect(demo.get()).toMatchObject({ canClose: false, nextRound: null });
    });

    it("has tonight's night open on its page until it closes, and nothing for a night it does not know", async () => {
      const { demo, events } = demoOn();
      expect((await events!.loadNight(DEMO_NIGHT_ID))!.final).toBeNull();
      await expect(events!.loadNight("no-such-night")).resolves.toBeNull();
      demo.setNight("cancelled");
      await expect(events!.loadNight(DEMO_NIGHT_ID)).resolves.toBeNull();
      demo.setNight("none");
      await expect(events!.loadNight(DEMO_NIGHT_ID)).resolves.toBeNull();
      expect((await events!.loadPastNights()).map((night) => night.name)).toEqual(["Swiss night 3", "Swiss night 2", "Swiss night 1"]);
    });
  });

  describe("the season", () => {
    const NOW = new Date();

    it("has Season 1, under way, from before its first night to weeks after tonight's", async () => {
      const { events } = demoOn();
      // The kids' league's season, still to come, is first on the list.
      const season = (await events!.loadSeasons()).find((one) => one.id === DEMO_SEASON_ID);
      expect(season).toMatchObject({ id: DEMO_SEASON_ID, name: "Season 1", scoringRule: "per_game", leagueId: DEMO_LEAGUE_ID });
      const tonight = (await events!.loadTonight(NOW))!.night;
      const first = (await events!.loadPastNights()).at(-1)!;
      expect(season!.startsOn < first.startsAt.slice(0, 10)).toBe(true);
      expect(season!.endsOn > tonight.startsAt.slice(0, 10)).toBe(true);
    });

    it("is three nights in: forty players, each with the nights they played, the points adding up", async () => {
      const { events } = demoOn();
      const table = (await events!.loadSeason(DEMO_SEASON_ID))!;
      expect(table.standings).toHaveLength(40);
      for (const row of table.standings) {
        expect(row.nights).toHaveLength(row.nightsPlayed);
        expect(row.nights.reduce((sum, night) => sum + night.seasonPoints, 0)).toBe(row.points);
        expect(row.displayName).not.toBe("A player");
      }
      // Newest night first, and the seed's player 3 to 20 played all three.
      const dmitri = table.standings.find((row) => row.userId === "a0000000-0000-4000-8000-000000000003")!;
      expect(dmitri.nights.map((night) => night.name)).toEqual(["Swiss night 3", "Swiss night 2", "Swiss night 1"]);
      // Tonight's night is open, so it is not counted yet.
      expect(table.openNights.map((night) => night.name)).toEqual(["Swiss night 4"]);
    });

    // The wide table's column: everyone's club rating, but not Ellie Park's, who hid hers,
    // for anyone, Ellie and the organizer included.
    it.each(["player", "organizer"] as const)("gives each row its club rating, and none for a hidden one, viewed as the %s", async (person) => {
      const { events, demo } = demoOn();
      demo.signInAs(person);
      const table = (await events!.loadSeason(DEMO_SEASON_ID))!;
      const ellie = table.standings.find((row) => row.userId === "a0000000-0000-4000-8000-000000000020")!;
      expect(ellie.rating).toBeNull();
      const others = table.standings.filter((row) => row !== ellie);
      expect(others.every((row) => typeof row.rating === "number")).toBe(true);
    });

    it("says tonight's night has started once round 1 is paired, though check-in opened earlier", async () => {
      const { events, demo } = demoOn();
      const now = new Date();
      // Check-in is open and the night starts in an hour: the season page says nothing of it yet.
      const before = (await events!.loadSeason(DEMO_SEASON_ID))!;
      expect(before.openNights).toMatchObject([{ name: "Swiss night 4", paired: false }]);
      expect(Date.parse(before.openNights[0]!.startsAt)).toBeGreaterThan(now.getTime());
      expect(nightsUnderWay(before, now)).toEqual([]);

      demo.pairNextRound();
      const after = (await events!.loadSeason(DEMO_SEASON_ID))!;
      expect(after.openNights).toMatchObject([{ name: "Swiss night 4", paired: true }]);
      expect(nightsUnderWay(after, now).map((night) => night.name)).toEqual(["Swiss night 4"]);
    });

    it("counts tonight's night once it is closed", async () => {
      const { events, demo } = demoOn();
      const before = (await events!.loadSeason(DEMO_SEASON_ID))!;
      demo.pairNextRound();
      demo.playRoundOut();
      demo.closeNight();
      const after = (await events!.loadSeason(DEMO_SEASON_ID))!;
      expect(after.openNights).toEqual([]);
      const marcus = (table: typeof after) => table.standings.find((row) => row.userId === "a0000000-0000-4000-8000-000000000001")!;
      expect(marcus(after).nightsPlayed).toBe(marcus(before).nightsPlayed + 1);
      expect(marcus(after).nights[0]!.name).toBe("Swiss night 4");
    });

    it("has no other season", async () => {
      const { events } = demoOn();
      await expect(events!.loadSeason("no-such-season")).resolves.toBeNull();
    });

    it("opens last season's table too, from a player's card, though the list of seasons leaves it out", async () => {
      const { events } = demoOn();
      const table = (await events!.loadSeason(DEMO_LAST_SEASON_ID))!;
      expect(table.season.name).toBe("Warm-up season");
      expect(table.standings.length).toBeGreaterThan(0);
      expect(table.openNights).toEqual([]);
      expect((await events!.loadSeasons()).map((season) => season.id)).not.toContain(DEMO_LAST_SEASON_ID);
    });

    it("gives a card the player's place in each season's table, which moves when tonight is closed", async () => {
      const { events, profiles, demo } = demoOn();
      const ellie = "a0000000-0000-4000-8000-000000000020";
      const row = async () => seasonPlaces((await events!.loadSeason(DEMO_SEASON_ID))!.standings).find((standing) => standing.userId === ellie)!;
      const before = await row();
      const card = (await profiles!.loadCard!(ellie))!;
      // Two seasons, the latest first: enough for the card to show both.
      expect(card.seasons.map((season) => season.season.name)).toEqual(["Season 1", "Warm-up season"]);
      expect(card.seasons[0]).toMatchObject({ place: before.place, points: before.points, nightsPlayed: before.nightsPlayed });
      // A newcomer who has played nowhere has no season.
      await expect(profiles!.loadCard!("600971e0-0000-4000-8000-000000000002")).resolves.toMatchObject({ seasons: [] });
      // Marcus Bell is in tonight's room: once it is closed, his row counts it.
      const marcus = "a0000000-0000-4000-8000-000000000001";
      const nights = async () => (await profiles!.loadCard!(marcus))!.seasons[0]!.nightsPlayed;
      const played = await nights();
      demo.pairNextRound();
      demo.playRoundOut();
      demo.closeNight();
      expect(await nights()).toBe(played + 1);
    });
  });

  describe("club ratings in the demo", () => {
    const NOW = new Date();
    const ELLIE = "a0000000-0000-4000-8000-000000000020";
    const DMITRI = "a0000000-0000-4000-8000-000000000003";

    it("replays the season's nights into each player's rating", async () => {
      const { profiles } = demoOn();
      // Dmitri Volkov played all three nights: fifteen games. In a room where most players are new,
      // every opponent is unsure too, so each game teaches less and his rating is still provisional.
      const record = await profiles!.loadRating("a0000000-0000-4000-8000-000000000003");
      expect(record.gamesPlayed).toBe(15);
      expect(record.provisional).toBe(true);
      expect(record.rating).not.toBe(demoRating("a0000000-0000-4000-8000-000000000003"));
    });

    it("has a guest of one night whose rating is still provisional", async () => {
      const { profiles } = demoOn();
      // Anika Brooks came to Swiss night 2 only.
      const record = await profiles!.loadRating("a0000000-0000-4000-8000-000000000107");
      expect(record.gamesPlayed).toBe(5);
      expect(record.provisional).toBe(true);
    });

    // The games themselves, a page at a time, are in history.test.ts.

    it("shows the ratings as they stand on the lists and boards", async () => {
      const { profiles, events, demo } = demoOn();
      demo.signInAs("player");
      await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
      // Dmitri, who is in the room and shows his rating; Ellie hides hers (below).
      const { rating } = await profiles!.loadRating(DMITRI);
      const tonight = (await events!.loadTonight(NOW))!;
      expect(tonight.attendees.find((person) => person.userId === DMITRI)!.rating).toBe(rating);
      demo.pairNextRound();
      const boards = (await events!.loadTonight(NOW))!.rounds[0]!.boards;
      const hers = boards.find((board) => board.white.userId === DMITRI || board.black?.userId === DMITRI)!;
      const side = hers.white.userId === DMITRI ? hers.white : hers.black!;
      expect(side.rating).toBe(rating);
      expect(hers.ratingChange).toBeNull();
    });

    describe("Ellie hid her rating", () => {
      /** Ellie's line on the lists and her side of her board, as whoever is signed in is handed them. */
      async function ellieAsSeen(events: EventStore) {
        const tonight = (await events.loadTonight(NOW))!;
        const board = tonight.rounds.at(-1)?.boards.find((b) => b.white.userId === ELLIE || b.black?.userId === ELLIE);
        const white = board?.white.userId === ELLIE;
        return {
          listed: tonight.attendees.find((person) => person.userId === ELLIE)!,
          onBoard: board ? (white ? board.white : board.black!) : null,
          change: board?.ratingChange ? board.ratingChange[white ? "white" : "black"] : null,
          opponentChange: board?.ratingChange ? board.ratingChange[white ? "black" : "white"] : null,
        };
      }

      it("is on her profile, which still shows her the number", async () => {
        const { profiles, demo } = demoOn();
        demo.signInAs("player");
        await expect(profiles!.load(ELLIE)).resolves.toMatchObject({ ratingHidden: true });
        expect((await profiles!.loadRating(ELLIE)).rating).toEqual(expect.any(Number));
      });

      it("keeps her number from beside her name for everyone, and gives it to the organizer's check-in list", async () => {
        const { profiles, events, demo } = demoOn();
        demo.signInAs("player");
        await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
        const { rating } = await profiles!.loadRating(ELLIE);
        demo.pairNextRound();
        demo.playRoundOut();

        // Ellie herself: not beside her name, and her own change on her own board.
        const herself = await ellieAsSeen(events!);
        expect(herself.listed).toMatchObject({ rating: null });
        expect(herself.onBoard).toMatchObject({ rating: null });
        expect(herself.change).toEqual(expect.any(Number));

        // An organizer: the number for the check-in list, and nothing beside her name.
        demo.signInAs("organizer");
        const organizer = await ellieAsSeen(events!);
        expect(organizer.listed).toMatchObject({ rating: null, hiddenRating: rating! + herself.change! });
        expect(organizer.onBoard).toMatchObject({ rating: null });

        // Another player: nothing at all, as the database answers them.
        demo.signInAs("new");
        const another = await ellieAsSeen(events!);
        expect(another.listed).toMatchObject({ rating: null, hiddenRating: null });
        expect(another.onBoard).toMatchObject({ rating: null });
        expect(another.change).toBeNull();
      });

      it("pairs her exactly as before: the demo pairs by the number, hidden or not", async () => {
        const pairWith = async (hidden: boolean) => {
          const { profiles, events, demo } = demoOn();
          demo.signInAs("player");
          const profile = await profiles!.load(ELLIE);
          await profiles!.save(ELLIE, { ...profile, ratingHidden: hidden });
          await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
          demo.pairNextRound();
          return (await events!.loadTonight(NOW))!.rounds[0]!.boards.map((b) => `${b.white.userId} v ${b.black?.userId ?? "bye"}`);
        };
        expect(await pairWith(true)).toEqual(await pairWith(false));
      });

      it("lets her show it again", async () => {
        const { profiles, events, demo } = demoOn();
        demo.signInAs("player");
        const profile = await profiles!.load(ELLIE);
        await profiles!.save(ELLIE, { ...profile, ratingHidden: false });
        await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
        const { rating } = await profiles!.loadRating(ELLIE);
        demo.signInAs("new");
        expect((await ellieAsSeen(events!)).listed).toMatchObject({ rating });
      });
    });

    it("counts tonight's games once they are final, with each player's change on the board", async () => {
      const { profiles, events, demo } = demoOn();
      demo.signInAs("player");
      await events!.checkIn(DEMO_NIGHT_ID, ELLIE);
      const before = await profiles!.loadRating(ELLIE);
      demo.pairNextRound();
      demo.playRoundOut();
      const boards = (await events!.loadTonight(NOW))!.rounds[0]!.boards;
      const hers = boards.find((board) => board.white.userId === ELLIE || board.black?.userId === ELLIE)!;
      expect(hers.ratingChange).not.toBeNull();
      const mine = hers.white.userId === ELLIE ? hers.ratingChange!.white! : hers.ratingChange!.black!;
      const after = await profiles!.loadRating(ELLIE);
      expect(after.gamesPlayed).toBe(before.gamesPlayed + 1);
      expect(after.rating).toBe(before.rating! + mine);
      // And it leads her games, with the same change.
      const [newest] = (await profiles!.loadHistory({ season: null, from: null, to: null, page: 1 })).games;
      expect(newest!.night.name).toBe("Swiss night 4");
      expect(newest!.rating!.after - newest!.rating!.before).toBe(mine);
    });
  });

  describe("who settled what, in the demo", () => {
    const NOW = new Date();
    const ELLIE = "a0000000-0000-4000-8000-000000000020";

    /** Ellie and five others in the room, round 1 paired: three boards. */
    async function roundOne() {
      const backend = demoOn();
      backend.demo.signInAs("player");
      await backend.events!.checkIn(DEMO_NIGHT_ID, ELLIE);
      backend.demo.pairNextRound();
      const boards = async () => (await backend.events!.loadTonight(NOW))!.rounds.at(-1)!.boards;
      const hers = (await boards()).find((board) => board.white.userId === ELLIE || board.black?.userId === ELLIE)!;
      const others = (await boards()).filter((board) => board !== hers && board.black !== null);
      return { ...backend, boards, hers, others, ids: (await boards()).map((board) => board.gameId) };
    }

    it("deletes a night an organizer made while it is still a draft, and not once it is opened", async () => {

      const { organize, demo } = demoOn();

      demo.signInAs("organizer");

      const fields = {

        name: "Made by mistake",
        address: null,
        format: "swiss" as const,
        autoRounds: true,
        accelerated: false,

        seasonId: null,
        leagueId: null,

        location: null,

        startsAt: "2026-12-05T00:00:00.000Z",

        checkinOpensAt: "2026-12-04T23:00:00.000Z",

        checkinClosesAt: "2026-12-05T00:00:00.000Z",

        rounds: 5,

        minutes: 10,

        increment: 0,

        spaces: null,
        spacesGraceMinutes: 5,
        boards: null,

      };

      const draft = await organize!.createNight(fields);

      await organize!.deleteDraft(draft);

      expect(await organize!.loadNight(draft)).toBeNull();

      const opened = await organize!.createNight(fields);

      await organize!.setNightStatus(opened, "open");

      await expect(organize!.deleteDraft(opened)).rejects.toBeInstanceOf(StaleError);

      expect((await organize!.loadNight(opened))?.status).toBe("open");

    });


    it("records the organizer's name and the time for a result set, a claim settled and a game sent back", async () => {
      const { demo, events, organize, hers, others, ids } = await roundOne();
      const opponent = hers.white.userId === ELLIE ? hers.black!.userId : hers.white.userId;
      afterTheBreak();
      await events!.claimNoShow(hers.gameId, ELLIE, opponent);
      demo.signInAs("organizer");
      const claimId = (await events!.loadTonight(NOW))!.rounds[0]!.boards.find((board) => board.gameId === hers.gameId)!.noShowClaim!.id;
      const before = Date.now();
      await organize!.settleClaim(claimId, true);
      const unplayed = { status: "pending" as const, result: null };
      await organize!.setResult(others[0]!.gameId, "1/2-1/2", unplayed);
      await organize!.setResult(others[1]!.gameId, "1-0", unplayed);
      await organize!.reopenGame(others[1]!.gameId, { status: "final", result: "1-0" });
      const settled = await organize!.loadSettled(ids);
      expect(settled.get(hers.gameId)).toMatchObject({ action: { kind: "claim", upheld: true }, by: "Priya Raman" });
      expect(settled.get(others[0]!.gameId)).toMatchObject({ action: { kind: "result", result: "1/2-1/2" }, by: "Priya Raman" });
      // The latest action only.
      expect(settled.get(others[1]!.gameId)?.action).toEqual({ kind: "reopened" });
      expect(Date.parse(settled.get(hers.gameId)!.at)).toBeGreaterThanOrEqual(before);
      // Only the games asked about.
      expect((await organize!.loadSettled([others[0]!.gameId])).size).toBe(1);
    });

    it("swaps two players' boards, and flips a board's colours, as swap_players() does", async () => {
      const { demo, events, organize, boards, others } = await roundOne();
      demo.signInAs("organizer");
      const [a, b] = others as [Board, Board];
      // A's White and B's Black change places.
      await organize!.swapPlayers!({ gameId: a.gameId, userId: a.white.userId }, { gameId: b.gameId, userId: b.black!.userId });
      const after = await boards();
      expect(after.find((board) => board.gameId === a.gameId)).toMatchObject({ white: { userId: b.black!.userId }, black: { userId: a.black!.userId } });
      expect(after.find((board) => board.gameId === b.gameId)).toMatchObject({ white: { userId: b.white.userId }, black: { userId: a.white.userId } });
      // The two players of one board: its colours flip.
      await organize!.swapPlayers!({ gameId: a.gameId, userId: b.black!.userId }, { gameId: a.gameId, userId: a.black!.userId });
      expect((await boards()).find((board) => board.gameId === a.gameId)).toMatchObject({ white: { userId: a.black!.userId }, black: { userId: b.black!.userId } });
      // Seen where they no longer are, nothing moves.
      await expect(
        organize!.swapPlayers!({ gameId: a.gameId, userId: a.white.userId }, { gameId: b.gameId, userId: b.white.userId }),
      ).rejects.toBeInstanceOf(StaleError);
      // A board with a result is not swapped.
      await organize!.setResult(b.gameId, "1-0", { status: "pending", result: null });
      await expect(
        organize!.swapPlayers!({ gameId: a.gameId, userId: b.black!.userId }, { gameId: b.gameId, userId: b.white.userId }),
      ).rejects.toBeInstanceOf(StaleError);
      expect((await events!.loadTonight(NOW))!.rounds.at(-1)!.pairing).toBe("swiss");
    });

    it("rejects an open no-show claim when an organizer sets that game's result, as the database does", async () => {
      const { demo, events, organize, hers, ids } = await roundOne();
      const opponent = hers.white.userId === ELLIE ? hers.black!.userId : hers.white.userId;
      afterTheBreak();
      await events!.claimNoShow(hers.gameId, ELLIE, opponent);
      demo.signInAs("organizer");
      await organize!.setResult(hers.gameId, "0-1", { status: "pending", result: null });
      const board = (await events!.loadTonight(NOW))!.rounds[0]!.boards.find((candidate) => candidate.gameId === hers.gameId)!;
      expect(board.noShowClaim).toBeNull();
      expect((await organize!.loadSettled(ids)).get(hers.gameId)?.action).toEqual({ kind: "result", result: "0-1" });
    });

    it("puts a player's report back, disputed again, when Undo takes back the result that settled it", async () => {
      const { demo, events, organize, boards, hers } = await roundOne();
      await events!.reportResult(hers.gameId, ELLIE, "1-0");
      demo.opponentMoves("dispute");
      // An organizer reads who reported and who disputes every game.
      demo.signInAs("organizer");
      const disputed = (await boards()).find((board) => board.gameId === hers.gameId)!;
      expect(disputed).toMatchObject({ status: "final", result: "1-0", reportedBy: ELLIE, disputedBy: expect.any(String) as string });
      await organize!.setResult(hers.gameId, "0-1", { status: "final", result: "1-0" });
      // The result an organizer set settles the dispute.
      expect((await boards()).find((board) => board.gameId === hers.gameId)).toMatchObject({ result: "0-1", disputedBy: null });
      await organize!.restoreReport(hers.gameId, "0-1");
      expect((await boards()).find((board) => board.gameId === hers.gameId)).toMatchObject({
        status: "final",
        result: "1-0",
        reportedBy: ELLIE,
        disputedBy: disputed.disputedBy,
        disputedAs: disputed.disputedAs,
      });
      expect((await organize!.loadSettled([hers.gameId])).get(hers.gameId)?.action).toEqual({ kind: "restored" });
      // Once only.
      await expect(organize!.restoreReport(hers.gameId, "0-1")).rejects.toBeInstanceOf(StaleError);
    });

    it("keeps a disputed result with It stands, and settles a dispute with a result", async () => {
      const { demo, events, organize, boards, hers } = await roundOne();
      await events!.reportResult(hers.gameId, ELLIE, "1-0");
      demo.opponentMoves("dispute");
      demo.signInAs("organizer");
      await organize!.settleDispute(hers.gameId);
      expect((await boards()).find((board) => board.gameId === hers.gameId)).toMatchObject({ status: "final", result: "1-0", disputedBy: null, disputedAs: null });
      // Settled already is nothing to do.
      await expect(organize!.settleDispute(hers.gameId)).resolves.toBeUndefined();
      // A player can say it's wrong again; a result from an organizer settles that too.
      demo.signInAs("player");
      await events!.disputeResult(hers.gameId, ELLIE, "0-1");
      demo.signInAs("organizer");
      expect((await boards()).find((board) => board.gameId === hers.gameId)!.disputedBy).toBe(ELLIE);
      await organize!.setResult(hers.gameId, "0-1", { status: "final", result: "1-0" });
      expect((await boards()).find((board) => board.gameId === hers.gameId)).toMatchObject({ result: "0-1", disputedBy: null });
    });

    it("takes a forfeit an organizer enters by hand as it takes a played result: guarded, scored, not rated", async () => {
      const { demo, events, organize, others, ids } = await roundOne();
      demo.signInAs("organizer");
      const game = others[0]!;
      const unplayed = { status: "pending" as const, result: null };
      // White was at the board and Black never came: no claim from a phone, the organizer says so.
      await organize!.setResult(game.gameId, "+/-", unplayed);
      const board = (await events!.loadTonight(NOW))!.rounds[0]!.boards.find((candidate) => candidate.gameId === game.gameId)!;
      // The point is given without a game, so no rating moves.
      expect(board).toMatchObject({ result: "+/-", status: "final", ratingChange: null });
      expect((await organize!.loadSettled(ids)).get(game.gameId)).toMatchObject({ action: { kind: "result", result: "+/-" }, by: "Priya Raman" });
      // A screen that still shows the game unplayed can't write over it.
      await expect(organize!.setResult(game.gameId, "-/-", unplayed)).rejects.toThrow("changed on another phone");
      // Corrected, as any final result is: neither of them played.
      await organize!.setResult(game.gameId, "-/-", { status: "final", result: "+/-" });
      expect((await events!.loadTonight(NOW))!.rounds[0]!.boards.find((candidate) => candidate.gameId === game.gameId)!.result).toBe("-/-");
    });

    it("has the demo bar settle a dispute as Priya Raman, and name nobody for a result the room gave", async () => {
      const { demo, events, hers, organize, ids } = await roundOne();
      await events!.reportResult(hers.gameId, ELLIE, "1-0");
      demo.opponentMoves("dispute");
      demo.signInAs("admin");
      demo.playRoundOut();
      const settled = await organize!.loadSettled(ids);
      expect(settled.get(hers.gameId)).toMatchObject({ action: { kind: "result", result: "1-0" }, by: "Priya Raman" });
      // The other boards nobody reported get a made-up result from the room, with nobody named.
      expect(settled.size).toBe(1);
    });

    it("keeps it for the organizers, as the audit log's policy does", async () => {
      const { organize, ids } = await roundOne();
      await expect(organize!.loadSettled(ids)).rejects.toThrow("Only an organizer");
    });

    // The demo keeps an organizer's changes as the audit log does, and a game's two
    // players are told on their card what an organizer changed.
    it("tells the player what an organizer changed on their game, and says it to nobody else", async () => {
      const { demo, events, organize, hers, others, storage } = await roundOne();
      const boardOf = async (gameId: string) => (await events!.loadTonight(NOW))!.rounds[0]!.boards.find((board) => board.gameId === gameId)!;
      await events!.reportResult(hers.gameId, ELLIE, "1-0");
      demo.signInAs("organizer");
      await organize!.setResult(hers.gameId, "0-1", { status: "final", result: "1-0" });
      // Read for the viewer's own games only: the organizer sees it on Ellie's board only if she plays her.
      const priyaPlays = [hers.white.userId, hers.black?.userId].includes("a0000000-0000-4000-8000-000000000002");
      expect((await boardOf(hers.gameId)).organizerChange).toEqual(priyaPlays ? { kind: "changed", from: "1-0" } : undefined);
      demo.signInAs("player");
      expect((await boardOf(hers.gameId)).organizerChange).toEqual({ kind: "changed", from: "1-0" });
      expect((await boardOf(others[0]!.gameId)).organizerChange).toBeUndefined();
      // Kept with the night, so the page loaded again still says it.
      const reloaded = await demoOn(storage).events!.loadTonight(NOW);
      expect(reloaded!.rounds[0]!.boards.find((board) => board.gameId === hers.gameId)!.organizerChange).toEqual({ kind: "changed", from: "1-0" });

      demo.signInAs("organizer");
      await organize!.reopenGame(hers.gameId, { status: "final", result: "0-1" });
      demo.signInAs("player");
      expect((await boardOf(hers.gameId)).organizerChange).toEqual({ kind: "sent-back", from: "0-1" });
      // Reported again: the game has moved on, and the card says where it is now.
      await events!.reportResult(hers.gameId, ELLIE, "1/2-1/2");
      expect((await boardOf(hers.gameId)).organizerChange).toBeNull();
    });

    it("says nothing of a first result an organizer took back at once with Undo", async () => {
      const { demo, events, organize, hers } = await roundOne();
      demo.signInAs("organizer");
      await organize!.setResult(hers.gameId, "1-0", { status: "pending", result: null });
      await organize!.reopenGame(hers.gameId, { status: "final", result: "1-0" });
      demo.signInAs("player");
      const board = (await events!.loadTonight(NOW))!.rounds[0]!.boards.find((candidate) => candidate.gameId === hers.gameId)!;
      expect(board.organizerChange).toBeNull();
    });
  });

  describe("roles in the demo", () => {
    const MARCUS = "a0000000-0000-4000-8000-000000000001";
    const DMITRI = "a0000000-0000-4000-8000-000000000002";
    const SOFIA = "a0000000-0000-4000-8000-000000000010";

    it("lists everyone with the seed's roles", async () => {
      const { people } = demoOn();
      const everyone = await people!.loadPeople();
      expect(everyone.length).toBeGreaterThanOrEqual(24);
      expect(everyone.filter((p) => p.role !== "player").map((p) => [p.displayName, p.role])).toEqual([
        ["Jamal Carter", "organizer"],
        ["Marcus Bell", "admin"],
        ["Priya Raman", "organizer"],
      ]);
    });

    it("leaves out an account until its owner has saved a profile, as the database's lists do", async () => {
      const { people, organize, profiles, source, demo } = demoOn();
      const listed = async () => (await people!.loadPeople()).map((p) => p.displayName);
      // The Google newcomer has an account and a name already, but has not been through the profile screen.
      expect(await listed()).not.toContain("Gina Okafor");
      expect(await organize!.findMembers("gina")).toEqual([]);
      demo.signInAs("google");
      const { user } = (await source.load())!;
      await profiles!.save(user.id, { displayName: "Gina Okafor", rating: null, ratingSource: null, ratingHidden: false });
      expect(await listed()).toContain("Gina Okafor");
      expect((await organize!.findMembers("gina")).map((m) => m.displayName)).toEqual(["Gina Okafor"]);
    });

    it("lets an admin make a player an organizer and take it back, and logs both", async () => {
      const { people, demo } = demoOn();
      demo.signInAs("admin");
      await people!.setOrganizer(SOFIA, true, MARCUS);
      expect((await people!.loadPeople()).find((p) => p.userId === SOFIA)?.role).toBe("organizer");
      await people!.setOrganizer(SOFIA, false, MARCUS);
      expect((await people!.loadPeople()).find((p) => p.userId === SOFIA)?.role).toBe("player");
      const changes = await people!.loadRoleChanges();
      expect(changes.map((c) => [c.by.displayName, c.who.displayName, c.from, c.to])).toEqual([
        ["Marcus Bell", "Sofia Marchetti", "organizer", "player"],
        ["Marcus Bell", "Sofia Marchetti", "player", "organizer"],
      ]);
    });

    it("refuses anyone but an admin, as the policies do", async () => {
      const { people, demo } = demoOn();
      demo.signInAs("organizer");
      await expect(people!.setOrganizer(SOFIA, true, DMITRI)).rejects.toThrow("Only an admin");
      await expect(people!.loadRoleChanges()).resolves.toEqual([]);
    });

    it("never changes an admin, nor makes a change from the wrong role", async () => {
      const { people, demo } = demoOn();
      demo.signInAs("admin");
      await expect(people!.setOrganizer(MARCUS, false, MARCUS)).rejects.toThrow("not changed");
      await expect(people!.setOrganizer(DMITRI, true, MARCUS)).rejects.toThrow("not changed");
    });

    it("takes organizer from the organizer persona for real: its session follows", async () => {
      const { people, demo, source } = demoOn();
      demo.signInAs("admin");
      await people!.setOrganizer(DMITRI, false, MARCUS);
      demo.signInAs("organizer");
      expect((await source.load())?.roles).toEqual(["player"]);
    });

    it("lets the demo bar take the organizer's role while their screen is open, which the next write finds", async () => {
      const { people, organize, demo, source } = demoOn();
      expect(demo.get().canTakeMyRole).toBe(false);
      demo.signInAs("organizer");
      expect(demo.get().canTakeMyRole).toBe(true);
      await expect(organize!.stillOrganizer!()).resolves.toBe(true);
      const told = vi.fn();
      source.subscribe(told);
      demo.takeMyRole();
      expect(demo.get().canTakeMyRole).toBe(false);
      // The open screen is not told, as a phone that is open is not; the database knows at once.
      expect(told).not.toHaveBeenCalled();
      await expect(organize!.stillOrganizer!()).resolves.toBe(false);
      // Refused as the policies refuse, with the database's code, so the screen can ask why.
      await expect(organize!.setNightStatus("demo-made-night-1", "open")).rejects.toMatchObject({ code: "42501" });
      // The app reads the role again when the organizer comes back to it.
      expect((await source.refresh())?.roles).toEqual(["player"]);
      const [change] = await people!.loadRoleChanges();
      expect([change?.by.displayName, change?.who.displayName, change?.from, change?.to]).toEqual(["Marcus Bell", "Priya Raman", "organizer", "player"]);
    });

    it("keeps someone else's check-in, and refuses one, once the organizer is a player again, as the policies do", async () => {
      const { events, demo, source } = demoOn();
      demo.signInAs("organizer");
      const me = (await source.load())!.user.id;
      const tonight = (await events!.loadTonight(new Date()))!;
      const here = tonight.attendees.find((person) => person.checkedIn && person.userId !== me)!;
      const coming = tonight.attendees.find((person) => !person.checkedIn && person.signedUp)!;
      demo.takeMyRole();
      // The database removes nothing and says nothing; the store says the check-in was kept.
      await expect(events!.undoCheckIn(tonight.night.id, here.userId)).rejects.toBeInstanceOf(CheckInKeptError);
      await expect(events!.checkIn(tonight.night.id, coming.userId)).rejects.toMatchObject({ code: "42501" });
      const after = (await events!.loadNight(tonight.night.id))!;
      expect(after.attendees.find((person) => person.userId === here.userId)?.checkedIn).toBe(true);
      expect(after.attendees.find((person) => person.userId === coming.userId)?.checkedIn).toBe(false);
      // Their own check-in is still theirs to take back.
      await expect(events!.undoCheckIn(tonight.night.id, me)).resolves.toBeUndefined();
    });
  });

  describe("an organizer renames a player in the demo", () => {
    it("changes a seed player's name everywhere the demo says it, and refuses a member's name", async () => {
      const { organize, people, events, demo } = demoOn();
      demo.signInAs("organizer");
      const tonight = (await events!.loadTonight(new Date()))!;
      const someone = tonight.attendees.find((person) => person.checkedIn && !person.displayName.startsWith("Priya"))!;
      await organize!.renamePlayer!(someone.userId, "Renamed Rowan");
      const after = (await events!.loadNight(tonight.night.id))!;
      expect(after.attendees.find((person) => person.userId === someone.userId)?.displayName).toBe("Renamed Rowan");
      expect((await organize!.findMembers("renamed")).map((member) => member.displayName)).toEqual(["Renamed Rowan"]);
      demo.signInAs("admin");
      expect((await people!.loadPeople()).some((person) => person.displayName === "Renamed Rowan")).toBe(true);
      demo.signInAs("organizer");
      await expect(organize!.renamePlayer!(someone.userId, "marcus BELL")).rejects.toBeInstanceOf(NameTakenError);
    });

    it("refuses anyone but an organizer or an admin, as the policies do", async () => {
      const { organize, demo } = demoOn();
      demo.signInAs("player");
      await expect(organize!.renamePlayer!("a0000000-0000-4000-8000-000000000010", "Someone Else")).rejects.toMatchObject({ code: "42501" });
    });

    it("renames a persona, whose own next save of their profile takes its place", async () => {
      const { organize, profiles, source, demo } = demoOn();
      demo.signInAs("organizer");
      const ellie = "a0000000-0000-4000-8000-000000000020";
      await organize!.renamePlayer!(ellie, "Ellie Park-Ruiz");
      demo.signInAs("player");
      expect((await source.load())?.profile?.displayName).toBe("Ellie Park-Ruiz");
      expect((await profiles!.load(ellie)).displayName).toBe("Ellie Park-Ruiz");
      await profiles!.save(ellie, { displayName: "Ellie P", rating: null, ratingSource: null, ratingHidden: true });
      expect((await profiles!.load(ellie)).displayName).toBe("Ellie P");
    });
  });
});

describe("the demo's casual night and its next round", () => {
  const NOW = new Date();

  /** The demo night as its form would save it, with what a test changes. */

  it("makes the demo night casual, pairs everyone in once by club rating, and closes it with no table", async () => {
    const { demo, organize, events, feedback } = demoOn();
    demo.signInAs("organizer");
    await saveNight(organize!, { format: "casual" });
    const before = (await events!.loadTonight(NOW))!;
    // A new format changes the calendar entry, so its SEQUENCE goes up.
    expect(before.night).toMatchObject({ format: "casual", rounds: null, sequence: 1 });
    // The Swiss pairing from the demo bar has nothing to pair on a casual night.
    expect(demo.get().nextRound).toBeNull();

    await organize!.pairCasualNight!(DEMO_NIGHT_ID);
    const paired = (await events!.loadTonight(NOW))!;
    expect(paired.rounds).toHaveLength(1);
    const boards = paired.rounds[0]!.boards;
    const here = paired.attendees.filter((person) => person.checkedIn).map((person) => person.userId);
    const seated = boards.flatMap((board) => [board.white.userId, board.black!.userId]);
    // Everyone in is on one board, but one when the room is odd.
    expect(new Set(seated).size).toBe(seated.length);
    expect(seated.length).toBe(here.length - (here.length % 2));
    expect(seated.every((id) => here.includes(id))).toBe(true);
    // As pairCasualNight() pairs the same players: neighbours by club rating, the lower rated White.
    const again = pairCasualNight(seated.map((id) => ({ id, rating: demoRating(id), checkedInAt: NOW.toISOString() })));
    expect(boards.map((board) => ({ board: board.board, white: board.white.userId, black: board.black!.userId }))).toEqual(again.boards);
    expect(boards.every((board) => board.result === null && board.status === "pending")).toBe(true);

    // Pairing again changes nothing.
    await organize!.pairCasualNight!(DEMO_NIGHT_ID);
    expect((await events!.loadTonight(NOW))!.rounds[0]!.boards).toEqual(boards);

    await organize!.closeCasualNight!(DEMO_NIGHT_ID);
    const closed = await organize!.loadNight(DEMO_NIGHT_ID);
    expect(closed?.status).toBe("closed");
    expect((await events!.loadTonight(NOW))?.final ?? []).toEqual([]);
    // "How was the meetup?" goes to whoever had a board, since there are no results to go by.
    expect((await feedback!.loadAnswers())[0]).toMatchObject({ night: { id: DEMO_NIGHT_ID }, played: seated.length });
  });

  it("pairs whoever checks in after the start with whoever has no board, as seat_late_arrivals() does", async () => {
    const { demo, organize, events } = demoOn();
    demo.signInAs("organizer");
    await saveNight(organize!, { format: "casual" });
    await organize!.pairCasualNight!(DEMO_NIGHT_ID);
    const start = (await events!.loadTonight(NOW))!;
    const onABoard = (tonight: typeof start) => tonight.rounds[0]!.boards.flatMap((board) => [board.white.userId, board.black!.userId]);
    const waiting = start.attendees.filter((person) => person.checkedIn && !onABoard(start).includes(person.userId)).map((person) => person.userId);
    const late = start.attendees.filter((person) => !person.checkedIn).map((person) => person.userId);
    expect(late.length).toBeGreaterThanOrEqual(3);

    // Enough arrivals to pair whoever the start left waiting, then one more who waits alone.
    const arrivals = late.slice(0, waiting.length === 1 ? 2 : 3);
    for (const id of arrivals) await events!.checkIn(DEMO_NIGHT_ID, id);
    const after = (await events!.loadTonight(NOW))!;
    const added = after.rounds[0]!.boards.slice(start.rounds[0]!.boards.length);
    const order = [...waiting, ...arrivals];
    expect(added.map((board) => ({ board: board.board, white: board.white.userId, black: board.black!.userId }))).toEqual([
      { board: start.rounds[0]!.boards.length + 1, white: order[0], black: order[1] },
    ]);
    // The start's boards are as they were, nobody is on two, and the last arrival waits.
    expect(after.rounds[0]!.boards.slice(0, start.rounds[0]!.boards.length)).toEqual(start.rounds[0]!.boards);
    expect(new Set(onABoard(after)).size).toBe(onABoard(after).length);
    expect(onABoard(after)).not.toContain(order[2]);
  });

  it("frees a no-show's opponent when an organizer marks the no-show as left", async () => {
    const { demo, organize, events } = demoOn();
    demo.signInAs("organizer");
    await saveNight(organize!, { format: "casual" });
    await organize!.pairCasualNight!(DEMO_NIGHT_ID);
    const start = (await events!.loadTonight(NOW))!;
    const first = start.rounds[0]!.boards[0]!;
    const noShow = first.white.userId;
    const opponent = first.black!.userId;
    const organizer = start.attendees.find((person) => person.checkedIn && ![noShow, opponent].includes(person.userId));
    expect(noShow).not.toBe(organizer?.userId);

    await events!.undoCheckIn(DEMO_NIGHT_ID, noShow);
    const after = (await events!.loadTonight(NOW))!;
    const boardOf = (id: string) => after.rounds[0]!.boards.find((board) => board.white.userId === id || board.black?.userId === id);
    // The no-show is on no board. Their opponent is too, or plays whoever the start left waiting, on the board they were at.
    expect(boardOf(noShow)).toBeUndefined();
    const again = boardOf(opponent);
    if (again) expect(again.board).toBe(first.board);
    else expect(after.rounds[0]!.boards).toHaveLength(start.rounds[0]!.boards.length - 1);
    // The next arrival plays whoever is waiting.
    const late = after.attendees.find((person) => !person.checkedIn && person.userId !== noShow)!.userId;
    await events!.checkIn(DEMO_NIGHT_ID, late);
    const then = (await events!.loadTonight(NOW))!;
    const seated = then.rounds[0]!.boards.flatMap((board) => [board.white.userId, board.black!.userId]);
    expect(seated).toContain(opponent);
    expect(new Set(seated).size).toBe(seated.length);
    expect(seated).not.toContain(noShow);
  });

  it("refuses to pair a Swiss night as a casual one", async () => {
    const { demo, organize } = demoOn();
    demo.signInAs("organizer");
    await expect(organize!.pairCasualNight!(DEMO_NIGHT_ID)).rejects.toBeInstanceOf(StaleError);
  });

  it("pairs the next round with a player's own last report, as report-result does", async () => {
    const { demo, organize, events } = demoOn();
    demo.signInAs("organizer");
    demo.setNight("open");
    demo.pairNextRound();
    const played = (await events!.loadTonight(NOW))!.rounds[0]!.boards.filter((board) => board.black !== null);
    for (const board of played.slice(0, -1)) await organize!.setResult(board.gameId, "1-0", { status: "pending", result: null });
    expect((await events!.loadTonight(NOW))!.rounds).toHaveLength(1);
    const last = played.at(-1)!;
    await events!.reportResult(last.gameId, last.white.userId, "1/2-1/2");
    expect((await events!.loadTonight(NOW))!.rounds.map((round) => round.number)).toEqual([1, 2]);
  });

  it("pairs the next round with a round's last result, unless it is held or switched off", async () => {
    const { demo, organize, events } = demoOn();
    demo.signInAs("organizer");
    demo.setNight("open");
    demo.pairNextRound();
    expect((await events!.loadTonight(NOW))!.rounds.map((round) => round.number)).toEqual([1]);
    /** The organizer sets every result of the latest round: the last pairs the next by itself. */
    const setEvery = async () => {
      const latest = (await events!.loadTonight(NOW))!.rounds.at(-1)!;
      for (const board of latest.boards.filter((candidate) => candidate.black !== null && candidate.status === "pending")) {
        await organize!.setResult(board.gameId, "1-0", { status: "pending", result: null });
      }
    };
    await setEvery();
    expect((await events!.loadTonight(NOW))!.rounds.map((round) => round.number)).toEqual([1, 2]);

    // Held: the round is over and round 3 waits for the organizer, who pairs it, which lets the hold go.
    await organize!.holdNextRound!(DEMO_NIGHT_ID, true);
    await setEvery();
    const held = (await events!.loadTonight(NOW))!;
    expect(held.night.nextRoundHeld).toBe(true);
    expect(held.rounds.map((round) => round.number)).toEqual([1, 2]);
    demo.pairNextRound();
    const paired = (await events!.loadTonight(NOW))!;
    expect(paired.rounds.map((round) => round.number)).toEqual([1, 2, 3]);
    expect(paired.night.nextRoundHeld).toBe(false);

    // By hand: nothing pairs by itself.
    await saveNight(organize!, { format: "swiss", autoRounds: false });
    await setEvery();
    const byHand = (await events!.loadTonight(NOW))!;
    expect(byHand.night.autoRounds).toBe(false);
    expect(byHand.rounds.map((round) => round.number)).toEqual([1, 2, 3]);
  });

  it("pairs the demo night with accelerated pairings when the organizer turns them on", async () => {
    /** Round 1's boards, White against Black, from a fresh demo with the night saved this way. */
    async function round1(accelerated: boolean) {
      const { demo, organize, events, functions } = demoOn();
      demo.signInAs("organizer");
      await saveNight(organize!, { format: "swiss", accelerated });
      expect((await organize!.loadNight(DEMO_NIGHT_ID))!.accelerated === true).toBe(accelerated);
      const room = (await events!.loadTonight(NOW))!.attendees.filter((person) => person.checkedIn).map((person) => person.userId);
      const paired = await functions!.pairRound(DEMO_NIGHT_ID, 1);
      const boards = paired.round.boards.filter((board) => !board.bye).map((board) => `${board.whiteId}-${board.blackId}`);
      return { room, boards };
    }
    const on = await round1(true);
    const off = await round1(false);
    // As the rules pair the same room, by club rating: on, the top two of the four left after the bye meet.
    const players = on.room.map((id) => ({ id, rating: demoRating(id) }));
    const expected = (accelerated: boolean) =>
      pairSwissRound(players, [], { totalRounds: 5, accelerated }).boards.map((board) => `${board.white}-${board.black}`);
    expect(on.boards).toEqual(expected(true));
    expect(off.boards).toEqual(expected(false));
    expect(on.boards).not.toEqual(off.boards);
  });
});

describe("the demo organizer's taps at a social meetup that keeps finding games", () => {
  /** An organizer's demo: a social meetup with this many boards, started with the five in the room. */
  function running(boards: number) {
    const on = demoOn();
    on.demo.signInAs("organizer");
    on.demo.setCasual(true);
    on.demo.setBoards(boards);
    on.demo.startCasual();
    const load = async () => (await on.events!.loadTonight(new Date()))!;
    const tap = (...args: Parameters<NonNullable<OrganizerStore["roomTap"]>>) => on.organize!.roomTap!(...args);
    return { ...on, load, tap };
  }
  const playing = (tonight: Tonight) => tonight.rounds[0]!.boards.map((board) => [board.board, board.white.userId, board.black?.userId]);

  it("takes a board count from the meetup's form before the start, and the meetup then keeps finding games", async () => {
    const on = demoOn();
    on.demo.signInAs("organizer");
    on.demo.setCasual(true);
    const saved = async (boards: string) => {
      const checked = checkNight({ ...draftOfNight((await on.organize!.loadNight(DEMO_NIGHT_ID))!), boards });
      if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
      await on.organize!.updateNight(DEMO_NIGHT_ID, checked.fields);
      return (await on.organize!.loadNight(DEMO_NIGHT_ID))!.boards;
    };
    expect(await saved("12")).toBe(12);
    expect(await saved("")).toBeNull();
    expect(await saved("2")).toBe(2);
    on.demo.startCasual();
    expect((await on.events!.loadTonight(new Date()))!.looking).toBeDefined();
  });

  it("ends a game, whose board goes to whoever is next in line, and takes that back", async () => {
    const on = running(2);
    const start = await on.load();
    expect(start.looking).toHaveLength(1);
    const next = start.looking![0]!.userId;
    const game = start.rounds[0]!.boards[0]!;
    const tapId = await on.tap(DEMO_NIGHT_ID, { kind: "end", gameId: game.gameId });
    expect(tapId).toEqual(expect.any(String));
    const ended = await on.load();
    expect(ended.rounds[0]!.boards.map((board) => board.board)).toEqual([2]);
    expect(ended.looking!.find((wait) => wait.userId === next)).toMatchObject({ board: game.board });

    await on.organize!.takeBackRoomTap!(DEMO_NIGHT_ID, tapId!);
    expect(playing(await on.load())).toEqual(playing(start));
  });

  it("marks a free board in use, and frees it again", async () => {
    const on = running(12);
    expect((await on.load()).inUse).toEqual([]);
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "mark", board: 5 })).toEqual(expect.any(String));
    expect((await on.load()).inUse).toEqual([5]);
    // A board with a game on it, or one marked already, is the database's refusal: the room moved.
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "mark", board: 1 })).rejects.toBeInstanceOf(StaleError);
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "mark", board: 5 })).rejects.toBeInstanceOf(StaleError);
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "free", board: 5 })).toEqual(expect.any(String));
    expect((await on.load()).inUse).toEqual([]);
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "free", board: 5 })).rejects.toBeInstanceOf(StaleError);
  });

  it("finds a game for a player, takes them out of the line, and seats someone with whoever waits", async () => {
    const on = running(12);
    const start = await on.load();
    // Five are in on twelve boards: two games, and the fifth waits at a board of their own.
    const first = start.rounds[0]!.boards[0]!;
    const fifth = start.looking![0]!.userId;
    // Someone in a game is refused: end it first.
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "find_for", playerId: first.white.userId })).rejects.toBeInstanceOf(StaleError);
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "drop", playerId: fifth })).toEqual(expect.any(String));
    expect((await on.load()).looking).toEqual([]);
    // Nobody to take out of the line: nothing changed, so no tap to take back.
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "drop", playerId: fifth })).toBeNull();

    // Ending a game leaves its two players in no game and not looking.
    await on.tap(DEMO_NIGHT_ID, { kind: "end", gameId: first.gameId });
    expect((await on.load()).looking).toEqual([]);
    const waiter = first.white.userId;
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "find_for", playerId: waiter })).toEqual(expect.any(String));
    expect((await on.load()).looking).toEqual([expect.objectContaining({ userId: waiter, board: first.board })]);

    // A tap that names anyone but the one waiting there is refused, as the database refuses it.
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "seat", board: first.board, playerId: fifth, withId: first.black!.userId })).rejects.toBeInstanceOf(StaleError);
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "seat", board: first.board, playerId: fifth, withId: waiter })).toEqual(expect.any(String));
    const seated = (await on.load()).rounds[0]!.boards.find((board) => board.board === first.board)!;
    expect([seated.white.userId, seated.black?.userId]).toEqual([waiter, fifth]);
    // Nobody waits at a board with a game on it.
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "seat", board: first.board, playerId: first.black!.userId, withId: waiter })).rejects.toBeInstanceOf(StaleError);
  });

  /** What the organizer's map reads of the room: the games that are on, who is looking and where, and the marks. */
  const mapOf = (tonight: Tonight) => ({ rounds: tonight.rounds, looking: tonight.looking, inUse: tonight.inUse });

  it("seats someone with whoever waits at a board, and takes that back", async () => {
    const on = running(12);
    const first = (await on.load()).rounds[0]!.boards[0]!;
    await on.tap(DEMO_NIGHT_ID, { kind: "end", gameId: first.gameId });
    // The two whose game ended are in no game, and the fifth still waits at a board of their own.
    const before = await on.load();
    const waiting = before.looking![0]!;
    const tapId = await on.tap(DEMO_NIGHT_ID, { kind: "seat", board: waiting.board!, playerId: first.white.userId, withId: waiting.userId });
    const seated = await on.load();
    expect(seated.looking).toEqual([]);
    expect(playing(seated)).toContainEqual([waiting.board, waiting.userId, first.white.userId]);

    await on.organize!.takeBackRoomTap!(DEMO_NIGHT_ID, tapId!);
    expect(mapOf(await on.load())).toEqual(mapOf(before));
    // Taken back already: no failure, and nothing more changes.
    await on.organize!.takeBackRoomTap!(DEMO_NIGHT_ID, tapId!);
    expect(mapOf(await on.load())).toEqual(mapOf(before));
  });

  it("marks a free board in use, and takes that back", async () => {
    const on = running(12);
    const before = await on.load();
    const tapId = await on.tap(DEMO_NIGHT_ID, { kind: "mark", board: 5 });
    expect((await on.load()).inUse).toEqual([5]);

    await on.organize!.takeBackRoomTap!(DEMO_NIGHT_ID, tapId!);
    expect(mapOf(await on.load())).toEqual(mapOf(before));
  });

  it("finds a game for a player, who is sent to the one waiting, and takes that back", async () => {
    const on = running(12);
    const first = (await on.load()).rounds[0]!.boards[0]!;
    await on.tap(DEMO_NIGHT_ID, { kind: "end", gameId: first.gameId });
    const before = await on.load();
    const waiting = before.looking![0]!;
    const tapId = await on.tap(DEMO_NIGHT_ID, { kind: "find_for", playerId: first.white.userId });
    const found = await on.load();
    expect(found.looking).toEqual([]);
    expect(playing(found)).toContainEqual([waiting.board, waiting.userId, first.white.userId]);

    await on.organize!.takeBackRoomTap!(DEMO_NIGHT_ID, tapId!);
    const back = await on.load();
    expect(mapOf(back)).toEqual(mapOf(before));
    // The one who was waiting has the wait they had, not a new one.
    expect(back.looking).toEqual([waiting]);
  });

  it("takes a player out of the line, and takes that back", async () => {
    const on = running(12);
    const before = await on.load();
    const waiting = before.looking![0]!;
    const tapId = await on.tap(DEMO_NIGHT_ID, { kind: "drop", playerId: waiting.userId });
    expect((await on.load()).looking).toEqual([]);

    await on.organize!.takeBackRoomTap!(DEMO_NIGHT_ID, tapId!);
    const back = await on.load();
    expect(mapOf(back)).toEqual(mapOf(before));
    expect(back.looking).toEqual([waiting]);
  });

  it("refuses an organizer's Undo after thirty seconds, or once the room has moved on, as the database refuses it", async () => {
    const on = running(12);
    const late = await on.tap(DEMO_NIGHT_ID, { kind: "mark", board: 5 });
    const marked = await on.load();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31_000 });
    await expect(on.organize!.takeBackRoomTap!(DEMO_NIGHT_ID, late!)).rejects.toBeInstanceOf(StaleError);
    expect(mapOf(await on.load())).toEqual(mapOf(marked));

    // In time, but the one taken out of the line is looking again.
    const waiting = marked.looking![0]!;
    const dropped = await on.tap(DEMO_NIGHT_ID, { kind: "drop", playerId: waiting.userId });
    await on.tap(DEMO_NIGHT_ID, { kind: "find_for", playerId: waiting.userId });
    await expect(on.organize!.takeBackRoomTap!(DEMO_NIGHT_ID, dropped!)).rejects.toBeInstanceOf(StaleError);
  });

  it("is an organizer's only, and only at a meetup that keeps finding games", async () => {
    const on = running(12);
    on.demo.signInAs("player");
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "mark", board: 9 })).rejects.toThrow();
    expect((await on.load()).inUse).toEqual([]);

    const plain = demoOn();
    plain.demo.signInAs("organizer");
    plain.demo.setCasual(true);
    plain.demo.startCasual();
    await expect(plain.organize!.roomTap!(DEMO_NIGHT_ID, { kind: "mark", board: 9 })).rejects.toBeInstanceOf(StaleError);
    expect(await plain.events!.loadTonight(new Date())).not.toHaveProperty("inUse");
  });
});

describe("the demo's social meetup that keeps finding games", () => {
  const ME = PEOPLE.player.id;

  /** A social meetup with this many boards, the player checked in with the five in the room, and started. */
  async function started(boards: number) {
    const on = demoOn();
    on.demo.signInAs("player");
    on.demo.setCasual(true);
    on.demo.setBoards(boards);
    await on.events!.checkIn(DEMO_NIGHT_ID, ME);
    on.demo.startCasual();
    const load = async () => (await on.events!.loadTonight(new Date()))!;
    const tap = (...args: Parameters<NonNullable<EventStore["roomTap"]>>) => on.events!.roomTap!(...args);
    return { ...on, load, tap };
  }
  const seat = (tonight: Tonight, id: string) => seatOf(tonight, id, new Date());
  const gameOf = (tonight: Tonight, id: string) => tonight.rounds[0]!.boards.find((board) => board.white.userId === id || board.black?.userId === id);
  const opponentOf = (tonight: Tonight, id: string) => {
    const game = gameOf(tonight, id)!;
    return game.white.userId === id ? game.black!.userId : game.white.userId;
  };

  it("offers a board count on a social meetup only, and only until it starts", () => {
    const { demo } = demoOn();
    demo.setBoards(12);
    expect(demo.get().boards).toBeNull();
    demo.setCasual(true);
    expect(demo.get().boards).toBeNull();
    demo.setBoards(12);
    expect(demo.get().boards).toBe(12);
    demo.startCasual();
    demo.setBoards(4);
    expect(demo.get().boards).toBe(12);
    // Back to a Swiss meetup: the count goes with the format.
    demo.setCasual(false);
    expect(demo.get().boards).toBeNull();
  });

  it("starts with no more games than boards, and whoever checked in last next in line", async () => {
    const { load } = await started(2);
    const tonight = await load();
    expect(tonight.night).toMatchObject({ format: "casual", boards: 2 });
    expect(tonight.rounds[0]!.boards.map((board) => board.board)).toEqual([1, 2]);
    expect(tonight.rounds[0]!.boards.every((board) => board.heldBy === null && typeof board.pairedAt === "string")).toBe(true);
    // Six are in: four play, and two have no board. Nobody is in two places.
    expect(tonight.looking).toHaveLength(2);
    expect(tonight.looking!.every((wait) => wait.board === null)).toBe(true);
    // Put in line in the same instant, one is still behind the other.
    expect(tonight.looking!.map((wait) => seat(tonight, wait.userId))).toEqual([
      { kind: "next", ahead: 0 },
      { kind: "next", ahead: 1 },
    ]);
    const placed = [...tonight.rounds[0]!.boards.flatMap((board) => [board.white.userId, board.black!.userId]), ...tonight.looking!.map((wait) => wait.userId)];
    expect(new Set(placed).size).toBe(6);
  });

  it("ends the player's game and has them wait at their board, then sends the next person to them", async () => {
    const on = await started(12);
    const start = await on.load();
    const mine = gameOf(start, ME)!;
    const first = opponentOf(start, ME);
    expect(seat(start, ME)).toMatchObject({ kind: "playing", board: mine.board, met: "both-sent" });

    const tapId = await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: mine.gameId });
    expect(typeof tapId).toBe("string");
    const waiting = await on.load();
    // Nobody else is looking, so they wait where they sat. The one they played is in no game.
    expect(seat(waiting, ME)).toEqual({ kind: "waiting", board: mine.board });
    expect(seat(waiting, first)).toEqual({ kind: "idle" });
    // The same tap again, sent late: the game it names is over, and they are looking already.
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: mine.gameId })).toBeNull();

    // The one they just played asks for a game: nobody is sent straight back to the person they played, so both wait.
    on.demo.someoneWantsAGame();
    const both = await on.load();
    expect(seat(both, ME)).toEqual({ kind: "waiting", board: mine.board });
    expect(seat(both, first)).toMatchObject({ kind: "waiting" });

    // Someone from another board asks for a game: they are sent to the player, who has waited longest and has White.
    on.demo.someoneWantsAGame();
    const sent = await on.load();
    const comer = opponentOf(sent, ME);
    expect(comer).not.toBe(first);
    expect(seat(sent, ME)).toMatchObject({ kind: "playing", board: mine.board, colour: "white", met: "they-come" });
    expect(seat(sent, comer)).toMatchObject({ kind: "playing", board: mine.board, colour: "black", met: "they-wait" });
    expect(gameOf(sent, ME)!.gameId).not.toBe(mine.gameId);
    expect(gameOf(sent, ME)!.heldBy).toBe(ME);
  });

  it("leaves a game alone when the tap names another one", async () => {
    const on = await started(12);
    const before = await on.load();
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: null })).toBeNull();
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: "demo-room-game-999" })).toBeNull();
    expect((await on.load()).rounds).toEqual(before.rounds);
  });

  it("takes a tap back while the room is as the tap left it, and not after", async () => {
    const on = await started(12);
    const start = await on.load();
    const mine = gameOf(start, ME)!;
    const tapId = (await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: mine.gameId }))!;
    await on.events!.takeBackTap!(tapId);
    expect((await on.load()).rounds).toEqual(start.rounds);
    // Taken back already: no failure, and nothing more changes.
    await on.events!.takeBackTap!(tapId);
    expect((await on.load()).rounds).toEqual(start.rounds);

    const again = (await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: mine.gameId }))!;
    on.demo.someoneWantsAGame();
    await expect(on.events!.takeBackTap!(again)).rejects.toMatchObject({ name: "RoomTapRefusedError", code: "FSK05" });
    await expect(on.events!.takeBackTap!("no-such-tap")).rejects.toBeInstanceOf(RoomTapRefusedError);
  });

  it("refuses an Undo after thirty seconds", async () => {
    const on = await started(12);
    const mine = gameOf(await on.load(), ME)!;
    const tapId = (await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: mine.gameId }))!;
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31_000 });
    await expect(on.events!.takeBackTap!(tapId)).rejects.toMatchObject({ code: "FSK05" });
  });

  it("stops looking", async () => {
    const on = await started(12);
    const mine = gameOf(await on.load(), ME)!;
    await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: mine.gameId });
    expect(typeof (await on.tap(DEMO_NIGHT_ID, { kind: "stop" }))).toBe("string");
    expect(seat(await on.load(), ME)).toEqual({ kind: "idle" });
    // Not looking: there is nothing to stop.
    expect(await on.tap(DEMO_NIGHT_ID, { kind: "stop" })).toBeNull();
  });

  it("takes a pairing as never made when the player says nobody is at the board, and keeps their place", async () => {
    const on = await started(12);
    const start = await on.load();
    const mine = gameOf(start, ME)!;
    const first = opponentOf(start, ME);
    await on.tap(DEMO_NIGHT_ID, { kind: "say", seen: "nobody" });
    const after = await on.load();
    // The one who said so waits at the board; the other is out of the line until they tap.
    expect(seat(after, ME)).toEqual({ kind: "waiting", board: mine.board });
    expect(seat(after, first)).toEqual({ kind: "idle" });
    // It never happened, so the two may be sent to each other again: the one in no game asks for one.
    on.demo.someoneWantsAGame();
    expect(opponentOf(await on.load(), ME)).toBe(first);
  });

  it("marks the board in use when the player says a game is already on, and finds them another", async () => {
    const on = await started(12);
    const start = await on.load();
    const mine = gameOf(start, ME)!;
    await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: mine.gameId });
    await on.tap(DEMO_NIGHT_ID, { kind: "say", seen: "in_use" });
    const moved = seat(await on.load(), ME);
    expect(moved).toMatchObject({ kind: "waiting" });
    expect(moved).not.toEqual({ kind: "waiting", board: mine.board });
    // Nothing to say it about once they have stopped looking.
    await on.tap(DEMO_NIGHT_ID, { kind: "stop" });
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "say", seen: "in_use" })).rejects.toMatchObject({ name: "RoomTapRefusedError", code: "FSK06" });
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "say", seen: "nobody" })).rejects.toMatchObject({ code: "FSK06" });
  });

  it("does not end a game made less than a minute ago, or mark a fourth board for one player, as the database refuses them", async () => {
    const on = await started(12);
    // The demo's first games are a minute old, so the first tap ends one, and the player waits at a board.
    await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: gameOf(await on.load(), ME)!.gameId });
    // Three boards marked in use, each time given the next free one, and no fourth.
    for (let said = 0; said < 3; said += 1) await on.tap(DEMO_NIGHT_ID, { kind: "say", seen: "in_use" });
    const third = seat(await on.load(), ME);
    expect(third).toMatchObject({ kind: "waiting" });
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "say", seen: "in_use" })).rejects.toMatchObject({ name: "RoomTapRefusedError", code: "FSK09" });
    expect(seat(await on.load(), ME)).toEqual(third);
    // Others ask for a game until one is sent to the player. That game is new: a tap does not end it.
    for (let asked = 0; asked < 5 && !gameOf(await on.load(), ME); asked += 1) on.demo.someoneWantsAGame();
    const paired = gameOf(await on.load(), ME)!;
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: paired.gameId })).rejects.toMatchObject({ name: "RoomTapRefusedError", code: "FSK08" });
    expect(gameOf(await on.load(), ME)!.gameId).toBe(paired.gameId);
  });

  it("puts a late arrival in line the moment they check in", async () => {
    const on = await started(12);
    const start = await on.load();
    const late = start.attendees.find((person) => !person.checkedIn)!.userId;
    await on.events!.undoCheckIn(DEMO_NIGHT_ID, ME);
    // The player left within five minutes of the pairing: it never happened, and the one who remains waits where they sit.
    const left = await on.load();
    const stayed = opponentOf(start, ME);
    expect(gameOf(left, ME)).toBeUndefined();
    expect(seat(left, stayed)).toEqual({ kind: "waiting", board: gameOf(start, ME)!.board });
    // Nothing says they left: they read the check-in card again.
    expect(left.attendees.find((person) => person.userId === ME)).toMatchObject({ checkedIn: false, leftAfterRound: null });
    expect(seat(left, ME)).toBeNull();

    on.demo.signInAs("organizer");
    await on.events!.checkIn(DEMO_NIGHT_ID, late);
    on.demo.signInAs("player");
    const after = await on.load();
    expect(opponentOf(after, late)).toBe(stayed);
    expect(gameOf(after, late)).toMatchObject({ board: gameOf(start, ME)!.board, heldBy: stayed });
  });

  it("says a player who left after a game that ended has left, so they can come back by themselves", async () => {
    const on = await started(12);
    const start = await on.load();
    // Their game is over: they ask for the next one, then leave.
    await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: gameOf(start, ME)!.gameId });
    await on.events!.undoCheckIn(DEMO_NIGHT_ID, ME);
    const left = await on.load();
    expect(left.attendees.find((person) => person.userId === ME)).toMatchObject({ checkedIn: false, leftAfterRound: 1 });
  });

  it("refuses a tap from someone not checked in, and at a meetup that is not finding games", async () => {
    const on = await started(12);
    await on.events!.undoCheckIn(DEMO_NIGHT_ID, ME);
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: null })).rejects.toMatchObject({ name: "RoomTapRefusedError", code: "FSK04" });

    const plain = demoOn();
    plain.demo.signInAs("organizer");
    plain.demo.setCasual(true);
    plain.demo.startCasual();
    await expect(plain.events!.roomTap!(DEMO_NIGHT_ID, { kind: "find", endingGameId: null })).rejects.toMatchObject({ code: "FSK03" });
    expect((await plain.events!.loadTonight(new Date()))!).not.toHaveProperty("looking");
  });

  it("has someone else ask for a game, and a game end, from the demo strip", async () => {
    const on = await started(2);
    const start = await on.load();
    expect(on.demo.get()).toMatchObject({ boards: 2, canWantAGame: true, canEndAGame: true });
    const wasLooking = start.looking!.map((wait) => wait.userId);

    // A game ends: its board goes to the line, where two were waiting for one.
    on.demo.aGameEnds();
    const freed = await on.load();
    expect(freed.rounds[0]!.boards).toHaveLength(2);
    expect(freed.looking).toEqual([]);
    expect(wasLooking.every((id) => seat(freed, id)?.kind === "playing")).toBe(true);

    // Someone asks for a game: they wait, or they are sent to whoever was waiting.
    on.demo.someoneWantsAGame();
    const asked = await on.load();
    expect(asked.looking!.length + asked.rounds[0]!.boards.length * 2).toBeGreaterThan(4);
    // The player themselves is never the one the strip moves.
    expect(on.demo.get().canWantAGame).toBe(true);
  });

  it("ends every game and every wait when the meetup closes", async () => {
    const on = await started(2);
    on.demo.signInAs("organizer");
    await on.organize!.closeCasualNight!(DEMO_NIGHT_ID);
    const closed = await on.load();
    expect(closed.night.status).toBe("closed");
    expect(closed).not.toHaveProperty("looking");
    expect(on.demo.get()).toMatchObject({ canWantAGame: false, canEndAGame: false });
    await expect(on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: null })).rejects.toMatchObject({ code: "FSK03" });
  });

  it("keeps every game of the evening once the meetup closes, as the database reads it", async () => {
    const on = await started(2);
    const start = await on.load();
    // A game ends, and its board goes to the two who were next in line.
    on.demo.aGameEnds();
    const after = await on.load();
    const evening = new Set([...start.rounds[0]!.boards, ...after.rounds[0]!.boards].map((board) => board.gameId));
    expect(evening.size).toBe(3);
    on.demo.signInAs("organizer");
    await on.organize!.closeCasualNight!(DEMO_NIGHT_ID);
    const boards = (await on.load()).rounds[0]!.boards;
    expect(new Set(boards.map((board) => board.gameId))).toEqual(evening);
    // By board, then in the order made, each with when it was made.
    const order = boards.map((board) => [board.board, board.pairedAt] as const);
    expect(order).toEqual([...order].sort(([a, at], [b, bt]) => a - b || at!.localeCompare(bt!)));
    expect(boards.every((board) => typeof board.pairedAt === "string")).toBe(true);
  });

  it("keeps the room across a reload of the tab", async () => {
    const on = await started(12);
    const mine = gameOf(await on.load(), ME)!;
    await on.tap(DEMO_NIGHT_ID, { kind: "find", endingGameId: mine.gameId });
    const before = await on.load();
    const again = demoOn(on.storage);
    expect((await again.events!.loadTonight(new Date()))!.looking).toEqual(before.looking);
  });
});
