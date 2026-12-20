import {
  boardNames,
  checkinClosesNextDay,
  checkPlayerName,
  checkNight,
  checkSeason,
  clubTimeToIso,
  draftOfNight,
  groupNights,
  isoToClubTime,
  mayBeRoleTaken,
  nextDay,
  noSuchTimeLine,
  onClubClock,
  refusedInWords,
  newNightDraft,
  headcount,
  nightDurationNote,
  nightLine,
  resultInNames,
  roleTakenAway,
  seasonOn,
  seasonsLine,
  spacesNote,
  DEFAULT_SPACES_GRACE_MINUTES,
  MAX_SPACES_GRACE_MINUTES,
  SPACES_GRACE_HINT,
  StaleError,
  swapQuestion,
  swapSeats,
  flipsColours,
  seatLabel,
  statusLook,
  stillUp,
  tableIsBehind,
  timeControlNote,
  UNDO_FOR_MS,
  type NightCalendar,
  type NightDraft,
  type OrganizerNight,
} from "./organize";
import type { Board, BoardResult, Tonight } from "../events/events";
import { checkProfile } from "../profile/profile";

describe("a closed night's table against its games", () => {
  const player = (userId: string) => ({ userId, displayName: userId, rating: 1000 });
  const game = (n: number, white: string, black: string | null, result: BoardResult): Board => ({
    board: n,
    gameId: `g${n}`,
    white: player(white),
    black: black === null ? null : player(black),
    result,
    status: "final",
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
  });
  /** Two rounds: a win, a draw, a bye, then a forfeit and a game neither came to. */
  const rounds = (board1: BoardResult = "1-0") => [
    { number: 1, boards: [game(1, "ana", "ben", board1), game(2, "cal", "dee", "1/2-1/2"), game(3, "eve", null, "+/-")] },
    { number: 2, boards: [game(1, "ana", "cal", "-/+"), game(2, "ben", "dee", "-/-")] },
  ];
  const table = (points: Record<string, number>): Tonight["final"] =>
    Object.entries(points).map(([userId, gamePoints], index) => ({ userId, place: index + 1, gamePoints, seasonPoints: 0 }));
  const night = (final: Tonight["final"], board1?: BoardResult): Tonight => ({
    night: { id: "e1", name: "A night", status: "closed", format: "swiss", startsAt: "", checkinOpensAt: "", checkinClosesAt: "", location: null, rounds: 5, timeControl: { minutes: 10, increment: 0 } },
    attendees: [],
    rounds: rounds(board1),
    final,
  });
  // Ben lost a game and forfeited another by absence, so close-night may leave him out or give him nothing.
  const asWritten = { ana: 1, cal: 1.5, dee: 0.5, eve: 1 };

  it("adds up when each player has what their games give: a win, a draw, a bye, a forfeit", () => {
    expect(tableIsBehind(night(table(asWritten)))).toBe(false);
    expect(tableIsBehind(night(table({ ...asWritten, ben: 0 })))).toBe(false);
  });

  it("is behind once a result is corrected and the table still has the old one", () => {
    expect(tableIsBehind(night(table(asWritten), "0-1"))).toBe(true);
    expect(tableIsBehind(night(table(asWritten), "1/2-1/2"))).toBe(true);
  });

  it("is behind when the table has someone the games don't", () => {
    expect(tableIsBehind(night(table({ ...asWritten, zed: 0 })))).toBe(true);
  });

  it("adds up a second bye on the same night as nothing, as close-night scores it", () => {
    // Eve sits out round 3 as well. Her first bye is her point; the second adds nothing.
    const twice: Tonight = { ...night(table(asWritten)), rounds: [...rounds(), { number: 3, boards: [game(1, "ana", "dee", "1-0"), game(2, "eve", null, "+/-")] }] };
    const after = { ...asWritten, ana: 2 };
    expect(tableIsBehind({ ...twice, final: table(after) })).toBe(false);
    expect(tableIsBehind({ ...twice, final: table({ ...after, eve: 2 }) })).toBe(true);
    // Whatever order the rounds arrive in.
    expect(tableIsBehind({ ...twice, rounds: [...twice.rounds].reverse(), final: table(after) })).toBe(false);
  });

  it("has nothing to compare while the night is open, or when no table was read", () => {
    expect(tableIsBehind(night(null, "0-1"))).toBe(false);
    expect(tableIsBehind(night([], "0-1"))).toBe(false);
  });
});

describe("a line for an action just done", () => {
  it("stays up for about ten seconds", () => {
    const done = [
      { key: "game-g1", text: "Board 1 set to 1-0.", detail: "1-0", at: 1_000 },
      { key: "person-u1", text: "Ana checked in.", detail: "in:coming", name: "Ana", at: 9_000 },
    ];
    expect(stillUp(done, 10_000)).toEqual(done);
    expect(stillUp(done, 1_000 + UNDO_FOR_MS)).toEqual([done[1]]);
    expect(stillUp(done, 9_000 + UNDO_FOR_MS)).toEqual([]);
  });
});

describe("what a board's two players are called on a button", () => {
  it("is their first names", () => {
    expect(boardNames("Priya Raman", "Marcus Bell")).toEqual({ white: "Priya", black: "Marcus" });
    expect(boardNames("  Walk-in Wes ", "Ana")).toEqual({ white: "Walk-in", black: "Ana" });
  });

  it("is their full names when the two share a first name, however it is cased", () => {
    expect(boardNames("Chris Murphy", "Chris Morgan")).toEqual({ white: "Chris Murphy", black: "Chris Morgan" });
    expect(boardNames("sam Lee", "Sam Okafor")).toEqual({ white: "sam Lee", black: "Sam Okafor" });
  });
});

