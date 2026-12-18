// The edge functions, worked out in the tab with the same rules code as the real ones (see
// demo.ts). Like them, they refuse anyone but staff.
import { pairingRefusedMessage, SwissPairingError } from "@fscc/rules";
import { FunctionError, type ClosedNight, type ClubFunctions, type PairedRound } from "../functions/functions";
import { DEMO_NIGHT_ID, demoGameId, demoNight, demoNightStatus, type DemoRound } from "./demo-night";
import type { DemoLadder } from "./ladder";
import type { DemoPairing } from "./pairing";
import type { DemoStore } from "./store";

/**
 * A paired round as pair-round answers with it: one round, or round 1 of a night in sections, one
 * for each section, read as one. `section` is said for one section's round from round 2.
 */
function paired(rounds: readonly DemoRound[], created: boolean, section?: number): PairedRound {
  const round = rounds[0]!;
  return {
    eventId: DEMO_NIGHT_ID,
    created,
    round: {
      id: section === undefined ? `demo-round-${round.number}` : `demo-round-${round.number}-section-${section}`,
      number: round.number,
      ...(section === undefined ? {} : { section }),
      pairing: round.pairing,
      boards: rounds.flatMap((part) => part.boards.map((board) => ({ part, board }))).map(({ part, board }) => ({
        board: board.board,
        gameId: demoGameId(part.number, board.board, part.section),
        whiteId: board.white,
        blackId: board.black,
        bye: board.black === null,
        requested: board.black === null && board.result === "1/2-1/2",
        rematch: board.rematch,
        ...(board.section !== undefined ? { section: board.section } : {}),
      })),
    },
  };
}

