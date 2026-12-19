// What the demo bar can do (see DemoBar.tsx): be someone else, move the night through its evening,
// and do what an organizer, the room and the viewer's opponent would do to it.
import { disputeReason, type PlayedResult } from "../events/events";
import type { SettledAction } from "../organize/settled";
import { needsAgreement } from "../terms/terms";
import { checkBan, newBanDraft } from "../bans/bans";
import { RECENT_CHANGES, type RoleChange } from "../people/people";
import { DEMO_LEAVER, DEMO_SPACES, demoAttendees, type DemoBoard, type DemoNight, type DemoRound } from "./demo-night";
import { LADDER_EDITS, NO_LADDER_NIGHT, type DemoLadder } from "./ladder";
import { madeUp, type DemoPairing } from "./pairing";
import { demoRoleOf } from "./people";
import { PEOPLE, type DemoPerson } from "./personas";
import type { DemoStore } from "./store";
import type { DemoTonight } from "./tonight";

/**
 * What the viewer's made-up opponent can do: report first, or at the same moment as the viewer
 * so the viewer's report arrives second, and once the game has a result, say it's wrong. A report
 * stands the moment it is made, so there is nothing to let stand.
 */
export type OpponentMove = "report" | "race" | "dispute";

export interface DemoOpponent {
  name: string;
  /** What the opponent can do to the game now. Never empty. */
  moves: OpponentMove[];
  /** The opponent reports the moment the viewer does, and gets there first. */
  racing: boolean;
}

export interface DemoState {
  signedInAs: DemoPerson | null;
  /** Whether the pretend Auth server has Google switched on. */
  googleOn: boolean;
  /** The address a sign-in link was last asked for, until someone "opens" it or types its code. */
  linkWaitingFor: string | null;
  /** The code in that pretend email. The demo bar shows it, as the email would. */
  codeWaiting: string | null;
  /** Where the made-up night is in its evening. */
  night: DemoNight;
  /** The round the demo bar can pair next, or null when nothing can be paired. */
  nextRound: number | null;
  /** The latest round, while a board of it holds the next round up; null otherwise. */
  roundToPlay: number | null;
  /**
   * Whether the rest of the room can report: a board of the latest round, not the viewer's, that
   * nobody has reported.
   */
  roomCanReport: boolean;
  /** Whether the night can be closed now: every game settled, and not closed already. */
  canClose: boolean;
  /** The viewer's opponent in the latest round, while there is something for them to do. */
  opponent: DemoOpponent | null;
  /** Whether the viewer has agreed to the rules and terms, so the demo bar can ask them again. */
  canAskAboutTerms: boolean;
  /** Tonight is a Ladder night of the Ladder season, which the demo bar switches on and off. */
  ladder: boolean;
  /** Tonight is a casual meetup, which the demo bar switches on and off. */
  casual: boolean;
  /** A casual meetup with check-in open, two or more in and nothing paired: the demo bar can start it, as the clock does. */
  casualCanStart: boolean;
  /** Who walks in next at a casual meetup that has started: the first person not checked in, by name. Null when there is nobody. */
  lateArrival: string | null;
  /** A casual meetup's board count: with one, the app keeps finding games. Null for none, and on any other night. */
  boards: number | null;
  /** A casual meetup that has not started: the demo bar can give it a board count, or take it away. */
  boardsCanChange: boolean;
  /** At a meetup that keeps finding games: someone other than the viewer can ask for one. */
  canWantAGame: boolean;
  /** At a meetup that keeps finding games: a game other than the viewer's is on, and can end. */
  canEndAGame: boolean;
  /**
   * What the demo bar can do about a ban on the viewer: suspend the player persona for 30
   * days, as an admin would, or lift it again. Null for anyone else.
   */
  suspension: "can-suspend" | "suspended" | null;
  /**
   * The demo night's limit: its full twenty, or null for none. The demo bar can change it
   * as an organizer would, so the card before check-in can be seen on a night with room.
   */
  spaces: number | null;
  /**
   * Whether the demo bar can take the organizer persona's role away, as an admin on another phone
   * would while the organizer's screen is open: only while they are viewed and an organizer.
   */
  canTakeMyRole: boolean;
}