describe("a result in the players' names", () => {
  it("says who won a played game, with the score, and never White or Black", () => {
    expect(resultInNames("1-0", "Ana Silva", "Ben Okafor")).toBe("Ana Silva won (1-0)");
    expect(resultInNames("0-1", "Ana Silva", "Ben Okafor")).toBe("Ben Okafor won (0-1)");
    expect(resultInNames("1/2-1/2", "Ana Silva", "Ben Okafor")).toBe("a draw (½-½)");
  });

  it("says a forfeit is one, and who did not play, so it can't be read as a played result", () => {
    expect(resultInNames("+/-", "Ana Silva", "Ben Okafor")).toBe("Ana Silva wins by forfeit: Ben Okafor did not play");
    expect(resultInNames("-/+", "Ana Silva", "Ben Okafor")).toBe("Ben Okafor wins by forfeit: Ana Silva did not play");
    expect(resultInNames("-/-", "Ana Silva", "Ben Okafor")).toBe("neither played, so nobody scores");
  });
});

describe("the club's time", () => {
  it("names the instant a day and time on the club's clock mean, in winter and in summer", () => {
    expect(clubTimeToIso("2026-11-19", "19:00")).toBe("2026-11-20T00:00:00.000Z");
    expect(clubTimeToIso("2026-07-16", "19:00")).toBe("2026-07-16T23:00:00.000Z");
  });

  it("lands right on the days the clocks change", () => {
    // Summer time ends at 2 AM on 1 November 2026 and starts at 2 AM on 8 March 2026.
    expect(clubTimeToIso("2026-11-01", "19:00")).toBe("2026-11-02T00:00:00.000Z");
    expect(clubTimeToIso("2026-11-01", "00:30")).toBe("2026-11-01T04:30:00.000Z");
    expect(clubTimeToIso("2026-03-08", "19:00")).toBe("2026-03-08T23:00:00.000Z");
    expect(clubTimeToIso("2026-03-08", "01:30")).toBe("2026-03-08T06:30:00.000Z");
  });

  it("reads an instant back as the club's day and time, whatever the offset was written with", () => {
    expect(isoToClubTime("2026-11-20T00:00:00+00:00")).toEqual({ date: "2026-11-19", time: "19:00" });
    expect(isoToClubTime("2026-07-16T23:00:00.000Z")).toEqual({ date: "2026-07-16", time: "19:00" });
    expect(isoToClubTime(clubTimeToIso("2026-03-08", "18:15"))).toEqual({ date: "2026-03-08", time: "18:15" });
  });
});

const draft = (part: Partial<NightDraft> = {}): NightDraft => ({
  name: "Swiss night 5",
  format: "swiss",
  autoRounds: true,
  accelerated: false,
  seasonId: "s1",
  leagueId: "",
  location: "The back room",
  address: "",
  date: "2026-11-26",
  start: "19:00",
  checkinOpens: "18:00",
  checkinCloses: "19:00",
  rounds: "5",
  minutes: "10",
  increment: "0",
  spaces: "",
  spacesGrace: "5",
  boards: "",
  ...part,
});

