/**
 * Whole Swiss nights played at random, round by round, the way the edge functions drive the rules:
 * readiness first, then the pairing, then results, then the table and the night's results.
 *
 * Every pairing, standing and readiness answer is checked against the things that must hold
 * whatever happens in the room: nobody on two boards, everybody checked in on a board or on the
 * bye, at most one bye, nobody paired who has left, the same input giving the same boards, the
 * table adding up. Players leave and arrive between rounds, rounds are taken back and paired
 * again, games are won, drawn, forfeited and disputed, and an earlier round's result is sent back
 * to no result and set again. A pilot night can be four to seven people over five rounds, so every
 * room from 2 to 12 is played for 1 to 9 rounds.
 *
 * A small room can be paired as a round robin instead. Those nights are played
 * here too: while nobody comes or goes nobody meets twice and nobody sits out twice, and from the
 * round after someone does, every round is exactly what Swiss pairing makes of the night so far.
 *
 * Players also ask to sit rounds out for no points, any round not yet
 * paired and as many as they like, and take them back, before the round is paired: nobody on a
 * board while sitting out, nobody with both byes in one round, the odd-room bye exactly when the
 * room less those sitting out is odd, and the table adding up with nothing for a requested bye.
 *
 * The generator is seeded, so a failure names a night that fails the same way every run.
 */
import { describe, expect, it } from "vitest";
import { byeRoundsOpen, type ByeRequest } from "./byes.ts";
import { isPlayedResult, pairSwissRound, swissPoints, type SwissPairings, type SwissPlayer, type SwissResult, type SwissRound } from "./pairing.ts";
import { closingReadiness, pairingReadiness, type NightGameStatus, type ReportStatus } from "./readiness.ts";
import { pairNightRound, roundRobinFits, roundRobinRounds, type NightPairings, type RoundPairing } from "./round-robin.ts";
import { swissNightResults, swissSeasonPoints, swissStandings } from "./standings.ts";

/** Small seeded generator, so a "random" night is the same on every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(xs: readonly T[], next: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** A round paired through pairNightRound(), which says how it was paired; pairSwissRound() alone does not. */
const saysHow = (pairings: SwissPairings | NightPairings): pairings is NightPairings => "pairing" in pairings;

/** A game as the database holds it, with where its result stands. */
interface Board {
  white: string;
  black: string | null;
  result: SwissResult | null;
  status: ReportStatus;
}

interface NightPlan {
  seed: number;
  size: number;
  rounds: number;
  /** Chance that each player leaves before each later round. */
  leave?: number;
  /** Chance that someone new arrives before each round. */
  arrive?: number;
  /** Chance that a paired round is taken back and paired again. */
  unpair?: number;
  /** One player leaves after this round. */
  leaveAfter?: number;
  /** One new player arrives for this round. */
  arriveAt?: number;
  /**
   * Chance that, before a round is paired, an organizer sends a result of an earlier round back to
   * no result and then sets it again. Leave it out and the night is played as it was before this
   * was added, draw for draw.
   */
  reopen?: number;
  /**
   * The organizer asks for a round robin whenever round 1 is paired and one fits, and the night is
   * paired through pairNightRound(). Leave it out and the night is paired by pairSwissRound() as
   * it was before the round robin was added, draw for draw.
   */
  roundRobin?: boolean;
  /**
   * Chance that each player in the room, before each round is paired, asks to sit out a round
   * still to come, and that a request standing is taken back. Leave it out and nobody asks, and
   * the night is played as it was before requested byes, draw for draw.
   */
  byes?: number;
}

/** Can `ids` be paired so that nobody meets someone `blocked` for them, with the bye to someone `byeOk` when odd? */
function canPair(ids: readonly string[], blocked: (a: string, b: string) => boolean, byeOk: (id: string) => boolean): boolean {
  const go = (left: readonly string[], byeTaken: boolean): boolean => {
    if (left.length === 0) return true;
    const [first, ...rest] = left as [string, ...string[]];
    if (left.length % 2 === 1 && !byeTaken && byeOk(first) && go(rest, true)) return true;
    return rest.some((other) => !blocked(first, other) && go(rest.filter((id) => id !== other), byeTaken));
  };
  return go(ids, ids.length % 2 === 0);
}

/**
 * Plays one night and checks it as it goes. Returns how many rematches it saw, so a caller can
 * say something about the night as a whole.
 */