export function demoFunctions(store: DemoStore, pairing: DemoPairing, ladder: DemoLadder): ClubFunctions {
  const { pause, delayMs } = store;
  const { status, pairNext, closing, closeTonight, demoResults } = pairing;

  function staffCaller() {
    if (!store.viewer()) throw new FunctionError("not-signed-in", "Sign in first.");
    if (!store.viewerCanOrganize()) throw new FunctionError("not-staff", "Only an organizer or an admin can do this.");
  }
  function staffNight(eventId: string) {
    staffCaller();
    // The night as the database holds it: with what an organizer changed, its kind included.
    const base = demoNight(store.state.night, new Date());
    const night = base ? { ...base, ...store.state.nightEdits } : null;
    if (!night || night.id !== eventId) throw new FunctionError("not-found", "No meetup with that id.");
    return night;
  }

  return {
    async nightStatus(eventId) {
      await pause(delayMs / 2);
      const made = store.state.madeNights.find((night) => night.id === eventId);
      if (!made) {
        const night = staffNight(eventId);
        // A Ladder night: where its seating and closing stand, as night-status adds it.
        return night.format === "ladder" ? { ...status(night), ladder: ladder.status(store.asSeen(night), new Date()) } : status(night);
      }
      // A night an organizer made: nobody can be checked in to it in the demo, so it can't be paired.
      staffCaller();
      return { ...demoNightStatus(made, 0, []), nextBye: null };
    },
    async pairRound(eventId, number, options) {
      await pause(delayMs);
      const night = staffNight(eventId);
      // From round 2 of a night in sections, the section named pairs its own.
      const apart = store.state.rounds.some((round) => round.section !== undefined);
      const section = apart ? options?.section : undefined;
      const existing = store.state.rounds.filter((round) => round.number === number && (section === undefined || round.section === section));
      if (existing.length > 0) return paired(existing, false, section);
      const whole = status(night);
      const own = section === undefined ? null : whole.sections?.find((candidate) => candidate.number === section);
      const now = own ? { ...whole, canPair: own.canPair, nextRound: own.nextRound, blockers: own.blockers } : whole;
      if (!now.canPair) {
        throw new FunctionError("cannot-pair", `Round ${number} cannot be paired yet.`, {
          blockers: now.blockers,
          nextRound: now.nextRound,
        });
      }
      if (number !== now.nextRound) {
        throw new FunctionError("wrong-round", `The next round to pair is round ${now.nextRound}.`, {
          nextRound: now.nextRound,
        });
      }
      try {
        return paired(pairNext(night, number, now.rounds, options?.roundRobin === true, section), true, section);
      } catch (error) {
        // As pair-round answers a pairing the rules refuse after its checks passed: in words, with
        // the code the screen knows, so it never reads like a lost connection. A round robin that
        // does not fit the room, or is asked for after round 1, is refused the same way.
        if (!(error instanceof SwissPairingError)) throw error;
        throw new FunctionError("cannot-pair", pairingRefusedMessage(number, error.problem), { blockers: [], nextRound: number });
      }
    },
    async unpairRound(eventId, number, section) {
      await pause(delayMs);
      staffNight(eventId);
      const { rounds } = store.state;
      // From round 2 of a night in sections, the section's own; round 1 is both sections'.
      const apart = rounds.some((round) => round.section !== undefined);
      const own = apart && number > 1 ? section : undefined;
      if (apart && number > 1 && own === undefined) {
        throw new FunctionError("bad-request", "From round 2 each section's rounds are its own: name the section.");
      }
      const mine = rounds.filter((candidate) => own === undefined || candidate.section === own);
      const taken = mine.filter((candidate) => candidate.number === number);
      const said = own === undefined ? {} : { section: own };
      if (taken.length === 0) return { eventId, round: number, deleted: false, ...said };
      const latest = Math.max(...mine.map((candidate) => candidate.number));
      if (latest !== number) {
        throw new FunctionError(
          "wrong-round",
          apart && own === undefined ? "Round 1 is taken back only while neither section has paired round 2." : `Only the latest round, round ${latest}, can be unpaired.`,
          { latestRound: latest },
        );
      }
      // As unpair_round() sees it: a played board with anything reported, or any claim on it.
      const started = [
        ...new Set(
          taken.flatMap((round) =>
            round.boards.filter((board) => (board.black !== null && board.status !== "pending") || board.claim !== null).map((board) => board.board),
          ),
        ),
      ].sort((a, b) => a - b);
      if (started.length > 0) {
        throw new FunctionError("cannot-unpair", `Round ${number} has started.`, { boards: started });
      }
      store.change({ rounds: rounds.filter((candidate) => !taken.includes(candidate)) }, false);
      store.nightChanged();
      return { eventId, round: number, deleted: true, ...said };
    },
    async closeNight(eventId): Promise<ClosedNight> {
      await pause(delayMs);
      const night = staffNight(eventId);
      // How far the night got: by the section that played more, on a night in sections.
      const rounds = store.state.rounds.reduce((highest, round) => Math.max(highest, round.number), 0);
      if (store.state.closedResults) return { eventId, closed: false, rounds, results: store.state.closedResults };
      // A Ladder night is closed by its quads, as close-night does by the night's format.
      if (night.format === "ladder") {
        const readiness = ladder.closing(night).readiness;
        if (!readiness.canClose) throw new FunctionError("cannot-close", "The meetup cannot be closed yet.", { blockers: readiness.blockers });
        ladder.close(night, [], new Date());
        return { eventId, closed: true, rounds, results: store.state.closedResults ?? [] };
      }
      const readiness = closing(night);
      if (!readiness.canClose) {
        throw new FunctionError("cannot-close", "The meetup cannot be closed yet.", { blockers: readiness.blockers });
      }
      return { eventId, closed: true, rounds, results: closeTonight() };
    },
    async seatQuads(eventId) {
      await pause(delayMs);
      const night = store.asSeen(staffNight(eventId));
      const now = new Date();
      const before = ladder.status(night, now);
      if (!before.seated) {
        if (!before.canSeat) throw new FunctionError("cannot-seat", "The quads cannot be seated.", { blockers: before.seatBlockers });
        ladder.seat(now);
      }
      const after = ladder.status(night, now);
      return {
        eventId,
        created: !before.seated,
        rounds: store.state.rounds.length,
        quads: after.quads.map(({ sectionId, number, label, players, rounds, games }) => ({ sectionId, number, label, players, rounds, games })),
      };
    },
    async unseatQuads(eventId) {
      await pause(delayMs);
      const night = store.asSeen(staffNight(eventId));
      if (store.state.rounds.length === 0) return { eventId, deleted: false };
      if (night.status !== "open") throw new FunctionError("cannot-unseat", `The meetup is ${night.status}.`, { status: night.status });
      const games = ladder.started();
      if (games.length > 0) {
        throw new FunctionError(
          "cannot-unseat",
          `The meetup has started: ${games.map((game) => `round ${game.round} board ${game.board}`).join(", ")}.`,
          { games },
        );
      }
      ladder.unseat();
      return { eventId, deleted: true };
    },
    async closeLadderNight(eventId, armageddon) {
      await pause(delayMs);
      const night = store.asSeen(staffNight(eventId));
      const kept = store.state.ladderNight?.closed;
      if (kept) return { eventId, format: "ladder", closed: false, results: kept.results, ladder: kept.ladder };
      const readiness = ladder.closing(night, armageddon).readiness;
      if (!readiness.canClose) throw new FunctionError("cannot-close", "The meetup cannot be closed yet.", { blockers: readiness.blockers });
      const { results, ladder: after } = ladder.close(night, armageddon, new Date());
      return { eventId, format: "ladder", closed: true, results, ladder: after };
    },
    async recomputeStandings(eventId) {
      await pause(delayMs);
      staffNight(eventId);
      const before = store.state.closedResults;
      if (!before) {
        throw new FunctionError("cannot-recompute", "Only a closed meetup's table is worked out again.", {
          status: "open",
        });
      }
      const results = demoResults();
      const changed = JSON.stringify(results) !== JSON.stringify(before);
      if (changed) store.change({ closedResults: results }, false);
      return { eventId, changed, rounds: store.state.rounds.reduce((highest, round) => Math.max(highest, round.number), 0), results };
    },
  };
}
