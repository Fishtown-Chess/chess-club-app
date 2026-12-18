import {
  ClaimTooSoonError,
  NO_SHOW_CLAIM_WAIT_MINUTES,
  noShowClaimOpensAt,
  noShowClaimWaitLine,
  besideName,
  clockTime,
  dayLabel,
  shortDayLabel,
  describeNight,
  disputeReason,
  formatPoints,
  gameStep,
  isolateName,
  nightStandings,
  ordinal,
  phaseOf,
  pickTonight,
  pointsWord,
  resultFor,
  resultLabel,
  resultNote,
  roundIsOver,
  scoreOf,
  tableHasStarted,
  tableIsUnsettled,
  sayOf,
  whenDay,
  forPlayers,
  withRating,
  withRatingForStaff,
  yourFinish,
  yourResult,
  yourEarlierGames,
  yourRound,
  type Board,
  type YourGame,
  type BoardPlayer,
  type Night,
  type Tonight,
  timeToBoardLine,
  roundWaitsOnLine,
  stillToPlay,
  waitingOnTheRound,
  type Round,
  type YourRound,
} from "./events";

// Thursday 19 November 2026, 7:00 PM in Rookwood (UTC-5 in winter) is midnight UTC on the 20th.
const night: Night = {
  id: "n1",
  name: "Swiss night 2",
  status: "open",
  format: "swiss",
  startsAt: "2026-11-20T00:00:00Z",
  checkinOpensAt: "2026-11-19T23:00:00Z",
  checkinClosesAt: "2026-11-20T00:00:00Z",
  location: "The back room",
  rounds: 5,
  timeControl: { minutes: 10, increment: 0 },
};
const at = (iso: string) => new Date(iso);

describe("pickTonight", () => {
  const next = { ...night, id: "n2", startsAt: "2026-11-27T00:00:00Z" };
  const now = at("2026-11-19T20:00:00Z");

  it("is the open night that starts soonest, whatever order they arrive in", () => {
    expect(pickTonight([next, night], now)?.id).toBe("n1");
  });

  it("picks the same night every time when two start the same minute", () => {
    const twin = { ...night, id: "n0" };
    expect(pickTonight([night, twin], now)?.id).toBe("n0");
    expect(pickTonight([twin, night], now)?.id).toBe("n0");
    const closed = { ...night, status: "closed" as const };
    const closedTwin = { ...closed, id: "n0" };
    expect(pickTonight([closed, closedTwin], at("2026-11-20T03:00:00Z"))?.id).toBe("n0");
    expect(pickTonight([closedTwin, closed], at("2026-11-20T03:00:00Z"))?.id).toBe("n0");
  });

  it("is nothing when no night is open", () => {
    expect(pickTonight([], now)).toBeNull();
    expect(pickTonight([{ ...night, status: "closed" }, { ...night, status: "draft" }], now)).toBeNull();
  });

  it("keeps showing an open night after its start time, while it is being played", () => {
    expect(pickTonight([night, next], at("2026-11-20T02:30:00Z"))?.id).toBe("n1");
  });

  it("keeps a closed night up for six hours from its start, ahead of the next one", () => {
    const closed = { ...night, status: "closed" as const };
    expect(pickTonight([closed, next], at("2026-11-20T03:00:00Z"))?.id).toBe("n1");
    expect(pickTonight([next, closed], at("2026-11-20T05:59:59Z"))?.id).toBe("n1");
    expect(pickTonight([closed, next], at("2026-11-20T06:00:00Z"))?.id).toBe("n2");
    // Closed before it started is not a night that was played tonight.
    expect(pickTonight([closed], at("2026-11-19T23:00:00Z"))).toBeNull();
  });

  it("puts a night being played ahead of one just closed, and the latest closed first", () => {
    const closed = { ...night, status: "closed" as const };
    const earlier = { ...closed, id: "n0", startsAt: "2026-11-19T22:00:00Z" };
    const playing = { ...night, id: "n3", startsAt: "2026-11-20T01:00:00Z" };
    expect(pickTonight([closed, playing], at("2026-11-20T02:00:00Z"))?.id).toBe("n3");
    expect(pickTonight([earlier, closed], at("2026-11-20T02:00:00Z"))?.id).toBe("n1");
  });

  // A second night opened the same evening was hidden behind the closed one until it started.
  it("puts a night open for check-in ahead of one just closed, before its start time", () => {
    const closed = { ...night, status: "closed" as const };
    const second = { ...night, id: "n4", startsAt: "2026-11-20T03:00:00Z", checkinOpensAt: "2026-11-20T02:00:00Z", checkinClosesAt: "2026-11-20T03:00:00Z" };
    // Before its check-in opens the closed night's table stays up; from then on, the second night leads.
    expect(pickTonight([closed, second], at("2026-11-20T01:59:00Z"))?.id).toBe("n1");
    expect(pickTonight([closed, second], at("2026-11-20T02:00:00Z"))?.id).toBe("n4");
    expect(pickTonight([second, closed], at("2026-11-20T02:30:00Z"))?.id).toBe("n4");
    // A night being played still leads one only open for check-in later the same evening.
    expect(pickTonight([second, night], at("2026-11-20T02:30:00Z"))?.id).toBe("n1");
    // Check-in open, but the start more than an hour off: the closed night's table stays up.
    const later = { ...second, id: "n7", startsAt: "2026-11-20T04:00:00Z", checkinClosesAt: "2026-11-20T04:00:00Z" };
    expect(pickTonight([closed, later], at("2026-11-20T02:30:00Z"))?.id).toBe("n1");
    expect(pickTonight([closed, later], at("2026-11-20T03:00:00Z"))?.id).toBe("n7");
  });

  it("still puts the night that starts soonest first among nights to come, whichever has check-in open", () => {
    // No night has closed: check-in for the later night opened hours ahead, the sooner one's opens later.
    const later = { ...night, id: "n5", startsAt: "2026-11-20T02:00:00Z", checkinOpensAt: "2026-11-19T21:00:00Z", checkinClosesAt: "2026-11-20T02:00:00Z" };
    const sooner = { ...night, id: "n6", startsAt: "2026-11-20T01:00:00Z", checkinOpensAt: "2026-11-20T00:40:00Z", checkinClosesAt: "2026-11-20T01:00:00Z" };
    expect(pickTonight([later, sooner], at("2026-11-20T00:20:00Z"))?.id).toBe("n6");
  });

  it("shows a cancelled night until its start time has passed, then moves on", () => {
    const cancelled = { ...night, status: "cancelled" as const };
    expect(pickTonight([cancelled, next], now)?.id).toBe("n1");
    expect(pickTonight([cancelled, next], at("2026-11-20T00:00:01Z"))?.id).toBe("n2");
    expect(pickTonight([cancelled], at("2026-11-20T00:00:01Z"))).toBeNull();
  });

  it("does not change the list it was given", () => {
    const list = [next, night];
    pickTonight(list, now);
    expect(list.map((n) => n.id)).toEqual(["n2", "n1"]);
  });
});