describe("the night form", () => {
  it("starts a new night today at 7 PM in the club's time, check-in the hour before, five rounds of 10+0", () => {
    // 10 PM on the 19th in Rookwood, already the 20th in UTC.
    expect(newNightDraft(new Date("2026-11-20T03:00:00Z"), "s1")).toEqual({
      name: "",
      // Swiss, starting its rounds by itself.
      format: "swiss",
      autoRounds: true,
      // Accelerated pairings are off unless ticked.
      accelerated: false,
      seasonId: "s1",
      leagueId: "",
      location: "",
      address: "",
      date: "2026-11-19",
      start: "19:00",
      checkinOpens: "18:00",
      checkinCloses: "19:00",
      rounds: "5",
      minutes: "10",
      increment: "0",
      // No limit unless the organizer gives one.
      spaces: "",
      spacesGrace: "5",
      // No board count: a social meetup pairs once at the start unless one is typed.
      boards: "",
    });
    expect(newNightDraft(new Date("2026-11-20T03:00:00Z"), null).seasonId).toBe("");
    // In the league given.
    expect(newNightDraft(new Date("2026-11-20T03:00:00Z"), null, "l2").leagueId).toBe("l2");
  });

  it("starts a saved night's form from what it was saved with", () => {
    const night: OrganizerNight = {
      id: "e1",
      name: "Swiss night 4",
      status: "open",
      format: "swiss",
      startsAt: "2026-11-20T00:00:00+00:00",
      checkinOpensAt: "2026-11-19T23:15:00+00:00",
      checkinClosesAt: "2026-11-20T00:30:00+00:00",
      location: null,
      rounds: null,
      timeControl: { minutes: 15, increment: 5 },
      seasonId: null,
    };
    expect(draftOfNight(night)).toEqual({
      name: "Swiss night 4",
      format: "swiss",
      autoRounds: true,
      accelerated: false,
      seasonId: "",
      leagueId: "",
      location: "",
      address: "",
      date: "2026-11-19",
      start: "19:00",
      checkinOpens: "18:15",
      checkinCloses: "19:30",
      rounds: "5",
      minutes: "15",
      increment: "5",
      spaces: "",
      spacesGrace: "5",
      boards: "",
    });
    expect(draftOfNight({ ...night, spaces: 16 }).spaces).toBe("16");
    expect(draftOfNight({ ...night, format: "casual", boards: 12 }).boards).toBe("12");
    expect(draftOfNight({ ...night, leagueId: "l2" }).leagueId).toBe("l2");
  });

  it("saves the night's times as instants, and a blank place or season as none", () => {
    expect(checkNight(draft({ name: "  Swiss   night 5 ", location: "  ", seasonId: "" }))).toEqual({
      ok: true,
      fields: {
        name: "Swiss night 5",
        format: "swiss",
        autoRounds: true,
        accelerated: false,
        seasonId: null,
        leagueId: null,
        location: null,
        address: null,
        startsAt: "2026-11-27T00:00:00.000Z",
        checkinOpensAt: "2026-11-26T23:00:00.000Z",
        checkinClosesAt: "2026-11-27T00:00:00.000Z",
        rounds: 5,
        minutes: 10,
        increment: 0,
        spaces: null,
        spacesGraceMinutes: 5,
        boards: null,
      },
    });
    expect(checkNight(draft())).toMatchObject({ ok: true, fields: { seasonId: "s1", location: "The back room" } });
  });

  it("saves a night in its season's league, and a night in no season in the league picked", () => {
    const seasons = [{ id: "s1", startsOn: "2026-11-01", endsOn: "2026-12-31", leagueId: "l1" }];
    const leagueOf = (part: Partial<NightDraft>) => {
      const checked = checkNight(draft(part), 0, { seasons });
      return checked.ok ? checked.fields.leagueId : checked.problems;
    };
    expect(leagueOf({ seasonId: "s1", leagueId: "l2" })).toBe("l1");
    expect(leagueOf({ seasonId: "", leagueId: "l2" })).toBe("l2");
    expect(leagueOf({ seasonId: "", leagueId: "" })).toBeNull();
    // A casual night is in no season, and in the league picked.
    expect(leagueOf({ format: "casual", seasonId: "s1", leagueId: "l2" })).toBe("l2");
    // A season the form did not read says nothing: the database puts the night in its season's league.
    expect(checkNight(draft({ seasonId: "s9", leagueId: "l2" }))).toMatchObject({ ok: true, fields: { leagueId: null } });
  });

  it("saves a social meetup's board count: blank for none, or a whole number from 1 to 99", () => {
    const boardsOf = (part: Partial<NightDraft>) => {
      const checked = checkNight(draft({ format: "casual", ...part }));
      return checked.ok ? checked.fields.boards : checked.problems;
    };
    expect(boardsOf({ boards: "" })).toBeNull();
    expect(boardsOf({ boards: "  " })).toBeNull();
    expect(boardsOf({ boards: " 25 " })).toBe(25);
    expect(boardsOf({ boards: "1" })).toBe(1);
    expect(boardsOf({ boards: "99" })).toBe(99);
    for (const typed of ["0", "100", "12.5", "twelve", "-3"]) expect(boardsOf({ boards: typed })).toEqual({ boards: "boards" });
    // Only a social meetup finds games: any other saves none, whatever the field held, as the database holds it.
    expect(boardsOf({ format: "swiss", boards: "25" })).toBeNull();
    expect(boardsOf({ format: "swiss", boards: "twelve" })).toBeNull();
  });

  it("says what is wrong with each field, inside what the database accepts", () => {
    const problems = (part: Partial<NightDraft>) => {
      const checked = checkNight(draft(part));
      return checked.ok ? {} : checked.problems;
    };
    expect(problems({ name: "   " })).toEqual({ name: "name-length" });
    expect(problems({ name: "x".repeat(81) })).toEqual({ name: "name-length" });
    expect(problems({ name: "x".repeat(80) })).toEqual({});
    expect(problems({ date: "" })).toEqual({ date: "date" });
    expect(problems({ date: "2026-13-40" })).toEqual({ date: "date" });
    expect(problems({ start: "7pm", checkinOpens: "25:00", checkinCloses: "" })).toEqual({
      start: "start",
      checkinOpens: "checkin-opens",
      checkinCloses: "checkin-closes",
    });
    expect(problems({ checkinOpens: "19:00", checkinCloses: "19:00" })).toEqual({ checkinCloses: "checkin-order" });
    expect(problems({ checkinOpens: "19:30", checkinCloses: "18:00" })).toEqual({ checkinCloses: "checkin-order" });
    expect(problems({ rounds: "0", minutes: "241", increment: "121" })).toEqual({
      rounds: "rounds",
      minutes: "minutes",
      increment: "increment",
    });
    expect(problems({ rounds: "2.5", minutes: "", increment: "-1" })).toEqual({
      rounds: "rounds",
      minutes: "minutes",
      increment: "increment",
    });
    expect(problems({ rounds: "9", minutes: "240", increment: "120" })).toEqual({});
    // A night under way keeps at least the rounds it has paired.
    const under = (rounds: string) => {
      const checked = checkNight(draft({ rounds }), 3);
      return checked.ok ? {} : checked.problems;
    };
    expect(under("2")).toEqual({ rounds: "rounds-paired" });
    expect(under("3")).toEqual({});
    expect(problems({ rounds: "1", minutes: "1", increment: " 0 " })).toEqual({});
  });

  it("takes Spaces as a whole number from 1 to 500, or blank for no limit", () => {
    const spacesOf = (spaces: string) => {
      const checked = checkNight(draft({ spaces }));
      return checked.ok ? checked.fields.spaces : checked.problems;
    };
    expect(spacesOf("")).toBeNull();
    expect(spacesOf("   ")).toBeNull();
    expect(spacesOf(" 16 ")).toBe(16);
    expect(spacesOf("1")).toBe(1);
    expect(spacesOf("500")).toBe(500);
    expect(spacesOf("0")).toEqual({ spaces: "spaces" });
    expect(spacesOf("501")).toEqual({ spaces: "spaces" });
    expect(spacesOf("15.5")).toEqual({ spaces: "spaces" });
    expect(spacesOf("sixteen")).toEqual({ spaces: "spaces" });
    // An odd number is allowed: the form only suggests an even one.
    expect(spacesOf("15")).toBe(15);
  });

  it("takes 0 to 60 whole minutes to hold spaces after the start, on a night with a limit", () => {
    const graceOf = (spacesGrace: string, spaces = "16") => {
      const checked = checkNight(draft({ spaces, spacesGrace }));
      return checked.ok ? checked.fields.spacesGraceMinutes : checked.problems;
    };
    expect(graceOf("5")).toBe(5);
    expect(graceOf(" 10 ")).toBe(10);
    // Nought releases the spaces at the start, and an hour is the most.
    expect(graceOf("0")).toBe(0);
    expect(graceOf("60")).toBe(60);
    expect(graceOf("61")).toEqual({ spacesGrace: "spaces-grace" });
    expect(graceOf("-1")).toEqual({ spacesGrace: "spaces-grace" });
    expect(graceOf("7.5")).toEqual({ spacesGrace: "spaces-grace" });
    expect(graceOf("five")).toEqual({ spacesGrace: "spaces-grace" });
    // Blank is not none: the form says 0 for that.
    expect(graceOf("")).toEqual({ spacesGrace: "spaces-grace" });
    // A limit that is itself wrong still has its grace checked: both fields are on the form.
    expect(graceOf("61", "600")).toEqual({ spaces: "spaces", spacesGrace: "spaces-grace" });
  });

  it("does not ask for the minutes on a night with no limit, where the field is not shown", () => {
    const graceOf = (spacesGrace: string) => {
      const checked = checkNight(draft({ spaces: "", spacesGrace }));
      return checked.ok ? checked.fields.spacesGraceMinutes : checked.problems;
    };
    // The night keeps what it had, so a limit set later starts from it.
    expect(graceOf("10")).toBe(10);
    // Something the form could not take is saved as the default, not refused: nobody can see it to put it right.
    expect(graceOf("61")).toBe(DEFAULT_SPACES_GRACE_MINUTES);
    expect(graceOf("")).toBe(DEFAULT_SPACES_GRACE_MINUTES);
  });

  it("starts the minutes at five, and a saved night's form from what it was saved with", () => {
    expect(DEFAULT_SPACES_GRACE_MINUTES).toBe(5);
    expect(MAX_SPACES_GRACE_MINUTES).toBe(60);
    expect(newNightDraft(new Date("2026-11-20T03:00:00Z"), null).spacesGrace).toBe("5");
    const night: OrganizerNight = {
      id: "e1",
      name: "Swiss night 4",
      status: "open",
      format: "swiss",
      startsAt: "2026-11-20T00:00:00+00:00",
      checkinOpensAt: "2026-11-19T23:15:00+00:00",
      checkinClosesAt: "2026-11-20T00:30:00+00:00",
      location: null,
      rounds: null,
      timeControl: { minutes: 15, increment: 5 },
      spaces: 16,
      seasonId: null,
    };
    expect(draftOfNight({ ...night, spacesGraceMinutes: 0 }).spacesGrace).toBe("0");
    expect(draftOfNight({ ...night, spacesGraceMinutes: 20 }).spacesGrace).toBe("20");
    // A night read without it, as a store's from before the column, starts at the default.
    expect(draftOfNight(night).spacesGrace).toBe("5");
    expect(SPACES_GRACE_HINT).toBe("Unclaimed spaces go to the room this many minutes after the start. 0 releases them at the start.");
  });

  it("suggests an even number of spaces beside an odd one, and says nothing otherwise", () => {
    expect(spacesNote("15")).toBe("A full meetup of 15 has one player sitting out each round with a bye. 14 or 16 would not.");
    expect(spacesNote(" 1 ")).toBe("A full meetup of 1 has one player sitting out each round with a bye. 2 would not.");
    expect(spacesNote("16")).toBeNull();
    expect(spacesNote("")).toBeNull();
    expect(spacesNote("0")).toBeNull();
    expect(spacesNote("501")).toBeNull();
    expect(spacesNote("fifteen")).toBeNull();
  });
});