function playNight(plan: NightPlan): { rematches: number; rounds: number; sentBack: number; kinds: RoundPairing[]; satOut: number } {
  const next = mulberry32(plan.seed);
  const label = JSON.stringify(plan);
  const ratings = new Map<string, number>();
  let made = 0;
  const newcomer = () => {
    const id = `p${String(made++).padStart(2, "0")}`;
    const x = next();
    // Many newcomers on the club's starting 400, a few ties, a few strong players.
    ratings.set(id, x < 0.5 ? 400 : x < 0.65 ? 1200 : x < 0.95 ? 600 + Math.floor(next() * 12) * 100 : 2000);
    return id;
  };
  let here: string[] = Array.from({ length: plan.size }, newcomer);
  const gone: string[] = [];
  const rounds: Board[][] = [];
  /** How each round was paired, as the database keeps it with the round. */
  const kinds: RoundPairing[] = [];
  let rematches = 0;
  let sentBack = 0;
  let satOut = 0;
  /**
   * Requested byes, as the database keeps them: one stays after its round is
   * paired, so a round taken back is paired with it again, and all of a player's go with their
   * check-in.
   */
  let requests: ByeRequest[] = [];
  /** Those still waiting for their rounds. */
  const waiting = () => requests.filter((r) => r.round > rounds.length);

  /** Everyone who has been part of the night, as the functions build it: who is here, and who played. */
  const players = (): SwissPlayer[] => {
    const ids = new Set(here);
    for (const round of rounds) for (const b of round) for (const id of [b.white, b.black]) if (id !== null) ids.add(id);
    return [...ids].sort().map((id) => (here.includes(id) ? { id, rating: ratings.get(id)! } : { id, rating: ratings.get(id)!, out: true }));
  };
  /** A bye on a board of its own, as the database keeps it: the odd-room bye is a final `+/-`, a requested one a final `1/2-1/2`. */
  const isBye = (b: Board) => b.black === null && b.result === "+/-";
  const isRequestedBye = (b: Board) => b.black === null && b.result === "1/2-1/2";
  const history = (): SwissRound[] =>
    rounds.map((round) => ({
      games: round.filter((b) => b.black !== null).map((b) => ({ white: b.white, black: b.black!, result: b.result })),
      byes: round.filter(isBye).map((b) => b.white),
      ...(round.some(isRequestedBye) ? { requestedByes: round.filter(isRequestedBye).map((b) => b.white) } : {}),
    }));
  /** Who in the room has asked to sit out round `number`. */
  const sittingOutOf = (number: number) => here.filter((id) => requests.some((r) => r.player === id && r.round === number));
  /** Results a player says are wrong, waiting for an organizer, as "round:board". */
  const disputes = new Set<string>();
  /** Every game of the night, as readiness reads it. */
  const nightGames = (): NightGameStatus[] =>
    rounds.flatMap((round, r) =>
      round.map((b, i) => ({
        round: r + 1,
        board: i + 1,
        status: b.status,
        claimed: false,
        ...(disputes.has(`${r + 1}:${i + 1}`) ? { disputed: true } : {}),
      })),
    );
  const readiness = () =>
    pairingReadiness({
      status: "open",
      format: "swiss",
      settings: { rounds: plan.rounds },
      roundsPaired: rounds.length,
      games: nightGames(),
      checkedIn: here.length,
      sittingOut: sittingOutOf(rounds.length + 1).length,
    });
  const met = (a: string, b: string) =>
    rounds.some((round) => round.some((g) => isPlayedResult(g.result) && ((g.white === a && g.black === b) || (g.white === b && g.black === a))));
  const byes = (id: string) => rounds.filter((round) => round.some((g) => isBye(g) && g.white === id)).length;
  /** The rounds a player has a requested bye for tonight: sat out already, or waiting. */
  const hadRequested = (id: string) => [
    ...rounds.flatMap((round, r) => (round.some((g) => isRequestedBye(g) && g.white === id) ? [r + 1] : [])),
    ...waiting()
      .filter((r) => r.player === id)
      .map((r) => r.round),
  ];
  // A requested bye is a board with no Black and a result of 1/2-1/2: no game, and no colour.
  const colours = (id: string) =>
    rounds.flatMap((round) =>
      round.filter((g) => g.black !== null && isPlayedResult(g.result) && (g.white === id || g.black === id)).map((g) => (g.white === id ? "W" : "B")),
    );
  /** FIDE's absolute colour preference: a colour difference of two, or the same colour twice running. */
  const mustHave = (id: string): "W" | "B" | null => {
    const seq = colours(id);
    const diff = seq.filter((c) => c === "W").length * 2 - seq.length;
    if (diff > 1 || seq.slice(-2).join("") === "WW") return "B";
    if (diff < -1 || seq.slice(-2).join("") === "BB") return "W";
    return null;
  };

  /**
   * Whether the organizer asks for a round robin: whenever round 1 is paired and one is offered,
   * which is when it fits and nobody in the room has asked to sit a round out.
   */
  const asks = () =>
    plan.roundRobin === true &&
    rounds.length === 0 &&
    roundRobinFits(here.length, plan.rounds) &&
    !waiting().some((r) => here.includes(r.player));
  /**
   * The next round as the night is paired: by pairSwissRound() alone, or on a night that may be a
   * round robin by pairNightRound(), told how each round so far was paired. Either way told who
   * has asked to sit out, only when someone has, so a night with no requests is paired as before.
   */
  const pairNow = (who: SwissPlayer[] = players()) => {
    const out = sittingOutOf(rounds.length + 1);
    return plan.roundRobin === undefined
      ? pairSwissRound(who, history(), { totalRounds: plan.rounds, ...(out.length > 0 ? { sittingOut: out } : {}) })
      : pairNightRound(who, history(), {
          totalRounds: plan.rounds,
          pairings: kinds,
          ...(asks() ? { roundRobin: true } : {}),
          ...(waiting().length > 0 ? { byeRequests: waiting() } : {}),
        });
  };
  /**
   * The round robin's rule, written out a second time: the next round comes from the schedule when round 1
   * is asked for as a round robin, or when every round so far came from it, it has a round left,
   * the room is exactly the players round 1 seated, and nobody has asked to sit it out.
   */
  const fromSchedule = (number: number): boolean => {
    if (number === 1) return asks();
    const seats = rounds[0]!.flatMap((b) => (b.black === null ? [b.white] : [b.white, b.black]));
    const sameRoom = seats.length === here.length && seats.every((id) => here.includes(id));
    const everyone = sittingOutOf(number).length === 0;
    return kinds.every((kind) => kind === "round_robin") && number <= roundRobinRounds(seats.length) && sameRoom && everyone;
  };

  const pair = (number: number) => {
    let ready = readiness();
    expect(ready.nextRound, label).toBe(number);
    if (here.length < 2) {
      expect(ready.canPair, label).toBe(false);
      expect(() => pairNow(), label).toThrow(/at least two/);
      return null;
    }
    if (here.length - sittingOutOf(number).length < 2) {
      // So many sitting out that fewer than two would play: readiness and the rules both say no,
      // and the organizer takes the byes for this round back.
      expect(ready.canPair, label).toBe(false);
      expect(ready.blockers, label).toContainEqual({ kind: "too-few-players", checkedIn: here.length, sittingOut: sittingOutOf(number).length });
      expect(() => pairNow(), label).toThrow(/asked to sit this round out/);
      requests = requests.filter((r) => r.round !== number);
      ready = readiness();
    }
    expect(ready.canPair, label).toBe(true);
    const p = pairNow();

    // The same night read in another order pairs the same way, so the bye preview and the pairing agree.
    const reread = shuffled(players(), next).map((player) => ({ ...player }));
    expect(pairNow(reread), label).toEqual(p);

    // Everyone in the room is on one board, the odd-room bye or a requested bye, and only once. A
    // player sitting out by request is on no board and is never the odd-room bye.
    const out = sittingOutOf(number);
    const seated = [...p.boards.flatMap((b) => [b.white, b.black]), ...(p.bye === null ? [] : [p.bye]), ...p.requestedByes];
    expect(new Set(seated).size, label).toBe(seated.length);
    expect([...seated].sort(), label).toEqual([...here].sort());
    expect([...p.requestedByes].sort(), `${label} round ${number}`).toEqual([...out].sort());
    expect(p.bye === null, label).toBe((here.length - out.length) % 2 === 0);
    if (out.length > 0) {
      satOut += out.length;
      if (saysHow(p)) expect(p.pairing, `${label} round ${number}`).toBe("swiss");
    }
    expect(p.boards.map((b) => b.board), label).toEqual(p.boards.map((_, i) => i + 1));
    const playing = here.filter((id) => !out.includes(id));

    if (saysHow(p)) {
      const scheduled = fromSchedule(number);
      expect(p.pairing, `${label} round ${number}`).toBe(scheduled ? "round_robin" : "swiss");
      if (scheduled) {
        // From the schedule: nobody is paired with someone they were paired with before, whatever
        // came of that game, and whoever sits out has not sat out yet. The schedule takes no
        // account of results, so what holds for a Swiss round's colours is not asked of it here;
        // round-robin.test.ts checks the colours it hands out.
        const paired = (a: string, b: string) => rounds.some((round) => round.some((g) => (g.white === a && g.black === b) || (g.white === b && g.black === a)));
        for (const b of p.boards) expect(paired(b.white, b.black), `${label} round ${number} ${b.white}-${b.black}`).toBe(false);
        if (p.bye !== null) expect(byes(p.bye), `${label} round ${number} bye ${p.bye}`).toBe(0);
        return p;
      }
      // Not from the schedule: exactly the round Swiss pairing makes of the whole night so far,
      // and everything below that holds for a Swiss round holds for it.
      const options = { totalRounds: plan.rounds, ...(out.length > 0 ? { sittingOut: out } : {}) };
      expect(p, `${label} round ${number}`).toEqual({ pairing: "swiss", ...pairSwissRound(players(), history(), options) });
    }

    const rematchesHere = p.boards.filter((b) => met(b.white, b.black)).length;
    for (const b of p.boards) expect(b.rematch, label).toBe(met(b.white, b.black));
    if (rematchesHere > 0 && playing.length <= 14) {
      // A rematch only when every other pairing would put two players who must have the same colour
      // against each other, or hand out a second bye while someone has had none. The search tries
      // every pairing of those playing, so it is kept to rooms where that is quick. A requested bye
      // is not the odd-room bye, so it does not count here; a forfeit win does (FIDE), so a player
      // with one is not someone who has had none.
      const forfeitWon = (id: string) =>
        rounds.some((round) => round.some((g) => g.black !== null && ((g.white === id && g.result === "+/-") || (g.black === id && g.result === "-/+"))));
      const fresh = (id: string) => byes(id) === 0 && !forfeitWon(id);
      const noByeYet = playing.filter(fresh);
      const blocked = (a: string, b: string) => met(a, b) || (mustHave(a) !== null && mustHave(a) === mustHave(b));
      expect(canPair(playing, blocked, (id) => noByeYet.length === 0 || fresh(id)), label).toBe(false);

      // Two who played last round meet again only when every other way of pairing the same
      // players (the bye where it is) has more rematches, more colour trouble, or a game from last
      // round as well.
      const last = rounds.at(-1) ?? [];
      const metLast = (a: string, b: string) =>
        last.some((g) => isPlayedResult(g.result) && ((g.white === a && g.black === b) || (g.white === b && g.black === a)));
      const trouble = (a: string, b: string) => Number(mustHave(a) !== null && mustHave(a) === mustHave(b));
      if (p.boards.some((b) => metLast(b.white, b.black))) {
        const colourNow = p.boards.reduce((n, b) => n + trouble(b.white, b.black), 0);
        const spread = (left: readonly string[], rematches: number, colour: number): boolean => {
          if (rematches > rematchesHere || colour > colourNow) return false;
          if (left.length === 0) return true;
          const [a, ...rest] = left as [string, ...string[]];
          return rest.some((b) => !metLast(a, b) && spread(rest.filter((id) => id !== b), rematches + Number(met(a, b)), colour + trouble(a, b)));
        };
        expect(spread(p.boards.flatMap((b) => [b.white, b.black]), 0, 0), `${label} round ${number} back to back`).toBe(false);
      }
    }
    rematches += rematchesHere;

    // Before the last round, where FIDE lets the leaders have one, nobody is handed the same colour
    // a third time running, or three more of one colour than the other, on a board where the two
    // the other way round would spare them. That holds for the engine's boards and for the ones
    // the wrapper pairs when the room runs out of new opponents.
    if (number < plan.rounds) {
      const mustNot = (id: string, colour: "W" | "B") => {
        const seq = colours(id);
        const same = seq.filter((c) => c === colour).length;
        return same * 2 - seq.length >= 2 || seq.slice(-2).join("") === colour + colour;
      };
      const wrong = (white: string, black: string) => Number(mustNot(white, "W")) + Number(mustNot(black, "B"));
      // One case is left out, on a night that began as a round robin. The schedule hands out its
      // colours whatever the results, so a forfeit in one of its rounds can leave a player with
      // the same colour three times running over the games that were played. The engine never
      // makes such a run, and reads a player who has one by the count of their colours alone, so
      // it may give them the colour they have just had twice.
      const strayed = (id: string) => plan.roundRobin === true && /WWW|BBB/.test(colours(id).join(""));
      for (const b of p.boards) {
        if (strayed(b.white) || strayed(b.black)) continue;
        expect(wrong(b.white, b.black), `${label} round ${number} ${b.white}-${b.black}`).toBeLessThanOrEqual(wrong(b.black, b.white));
      }
    }
    return p;
  };

  const write = (p: NonNullable<ReturnType<typeof pair>>) => {
    kinds.push(saysHow(p) ? p.pairing : "swiss");
    rounds.push([
      ...p.boards.map((b): Board => ({ white: b.white, black: b.black, result: null, status: "pending" })),
      ...(p.bye === null ? [] : [{ white: p.bye, black: null, result: "+/-" as const, status: "final" as const }]),
      ...p.requestedByes.map((id): Board => ({ white: id, black: null, result: "1/2-1/2", status: "final" })),
    ]);
  };

  const checkTable = () => {
    const table = swissStandings(players(), history());
    const points = swissPoints(history().map((round) => ({ ...round, games: round.games.filter((g) => g.result !== null) })));
    table.forEach((row, i) => {
      const tiebreaks = (r: typeof row) => [r.points, r.modifiedMedian, r.solkoff, r.cumulative, r.opponentsCumulative];
      for (const value of [...tiebreaks(row), row.place]) expect(Number.isFinite(value), label).toBe(true);
      expect(row.points, label).toBe(row.wins + row.draws / 2 + Math.min(row.byes + row.forfeitWins, 1));
      expect(row.points, label).toBe(points[row.id] ?? 0);
      // US Chess 34E1: Modified Median leaves entries out of Solkoff and never adds any, and every
      // entry is an opponent's adjusted score, at most a point a round.
      expect(row.modifiedMedian, label).toBeLessThanOrEqual(row.solkoff);
      expect(row.solkoff, label).toBeLessThanOrEqual(history().length ** 2);
      if (i === 0) return expect(row.place, label).toBe(1);
      const above = table[i - 1]!;
      const order = tiebreaks(above).map((x, k) => Math.sign(x - tiebreaks(row)[k]!)).find((s) => s !== 0) ?? 0;
      expect(order, label).toBeGreaterThanOrEqual(0);
      if (row.place === above.place) {
        expect([...tiebreaks(row), row.resultAmongTied], label).toEqual([...tiebreaks(above), above.resultAmongTied]);
      } else {
        expect(row.place, label).toBe(i + 1);
      }
    });
  };

  /**
   * "Send back to no result" on a game of a round before the latest, which the organizer's results
   * board offers for every round of an open night. While that game has no result the rules refuse
   * to pair, so readiness has to say no as well, and say which round and board; once an organizer
   * sets the result again, or the players report it again, the night goes on.
   */
  const sendAnEarlierResultBack = () => {
    const r = Math.floor(next() * (rounds.length - 1));
    const played = rounds[r]!.map((game, i) => ({ game, board: i + 1 })).filter(({ game }) => game.black !== null);
    const { game, board } = played[Math.floor(next() * played.length)]!;
    game.result = null;
    game.status = "pending";
    sentBack++;

    const unsettled = { kind: "unreported", round: r + 1, boards: [board] };
    const held = readiness();
    expect(held.canPair, label).toBe(false);
    expect(held.blockers, label).toContainEqual(unsettled);
    expect(() => pairNow(), label).toThrow(`Round ${r + 1} has a game with no result`);
    const games: NightGameStatus[] = rounds.flatMap((round, n) => round.map((b, i) => ({ round: n + 1, board: i + 1, status: b.status, claimed: false })));
    expect(closingReadiness({ status: "open", format: "swiss", games, roundsPaired: rounds.length }).blockers, label).toEqual([unsettled]);
    checkTable();

    // Any of the three results the board offers, which need not be the one it had. Set by an
    // organizer it is final; reported again by a player it waits, and holds nothing up.
    const x = next();
    game.result = x < 0.45 ? "1-0" : x < 0.9 ? "0-1" : "1/2-1/2";
    game.status = next() < 0.8 ? "final" : "submitted";
    expect(readiness().blockers.filter((blocker) => "round" in blocker), label).toEqual([]);
    checkTable();
  };

  for (let number = 1; number <= plan.rounds; number++) {
    // Only a plan that asks for this draws for it, so every other night is played as before.
    if (plan.reopen !== undefined && rounds.length >= 2 && next() < plan.reopen) sendAnEarlierResultBack();
    if (number > 1) {
      // The one who leaves by plan, named before anyone goes: asked of `here[0]` inside the loop,
      // each player became the first as the one before left, and the whole room went home.
      const leaver = plan.leaveAfter === number - 1 ? here[0] : undefined;
      for (const id of [...here]) {
        if (next() < (plan.leave ?? 0) || id === leaver) {
          here = here.filter((x) => x !== id);
          gone.push(id);
        }
      }
      // Someone who left is sometimes checked back in.
      if (gone.length > 0 && next() < (plan.arrive ?? 0) / 3) here.push(gone.shift()!);
    }
    if (next() < (plan.arrive ?? 0) || plan.arriveAt === number) here.push(newcomer());
    // A request goes with the check-in: whoever left has none.
    requests = requests.filter((r) => here.includes(r.player));
    if (plan.byes !== undefined) {
      for (const id of here) {
        const standing = waiting().find((r) => r.player === id);
        if (standing && next() < plan.byes) {
          // Taken back before its round is paired.
          requests = requests.filter((r) => r !== standing);
          continue;
        }
        if (next() >= plan.byes) continue;
        // The player or an organizer, for any round not yet paired.
        const open = byeRoundsOpen({
          status: "open",
          format: "swiss",
          totalRounds: plan.rounds,
          roundsPaired: rounds.length,
          checkedIn: true,
          had: hadRequested(id),
        });
        // Mostly for the round about to be paired, sometimes for one further on.
        if (open.length > 0) requests.push({ player: id, round: next() < 0.6 ? open[0]! : open[Math.floor(next() * open.length)]! });
      }
    }

    let p = pair(number);
    if (p === null) break;
    write(p);
    checkTable();

    if (next() < (plan.unpair ?? 0)) {
      // Taken back for a late arrival, or by mistake: with nobody new it pairs the same way again.
      rounds.pop();
      kinds.pop();
      const arrival = next() < 0.5;
      if (arrival) here.push(newcomer());
      const again = pair(number)!;
      if (!arrival) expect(again, label).toEqual(p);
      p = again;
      write(p);
    }

    // A round with a game nobody has reported holds up the next round and the closing.
    const latest = rounds.at(-1)!;
    const games = latest.filter((b) => b.black !== null);
    if (games.length > 0 && number < plan.rounds) expect(readiness().canPair, label).toBe(false);
    for (const g of games) {
      const x = next();
      // A forfeit is a no-show claim an organizer upheld. A played result is final the moment a
      // player reports it, or set by an organizer: final either way.
      g.result = x < 0.4 ? "1-0" : x < 0.78 ? "0-1" : x < 0.9 ? "1/2-1/2" : x < 0.95 ? "+/-" : x < 0.99 ? "-/+" : "-/-";
      g.status = "final";
      // Now and then a player says it's wrong. The result still counts: the next round pairs on it,
      // and only closing waits for an organizer.
      if (isPlayedResult(g.result) && next() < 0.1) disputes.add(`${number}:${latest.indexOf(g) + 1}`);
    }
    if (disputes.size > 0) {
      expect(readiness().blockers.filter((blocker) => blocker.kind === "disputed"), label).toEqual([]);
      expect(closingReadiness({ status: "open", format: "swiss", games: nightGames(), roundsPaired: rounds.length }).canClose, label).toBe(false);
    }
    checkTable();
  }

  // An organizer settles every dispute before closing: "It stands", or a correction.
  disputes.clear();

  if (rounds.length > 0) {
    expect(closingReadiness({ status: "open", format: "swiss", games: nightGames(), roundsPaired: rounds.length }).canClose, label).toBe(true);
    const results = swissNightResults(players(), history());
    const table = swissStandings(players(), history());
    results.forEach((row, i) => {
      expect(row.played + row.byes + row.forfeitWins, label).toBeGreaterThan(0);
      expect(row.seasonPoints, label).toBe(swissSeasonPoints(table.find((s) => s.id === row.id)!));
      // A first bye earns what a win does, a second nothing.
      expect(row.seasonPoints, label).toBe((row.wins + Math.min(row.byes + row.forfeitWins, 1)) * 10 + row.draws * 6 + row.losses * 2);
      expect(row.points, label).toBe(row.wins + Math.min(row.byes + row.forfeitWins, 1) + row.draws / 2);
      if (i === 0) expect(row.place, label).toBe(1);
      else expect([results[i - 1]!.place, i + 1], label).toContain(row.place);
    });
    // Everyone with a line took part; a requested bye alone is not taking part.
    for (const row of table) {
      expect(results.some((r) => r.id === row.id), label).toBe(row.played + row.byes + row.forfeitWins > 0);
    }
  }
  return { rematches, rounds: rounds.length, sentBack, kinds, satOut };
}

