// Pairing and closing the demo's night (see demo.ts), with the same rules code as the edge
// functions: what the functions and the demo bar both do to the room.
import {
  closingReadiness,
  nightSections,
  pairNightRound,
  pairSection,
  pairSectionedRound,
  placeInSections,
  roundRobinStatus,
  sectionedNightResults,
  swissNightResults,
  type NightSectionStatus,
  type ByeRequest as RulesByeRequest,
  SwissPairingError,
  type SwissPlayer,
  type SwissRound,
} from "@fscc/rules";
import type { Night, PlayedResult } from "../events/events";
import type { NightResult, NightStatus } from "../functions/functions";
import { demoGameStatuses, demoNightStatus, demoRating, type DemoRound } from "./demo-night";
import type { DemoStore } from "./store";
import type { DemoTonight } from "./tonight";

/** A played board's made-up result: every third board is drawn, and otherwise the higher rated wins. */
export const madeUp = (board: number, white: string, black: string): PlayedResult =>
  board % 3 === 0 ? "1/2-1/2" : demoRating(white) >= demoRating(black) ? "1-0" : "0-1";

/** Every reported, undisputed result of the round final, as finalize_round_results() makes them. */
const settled = (round: DemoRound): DemoRound => ({
  ...round,
  boards: round.boards.map((board) =>
    board.status === "submitted" && board.claim === null ? { ...board, status: "final" as const } : board,
  ),
});

export type DemoPairing = ReturnType<typeof demoPairing>;