export interface DemoControls {
  /** The demo as it is: the same object until the state next changes. */
  get(): DemoState;
  /** Calls back when the state changes. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  signInAs(person: DemoPerson | null): void;
  /** Stands in for tapping the link in the email: signs in as the newcomer who asked for it. */
  openEmailLink(): void;
  setGoogle(on: boolean): void;
  /** Moves the made-up night: no night at all, before check-in, check-in open, closed, or cancelled. */
  setNight(night: DemoNight): void;
  /** Pairs the next round as an organizer would, with the same rules code, whoever is looking. */
  pairNextRound(): void;
  /**
   * Settles every board of the latest round, as the room and an organizer would: a made-up result
   * for a board nobody reported, the report for one that was reported or disputed, the forfeit for
   * a no-show claim.
   */
  playRoundOut(): void;
  /**
   * The rest of the room reports from their phones: every board of the latest round that
   * nobody has reported and is not the viewer's gets a made-up result, reported by White and not
   * final yet, so the boards list shows results still inside their window.
   */
  roomReports(): void;
  /** Has the viewer's made-up opponent do something to their game. */
  opponentMoves(move: OpponentMove): void;
  /** Closes the night as an organizer would, with the same rules code, whoever is looking. */
  closeNight(): void;
  /**
   * Makes tonight a Ladder night of the Ladder season, its room checked in and its quads seated as
   * an organizer would seat them, or a Swiss night of Season 1 again.
   */
  setLadder(on: boolean): void;
  /** Makes tonight a casual meetup with check-in open and nothing paired, or a Swiss night of Season 1 again. */
  setCasual(on: boolean): void;
  /** Stands in for the start time of a casual meetup: whoever is checked in is paired, as the clock pairs them. */
  startCasual(): void;
  /** Stands in for someone checking in after the start: they are paired with whoever has no board. */
  someoneArrives(): void;
  /** Gives a casual meetup that has not started a board count, so the app keeps finding games, or takes it away. */
  setBoards(boards: number | null): void;
  /** Stands in for someone else tapping "Find me a game": they wait, or are sent to whoever has waited longest. */
  someoneWantsAGame(): void;
  /** Stands in for a game elsewhere in the room ending: its board goes to whoever is next in line. */
  aGameEnds(): void;
  /**
   * Stands in for the club raising the version of the rules and terms: the viewer is asked
   * to agree again, as a player who signed up before there were any is.
   */
  askAboutTermsAgain(): void;
  /** Stands in for an admin banning the player persona for 30 days, so the suspended page can be seen. */
  suspendMe(): void;
  /** Stands in for an admin lifting that ban. */
  liftMySuspension(): void;
  /**
   * Sets the demo night's limit as an organizer would in the night form: raised or cleared,
   * the waitlist moves into the room it made; lowered, nobody loses a space.
   */
  setSpaces(spaces: number | null): void;
  /**
   * Stands in for an admin making the organizer persona a player on another phone. The open screen
   * is not told, as a phone that is open is not: the next tap there is refused, and says why.
   */
  takeMyRole(): void;
}

/** What the demo bar changes to make tonight a casual meetup: its name, and no rounds planned, as the night form saves one. */
const CASUAL_EDITS = { format: "casual" as const, name: "Casual meetup", rounds: null };

/** When a ban the demo bar sets ends: 30 days on, at the start of that day, as the ban sheet would set it. */
function checkBanEnd(now: Date): string | null {
  const checked = checkBan(PEOPLE.player.id, { ...newBanDraft(now), reason: "The demo bar" }, now);
  return "ban" in checked ? checked.ban.endsAt : null;
}

/** What the demo's organizer, Priya Raman, does when the demo bar settles a round for the room. */
const byOrganizer = (action: SettledAction) => ({ action, by: PEOPLE.organizer.id, at: new Date().toISOString() });