describe("requested byes", () => {
  it("hold for 80 random nights of 1 to 24 players over 1 to 9 rounds, with people coming and going and rounds taken back", { timeout: 60_000 }, () => {
    let satOut = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const next = mulberry32(seed * 6151);
      satOut += playNight({
        seed: 20_000 + seed,
        size: 1 + Math.floor(next() * 24),
        rounds: 1 + Math.floor(next() * 9),
        leave: next() * 0.1,
        arrive: next() * 0.4,
        unpair: 0.15,
        reopen: seed % 3 === 0 ? 0.3 : 0,
        byes: 0.05 + next() * 0.2,
      }).satOut;
    }
    // Enough players sat out for the checks inside playNight to have meant something.
    expect(satOut).toBeGreaterThan(300);
  });

  it("hold in every small room, for every length of night, with byes asked for and taken back", { timeout: 60_000 }, () => {
    let satOut = 0;
    for (let size = 2; size <= 12; size++) {
      for (let rounds = 2; rounds <= 9; rounds++) {
        satOut += playNight({ seed: size * 300 + rounds, size, rounds, byes: 0.3 }).satOut;
        satOut += playNight({ seed: size * 300 + rounds + 7, size, rounds, byes: 0.3, leaveAfter: 1, arriveAt: 2 }).satOut;
      }
    }
    expect(satOut).toBeGreaterThan(600);
  });

  it("hand a round robin night to Swiss pairing from the round someone sits out, for 80 random small rooms", { timeout: 60_000 }, () => {
    let satOut = 0;
    let scheduled = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const next = mulberry32(seed * 7753);
      const size = 3 + Math.floor(next() * 7);
      // Round 1 is checked inside playNight: no round robin while a bye is standing. Later rounds
      // come from the schedule only until the first round someone sits out.
      const played = playNight({
        seed: 30_000 + seed,
        size,
        rounds: Math.min(9, roundRobinRounds(size) + Math.floor(next() * 3)),
        leave: next() * 0.04,
        arrive: next() * 0.1,
        unpair: 0.1,
        roundRobin: true,
        byes: 0.04 + next() * 0.08,
      });
      satOut += played.satOut;
      scheduled += played.kinds.filter((kind) => kind === "round_robin").length;
    }
    expect(satOut).toBeGreaterThan(120);
    expect(scheduled).toBeGreaterThan(60);
  });
});