describe("phaseOf", () => {
  it("follows the check-in window", () => {
    expect(phaseOf(night, at("2026-11-19T22:59:59Z"))).toBe("before-checkin");
    expect(phaseOf(night, at("2026-11-19T23:00:00Z"))).toBe("checkin-open");
    expect(phaseOf(night, at("2026-11-20T00:00:00Z"))).toBe("checkin-open");
    expect(phaseOf(night, at("2026-11-20T00:00:01Z"))).toBe("checkin-closed");
  });

  it("is cancelled whatever the clock says", () => {
    expect(phaseOf({ ...night, status: "cancelled" }, at("2026-11-19T23:30:00Z"))).toBe("cancelled");
  });
});

describe("times, in the club's time zone", () => {
  it("shows a clock time in Rookwood, not in UTC or the phone's zone", () => {
    expect(clockTime("2026-11-20T00:00:00Z")).toBe("7:00 PM");
    expect(clockTime("2026-11-19T23:30:00Z")).toBe("6:30 PM");
    // Summer: Rookwood is four hours behind UTC.
    expect(clockTime("2026-07-02T23:00:00Z")).toBe("7:00 PM");
  });

  it("says Today on the day, by Rookwood's calendar", () => {
    // 9:00 AM in Rookwood on the 19th. In UTC the night starts on the 20th.
    expect(whenDay(night.startsAt, at("2026-11-19T14:00:00Z"))).toBe("Today");
    // 11:30 PM the same evening, which is already the 20th in UTC.
    expect(whenDay(night.startsAt, at("2026-11-20T04:30:00Z"))).toBe("Today");
  });

  it("says Tomorrow the day before, and the day and date before that", () => {
    expect(whenDay(night.startsAt, at("2026-11-18T22:00:00Z"))).toBe("Tomorrow");
    expect(whenDay(night.startsAt, at("2026-11-13T22:00:00Z"))).toBe("Thursday, November 19");
  });

  it("gives the date for a night that started on an earlier day and is still open", () => {
    expect(whenDay(night.startsAt, at("2026-11-20T15:00:00Z"))).toBe("Thursday, November 19");
  });

  it("says the year of a night in another year, so one saved a year out is not read as next week's", () => {
    expect(whenDay(night.startsAt, at("2027-11-12T22:00:00Z"))).toBe("Thursday, November 19, 2026");
    expect(whenDay("2027-01-08T00:00:00Z", at("2026-11-13T22:00:00Z"))).toBe("Thursday, January 7, 2027");
  });
});

describe("describeNight", () => {
  it("says how many rounds and how fast", () => {
    expect(describeNight(night)).toBe("5 rounds of Swiss, 10+0");
    expect(describeNight({ ...night, rounds: 1, timeControl: { minutes: 1, increment: 1 } })).toBe(
      "1 round of Swiss, 1+1",
    );
    expect(describeNight({ ...night, timeControl: { minutes: 5, increment: 3 } })).toBe(
      "5 rounds of Swiss, 5+3",
    );
  });

  it("copes with a Swiss night that has no rounds set, and with a Ladder night", () => {
    expect(describeNight({ ...night, rounds: null })).toBe("Swiss, 10+0");
    expect(describeNight({ ...night, format: "ladder", rounds: null })).toBe("The Ladder, 10+0");
  });
});