export function demoPairing(store: DemoStore, tonight: DemoTonight) {
  // As the functions read a night: everyone checked in, and anyone who played earlier and has
  // left is out; each round's games, and who had the bye.
  function demoPlayers(): SwissPlayer[] {
    const here = new Set(tonight.checkedInIds());
    const ids = new Set(here);
    for (const round of store.state.rounds) {
      for (const board of round.boards) {
        ids.add(board.white);
        if (board.black !== null) ids.add(board.black);
      }
    }
    return [...ids].map((id) => ({ id, rating: demoRating(id), out: !here.has(id) }));
  }
  // A requested bye is a board with no Black marked 1/2-1/2 and worth nothing; the odd-room bye is +/-.
  const requested = (board: { black: string | null; result: string | null }) => board.black === null && board.result === "1/2-1/2";
  // Each section's rounds say which section they are, as the functions read them.
  const demoHistory = (): SwissRound[] =>
    store.state.rounds.map((round) => {
      const sat = round.boards.filter(requested).map((board) => board.white);
      return {
        games: round.boards.flatMap((board) =>
          board.black === null ? [] : [{ white: board.white, black: board.black, result: board.result }],
        ),
        byes: round.boards.filter((board) => board.black === null && !requested(board)).map((board) => board.white),
        ...(sat.length > 0 ? { requestedByes: sat } : {}),
        ...(round.section !== undefined ? { section: round.section } : {}),
      };
    });
  /** Whether the night's sections pair their own rounds: a night in sections once round 1 is paired. */
  const apart = () => store.state.rounds.some((round) => round.section !== undefined);
  /** One section's rounds, or the night's. */
  const roundsOf = (section?: number) =>
    section === undefined ? store.state.rounds : store.state.rounds.filter((round) => round.section === section);
  const pairedIn = (section?: number) => roundsOf(section).reduce((highest, round) => Math.max(highest, round.number), 0);
  /**
   * The requested byes still waiting for their rounds, as the rules take them: on a night whose
   * sections pair their own, a round of the player's own section (`sectionOf`).
   */
  const waiting = (sectionOf?: ReadonlyMap<string, number>): RulesByeRequest[] =>
    store.state.byeRequests
      .filter((request) => request.round > pairedIn(apart() && sectionOf ? sectionOf.get(request.userId) : undefined))
      .map((request) => ({ player: request.userId, round: request.round }));
  /** Who in the room has asked to sit the next round out: of one section, on a night whose sections pair their own. */
  const sittingOutNext = (section?: number, sectionOf?: ReadonlyMap<string, number>) => {
    const next = pairedIn(section) + 1;
    const here = new Set(tonight.checkedInIds());
    return waiting(sectionOf).filter(
      (request) => request.round === next && here.has(request.player) && (section === undefined || sectionOf?.get(request.player) === section),
    );
  };
  /**
   * A night in sections, as the functions read it: its sections and everyone's place
   * in them, from the boards they have played on, or for anyone not paired yet, their club rating.
   * Null for a night of one section.
   */
  function demoSections(night: Pick<Night, "format" | "splitRating"> | null) {
    if (!night || night.format !== "swiss" || night.splitRating === undefined) return null;
    const placed = new Map<string, number>();
    for (const round of store.state.rounds) {
      for (const board of round.boards) {
        if (board.section === undefined) continue;
        placed.set(board.white, board.section);
        if (board.black !== null) placed.set(board.black, board.section);
      }
    }
    return { sections: nightSections(night.splitRating), sectionOf: placeInSections(demoPlayers(), placed, night.splitRating) };
  }
  const demoResults = (): NightResult[] => {
    const plan = demoSections(tonight.demoNightNow(new Date()));
    const results: (ReturnType<typeof swissNightResults>[number] & { section?: number })[] =
      plan === null ? swissNightResults(demoPlayers(), demoHistory()) : sectionedNightResults(demoPlayers(), demoHistory(), plan.sectionOf, plan.sections);
    return results.map((result) => ({
      userId: result.id,
      ...(result.section !== undefined ? { section: result.section } : {}),
      place: result.place,
      gamesPlayed: result.played,
      gamePoints: result.points,
      seasonPoints: result.seasonPoints,
      wins: result.wins,
      draws: result.draws,
      losses: result.losses,
      byes: result.byes,
      forfeitWins: result.forfeitWins,
      forfeitLosses: result.forfeitLosses,
    }));
  };

  /** How each round so far was paired, in order: what tells a round robin night from a Swiss one. */
  const demoPairings = () => store.state.rounds.map((round) => round.pairing);

  /**
   * The next round as the rules pair it from the night as it is: by Swiss pairing, or from a round
   * robin's schedule when the organizer asks for one at round 1 and while the night stays one.
   * A night with accelerated pairings has them, as pair-round reads the setting.
   * Settling the round before changes no result.
   */
  const planNext = (night: Night, totalRounds: number | null, roundRobin = false) => {
    // A night in sections is planned by planSectioned().
    return pairNightRound(demoPlayers(), demoHistory(), {
      ...(totalRounds === null ? {} : { totalRounds }),
      pairings: demoPairings(),
      ...(roundRobin ? { roundRobin } : {}),
      ...(night.format === "swiss" && night.accelerated ? { accelerated: true } : {}),
      ...(waiting().length > 0 ? { byeRequests: waiting() } : {}),
    });
  };

  /**
   * The next round of a night in sections, as pair-round plans it: round 1 for both
   * sections, or from round 2 one `section`'s own next round, each
   * section paired on its own. Never a round robin.
   */
  function planSectioned(night: Night, totalRounds: number | null, plan: NonNullable<ReturnType<typeof demoSections>>, section?: number) {
    const requests = waiting(plan.sectionOf);
    const options = {
      ...(totalRounds === null ? {} : { totalRounds }),
      ...(night.accelerated ? { accelerated: true } : {}),
      ...(requests.length > 0 ? { byeRequests: requests } : {}),
    };
    const parts =
      section === undefined
        ? pairSectionedRound(demoPlayers(), demoHistory(), plan.sectionOf, plan.sections, options)
        : [pairSection(demoPlayers(), demoHistory(), plan.sectionOf, section, options)];
    return { pairing: "swiss" as const, parts };
  }

  /**
   * As night-status answers: with who would get the bye if the round were paired now, from the same
   * planNext(), and where the night stands with the round robin. And as it does when the bye cannot
   * be worked out: the status is answered without one.
   */
  function status(night: Night): NightStatus {
    const plan = demoSections(night);
    if (plan !== null) return sectionedStatus(night, plan);
    const sitting = sittingOutNext().length;
    const now = demoNightStatus(store.asSeen(night), tonight.checkedInIds().length, store.state.rounds, sitting);
    let nextBye: string | null = null;
    // Those sitting the round out by request are not in it, so they decide whether it is odd.
    if (now.canPair && (now.checkedIn - sitting) % 2 === 1) {
      try {
        nextBye = planNext(night, now.rounds).bye;
      } catch (error) {
        console.error("Could not work out who would get the bye", error);
      }
    }
    const roundRobin =
      now.status === "open" && now.rounds !== null && now.nextRound !== null
        ? roundRobinStatus(demoPlayers(), demoHistory(), demoPairings(), now.rounds, waiting())
        : null;
    return { ...now, nextBye, roundRobin, byeRequests: waiting() };
  }

  /**
   * As night-status answers for a night in sections: round 1 held until each section
   * has two to pair, no round robin, and each section with who is in it and who would have its bye.
   */
  function sectionedStatus(night: Night, plan: NonNullable<ReturnType<typeof demoSections>>): NightStatus {
    const here = tonight.checkedInIds();
    const out = new Set(sittingOutNext(undefined, plan.sectionOf).map((request) => request.player));
    const counts = store.state.rounds.length === 0
      ? plan.sections.map(({ number, label }) => ({ number, label, playing: here.filter((id) => !out.has(id) && plan.sectionOf.get(id) === number).length }))
      : undefined;
    const seen = store.asSeen(night);
    const now = demoNightStatus(seen, here.length, store.state.rounds, out.size, counts);
    /** Who would have each bye if `section`'s next round (or round 1) were paired now. */
    const partsNow = (rounds: number | null, section?: number) => {
      try {
        return planSectioned(night, rounds, plan, section).parts;
      } catch (error) {
        console.error("Could not work out who would get the byes", error);
        return [];
      }
    };
    const roundOne = !apart() && now.canPair ? partsNow(now.rounds) : [];
    const seeded = [...here].sort((a, b) => demoRating(b) - demoRating(a) || (a < b ? -1 : 1));
    const sections: NightSectionStatus[] = plan.sections.map(({ number, label }) => {
      const players = seeded.filter((id) => plan.sectionOf.get(id) === number);
      if (!apart()) {
        const { roundsPaired, nextRound, canPair, blockers } = now;
        return { number, label, players, nextBye: roundOne.find((part) => part.section === number)?.bye ?? null, roundsPaired, nextRound, canPair, blockers };
      }
      // Each section on its own, from its own rounds and room.
      const inIt = here.filter((id) => plan.sectionOf.get(id) === number);
      // Its rounds read as a night of their own, so the section is asked about its own next round.
      const ownRounds = roundsOf(number).map((round): DemoRound => ({ number: round.number, pairing: round.pairing, boards: round.boards }));
      const own = demoNightStatus(seen, inIt.length, ownRounds, sittingOutNext(number, plan.sectionOf).length);
      const { roundsPaired, nextRound, canPair, blockers } = own;
      const nextBye = canPair ? (partsNow(own.rounds, number)[0]?.bye ?? null) : null;
      return { number, label, players, nextBye, roundsPaired, nextRound, canPair, blockers };
    });
    return { ...now, nextBye: null, roundRobin: null, byeRequests: waiting(plan.sectionOf), sections };
  }

  /**
   * Pairs round `number` with the rules code and keeps it, as pair-round writes it. As pair-round
   * does, the round before is settled: pairing the next round is the room agreeing it is over. The
   * round is planned before anything is kept, so a pairing the rules refuse changes nothing.
   */
  function pairNext(night: Night, number: number, totalRounds: number | null, roundRobin = false, section?: number): DemoRound[] {
    const plan = demoSections(night);
    if (plan !== null) {
      if (roundRobin) throw new SwissPairingError("round-robin-sectioned", "A meetup in sections is not a round robin.");
      const own = apart() ? section : undefined;
      return keep(sectionedRounds(number, planSectioned(night, totalRounds, plan, own), own));
    }
    const { pairing, boards, bye, requestedByes } = planNext(night, totalRounds, roundRobin);
    const { rounds } = store.state;
    store.state = { ...store.state, rounds: rounds.map((round, index) => (index === rounds.length - 1 ? settled(round) : round)) };
    const unplayed = { result: null, status: "pending" as const, reportedBy: null, claim: null, disputedAs: null };
    const round: DemoRound = {
      number,
      pairing,
      boards: [
        ...boards.map(({ board, white, black, rematch }) => ({ board, white, black, rematch, ...unplayed })),
        ...(bye === null
          ? []
          : [
              {
                board: boards.length + 1,
                white: bye,
                black: null,
                result: "+/-" as const,
                status: "final" as const,
                reportedBy: null,
                claim: null,
                disputedAs: null,
                rematch: false,
              },
            ]),
        // Requested byes: after the bye, a final 1/2-1/2 each, as pair-round writes them.
        ...requestedByes.map((player, index) => ({
          board: boards.length + (bye === null ? 1 : 2) + index,
          white: player,
          black: null,
          result: "1/2-1/2" as const,
          status: "final" as const,
          reportedBy: null,
          claim: null,
          disputedAs: null,
          rematch: false,
        })),
      ],
    };
    return keep([round]);
  }

  /**
   * Keeps paired rounds, settling the one before (done by pairNext() for a night of one section). A
   * section's round paired lets go of its hold, as the database's trigger does, and the night's own
   * hold goes with a round of the night's.
   */
  function keep(made: DemoRound[]): DemoRound[] {
    store.racing = false;
    const pairedAt = new Date().toISOString();
    const rounds = made.map((round) => ({ ...round, pairedAt }));
    const night = rounds.some((round) => round.section === undefined) && store.state.nightEdits.nextRoundHeld
      ? { nightEdits: { ...store.state.nightEdits, nextRoundHeld: false } }
      : {};
    const paired = new Set(rounds.flatMap((round) => (round.section === undefined ? [] : [round.section])));
    const held = store.state.nightEdits.heldSections;
    store.change(
      {
        rounds: [...store.state.rounds, ...rounds],
        ...night,
        ...(held && paired.size > 0 ? { nightEdits: { ...store.state.nightEdits, heldSections: held.filter((number) => !paired.has(number)) } } : {}),
      },
      false,
    );
    store.nightChanged();
    return rounds;
  }

  /**
   * A night in sections' rounds as pair-round writes them: round 1 one for each
   * section, or from round 2 one `section`'s, each with its boards from 1 (its games, then its bye,
   * then its requested byes), the section's round before settled.
   */
  function sectionedRounds(number: number, planned: ReturnType<typeof planSectioned>, section?: number): DemoRound[] {
    store.state = {
      ...store.state,
      rounds: store.state.rounds.map((round) =>
        section !== undefined && round.section === section && round.number === number - 1 ? settled(round) : round,
      ),
    };
    const unplayed = { result: null, status: "pending" as const, reportedBy: null, claim: null, disputedAs: null };
    const sat = { status: "final" as const, reportedBy: null, claim: null, disputedAs: null, rematch: false };
    return planned.parts.map(({ section: own, boards, bye, requestedByes }) => {
      const games = boards.map(({ white, black, rematch }, index) => ({ board: index + 1, white, black, rematch, section: own, ...unplayed }));
      const byes = bye === null ? [] : [{ board: games.length + 1, white: bye, black: null, result: "+/-" as const, section: own, ...sat }];
      const asked = requestedByes.map((player, index) => ({
        board: games.length + byes.length + 1 + index,
        white: player,
        black: null,
        result: "1/2-1/2" as const,
        section: own,
        ...sat,
      }));
      return { number, section: own, pairing: "swiss" as const, boards: [...games, ...byes, ...asked] };
    });
  }

  /**
   * Whether the night can be closed, by the same rule as the server: every game settled, where a
   * reported, undisputed result is settled enough, as closing makes it final.
   */
  function closing(night: Night) {
    const { rounds } = store.state;
    return closingReadiness({
      status: night.status,
      format: night.format,
      roundsPaired: rounds.length,
      games: demoGameStatuses(rounds),
    });
  }

  /** Closes the night as close-night does: the reported results final, and the table written. */
  function closeTonight(): NightResult[] {
    store.state = { ...store.state, rounds: store.state.rounds.map(settled) };
    const results = demoResults();
    store.change({ closedResults: results }, false);
    store.nightChanged();
    return results;
  }

  /**
   * Which of the night's next rounds would pair by itself now, as
   * round_ready_to_pair() asks the database: 0 for the night's own, or on a night in sections each
   * section's number. A Swiss night that starts its rounds by itself, not held, a round paired and
   * another planned, every game settled enough to pair on and no claim waiting.
   */
  function readyNow(): Set<number> {
    const ready = new Set<number>();
    const night = tonight.demoNightNow(new Date());
    if (!night || store.state.closedResults || night.format !== "swiss" || night.autoRounds === false) return ready;
    const apartNow = store.state.rounds.some((round) => round.section !== undefined);
    const settledEnough = (rounds: readonly DemoRound[]) =>
      rounds.length > 0 &&
      Math.max(...rounds.map((round) => round.number)) < (night.rounds ?? 0) &&
      rounds.every((round) => round.boards.every((board) => board.black === null || (board.status !== "pending" && board.status !== "flagged" && board.claim === null)));
    if (!apartNow) {
      if (!night.nextRoundHeld && settledEnough(store.state.rounds)) ready.add(0);
      return ready;
    }
    for (const section of [1, 2]) {
      const own = store.state.rounds.filter((round) => round.section === section);
      if (!(night.heldSections ?? []).includes(section) && settledEnough(own)) ready.add(section);
    }
    return ready;
  }

  /**
   * After a write that can finish a round, pairs every next round it made ready, as
   * report-result and settle-result do in the same request: `before` is readyNow() from before the
   * write. A round the rules will not pair is left for the organizer, as the functions leave it.
   */
  function pairWhatIsReady(before: ReadonlySet<number>): void {
    const after = readyNow();
    const fresh = [...after].filter((key) => !before.has(key));
    if (fresh.length === 0) return;
    const night = tonight.demoNightNow(new Date());
    if (!night) return;
    const now = status(night);
    for (const key of fresh) {
      try {
        if (key === 0) {
          if (now.canPair && now.nextRound !== null) pairNext(night, now.nextRound, now.rounds);
        } else {
          const own = now.sections?.find((section) => section.number === key);
          if (own?.canPair && own.nextRound !== null) pairNext(night, own.nextRound, now.rounds, false, key);
        }
      } catch (error) {
        console.error("The demo could not pair the next round by itself", error);
      }
    }
  }

  return { demoResults, status, pairNext, closing, closeTonight, readyNow, pairWhatIsReady };
}