describe("random nights, through readiness, pairing, the table and the night's results", () => {
  // Bigger rooms were played by the thousand while this was written; 60 nights up to 24 players
  // keep the suite to a few seconds.
  it("holds for 60 nights of 1 to 24 players over 1 to 9 rounds, with people coming and going", { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = mulberry32(seed * 7919);
      playNight({
        seed,
        size: 1 + Math.floor(next() * 24),
        rounds: 1 + Math.floor(next() * 9),
        leave: next() * 0.1,
        arrive: next() * 0.4,
        unpair: 0.15,
      });
    }
  });
});

describe("an earlier round's result sent back to no result", () => {
  // The fuzz pass that wrote this file found that readiness looked at the latest round only: it
  // said the next round could be paired while the rules refused it. These nights do it on purpose.
  it("holds the next round up in readiness and in the pairing alike, and the night goes on once it is set again", { timeout: 60_000 }, () => {
    let sentBack = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const next = mulberry32(seed * 104729);
      sentBack += playNight({
        seed: 5000 + seed,
        size: 2 + Math.floor(next() * 23),
        rounds: 3 + Math.floor(next() * 7),
        leave: next() * 0.1,
        arrive: next() * 0.4,
        unpair: 0.15,
        reopen: 0.6,
      }).sentBack;
    }
    expect(sentBack).toBeGreaterThan(80);
  });

  it("does so in every small room, before every round from the third", { timeout: 60_000 }, () => {
    for (let size = 2; size <= 12; size++) {
      for (let rounds = 3; rounds <= 9; rounds++) {
        expect(playNight({ seed: size * 1000 + rounds, size, rounds, reopen: 1 }).sentBack).toBe(rounds - 2);
      }
    }
  });
});