describe("the organizer's list of nights", () => {
  /** The line with its no-break spaces read as spaces, for comparing words. */
  const line = ({ shown, said }: { shown: string; said: string }) => ({ shown: shown.replace(/\u00a0/g, " "), said });
  const night = (id: string, startsAt: string): OrganizerNight => ({
    id,
    name: id,
    status: "open",
    format: "swiss",
    startsAt,
    checkinOpensAt: startsAt,
    checkinClosesAt: startsAt,
    location: null,
    rounds: 5,
    timeControl: { minutes: 10, increment: 0 },
    seasonId: null,
  });

  it("puts tonight's nights first, then those to come soonest first, then the past latest first, by the club's day", () => {
    // 11 PM on Friday the 20th in Rookwood: already the 21st in UTC.
    const now = new Date("2026-11-21T04:00:00Z");
    const groups = groupNights(
      [
        night("last week", "2026-11-14T00:00:00Z"),
        night("tonight", "2026-11-21T00:00:00Z"),
        night("next month", "2026-12-19T00:00:00Z"),
        night("two weeks ago", "2026-11-07T00:00:00Z"),
        night("next week", "2026-11-28T00:00:00Z"),
      ],
      now,
    );
    expect(groups.map((group) => [group.title, group.nights.map((n) => n.id)])).toEqual([
      ["Today", ["tonight"]],
      ["Coming up", ["next week", "next month"]],
      ["Past", ["last week", "two weeks ago"]],
    ]);
  });

  it("says when a night is, short and in full: today's by the time, another day's with its weekday, and the year when it isn't this one", () => {
    const now = new Date("2026-11-20T18:00:00Z");
    const at = (startsAt: string) => line(nightLine({ ...night("x", startsAt), status: "draft" }, now));
    expect(at("2026-11-21T00:00:00Z")).toEqual({ shown: "Today · 7:00 PM", said: "Today, 7:00 PM" });
    expect(at("2026-11-22T21:00:00Z")).toEqual({ shown: "Sun Nov 22 · 4:00 PM", said: "Sunday, November 22, 4:00 PM" });
    expect(at("2025-11-08T00:00:00Z")).toEqual({ shown: "Fri Nov 7, 2025 · 7:00 PM", said: "Friday, November 7, 2025, 7:00 PM" });
  });

  describe("how many came, on each row", () => {
    const now = new Date("2026-11-20T18:00:00Z");
    const counts = { coming: 6, here: 9, played: 14 };
    // Tonight at 7 PM, check-in from 6; it is 1 PM.
    const tonight = { ...night("tonight", "2026-11-21T00:00:00Z"), checkinOpensAt: "2026-11-20T23:00:00Z", counts };

    it("says how many are coming to an open night whose check-in hasn't opened", () => {
      expect(headcount(tonight, now)).toBe("6 coming");
      expect(line(nightLine(tonight, now))).toEqual({ shown: "Today · 7:00 PM · 6 coming", said: "Today, 7:00 PM, 6 coming" });
    });

    it("says how many are here once check-in is open", () => {
      const at = new Date("2026-11-20T23:00:00Z");
      expect(headcount(tonight, at)).toBe("9 here");
      expect(line(nightLine(tonight, at)).shown).toBe("Today · 7:00 PM · 9 here");
    });

    it("says how many played a closed night, in place of the time", () => {
      const closed = { ...night("last week", "2026-11-08T00:00:00Z"), status: "closed" as const, counts };
      expect(line(nightLine(closed, now))).toEqual({ shown: "Sat Nov 7 · 14 played", said: "Saturday, November 7, 14 played" });
      // On a narrow phone it breaks only between its parts.
      expect(nightLine(closed, now).shown).toBe("Sat\u00a0Nov\u00a07 · 14\u00a0played");
    });

    it("gives no count for a draft or a cancelled night, or when the counts weren't read", () => {
      expect(headcount({ ...tonight, status: "draft" }, now)).toBeNull();
      expect(headcount({ ...tonight, status: "cancelled" }, now)).toBeNull();
      expect(headcount({ ...tonight, counts: undefined }, now)).toBeNull();
      expect(line(nightLine({ ...tonight, status: "cancelled" }, now)).shown).toBe("Today · 7:00 PM");
      expect(line(nightLine({ ...tonight, status: "closed", counts: undefined }, now)).shown).toBe("Today · 7:00 PM");
    });
  });

  it("fills tonight's open night's status, outlines a night still in hand, and mutes one that is over", () => {
    expect(statusLook("open", true)).toBe("filled");
    expect(statusLook("open", false)).toBe("outlined");
    expect(statusLook("draft", true)).toBe("outlined");
    expect(statusLook("closed", true)).toBe("muted");
    expect(statusLook("cancelled", false)).toBe("muted");
  });

  it("says how many seasons are running, on the fold at the foot of the list", () => {
    const now = new Date("2026-11-20T18:00:00Z");
    const season = (startsOn: string, endsOn: string) => ({ startsOn, endsOn });
    expect(seasonsLine([season("2026-11-07", "2027-01-09"), season("2026-09-05", "2026-10-31")], now)).toBe("Seasons · 1 running");
    expect(seasonsLine([season("2026-09-05", "2026-10-31")], now)).toBe("Seasons · none running");
    expect(seasonsLine([], now)).toBe("Seasons · none yet");
  });

  it("leaves out a group with no night in it", () => {
    expect(groupNights([night("last week", "2026-11-14T00:00:00Z")], new Date("2026-11-20T18:00:00Z")).map((g) => g.title)).toEqual([
      "Past",
    ]);
    expect(groupNights([], new Date())).toEqual([]);
  });
});