describe("the player's own round", () => {
  const p = (userId: string, displayName: string, rating: number | null = 1000): BoardPlayer => ({
    userId,
    displayName,
    rating,
  });
  const me = p("me", "Ellie Park", 1180);
  const priya = p("priya", "Priya Raman", 812);
  const marcus = p("marcus", "Marcus Bell", 1810);
  const board = (n: number, white: BoardPlayer, black: BoardPlayer | null, result: Board["result"] = null): Board => ({
    board: n,
    gameId: `g${n}`,
    white,
    black,
    result,
    status: result === null ? "pending" : "final",
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
  });
  const tonight = (boards: Board[], checkedIn = true): Tonight => ({
    night,
    attendees: [{ userId: "me", displayName: "Ellie Park", rating: 1180, signedUp: true, checkedIn }],
    rounds: [{ number: 1, boards: [board(1, marcus, priya, "1-0")] }, { number: 2, boards }],
    final: null,
  });

  it("is nothing before round 1 is paired", () => {
    expect(yourRound({ night, attendees: [], rounds: [], final: null }, "me")).toBeNull();
  });

  it("finds the player's board and colour in the latest round", () => {
    expect(yourRound(tonight([board(3, priya, me)]), "me")).toEqual({
      kind: "playing",
      round: 2,
      board: 3,
      gameId: "g3",
      colour: "black",
      you: me,
      opponent: priya,
      result: null,
      status: "pending",
      reportedBy: null,
      noShowClaim: null,
      ratingChange: null,
    });
    // The player's own side of the rating change, once the game is counted.
    const counted = { ...board(2, priya, me, "0-1"), ratingChange: { white: -16, black: 16 } };
    expect(yourRound(tonight([counted]), "me")).toMatchObject({ colour: "black", ratingChange: 16 });
    // The opponent hid their rating, so their side of the change was never read.
    const oneSide = { ...board(2, priya, me, "0-1"), ratingChange: { white: null, black: 16 } };
    expect(yourRound(tonight([oneSide]), "me")).toMatchObject({ ratingChange: 16 });
    const otherSide = { ...board(2, priya, me, "0-1"), ratingChange: { white: -16, black: null } };
    expect(yourRound(tonight([otherSide]), "me")).toMatchObject({ ratingChange: null });
    const claim = { id: "claim-1", claimedBy: "priya", absentUserId: "me" };
    expect(
      yourRound(tonight([{ ...board(3, priya, me, "0-1"), status: "submitted", reportedBy: "me", noShowClaim: claim }]), "me"),
    ).toMatchObject({ status: "submitted", reportedBy: "me", noShowClaim: claim });
    expect(yourRound(tonight([board(1, me, marcus, "0-1")]), "me")).toMatchObject({
      colour: "white",
      opponent: marcus,
      result: "0-1",
      status: "final",
    });
  });

  it("lists the player's games before the latest round, latest first, with any dispute", () => {
    const three: Tonight = {
      night,
      attendees: [{ userId: "me", displayName: "Ellie Park", rating: 1180, signedUp: true, checkedIn: true }],
      rounds: [
        { number: 1, boards: [{ ...board(1, me, priya, "1-0"), disputedBy: "priya", disputedAs: "Priya Raman won (0-1)." }, board(2, marcus, null, "+/-")] },
        { number: 2, boards: [board(1, me, null, "+/-"), board(2, marcus, priya, "0-1")] },
        { number: 3, boards: [board(1, marcus, me, "1/2-1/2")] },
        { number: 4, boards: [board(1, priya, me)] },
      ],
      final: null,
    };
    const earlier = yourEarlierGames(three, "me");
    // Round 2's bye has no result to dispute; round 4 is the card's.
    expect(earlier.map((game) => [game.round, game.colour, game.opponent.userId])).toEqual([
      [3, "black", "marcus"],
      [1, "white", "priya"],
    ]);
    expect(earlier[1]).toMatchObject({ result: "1-0", status: "final", disputedBy: "priya" });
    expect(yourEarlierGames(tonight([board(1, me, priya)]), "me")).toEqual([]);
  });

  it("knows the bye, sitting out after checking in late, and not being checked in", () => {
    expect(yourRound(tonight([board(1, marcus, priya), board(2, me, null, "+/-")]), "me")).toEqual({
      kind: "bye",
      round: 2,
      board: 2,
    });
    expect(yourRound(tonight([board(1, marcus, priya)]), "me")).toEqual({ kind: "sitting-out", round: 2 });
    expect(yourRound(tonight([board(1, marcus, priya)], false), "me")).toEqual({ kind: "not-checked-in", round: 2 });
  });

  it("says a round is over once every board has a result, reported or settled", () => {
    expect(roundIsOver({ number: 1, boards: [board(1, me, priya, "1-0"), board(2, marcus, null, "+/-")] })).toBe(true);
    expect(roundIsOver({ number: 1, boards: [{ ...board(1, me, priya, "1-0"), status: "submitted" }] })).toBe(true);
    expect(roundIsOver({ number: 1, boards: [board(1, me, priya)] })).toBe(false);
    expect(roundIsOver({ number: 1, boards: [{ ...board(1, me, priya, "1-0"), status: "flagged" }] })).toBe(false);
  });

  it("takes every rating off a casual night for its players, and leaves any other night alone", () => {
    const rounds = [{ number: 1, boards: [board(1, me, priya), board(2, marcus, null)] }];
    const attendees = [{ ...priya, signedUp: true, checkedIn: true }];
    const swissNight: Tonight = { night: { ...night, format: "swiss" }, attendees, rounds, final: null };
    expect(forPlayers(swissNight)).toBe(swissNight);
    const shown = forPlayers({ ...swissNight, night: { ...night, format: "casual" } });
    expect(shown.attendees.map((one) => one.rating)).toEqual([null]);
    expect(shown.rounds[0]!.boards.map((one) => [one.white.rating, one.black?.rating])).toEqual([
      [null, null],
      [null, undefined],
    ]);
    expect(shown.rounds[0]!.boards[0]!.black!.displayName).toBe("Priya Raman");
  });

  it("puts the rating after the name, when there is one", () => {
    expect(withRating(priya)).toBe("Priya Raman (812)");
    expect(withRating(p("wes", "Walk-in Wes", null))).toBe("Walk-in Wes");
  });

  it("keeps a name written right to left on its own side of the rating, on every list", () => {
    // Isolated (U+2068 ... U+2069), so "(1250)" stays to the right of it on a left-to-right line.
    const yusuf = p("yusuf", "يوسف الخطيب", 1250);
    expect(withRating(yusuf)).toBe("\u2068يوسف الخطيب\u2069 (1250)");
    expect(withRatingForStaff({ ...yusuf, ...besideName(1250, true) })).toBe("\u2068يوسف الخطيب\u2069 (1250)");
    // Hebrew, and a name that is partly right to left, too.
    expect(isolateName("דנה כהן")).toBe("\u2068דנה כהן\u2069");
    expect(isolateName("Sam يوسف")).toBe("\u2068Sam يوسف\u2069");
    // A name with no right-to-left letters is left exactly as it was.
    expect(isolateName("Zoë Ångström-Ng")).toBe("Zoë Ångström-Ng");
    // With no rating beside it there is nothing to keep apart.
    expect(withRating({ ...yusuf, rating: null })).toBe("يوسف الخطيب");
  });

  it("never puts a hidden rating beside a name, and keeps it for the organizer's check-in list", () => {
    expect(besideName(812, false)).toEqual({ rating: 812 });
    expect(besideName(812, true)).toEqual({ rating: null, hiddenRating: 812 });
    // What another player gets: the database kept the number from them.
    expect(besideName(null, true)).toEqual({ rating: null, hiddenRating: null });
    expect(besideName(null, false)).toEqual({ rating: null });
    const hidden = { ...p("priya", "Priya Raman", null), ...besideName(812, true) };
    expect(withRating(hidden)).toBe("Priya Raman");
    expect(withRatingForStaff(hidden)).toBe("Priya Raman (812)");
    expect(withRatingForStaff(priya)).toBe("Priya Raman (812)");
    expect(withRatingForStaff({ ...p("priya", "Priya Raman", null), ...besideName(null, true) })).toBe("Priya Raman");
  });

  it("writes each result the way the boards show it", () => {
    const labels = (["1-0", "0-1", "1/2-1/2", "+/-", "-/+", "-/-", null] as const).map((result) =>
      resultLabel(board(1, me, priya, result)),
    );
    expect(labels).toEqual(["1-0", "0-1", "½-½", "Black didn't come", "White didn't come", "Neither came", "Playing"]);
    expect(resultLabel(board(2, me, null, "+/-"))).toBe("Bye");
    expect(resultLabel({ ...board(1, me, priya, "1-0"), status: "flagged" })).toBe("Disputed");
  });

  it("gives a reported result the same score as a final one, with a tag that it is still waiting", () => {
    const reported = { ...board(1, me, priya, "0-1"), status: "submitted" as const };
    expect(resultLabel(reported)).toBe("0-1");
    expect(resultNote(reported)).toBe("waiting");
    expect(resultLabel({ ...board(1, me, priya, "1/2-1/2"), status: "submitted" })).toBe("½-½");
    expect(resultNote({ ...board(1, me, priya, "1/2-1/2"), status: "submitted" })).toBe("waiting");
    expect([scoreOf("1-0"), scoreOf("0-1"), scoreOf("1/2-1/2")]).toEqual(["1-0", "0-1", "½-½"]);
    // Final, nothing reported, or the bye: nothing more to say.
    expect(resultNote(board(1, me, priya, "0-1"))).toBeNull();
    expect(resultNote(board(1, me, priya, null))).toBeNull();
    expect(resultNote(board(2, me, null, "+/-"))).toBeNull();
    // A dispute: the result counts, tagged until an organizer settles it.
    expect(resultNote({ ...board(1, me, priya, "1-0"), disputedBy: "priya" })).toBe("disputed");
    expect(resultNote({ ...board(1, me, priya, "1-0"), disputedBy: null })).toBeNull();
    expect(resultNote({ ...board(1, me, priya, "1-0"), status: "flagged" })).toBe("disputed");
  });

  it("says how the player's game went, from their side of the board", () => {
    const game = (colour: "white" | "black", result: Board["result"]) =>
      yourResult({
        kind: "playing",
        round: 1,
        board: 1,
        gameId: "g1",
        colour,
        you: me,
        opponent: priya,
        result,
        status: "final",
        reportedBy: null,
        noShowClaim: null,
        ratingChange: null,
      });
    expect(game("white", null)).toBeNull();
    expect(game("white", "1-0")).toBe("You beat Priya Raman.");
    expect(game("black", "1-0")).toBe("Priya Raman won this one.");
    expect(game("black", "0-1")).toBe("You beat Priya Raman.");
    expect(game("white", "1/2-1/2")).toBe("You drew with Priya Raman.");
    expect(game("white", "+/-")).toBe("Priya Raman didn't come, so this round is your bye, and a point.");
    expect(game("white", "-/+")).toBe("You weren't here for this game, so it counts as a round you missed.");
    expect(game("black", "-/-")).toBe("Neither of you was here, so nobody scores.");
  });
});