describe("every small room, for every length of night", () => {
  // The rooms a pilot night can have. A rematch is allowed only when it is forced (checked inside
  // playNight); these say when it is.
  const sizes = Array.from({ length: 11 }, (_, i) => i + 2);
  const lengths = Array.from({ length: 9 }, (_, i) => i + 1);

  it("pairs everyone every round, with or without a leaver or a late arrival", { timeout: 60_000 }, () => {
    for (const size of sizes) {
      for (const rounds of lengths) {
        const half = Math.ceil(rounds / 2);
        playNight({ seed: size * 100 + rounds, size, rounds });
        if (rounds > 1) playNight({ seed: size * 100 + rounds + 50, size, rounds, leaveAfter: half });
        if (rounds > 1) playNight({ seed: size * 100 + rounds + 70, size, rounds, arriveAt: half + 1 });
      }
    }
  });

  it("has no rematch until the room runs out of new opponents", () => {
    // Two players meet again from round 2, three and four from round 4, everyone else later.
    expect(playNight({ seed: 1, size: 2, rounds: 2 }).rematches).toBe(1);
    expect(playNight({ seed: 1, size: 4, rounds: 3 }).rematches).toBe(0);
    expect(playNight({ seed: 1, size: 7, rounds: 5 }).rematches).toBe(0);
    expect(playNight({ seed: 1, size: 12, rounds: 9 }).rematches).toBe(0);
  });
});