describe("the night duration note", () => {
  it.each([
    ["5", "10", "0", "2 hours"],
    ["5", "15", "0", "3 hours"],
    ["5", "15", "10", "4 hours"],
    ["3", "10", "0", "1 hour 15 minutes"],
    ["2", "12", "0", "1 hour"],
    ["1", "8", "0", "15 minutes"],
    ["1", "9", "0", "30 minutes"],
    ["1", "1", "0", "15 minutes"],
    ["9", "240", "120", "96 hours 45 minutes"],
  ])("estimates %s rounds of %s+%s as about %s", (rounds, minutes, increment, duration) => {
    expect(nightDurationNote({ rounds, minutes, increment })).toBe(`Swiss, about ${duration}. Players see it once you open it.`);
  });

  it.each([
    { rounds: "" }, { minutes: "" }, { increment: "" },
    { rounds: "0" }, { rounds: "10" }, { rounds: "2.5" },
    { minutes: "0" }, { minutes: "241" }, { minutes: "ten" },
    { increment: "-1" }, { increment: "121" }, { increment: "1.5" },
  ])("says nothing while a game setting is incomplete or invalid: %j", (change) => {
    expect(nightDurationNote({ rounds: "5", minutes: "10", increment: "0", ...change })).toBeNull();
  });

  it("stops at the estimate for a night that is open already, which players can see", () => {
    expect(nightDurationNote({ rounds: "5", minutes: "10", increment: "0" }, { open: true })).toBe("Swiss, about 2 hours.");
  });

  // A limit on the night and a round robin (chosen when round 1 is paired)
  // leave the night's rounds as they are, so the estimate reads the same whatever they are.
  it("is the same whatever the night's limit, from the whole form's draft", () => {
    const draft = newNightDraft(new Date("2026-11-19T15:00:00Z"), null);
    const estimate = nightDurationNote(draft);
    expect(estimate).toBe("Swiss, about 2 hours. Players see it once you open it.");
    for (const spaces of ["6", "7", ""]) {
      const limited: NightDraft = { ...draft, spaces };
      expect(nightDurationNote(limited)).toBe(estimate);
    }
  });
});

describe("the time-control note", () => {
  it("says nothing for games of 10 to 30 minutes, counting the increment as minutes", () => {
    expect(timeControlNote(10, 0)).toBeNull();
    expect(timeControlNote(30, 0)).toBeNull();
    expect(timeControlNote(5, 5)).toBeNull();
    expect(timeControlNote(15, 10)).toBeNull();
  });

  it("notes that ratings are less accurate outside that range, and the night is still rated", () => {
    const note = "Ratings are meant for games of 10 to 30 minutes each. A rating earned at another speed is less accurate. The meetup is still rated.";
    expect(timeControlNote(5, 0)).toBe(note);
    expect(timeControlNote(3, 2)).toBe(note);
    expect(timeControlNote(45, 0)).toBe(note);
    expect(timeControlNote(25, 10)).toBe(note);
  });
});