describe("the player's own result", () => {
  const priya = { userId: "priya", displayName: "Priya Raman", rating: 812 };
  const game = (more: Partial<YourGame> = {}): YourGame => ({
    kind: "playing",
    round: 2,
    board: 1,
    gameId: "g1",
    colour: "white",
    you: { userId: "me", displayName: "Ellie Park", rating: 1180 },
    opponent: priya,
    result: null,
    status: "pending",
    reportedBy: null,
    noShowClaim: null,
    ratingChange: null,
    ...more,
  });

  it("writes I won, Draw and I lost as the board's result, by colour", () => {
    expect([resultFor("won", "white"), resultFor("lost", "white"), resultFor("drew", "white")]).toEqual(["1-0", "0-1", "1/2-1/2"]);
    expect([resultFor("won", "black"), resultFor("lost", "black"), resultFor("drew", "black")]).toEqual(["0-1", "1-0", "1/2-1/2"]);
  });

  it("reads a played result back from the player's side, and nothing else", () => {
    expect([sayOf("1-0", "white"), sayOf("1-0", "black"), sayOf("0-1", "black"), sayOf("1/2-1/2", "black")]).toEqual([
      "won",
      "lost",
      "won",
      "drew",
    ]);
    expect([sayOf(null, "white"), sayOf("+/-", "white"), sayOf("-/+", "black"), sayOf("-/-", "white")]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it("knows each step of the game: to report, standing, disputed by whom, claimed", () => {
    expect(gameStep(game(), "me")).toEqual({ kind: "to-report" });
    // A report is final at once, whoever made it: it stands, and either player can say it's wrong.
    expect(gameStep(game({ result: "1-0", status: "final", reportedBy: "me" }), "me")).toEqual({ kind: "final", say: "won" });
    expect(gameStep(game({ result: "1-0", status: "final", reportedBy: "priya" }), "me")).toEqual({ kind: "final", say: "won" });
    expect(gameStep(game({ result: "0-1", status: "final", reportedBy: "me", disputedBy: "priya" }), "me")).toEqual({ kind: "they-disputed" });
    expect(gameStep(game({ result: "0-1", status: "final", reportedBy: "me", disputedBy: "me" }), "me")).toEqual({ kind: "you-disputed" });
    expect(gameStep(game({ result: "0-1", status: "final", disputedBy: "someone" }), "me")).toEqual({ kind: "disputed" });
    expect(gameStep(game({ result: "0-1", status: "final", disputedBy: null }), "me")).toEqual({ kind: "final", say: "lost" });
  });

  it("reads a report from before reports were final at once as it stands, and its dispute by who reported", () => {
    expect(gameStep(game({ result: "1/2-1/2", status: "submitted", reportedBy: "priya" }), "me")).toEqual({ kind: "final", say: "drew" });
    expect(gameStep(game({ result: "0-1", status: "flagged", reportedBy: "me" }), "me")).toEqual({ kind: "they-disputed" });
    expect(gameStep(game({ result: "0-1", status: "flagged", reportedBy: "priya" }), "me")).toEqual({ kind: "you-disputed" });
    expect(gameStep(game({ result: "0-1", status: "flagged" }), "me")).toEqual({ kind: "disputed" });
  });

  it("puts a no-show claim ahead of a result that isn't final, until an organizer settles it", () => {
    const mine = { id: "claim-1", claimedBy: "me", absentUserId: "priya" };
    const theirs = { id: "claim-2", claimedBy: "priya", absentUserId: "me" };
    expect(gameStep(game({ noShowClaim: mine }), "me")).toEqual({ kind: "you-claimed" });
    expect(gameStep(game({ noShowClaim: theirs, result: "1-0", status: "submitted", reportedBy: "me" }), "me")).toEqual({
      kind: "they-claimed",
    });
    expect(gameStep(game({ noShowClaim: theirs, result: "-/+", status: "final" }), "me")).toEqual({ kind: "final", say: null });
  });

  it("gives a forfeit nothing to say about it: only an organizer changes one", () => {
    expect(gameStep(game({ result: "+/-", status: "final" }), "me")).toEqual({ kind: "final", say: null });
  });

  it("tells the organizer what a dispute says it was, naming who won, with the score", () => {
    const names = { white: "Ellie Park", black: "Mei Tanaka" };
    expect([disputeReason("1-0", names), disputeReason("0-1", names), disputeReason("1/2-1/2", names)]).toEqual([
      "Ellie Park won (1-0).",
      "Mei Tanaka won (0-1).",
      "It was a draw (½-½).",
    ]);
    // Without the names, the board's colours.
    expect([disputeReason("1-0"), disputeReason("0-1")]).toEqual(["White won (1-0).", "Black won (0-1)."]);
  });
});

describe("the night's table", () => {
  const p = (userId: string, displayName: string, rating: number | null = 1000): BoardPlayer => ({
    userId,
    displayName,
    rating,
  });
  const ana = p("ana", "Ana", 1500);
  const ben = p("ben", "Ben", 1400);
  const cy = p("cy", "Cy", 1300);
  const dee = p("dee", "Dee", 1200);
  const eve = p("eve", "Eve", 1100);
  const board = (
    n: number,
    white: BoardPlayer,
    black: BoardPlayer | null,
    result: Board["result"] = null,
    status: Board["status"] = result === null ? "pending" : "final",
  ): Board => ({
    board: n,
    gameId: `g${n}`,
    white,
    black,
    result,
    status,
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
  });
  const attendee = (who: BoardPlayer, checkedIn = true) => ({
    userId: who.userId,
    displayName: who.displayName,
    rating: who.rating,
    signedUp: true,
    checkedIn,
  });
  // Round 1: Ana beat Cy, Ben drew Dee, Eve had the bye. Round 2: Ana v Ben reported, Eve v Cy disputed.
  const round1 = { number: 1, boards: [board(1, ana, cy, "1-0"), board(2, ben, dee, "1/2-1/2"), board(3, eve, null, "+/-")] };
  const round2 = {
    number: 2,
    boards: [board(1, ana, ben, "1-0", "submitted"), board(2, eve, cy, "0-1", "flagged"), board(3, dee, null, "+/-")],
  };
  const open: Tonight = { night, attendees: [ana, ben, cy, dee, eve].map((who) => attendee(who)), rounds: [round1, round2], final: null };

  it("is empty before round 1 is paired", () => {
    expect(nightStandings({ ...open, rounds: [] })).toEqual([]);
  });

  it("works an open night out as it stands: reported results count, a disputed game not yet", () => {
    const rows = nightStandings(open);
    expect(rows.map((row) => [row.displayName, row.place, row.points, row.seasonPoints])).toEqual([
      ["Ana", 1, 2, null],
      ["Dee", 2, 1.5, null],
      ["Eve", 3, 1, null],
      ["Ben", 4, 0.5, null],
      ["Cy", 5, 0, null],
    ]);
    expect(rows.find((row) => row.userId === "eve")!.rounds).toEqual(["bye", "playing"]);
    expect(rows.find((row) => row.userId === "ana")!.rounds).toEqual(["win", "win"]);
    expect(rows.find((row) => row.userId === "dee")!.rounds).toEqual(["draw", "bye"]);
  });

  // Rule 3: a result that can still change never looks final.
  it("says which counted results are still waiting, and that the table rests on them", () => {
    const rows = nightStandings(open);
    // Ana v Ben is reported and inside its window; Eve v Cy is disputed, so it counts for neither.
    expect(rows.filter((row) => row.waiting).map((row) => [row.userId, row.waiting])).toEqual([
      ["ana", [2]],
      ["ben", [2]],
    ]);
    expect(tableIsUnsettled(open)).toBe(true);
    // Disputed alone: nothing counted waits, and the table still rests on it.
    const disputedOnly: Tonight = { ...open, rounds: [round1, { ...round2, boards: round2.boards.map((one) => (one.board === 1 ? { ...one, status: "final" as const } : one)) }] };
    expect(nightStandings(disputedOnly).some((row) => row.waiting)).toBe(false);
    expect(tableIsUnsettled(disputedOnly)).toBe(true);
    // Every result final, or the night closed: nothing waits.
    expect(tableIsUnsettled({ ...open, rounds: [round1] })).toBe(false);
    expect(tableIsUnsettled({ ...open, final: [] })).toBe(false);
  });

  // A disputed game read "still playing" in the tables. The game is over.
  it("says whose game is disputed, by round, apart from one still being played", () => {
    const rows = nightStandings(open);
    expect(rows.filter((row) => row.disputed).map((row) => [row.userId, row.disputed])).toEqual([
      ["eve", [2]],
      ["cy", [2]],
    ]);
    // Neither waiting nor disputed: nothing to say.
    expect(rows.find((row) => row.userId === "dee")).not.toHaveProperty("disputed");
    // A game with no result yet is not disputed.
    const playing: Tonight = { ...open, rounds: [round1, { ...round2, boards: round2.boards.map((one) => (one.board === 2 ? { ...one, result: null, status: "pending" as const } : one)) }] };
    expect(nightStandings(playing).some((row) => row.disputed)).toBe(false);
  });

  describe("whether the table has started", () => {
    const paired = (boards: Board[]): Tonight => ({ ...open, rounds: [{ number: 1, boards }] });

    it("has not while every game of round 1 is still being played, a bye's point aside", () => {
      const rows = nightStandings(paired([board(1, ana, cy), board(2, ben, dee), board(3, eve, null, "+/-")]));
      expect(rows.find((row) => row.userId === "eve")).toMatchObject({ points: 1, rounds: ["bye"] });
      expect(tableHasStarted(rows)).toBe(false);
      // With an even room, as the ticket puts it: every row on 0, every round still playing.
      const even = nightStandings(paired([board(1, ana, cy), board(2, ben, dee)]));
      expect(even.every((row) => row.points === 0 && row.rounds.every((outcome) => outcome === "playing" || outcome === "absent"))).toBe(true);
      expect(tableHasStarted(even)).toBe(false);
    });

    it("has once one game has a result that counts: reported, final, a draw or a forfeit", () => {
      for (const counted of [board(1, ana, cy, "1-0", "submitted"), board(1, ana, cy, "0-1"), board(1, ana, cy, "1/2-1/2"), board(1, ana, cy, "-/+")]) {
        expect(tableHasStarted(nightStandings(paired([counted, board(2, ben, dee)])))).toBe(true);
      }
    });

    it("has for a disputed result, which counts as reported, and not for one held by a dispute from before it", () => {
      const disputed = { ...board(1, ana, cy, "1-0"), disputedBy: "cy", disputedAs: "Cy won (0-1)." };
      const rows = nightStandings(paired([disputed, board(2, ben, dee)]));
      expect(tableHasStarted(rows)).toBe(true);
      expect(rows.find((row) => row.userId === ana.userId)).toMatchObject({ points: 1, disputed: [1] });
      expect(tableHasStarted(nightStandings(paired([board(1, ana, cy, "1-0", "flagged"), board(2, ben, dee)])))).toBe(false);
    });

    it("stays started in later rounds, and for a night with no rows", () => {
      expect(tableHasStarted(nightStandings(open))).toBe(true);
      expect(tableHasStarted([])).toBe(false);
    });
  });

  it("lets players level on every tiebreak share a place", () => {
    const level: Tonight = {
      night,
      attendees: [],
      rounds: [{ number: 1, boards: [board(1, ana, ben, "1/2-1/2"), board(2, cy, dee, "1/2-1/2")] }],
      final: null,
    };
    expect(nightStandings(level).map((row) => row.place)).toEqual([1, 1, 1, 1]);
  });

  it("puts someone checked in and not yet paired in the table with nothing so far", () => {
    const late = p("late", "Late Lou");
    const rows = nightStandings({ ...open, attendees: [...open.attendees, attendee(late), attendee(p("home", "Home Hal"), false)] });
    expect(rows.at(-1)).toMatchObject({ displayName: "Late Lou", points: 0, rounds: ["absent", "absent"] });
    expect(rows.some((row) => row.displayName === "Home Hal")).toBe(false);
  });

  it("takes a closed night's places and points from the database, not from its own sums", () => {
    // Suppose a correction the games here do not show: the database says Cy won the night.
    const final = [
      { userId: "cy", place: 1, gamePoints: 2, seasonPoints: 20 },
      { userId: "ana", place: 2, gamePoints: 2, seasonPoints: 20 },
      { userId: "dee", place: 3, gamePoints: 1.5, seasonPoints: 12 },
      { userId: "ben", place: 4, gamePoints: 0.5, seasonPoints: 8 },
    ];
    const rows = nightStandings({ ...open, night: { ...night, status: "closed" }, final });
    expect(rows.map((row) => [row.displayName, row.place, row.points, row.seasonPoints])).toEqual([
      ["Cy", 1, 2, 20],
      ["Ana", 2, 2, 20],
      ["Dee", 3, 1.5, 12],
      ["Ben", 4, 0.5, 8],
    ]);
    // Each round at a glance still comes from the games, and someone with no result is left out.
    expect(rows[0]!.rounds).toEqual(["loss", "playing"]);
    expect(rows.some((row) => row.userId === "eve")).toBe(false);
    // So do each round's opponent and the tiebreaks a laptop's table shows.
    // Cy met Ana (2) and is still playing Eve: Solkoff 2, and Median, a minus score, leaves out Ana's 2.
    expect(rows[0]).toMatchObject({
      opponents: ["ana", "eve"],
      tiebreaks: { modifiedMedian: 0, solkoff: 2, cumulative: 0, opponentsCumulative: 3, resultAmongTied: null },
    });
  });

  // A laptop's table has a column for each round and each tiebreak.
  it("gives each row its opponents, round by round, and its tiebreaks in the rules' order", () => {
    const rows = nightStandings(open);
    const of = (id: string) => rows.find((row) => row.userId === id)!;
    // Eve's bye has no opponent; Cy is her opponent in round 2, the disputed game.
    expect(of("eve").opponents).toEqual([null, "cy"]);
    expect(of("ana").opponents).toEqual(["cy", "ben"]);
    // Ana met Cy (0, still playing Eve) and Ben (0.5): Median leaves out Cy's 0. Running 1, 2; Cy's
    // Cumulative is 0 and Ben's 0.5, 0.5.
    expect(of("ana").tiebreaks).toEqual({ modifiedMedian: 0.5, solkoff: 0.5, cumulative: 3, opponentsCumulative: 1, resultAmongTied: null });
    // Dee's bye is an opponent on 0 in Solkoff, and its point comes back out of Cumulative (0.5, 1.5, less 1).
    expect(of("dee").tiebreaks).toMatchObject({ modifiedMedian: 0.5, solkoff: 0.5, cumulative: 1 });
  });

  it("gives players level on the other tiebreaks who met each other the result between them", () => {
    const level: Tonight = {
      night,
      attendees: [],
      rounds: [{ number: 1, boards: [board(1, ana, ben, "1/2-1/2"), board(2, cy, dee, "1/2-1/2")] }],
      final: null,
    };
    // Four level on everything, and the games among them were draws: it separates nobody.
    expect(nightStandings(level).map((row) => row.tiebreaks.resultAmongTied)).toEqual([null, null, null, null]);
    // A round robin of four (the rules' own example): Ana beat Ben, Cy drew Dee; Cy beat Ana, Ben beat
    // Dee; Ana drew Dee, Ben beat Cy. Ana and Cy are level on 1.5 and on every number, and Cy won
    // their game.
    const robin: Tonight = {
      ...level,
      rounds: [
        { number: 1, boards: [board(1, ana, ben, "1-0"), board(2, cy, dee, "1/2-1/2")] },
        { number: 2, boards: [board(1, cy, ana, "1-0"), board(2, ben, dee, "1-0")] },
        { number: 3, boards: [board(1, ana, dee, "1/2-1/2"), board(2, ben, cy, "1-0")] },
      ],
    };
    const rows = nightStandings(robin);
    expect(rows.map((row) => [row.userId, row.place])).toEqual([
      ["ben", 1],
      ["cy", 2],
      ["ana", 3],
      ["dee", 4],
    ]);
    expect(rows[1]!.tiebreaks).toEqual({ modifiedMedian: 1.5, solkoff: 4.5, cumulative: 3.5, opponentsCumulative: 8.5, resultAmongTied: 1 });
    expect(rows[2]!.tiebreaks).toEqual({ modifiedMedian: 1.5, solkoff: 4.5, cumulative: 3.5, opponentsCumulative: 8.5, resultAmongTied: -1 });
  });

  it("lists a shared place in the rules' order, and names someone it cannot find as a player", () => {
    const final = [
      { userId: "ben", place: 1, gamePoints: 1, seasonPoints: 10 },
      { userId: "ana", place: 1, gamePoints: 1, seasonPoints: 10 },
      { userId: "ghost", place: 3, gamePoints: 0, seasonPoints: 0 },
    ];
    const tied: Tonight = { night: { ...night, status: "closed" }, attendees: [], rounds: [{ number: 1, boards: [board(1, ana, ben, "1/2-1/2")] }], final };
    expect(nightStandings(tied).map((row) => row.displayName)).toEqual(["Ana", "Ben", "A player"]);
    expect(nightStandings(tied)[2]).toMatchObject({ rounds: [], opponents: [], tiebreaks: { modifiedMedian: 0, solkoff: 0, cumulative: 0, opponentsCumulative: 0, resultAmongTied: null } });
  });

  it("writes points as a chess table does", () => {
    expect([0, 0.5, 1, 3.5, 4].map(formatPoints)).toEqual(["0", "½", "1", "3½", "4"]);
  });

  it("writes places as ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
      "101st",
    ]);
  });

  it("says how the player's night went, tied or not, with season points once closed", () => {
    const row = (userId: string, place: number, points: number, seasonPoints: number | null) => ({
      userId,
      displayName: userId,
      rating: null,
      place,
      points,
      seasonPoints,
      rounds: [],
      opponents: [],
      tiebreaks: { modifiedMedian: 0, solkoff: 0, cumulative: 0, opponentsCumulative: 0, resultAmongTied: null },
    });
    const rows = [row("a", 1, 3.5, 30), row("me", 2, 3, 26), row("b", 2, 3, 26), row("c", 4, 1, 14)];
    expect(yourFinish(rows, "me")).toBe("You finished tied for 2nd of 4, with 3 points, and earned 26 season points.");
    expect(yourFinish(rows, "c")).toBe("You finished 4th of 4, with 1 point, and earned 14 season points.");
    expect(yourFinish([row("me", 1, 0.5, null)], "me")).toBe("You finished 1st of 1, with ½ point.");
    expect(yourFinish([row("x", 1, 1, 1)], "me")).toBeNull();
    // On a night in sections, the place is in the player's section, which the line names.
    expect(yourFinish(rows, "c", "Under 1000")).toBe("You finished 4th of 4 in Under 1000, with 1 point, and earned 14 season points.");
    expect(yourFinish([row("me", 1, 1, 1)], "me")).toBe("You finished 1st of 1, with 1 point, and earned 1 season point.");
    // A draw and a loss by forfeit: half a point on the night, and a draw's worth for the season.
    expect(yourFinish([row("a", 1, 2, 20), row("me", 2, 0.5, 6)], "me")).toBe(
      "You finished 2nd of 2, with ½ point, and earned 6 season points.",
    );
    expect(yourFinish([row("a", 1, 2, 20), row("me", 2, 0, 0)], "me")).toBe(
      "You finished 2nd of 2, with 0 points, and earned 0 season points.",
    );
  });

  it.each([
    [0, "0 points", "0 season points"],
    [0.5, "½ point", "½ season point"],
    [1, "1 point", "1 season point"],
    [1.5, "1½ points", "1½ season points"],
    [2, "2 points", "2 season points"],
    [2.5, "2½ points", "2½ season points"],
    [10, "10 points", "10 season points"],
    [11, "11 points", "11 season points"],
    [21, "21 points", "21 season points"],
    [100.5, "100½ points", "100½ season points"],
  ])("words %s as a count: one point, half a point, and points for the rest", (points, plain, season) => {
    expect(pointsWord(points)).toBe(plain);
    expect(pointsWord(points, "season ")).toBe(season);
  });

  it("names a past night's day, with the year when it is not this one", () => {
    expect(dayLabel("2026-11-06T00:00:00Z", at("2026-11-20T00:00:00Z"))).toBe("Thursday, November 5");
    expect(dayLabel("2025-11-07T00:00:00Z", at("2026-11-20T00:00:00Z"))).toBe("Thursday, November 6, 2025");
  });

  it("names it short enough for a table's column", () => {
    expect(shortDayLabel("2026-11-06T00:00:00Z", at("2026-11-20T00:00:00Z"))).toBe("Nov 5");
    expect(shortDayLabel("2025-11-07T00:00:00Z", at("2026-11-20T00:00:00Z"))).toBe("Nov 6, 2025");
  });
});