describe("small rooms paired as a round robin", () => {
  const robin = (count: number): RoundPairing[] => Array<RoundPairing>(count).fill("round_robin");
  const swiss = (count: number): RoundPairing[] => Array<RoundPairing>(count).fill("swiss");
  /** Every room a round robin fits, with every length of night it fits in. */
  const fitting = Array.from({ length: 8 }, (_, i) => i + 3).flatMap((size) =>
    Array.from({ length: 9 }, (_, i) => i + 1)
      .filter((rounds) => roundRobinFits(size, rounds))
      .map((rounds) => ({ size, rounds })),
  );

  it("have no rematch and no second bye when nobody comes or goes, until everyone has played everyone", { timeout: 60_000 }, () => {
    // Checked round by round inside playNight for every round the schedule gives. Here: that the
    // schedule gave every round it has, and that only the rounds after it were paired as a Swiss.
    expect(fitting).toHaveLength(32);
    for (const { size, rounds } of fitting) {
      for (let seed = 1; seed <= 5; seed++) {
        const cycle = roundRobinRounds(size);
        const played = playNight({ seed: size * 1000 + rounds * 10 + seed, size, rounds, roundRobin: true });
        expect(played.kinds, `${size} players, ${rounds} rounds`).toEqual([...robin(cycle), ...swiss(rounds - cycle)]);
      }
    }
  });

  it("are paired as a Swiss from the round after someone leaves, and stay that way", { timeout: 60_000 }, () => {
    for (const { size, rounds } of fitting) {
      const cycle = roundRobinRounds(size);
      for (let after = 1; after < rounds; after++) {
        const played = playNight({ seed: size * 100 + rounds + after, size, rounds, roundRobin: true, leaveAfter: after });
        const scheduled = Math.min(after, cycle);
        expect(played.kinds, `${size} players, ${rounds} rounds, one leaves after round ${after}`).toEqual([...robin(scheduled), ...swiss(rounds - scheduled)]);
      }
    }
  });

  it("are paired as a Swiss from the round someone arrives for, and stay that way", { timeout: 60_000 }, () => {
    for (const { size, rounds } of fitting) {
      const cycle = roundRobinRounds(size);
      for (let at = 2; at <= rounds; at++) {
        const played = playNight({ seed: size * 100 + rounds + at + 50, size, rounds, roundRobin: true, arriveAt: at });
        const scheduled = Math.min(at - 1, cycle);
        expect(played.kinds, `${size} players, ${rounds} rounds, one arrives for round ${at}`).toEqual([...robin(scheduled), ...swiss(rounds - scheduled)]);
      }
    }
  });

  it("hold for 80 random nights of 3 to 9 players with people coming and going, rounds taken back and results sent back", { timeout: 60_000 }, () => {
    let scheduled = 0;
    let afterAChange = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const next = mulberry32(seed * 15485863);
      // A room a round robin fits as the night starts, with up to two rounds to spare. Someone
      // arriving before round 1 can still make it one too many.
      const size = 3 + Math.floor(next() * 7);
      const played = playNight({
        seed: 9000 + seed,
        size,
        rounds: Math.min(9, roundRobinRounds(size) + Math.floor(next() * 3)),
        leave: next() * 0.06,
        arrive: next() * 0.2,
        unpair: 0.15,
        reopen: seed % 2 === 0 ? 0.3 : 0,
        roundRobin: true,
      });
      scheduled += played.kinds.filter((kind) => kind === "round_robin").length;
      const first = played.kinds.indexOf("swiss");
      if (played.kinds[0] === "round_robin" && first !== -1) afterAChange += played.kinds.length - first;
    }
    // Enough of both kinds of round for the checks inside playNight to have meant something.
    expect(scheduled).toBeGreaterThan(150);
    expect(afterAChange).toBeGreaterThan(250);
  });

  it("leave a night nobody asked a round robin for paired as a Swiss throughout", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const played = playNight({ seed, size: 3 + (seed % 6), rounds: 5, leave: 0.05, arrive: 0.2, unpair: 0.15 });
      expect(played.kinds).toEqual(swiss(played.rounds));
    }
  });
});