describe("the season form", () => {
  it("saves a name and two days, the last on or after the first", () => {
    expect(checkSeason({ leagueId: "l1", name: " Season  2 ", startsOn: "2027-01-01", endsOn: "2027-03-31" })).toEqual({
      ok: true,
      fields: { name: "Season 2", leagueId: "l1", startsOn: "2027-01-01", endsOn: "2027-03-31" },
    });
    expect(checkSeason({ leagueId: "l1", name: "One night", startsOn: "2027-01-07", endsOn: "2027-01-07" }).ok).toBe(true);
  });

  it("says what is wrong", () => {
    expect(checkSeason({ leagueId: "l1", name: "", startsOn: "", endsOn: "2027-03-31" })).toEqual({
      ok: false,
      problems: { name: "name-length", startsOn: "date" },
    });
    expect(checkSeason({ leagueId: "l1", name: "Season 2", startsOn: "2027-03-31", endsOn: "2027-01-01" })).toEqual({
      ok: false,
      problems: { endsOn: "date-order" },
    });
  });
});

describe("a refusal that may be the organizer's role taken away", () => {
  it("asks only about a write that changed nothing, a refusal by policy, or a function only staff may call", () => {
    expect(mayBeRoleTaken(new StaleError())).toBe(true);
    expect(mayBeRoleTaken({ code: "42501", message: "new row violates row-level security policy" })).toBe(true);
    expect(mayBeRoleTaken({ code: "not-staff", message: "Only an organizer or an admin can do this." })).toBe(true);
    expect(mayBeRoleTaken(new TypeError("Failed to fetch"))).toBe(false);
    expect(mayBeRoleTaken({ code: "23505", message: "duplicate" })).toBe(false);
    expect(mayBeRoleTaken({ code: "cannot-pair", message: "Round 2 cannot be paired" })).toBe(false);
  });

  it("is true only when the store says the caller is no longer an organizer", async () => {
    const no = { stillOrganizer: vi.fn(() => Promise.resolve(false)) };
    const yes = { stillOrganizer: vi.fn(() => Promise.resolve(true)) };
    await expect(roleTakenAway(no, new StaleError())).resolves.toBe(true);
    await expect(roleTakenAway(yes, new StaleError())).resolves.toBe(false);
    // Not asked about a refusal that cannot be a role, nor by a store that cannot ask.
    await expect(roleTakenAway(no, new TypeError("Failed to fetch"))).resolves.toBe(false);
    expect(no.stillOrganizer).toHaveBeenCalledTimes(1);
    await expect(roleTakenAway({}, new StaleError())).resolves.toBe(false);
  });

  it("says the refusal as it always was when asking fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(roleTakenAway({ stillOrganizer: () => Promise.reject(new Error("offline")) }, new StaleError())).resolves.toBe(false);
    expect(console.error).toHaveBeenCalledWith("Could not ask whether this is still an organizer", expect.any(Error));
    vi.restoreAllMocks();
  });
});