describe("when a no-show claim opens", () => {
  it("opens five minutes after the board's round was paired, and says when in the club's time", () => {
    expect(NO_SHOW_CLAIM_WAIT_MINUTES).toBe(5);
    expect(noShowClaimOpensAt({ pairedAt: "2026-11-20T00:37:00Z" })?.toISOString()).toBe("2026-11-20T00:42:00.000Z");
    expect(noShowClaimOpensAt({})).toBeNull();
    expect(noShowClaimOpensAt({ pairedAt: "not a time" })).toBeNull();
    expect(noShowClaimWaitLine("Priya Raman", new Date("2026-11-20T00:42:00Z"))).toBe(
      `You can say Priya Raman isn't here from ${clockTime("2026-11-20T00:42:00.000Z")}.`,
    );
  });

  it("keeps when the database says it opens, when it says", () => {
    expect(new ClaimTooSoonError("2026-11-20T00:42:00Z").opensAt?.toISOString()).toBe("2026-11-20T00:42:00.000Z");
    expect(new ClaimTooSoonError(null).opensAt).toBeNull();
    expect(new ClaimTooSoonError("soon").opensAt).toBeNull();
    expect(new ClaimTooSoonError(undefined).name).toBe("ClaimTooSoonError");
  });
});

describe("how long a player has to get to their board", () => {
  const opens = new Date("2026-11-20T00:35:00Z");
  const before = (seconds: number) => new Date(opens.getTime() - seconds * 1000);

  it("counts whole minutes, rounded up: five at the start, one through the last minute", () => {
    expect(timeToBoardLine(opens, before(300))).toBe("5 minutes to get to your board.");
    expect(timeToBoardLine(opens, before(299))).toBe("5 minutes to get to your board.");
    expect(timeToBoardLine(opens, before(240))).toBe("4 minutes to get to your board.");
    expect(timeToBoardLine(opens, before(61))).toBe("2 minutes to get to your board.");
    expect(timeToBoardLine(opens, before(60))).toBe("1 minute to get to your board.");
    expect(timeToBoardLine(opens, before(1))).toBe("1 minute to get to your board.");
  });

  it("is gone when the claim opens, and after", () => {
    expect(timeToBoardLine(opens, opens)).toBeNull();
    expect(timeToBoardLine(opens, before(-30))).toBeNull();
  });

  it("is never more than the wait itself, on a phone whose clock runs behind", () => {
    expect(timeToBoardLine(opens, before(420))).toBe("5 minutes to get to your board.");
  });

  it("is not there where nobody knows when the round was paired", () => {
    expect(timeToBoardLine(null, opens)).toBeNull();
  });
});