export function demoControls(
  store: DemoStore,
  tonight: DemoTonight,
  pairing: DemoPairing,
  signInByEmail: (email: string) => void,
  ladder: DemoLadder,
): DemoControls {
  const { status, pairNext, closing, closeTonight, readyNow, pairWhatIsReady } = pairing;
  const { setBoard, viewersGame } = tonight;

  /** What the demo bar can do to the night now: pair the next round, play the latest one out, close it. */
  /** On a Ladder night every round is played at once: the first round with a game still to settle. */
  function ladderRoundToPlay(): DemoRound | undefined {
    return store.state.rounds.find((round) => round.boards.some((board) => unsettled(board)));
  }

  function roundControls(): Pick<DemoState, "nextRound" | "roundToPlay" | "canClose" | "roomCanReport"> {
    // A casual meetup has no results to report, no next round and no table to close with.
    if (tonight.isCasual()) return { nextRound: null, roundToPlay: null, canClose: false, roomCanReport: false };
    if (tonight.isLadder()) {
      const night = tonight.demoNightNow(new Date());
      return {
        nextRound: null,
        roundToPlay: ladderRoundToPlay()?.number ?? null,
        canClose: night !== null && !store.state.closedResults && ladder.closing(store.asSeen(night)).readiness.canClose,
        roomCanReport: store.state.rounds.some((round) => round.boards.some((board) => othersToReport(board))),
      };
    }
    // Each section's latest round on a night whose sections pair their own.
    const latest = latestRounds();
    // A board nobody reported, a disputed one or one with a claim holds the next round up.
    const unplayed = latest.filter((round) =>
      round.boards.some((board) => board.black !== null && (board.status === "pending" || board.status === "flagged" || board.claim !== null)),
    );
    const night = tonight.demoNightNow(new Date());
    const next = night ? status(night) : null;
    const sectionNext = next?.sections?.filter((section) => section.canPair && section.nextRound !== null).map((section) => section.nextRound!) ?? [];
    return {
      nextRound: next?.canPair ? next.nextRound : sectionNext.length > 0 ? Math.min(...sectionNext) : null,
      roundToPlay: unplayed.length > 0 ? Math.min(...unplayed.map((round) => round.number)) : null,
      canClose: night !== null && closing(store.asSeen(night)).canClose,
      roomCanReport: latest.some((round) => round.boards.some((board) => othersToReport(board))),
    };
  }

  /** The latest round: on a night whose sections pair their own, each section's. */
  function latestRounds(): DemoRound[] {
    const { rounds } = store.state;
    if (!rounds.some((round) => round.section !== undefined)) return rounds.slice(-1);
    const sections = [...new Set(rounds.map((round) => round.section))];
    return sections.map((section) => rounds.filter((round) => round.section === section).at(-1)!);
  }

  /** A played board nobody has settled: unreported, disputed from before reports were final at once, or claimed. */
  function unsettled(board: DemoBoard): boolean {
    return board.black !== null && (board.status === "pending" || board.status === "flagged" || board.claim !== null);
  }

  /** A board the rest of the room still has to report: played, unreported, unclaimed, not the viewer's. */
  function othersToReport(board: DemoBoard): boolean {
    const viewer = store.viewerId();
    return (
      board.black !== null && board.status === "pending" && board.claim === null && board.white !== viewer && board.black !== viewer
    );
  }

  /** What the viewer's made-up opponent can do now, or null when there is nothing. */
  function opponentNow(): DemoOpponent | null {
    const game = viewersGame();
    // On a casual meetup the opponent has nothing to report or dispute.
    if (!game || tonight.isCasual()) return null;
    const { board, opponent } = game;
    const moves: OpponentMove[] =
      board.claim !== null
        ? []
        : board.status === "pending"
          ? ["report", "race"]
          : board.result !== null && board.result !== "+/-" && board.result !== "-/+" && board.result !== "-/-" && !board.disputedBy
            ? ["dispute"]
            : [];
    if (moves.length === 0) return null;
    return { name: store.nameOf(opponent), moves, racing: store.racing && moves.includes("race") };
  }

  /** A viewer past the profile screen who has agreed to the rules and terms as they are now. */
  function viewerHasAgreed(): boolean {
    const session = store.session();
    if (!session?.profile) return false;
    return session.profile.confirmed && !needsAgreement(session.profile, session.user.id);
  }

  // Working the state out replays every rating and may pair a round, so it is done once per change
  /** Who walks in next at a casual meetup: the first person not checked in, and not the viewer, who checks themselves in. */
  const nextArrival = () => tonight.attendeesNow().find((person) => !person.checkedIn && person.userId !== store.viewerId());
  /** A casual meetup while it is open: paired or not. */
  const casualOpen = () => tonight.isCasual() && store.state.night === "open" && !store.state.closedResults;

  // and the same object handed out until the next: the demo bar reads it on every render.
  let worked: { version: number; state: DemoState } | null = null;

  const controls: DemoControls = {
    get() {
      if (worked?.version === store.version) return worked.state;
      const { state } = store;
      const now: DemoState = {
        signedInAs: state.signedInAs,
        googleOn: state.googleOn,
        linkWaitingFor: state.linkWaitingFor,
        codeWaiting: state.codeWaiting,
        night: state.night,
        ladder: tonight.isLadder(),
        casual: tonight.isCasual(),
        casualCanStart: casualOpen() && state.rounds.length === 0 && tonight.checkedInIds().length >= 2,
        lateArrival: casualOpen() && state.rounds.length > 0 ? (nextArrival()?.displayName ?? null) : null,
        boards: tonight.isCasual() ? (state.nightEdits.boards ?? null) : null,
        boardsCanChange: casualOpen() && state.rounds.length === 0,
        canWantAGame: tonight.nextToWantAGame() !== null,
        canEndAGame: tonight.gameToEnd() !== null,
        ...roundControls(),
        opponent: opponentNow(),
        canAskAboutTerms: viewerHasAgreed(),
        suspension: state.signedInAs !== "player" ? null : store.banOf(PEOPLE.player.id) ? "suspended" : "can-suspend",
        spaces: state.nightEdits.spaces === undefined ? DEMO_SPACES : state.nightEdits.spaces,
        canTakeMyRole: state.signedInAs === "organizer" && demoRoleOf(store, PEOPLE.organizer.id) === "organizer",
      };
      worked = { version: store.version, state: now };
      return now;
    },
    subscribe(listener) {
      store.stateListeners.add(listener);
      return () => store.stateListeners.delete(listener);
    },
    signInAs(person) {
      store.racing = false;
      store.change({ signedInAs: person, linkWaitingFor: null, codeWaiting: null }, true);
    },
    openEmailLink() {
      const email = store.state.linkWaitingFor;
      if (email) signInByEmail(email);
    },
    setGoogle(on) {
      store.change({ googleOn: on }, false);
    },
    setNight(night) {
      // A different evening: whatever was paired belongs to the old one.
      store.racing = false;
      store.change({ night, rounds: [], byeRequests: [], closedResults: null, ladderNight: tonight.isLadder() ? NO_LADDER_NIGHT : null }, false);
      store.nightChanged();
    },
    pairNextRound() {
      const night = tonight.demoNightNow(new Date());
      if (!night) return;
      const next = status(night);
      if (next.canPair && next.nextRound !== null) pairNext(night, next.nextRound, next.rounds);
      // Each section that can, once each pairs its own.
      for (const section of next.sections ?? []) {
        if (!next.canPair && section.canPair && section.nextRound !== null) pairNext(night, section.nextRound, next.rounds, false, section.number);
      }
    },
    playRoundOut() {
      // On a Ladder night, the first round with a game still to settle: every round is under way. On
      // a night whose sections pair their own, the section furthest behind with a game to settle.
      const toPlay = latestRounds().filter((round) => round.boards.some((board) => unsettled(board)));
      const latest = tonight.isLadder() ? ladderRoundToPlay() : (toPlay[0] ?? store.state.rounds.at(-1));
      if (!latest) return;
      const played: DemoRound = {
        ...latest,
        boards: latest.boards.map((board): DemoBoard => {
          // A dispute on a result that counts: the organizer keeps it as reported.
          if (board.black !== null && board.status === "final" && board.disputedBy && board.result !== null) {
            return { ...board, disputedBy: null, disputedAs: null, settled: byOrganizer({ kind: "result", result: board.result }) };
          }
          if (board.black === null || board.status === "final") return board;
          // The organizer finds the claim is right: whoever isn't here loses by forfeit.
          if (board.claim !== null) {
            const result = board.claim.absentUserId === board.white ? ("-/+" as const) : ("+/-" as const);
            return { ...board, result, status: "final", claim: null, settled: byOrganizer({ kind: "claim", upheld: true }) };
          }
          // A disputed report is settled the way it was reported, by the organizer; any other stands.
          if (board.status === "flagged" && board.result !== null) {
            return { ...board, status: "final", settled: byOrganizer({ kind: "result", result: board.result }) };
          }
          if (board.status !== "pending") return { ...board, status: "final" };
          return { ...board, result: madeUp(board.board, board.white, board.black), status: "final" };
        }),
      };
      store.racing = false;
      store.change({ rounds: store.state.rounds.map((round) => (round === latest ? played : round)) }, false);
      // Somebody always leaves early: after round 1, Owen Fitzgerald goes home. Not on a
      // night paired as a round robin, which a leaver ends: he stays, so the whole
      // schedule can be looked at. "Mark as left" on the check-in list shows what a leaver does to it.
      const owen = tonight.attendeesNow().find((person) => person.userId === DEMO_LEAVER);
      const roundRobin = latest.pairing === "round_robin";
      if (latest.number === 1 && !roundRobin && !tonight.isLadder() && owen?.checkedIn && store.viewerId() !== DEMO_LEAVER) {
        tonight.attend(DEMO_LEAVER, { checkedIn: false });
      }
      // The demo bar stands in for the room and its organizer here, who pairs with "Pair round".
      store.nightChanged();
    },
    roomReports() {
      const latest = latestRounds();
      if (latest.length === 0) return;
      const at = new Date().toISOString();
      const report = (round: DemoRound): DemoRound => ({
        ...round,
        boards: round.boards.map((board): DemoBoard =>
          othersToReport(board) && board.black !== null
            ? { ...board, result: madeUp(board.board, board.white, board.black), status: "final", reportedBy: board.white, reportedAt: at }
            : board,
        ),
      });
      // On a Ladder night the whole room reports every game it has: the quads play at their own pace.
      const rounds = tonight.isLadder()
        ? store.state.rounds.map(report)
        : store.state.rounds.map((round) => (latest.includes(round) ? report(round) : round));
      store.change({ rounds }, false);
      // As "Play the round out": the bar stands in for the room, and its "Pair round" for the organizer.
      store.nightChanged();
    },
    setLadder(on) {
      store.racing = false;
      // What the demo bar changed to make it a Ladder night goes; anything an organizer changed stays.
      const swiss = Object.fromEntries(
        Object.entries(store.state.nightEdits).filter(([key]) => !(key in LADDER_EDITS)),
      ) as typeof store.state.nightEdits;
      if (!on) {
        store.change({ nightEdits: swiss, rounds: [], byeRequests: [], closedResults: null, ladderNight: null }, false);
        store.nightChanged();
        return;
      }
      // Check-in open, everyone who signed up in the room, and the quads seated, as an organizer would.
      store.change({ night: "open", nightEdits: { ...swiss, ...LADDER_EDITS }, rounds: [], byeRequests: [], closedResults: null, ladderNight: NO_LADDER_NIGHT }, false);
      for (const person of demoAttendees("open")) if (person.signedUp) tonight.attend(person.userId, { checkedIn: true });
      ladder.seat(new Date());
    },
    setCasual(on) {
      store.racing = false;
      // What the demo bar changed to make it a casual or a Ladder night goes; anything an organizer changed stays.
      // A board count goes with the casual format.
      const swiss = Object.fromEntries(
        Object.entries(store.state.nightEdits).filter(([key]) => !(key in CASUAL_EDITS) && !(key in LADDER_EDITS) && key !== "boards"),
      ) as typeof store.state.nightEdits;
      // Check-in open and nothing paired: the meetup has not started.
      store.change(
        { night: on ? "open" : store.state.night, nightEdits: on ? { ...swiss, ...CASUAL_EDITS } : swiss, rounds: [], byeRequests: [], closedResults: null, ladderNight: null },
        false,
      );
      store.nightChanged();
    },
    startCasual() {
      if (!controls.get().casualCanStart) return;
      tonight.pairCasualStart();
      store.nightChanged();
    },
    someoneArrives() {
      const arrival = nextArrival();
      if (controls.get().lateArrival === null || !arrival) return;
      tonight.attend(arrival.userId, { checkedIn: true });
      tonight.seatLateArrival(arrival.userId);
      store.nightChanged();
    },
    setBoards(boards) {
      if (!controls.get().boardsCanChange) return;
      store.change({ nightEdits: { ...store.state.nightEdits, boards } }, false);
      store.nightChanged();
    },
    someoneWantsAGame() {
      tonight.someoneWantsAGame();
      store.nightChanged();
    },
    aGameEnds() {
      tonight.aGameEnds();
      store.nightChanged();
    },
    suspendMe() {
      if (store.state.signedInAs !== "player" || store.banOf(PEOPLE.player.id)) return;
      const now = new Date();
      const ban = {
        id: crypto.randomUUID(),
        playerId: PEOPLE.player.id,
        byId: PEOPLE.admin.id,
        reason: "Took photos of other players without asking, and kept on after being asked to stop.",
        rule: "photos-ok",
        startsAt: now.toISOString(),
        endsAt: checkBanEnd(now),
        liftedAt: null,
        liftedById: null,
      };
      store.change({ bans: [ban, ...store.state.bans] }, true);
      // As the database does when a ban starts: what they had coming tonight goes, and the line moves.
      tonight.banned(PEOPLE.player.id, now);
      store.nightChanged();
    },
    liftMySuspension() {
      const ban = store.banOf(PEOPLE.player.id);
      if (store.state.signedInAs !== "player" || !ban) return;
      const liftedAt = new Date().toISOString();
      store.change(
        { bans: store.state.bans.map((candidate) => (candidate.id === ban.id ? { ...candidate, liftedAt, liftedById: PEOPLE.admin.id } : candidate)) },
        true,
      );
    },
    setSpaces(spaces) {
      store.change({ nightEdits: { ...store.state.nightEdits, spaces } }, false);
      // As the night form's save does: a limit raised or cleared moves the waitlist into the room.
      tonight.fillSpaces(new Date());
      store.nightChanged();
    },
    takeMyRole() {
      const id = PEOPLE.organizer.id;
      if (store.state.signedInAs !== "organizer" || demoRoleOf(store, id) !== "organizer") return;
      const { roleEdits, roleChanges } = store.state;
      const entry: RoleChange = {
        id: (roleChanges[0]?.id ?? 0) + 1,
        at: new Date().toISOString(),
        by: { userId: PEOPLE.admin.id, displayName: store.nameOf(PEOPLE.admin.id) },
        who: { userId: id, displayName: store.nameOf(id) },
        from: "organizer",
        to: "player",
      };
      // The session is not told: the app reads the role again when the organizer comes back to it.
      store.change({ roleEdits: { ...roleEdits, [id]: "player" }, roleChanges: [entry, ...roleChanges].slice(0, RECENT_CHANGES) }, false);
    },
    askAboutTermsAgain() {
      const viewer = store.viewerId();
      if (viewer === null) return;
      store.change({ agreements: { ...store.state.agreements, [viewer]: null } }, true);
    },
    closeNight() {
      const night = tonight.demoNightNow(new Date());
      if (night && tonight.isLadder()) {
        if (!store.state.closedResults && ladder.closing(store.asSeen(night)).readiness.canClose) ladder.close(store.asSeen(night), [], new Date());
        return;
      }
      if (night && closing(store.asSeen(night)).canClose) closeTonight();
    },
    opponentMoves(move) {
      const game = viewersGame();
      if (!game) return;
      const { round, board, black, opponent } = game;
      if (move === "race") {
        store.racing = !store.racing;
        store.change({}, false);
        return;
      }
      if (move === "report" && board.status === "pending" && board.claim === null) {
        store.racing = false;
        const result = madeUp(board.board, board.white, black);
        // The opponent's report, the last of the round, pairs the next.
        const before = readyNow();
        setBoard(round, board.board, { result, status: "final", reportedBy: opponent, reportedAt: new Date().toISOString() });
        pairWhatIsReady(before);
      } else if (move === "dispute" && board.result !== null && board.status !== "pending" && !board.disputedBy && board.claim === null) {
        // The opponent says it went the other way: a draw for a win, a win for a draw. The result
        // still counts, for an organizer to settle.
        const says: PlayedResult = board.result === "1/2-1/2" ? (board.white === opponent ? "1-0" : "0-1") : "1/2-1/2";
        setBoard(round, board.board, {
          disputedBy: opponent,
          disputedAs: disputeReason(says, { white: store.nameOf(board.white), black: store.nameOf(black) }),
        });
      } else {
        return;
      }
      store.nightChanged();
    },
  };
  return controls;
}