describe("the night form's edges", () => {
  const problemsOf = (part: Partial<NightDraft>, roundsPaired = 0, calendar: NightCalendar = {}) => {
    const checked = checkNight(draft(part), roundsPaired, calendar);
    return checked.ok ? {} : checked.problems;
  };

  it("takes a check-in that closes after midnight as the next morning, within twelve hours of opening", () => {
    expect(checkinClosesNextDay("21:00", "00:30")).toBe(true);
    expect(checkinClosesNextDay("18:00", "06:00")).toBe(true);
    expect(checkinClosesNextDay("18:00", "06:01")).toBe(false);
    expect(checkinClosesNextDay("19:00", "19:00")).toBe(false);
    expect(checkinClosesNextDay("18:00", "22:00")).toBe(false);
    const checked = checkNight(draft({ start: "22:00", checkinOpens: "21:00", checkinCloses: "00:30" }));
    expect(checked).toMatchObject({
      ok: true,
      fields: {
        startsAt: "2026-11-27T03:00:00.000Z",
        checkinOpensAt: "2026-11-27T02:00:00.000Z",
        // Half past midnight on the 27th, Rookwood.
        checkinClosesAt: "2026-11-27T05:30:00.000Z",
      },
    });
    // Longer than that is a mistake, and says so as before.
    expect(problemsOf({ checkinOpens: "18:00", checkinCloses: "17:00" })).toEqual({ checkinCloses: "checkin-order" });
  });

  it("refuses a new date that has passed, and keeps a saved one that has", () => {
    const today = "2026-11-26";
    expect(problemsOf({ date: "2026-11-25" }, 0, { today })).toEqual({ date: "date-past" });
    expect(problemsOf({ date: "2025-11-26" }, 0, { today })).toEqual({ date: "date-past" });
    expect(problemsOf({ date: today }, 0, { today })).toEqual({});
    // A night saved on a day that has gone is still saved, its date as it was: renamed, say.
    expect(problemsOf({ date: "2026-11-19" }, 0, { today, savedDate: "2026-11-19" })).toEqual({});
    // But moving it to another day that has gone is refused.
    expect(problemsOf({ date: "2026-11-18" }, 0, { today, savedDate: "2026-11-19" })).toEqual({ date: "date-past" });
    // A night under way has its date fixed: nothing to ask.
    expect(problemsOf({ date: "2026-11-19" }, 2, { today })).toEqual({});
    // Without a today, as before.
    expect(problemsOf({ date: "2020-01-01" })).toEqual({});
  });

  it("refuses a time the clocks skip in March, and takes one they pass twice in November", () => {
    expect(onClubClock("2027-03-14", "02:30")).toBe(false);
    expect(onClubClock("2027-03-14", "03:00")).toBe(true);
    expect(onClubClock("2026-11-01", "01:30")).toBe(true);
    expect(problemsOf({ date: "2027-03-14", start: "02:30", checkinOpens: "01:00", checkinCloses: "03:30" })).toEqual({ start: "no-such-time" });
    // A check-in that runs past midnight into it.
    expect(problemsOf({ date: "2027-03-13", start: "22:00", checkinOpens: "21:00", checkinCloses: "02:15" })).toEqual({
      checkinCloses: "no-such-time",
    });
    expect(noSuchTimeLine("2027-03-14", "02:30")).toBe("There's no 2:30 AM on March 14: the clocks go forward an hour at 2 AM. Pick another time.");
  });

  it("refuses a night outside its season's days, and takes one inside them or in no season", () => {
    const seasons = [{ id: "s1", startsOn: "2026-09-01", endsOn: "2026-11-30" }];
    expect(problemsOf({ date: "2027-03-14" }, 0, { seasons })).toEqual({ seasonId: "season-dates" });
    expect(problemsOf({ date: "2026-08-31" }, 0, { seasons })).toEqual({ seasonId: "season-dates" });
    expect(problemsOf({ date: "2026-11-30" }, 0, { seasons })).toEqual({});
    expect(problemsOf({ date: "2026-09-01" }, 0, { seasons })).toEqual({});
    expect(problemsOf({ date: "2027-03-14", seasonId: "" }, 0, { seasons })).toEqual({});
    // A night under way may still change season, to one that holds its day.
    expect(problemsOf({ date: "2027-03-14" }, 1, { seasons })).toEqual({ seasonId: "season-dates" });
  });

  it("starts a new night in the season that holds the day, the latest to start first, or in none", () => {
    const fall = { id: "fall", startsOn: "2026-09-01", endsOn: "2026-11-30" };
    const late = { id: "late", startsOn: "2026-11-01", endsOn: "2026-12-31" };
    const spring = { id: "spring", startsOn: "2027-03-01", endsOn: "2027-05-31" };
    expect(seasonOn([fall, spring], "2026-10-10")?.id).toBe("fall");
    expect(seasonOn([fall, late, spring], "2026-11-15")?.id).toBe("late");
    expect(seasonOn([fall, spring], "2027-01-10")).toBeNull();
    expect(seasonOn([], "2026-10-10")).toBeNull();
  });

  it("counts the next day across a month and a year", () => {
    expect(nextDay("2026-11-30")).toBe("2026-12-01");
    expect(nextDay("2026-12-31")).toBe("2027-01-01");
    expect(nextDay("2028-02-28")).toBe("2028-02-29");
  });
});

describe("the season form's edges", () => {
  const seasons = [
    { id: "fall", name: "Fall 2026", leagueId: "l1" },
    { id: "spring", name: "Spring 2027", leagueId: "l1" },
    { id: "kids-fall", name: "Kids fall", leagueId: "l2" },
  ];
  const nights = [
    { name: "Swiss night 1", startsAt: "2026-09-04T23:00:00Z", seasonId: "fall" },
    { name: "Swiss night 9", startsAt: "2026-12-04T00:00:00Z", seasonId: "fall" },
    { name: "Another season's night", startsAt: "2027-01-08T00:00:00Z", seasonId: "spring" },
  ];

  it("refuses a name another season has, whatever the capitals and spaces, and keeps a season's own", () => {
    expect(checkSeason({ leagueId: "l1", name: "  fall   2026 ", startsOn: "2027-01-01", endsOn: "2027-03-31" }, { seasons })).toEqual({
      ok: false,
      problems: { name: "name-taken" },
    });
    expect(checkSeason({ leagueId: "l1", name: "FALL 2026", startsOn: "2026-09-01", endsOn: "2026-12-31" }, { id: "fall", seasons, nights }).ok).toBe(true);
    expect(checkSeason({ leagueId: "l1", name: "Spring 2027", startsOn: "2026-09-01", endsOn: "2026-12-31" }, { id: "fall", seasons, nights })).toMatchObject({
      ok: false,
      problems: { name: "name-taken" },
    });
  });

  it("takes a name another league's season has", () => {
    expect(checkSeason({ leagueId: "l1", name: "Kids fall", startsOn: "2027-01-01", endsOn: "2027-03-31" }, { seasons }).ok).toBe(true);
    expect(checkSeason({ leagueId: "l2", name: "Fall 2026", startsOn: "2027-01-01", endsOn: "2027-03-31" }, { seasons }).ok).toBe(true);
    expect(checkSeason({ leagueId: "l2", name: "kids FALL", startsOn: "2027-01-01", endsOn: "2027-03-31" }, { seasons })).toMatchObject({
      ok: false,
      problems: { name: "name-taken" },
    });
  });

  it("asks for a league when it has leagues to offer, and saves none when it has none", () => {
    const leagues = [{ id: "l1" }, { id: "l2" }];
    expect(checkSeason({ leagueId: "", name: "Winter", startsOn: "2027-01-01", endsOn: "2027-03-31" }, { leagues })).toEqual({
      ok: false,
      problems: { leagueId: "league" },
    });
    expect(checkSeason({ leagueId: "l9", name: "Winter", startsOn: "2027-01-01", endsOn: "2027-03-31" }, { leagues })).toMatchObject({ ok: false });
    expect(checkSeason({ leagueId: "l2", name: "Winter", startsOn: "2027-01-01", endsOn: "2027-03-31" }, { leagues })).toMatchObject({
      ok: true,
      fields: { leagueId: "l2" },
    });
    expect(checkSeason({ leagueId: "", name: "Winter", startsOn: "2027-01-01", endsOn: "2027-03-31" })).toMatchObject({
      ok: true,
      fields: { leagueId: null },
    });
  });

  it("refuses days that leave out a night of the season, and names the first one", () => {
    expect(checkSeason({ leagueId: "l1", name: "Fall 2026", startsOn: "2026-09-01", endsOn: "2026-11-30" }, { id: "fall", seasons, nights })).toEqual({
      ok: false,
      problems: { endsOn: "night-outside" },
      leftOut: { name: "Swiss night 9", startsAt: "2026-12-04T00:00:00Z" },
    });
    expect(checkSeason({ leagueId: "l1", name: "Fall 2026", startsOn: "2026-09-05", endsOn: "2026-12-31" }, { id: "fall", seasons, nights })).toEqual({
      ok: false,
      problems: { startsOn: "night-outside" },
      leftOut: { name: "Swiss night 1", startsAt: "2026-09-04T23:00:00Z" },
    });
    // 7 PM on December 3 in Rookwood is still December 3: the club's day counts.
    expect(checkSeason({ leagueId: "l1", name: "Fall 2026", startsOn: "2026-09-04", endsOn: "2026-12-03" }, { id: "fall", seasons, nights }).ok).toBe(true);
    // A new season has no nights yet.
    expect(checkSeason({ leagueId: "l1", name: "Winter 2027", startsOn: "2027-01-01", endsOn: "2027-01-02" }, { seasons, nights }).ok).toBe(true);
  });

  it("passes on the database's own words for a refusal of its own, and nothing else", () => {
    expect(refusedInWords({ code: "FSN01", message: "There is already a season called Fall 2026. Give this one a name of its own." })).toBe(
      "There is already a season called Fall 2026. Give this one a name of its own.",
    );
    expect(refusedInWords({ code: "23514", message: "new row for relation \"events\" violates check constraint" })).toBeNull();
    expect(refusedInWords(new Error("offline"))).toBeNull();
  });
});