describe("what a round is waiting on", () => {
  const p = (id: string) => ({ userId: id, displayName: id, rating: null });
  const b = (n: number, result: Board["result"] = null, more: Partial<Board> = {}): Board => ({
    board: n,
    gameId: `g${n}`,
    white: p(`w${n}`),
    black: p(`b${n}`),
    result,
    status: result === null ? "pending" : "final",
    reportedBy: null,
    noShowClaim: null,
    disputedAs: null,
    ratingChange: null,
    ...more,
  });
  const round = (boards: Board[]): Round => ({ number: 2, boards });

  it("names one board, or counts and lists several in order", () => {
    expect(roundWaitsOnLine(round([b(1, "1-0"), b(2)]))).toBe("Round 2 is waiting on board 2.");
    expect(roundWaitsOnLine(round([b(9), b(2), b(5), b(1, "0-1")]))).toBe("Round 2 is waiting on 3 boards: 2, 5 and 9.");
    expect(roundWaitsOnLine(round([b(2), b(1)]))).toBe("Round 2 is waiting on 2 boards: 1 and 2.");
  });

  it("is nothing once every board has a result, and a bye is no board", () => {
    expect(roundWaitsOnLine(round([b(1, "1-0"), b(2, "1/2-1/2")]))).toBeNull();
    expect(roundWaitsOnLine(round([b(1, "1-0"), b(3, null, { black: null })]))).toBeNull();
  });

  it("does not wait on a disputed result: it counts as it is", () => {
    expect(roundWaitsOnLine(round([b(1, "1-0", { status: "flagged" }), b(2, "0-1")]))).toBeNull();
  });

  it("says which boards a no-show claim holds, where the viewer can see one", () => {
    const claim = { noShowClaim: { id: "c1", claimedBy: "w2", absentUserId: "b2" } };
    expect(roundWaitsOnLine(round([b(1, "1-0"), b(2, null, claim)]))).toBe(
      "Round 2 is waiting on board 2. Board 2 has a no-show claim for an organizer to settle.",
    );
    expect(roundWaitsOnLine(round([b(1), b(2, null, claim), b(3, null, claim)]))).toBe(
      "Round 2 is waiting on 3 boards: 1, 2 and 3. Boards 2 and 3 have no-show claims for an organizer to settle.",
    );
  });

  it("on a night in sections is about one section's boards, and nothing for someone in neither", () => {
    const boards = [b(1, null, { section: 1 }), b(2, "1-0", { section: 1 }), b(1, "0-1", { section: 2 }), b(2, null, { section: 2 })];
    expect(roundWaitsOnLine(round(boards), 1)).toBe("Round 2 is waiting on board 1.");
    expect(roundWaitsOnLine(round(boards), 2)).toBe("Round 2 is waiting on board 2.");
    expect(roundWaitsOnLine(round(boards))).toBeNull();
    expect(roundWaitsOnLine(round([b(1, "1-0", { section: 1 }), b(1, null, { section: 2 })]), 1)).toBeNull();
  });
});

describe("whether a player still has their game to play", () => {
  const playing = (more: object = {}) => ({ kind: "playing", result: null, noShowClaim: null, ...more }) as unknown as YourRound;

  it("is so with no result and no claim on their board, and not once either is there", () => {
    expect(stillToPlay(playing())).toBe(true);
    expect(stillToPlay(playing({ result: "1-0" }))).toBe(false);
    expect(stillToPlay(playing({ noShowClaim: { id: "c1", claimedBy: "x", absentUserId: "y" } }))).toBe(false);
  });

  it("means they are waiting on the round, until the round is over", () => {
    expect(waitingOnTheRound(playing({ result: "1-0" }), false)).toBe(true);
    expect(waitingOnTheRound(playing({ result: "1-0" }), true)).toBe(false);
    expect(waitingOnTheRound(playing(), false)).toBe(false);
    expect(waitingOnTheRound({ kind: "bye" } as unknown as YourRound, false)).toBe(false);
    expect(waitingOnTheRound(null, false)).toBe(false);
  });

  it("is not so for a bye, for someone not in the round, or with no round at all", () => {
    expect(stillToPlay({ kind: "bye" } as unknown as YourRound)).toBe(false);
    expect(stillToPlay({ kind: "sitting-out" } as unknown as YourRound)).toBe(false);
    expect(stillToPlay(null)).toBe(false);
  });
});