describe("a name an organizer gives", () => {
  it("is held to the rules a player's own save has, word for word", () => {
    const cases = ["  Bo   Li ", "B", "Bo", "x".repeat(40), "x".repeat(41), "\u200b\u200bB", "\u01c4\u0301", "\u{1F642}\u{1F642}", "   ", "Ana Quill-Ruiz"];
    for (const text of cases) {
      const own = checkProfile({ name: text, rating: "", source: "", hidden: false });
      const given = checkPlayerName(text);
      expect(given.ok, JSON.stringify(text)).toBe(own.ok);
      if (given.ok && own.ok) expect(given.name).toBe(own.profile.displayName);
    }
    expect(checkPlayerName("  Bo   Li ")).toEqual({ ok: true, name: "Bo Li" });
    expect(checkPlayerName("B")).toEqual({ ok: false });
  });
});

describe("swapping two players' boards", () => {
  const player = (userId: string, displayName: string) => ({ userId, displayName, rating: 1000 });
  const ana = player("u-ana", "Ana Silva");
  const ben = player("u-ben", "Ben Hall");
  const cal = player("u-cal", "Cal Ng");
  const dee = player("u-dee", "Dee Okafor");
  const eli = player("u-eli", "Eli Moss");
  const fay = player("u-fay", "Fay Wu");
  const gus = player("u-gus", "Gus Bay");
  const board = (n: number, white: Board["white"], black: Board["black"], more: Partial<Board> = {}): Board => ({
    board: n,
    gameId: `g${n}`,
    white,
    black,
    result: null,
    status: "pending",
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
    ...more,
  });
  const boards = [
    board(1, ana, ben),
    board(2, cal, dee),
    board(3, eli, fay, { result: "1-0", status: "final", reportedBy: "u-eli" }),
    board(4, gus, null, { result: "+/-", status: "final" }),
  ];

  it("offers the players of every board nobody has played on, White first, and not the bye", () => {
    expect(swapSeats({ boards }).map(seatLabel)).toEqual([
      "Ana Silva, board 1, White",
      "Ben Hall, board 1, Black",
      "Cal Ng, board 2, White",
      "Dee Okafor, board 2, Black",
    ]);
  });

  it("leaves out a board with a report or a no-show claim, as the database refuses it", () => {
    const touched = [
      board(1, ana, ben, { reportedBy: "u-ana", result: "1-0", status: "final" }),
      board(2, cal, dee, { noShowClaim: { id: "c1", claimedBy: "u-cal", absentUserId: "u-dee" } }),
    ];
    expect(swapSeats({ boards: touched })).toEqual([]);
  });

  it("offers nothing on a round robin's round, which is its schedule, or a casual night's", () => {
    expect(swapSeats({ pairing: "round_robin", boards })).toEqual([]);
    expect(swapSeats({ pairing: "casual", boards })).toEqual([]);
    expect(swapSeats({ pairing: "swiss", boards })).toHaveLength(4);
  });

  it("asks what the swap does, seat and colour", () => {
    const [anaSeat, , calSeat, deeSeat] = swapSeats({ boards });
    expect(swapQuestion(anaSeat!, deeSeat!)).toBe(
      "Swap Ana Silva and Dee Okafor? Ana Silva goes to board 2 with Black, and Dee Okafor to board 1 with White.",
    );
    expect(swapQuestion(calSeat!, anaSeat!)).toBe(
      "Swap Cal Ng and Ana Silva? Cal Ng goes to board 1 with White, and Ana Silva to board 2 with White.",
    );
    expect(flipsColours(anaSeat!, deeSeat!)).toBe(false);
  });

  it("calls the two players of one board flipping its colours, whichever is picked first", () => {
    const [anaSeat, benSeat] = swapSeats({ boards });
    expect(flipsColours(anaSeat!, benSeat!)).toBe(true);
    expect(swapQuestion(anaSeat!, benSeat!)).toBe("Flip the colours on board 1? Ana Silva takes Black, and Ben Hall White.");
    expect(swapQuestion(benSeat!, anaSeat!)).toBe("Flip the colours on board 1? Ana Silva takes Black, and Ben Hall White.");
  });
});
