// The demo's night as the screens read it (see demo.ts): the made-up room with whatever the
// people the demo has been looked at as have done on top, tonight's rounds, and the past nights.
import {
  closeRoom,
  endGame,
  findMeAGame,
  freeBoard,
  leaveRoom,
  markInUse,
  nightSections,
  pairCasualNight,
  sayGameOnHere,
  sayNobody,
  seatLateArrivals,
  seatWith,
  startRoom,
  stopLooking,
  whereIs,
  type CasualRoom,
} from "@fscc/rules";
import { GameChangedError, RoomTapRefusedError, type Attendee, type FinalResult, type Night, type RoomTap, type Round, type Tonight } from "../events/events";
import { organizerChange } from "../events/organizer-change";
import { StaleError, type OrganizerTap } from "../organize/organize";
import type { Season } from "../events/season";
import { DEFAULT_SPACES_GRACE_MINUTES, spacesFree, spacesReleaseAt, type Spaces } from "../events/spaces";
import {
  demoAttendees,
  demoGameId,
  demoKidsSeason,
  demoNight,
  demoPastNights,
  demoRating,
  demoSeason,
  finalOf,
  pastGameId,
  roomGameId,
  type DemoBoard,
  type DemoRound,
} from "./demo-night";
import { PERSONAS } from "./personas";
import { boardRating, changeShown, clubRatings, ratingShown } from "./ratings";
import { demoLadderPast, demoLadderPastQuads, demoLadderPastRounds, type DemoLadder } from "./ladder";
import type { DemoStore } from "./store";

/** A played board of tonight's, with its round, the player on Black and the given player's opponent. */
function playedBoard(round: DemoRound, board: DemoBoard, userId: string) {
  const { black } = board;
  if (black === null || (board.white !== userId && black !== userId)) return null;
  return { round, board, black, opponent: board.white === userId ? black : board.white };
}

export type DemoTonight = ReturnType<typeof demoTonight>;

export function demoTonight(store: DemoStore) {
  const { nameOf } = store;
  /** Tonight as a Ladder night, set once the demo has built it: it reads who is checked in from here. */
  let ladder: DemoLadder | null = null;
  const useLadder = (made: DemoLadder) => {
    ladder = made;
  };
  /** Tonight is a Ladder night: the demo bar made it one. */
  const isLadder = () => store.state.nightEdits.format === "ladder";

  /** Writes down what someone did about the night: signed up, withdrew, checked in or out. */
  function attend(userId: string, done: { signedUp?: boolean; checkedIn?: boolean; movedIn?: boolean }) {
    const { attendance, byeRequests } = store.state;
    // Who is in the room decides whether the demo bar can pair a round. A requested bye belongs to
    // the check-in, as in the database: taking the check-in back takes it too.
    const requests = done.checkedIn === false ? byeRequests.filter((request) => request.userId !== userId) : byeRequests;
    store.change({ attendance: { ...attendance, [userId]: { ...attendance[userId], ...done } }, byeRequests: requests }, false);
  }

  /** The made-up room, with whatever the people the demo has been looked at as have done on top. */
  function attendeesNow(): Attendee[] {
    const { state } = store;
    const attendees = demoAttendees(state.night);
    // Anyone's: the personas the demo is looked at as, and whoever an organizer checked in.
    for (const [userId, done] of Object.entries(state.attendance)) {
      if (!done) continue;
      const base = attendees.find((candidate) => candidate.userId === userId);
      const merged = {
        userId,
        displayName: nameOf(userId),
        rating: null,
        signedUp: done.signedUp ?? base?.signedUp ?? false,
        checkedIn: (done.checkedIn ?? base?.checkedIn ?? false) && state.night !== "before",
        ...(done.movedIn ? { movedIn: true } : {}),
      };
      if (base) Object.assign(base, merged);
      else attendees.push(merged);
    }
    // A name changed on the profile screen shows in the list too, and one an organizer gave.
    for (const person of PERSONAS) {
      const row = attendees.find((candidate) => candidate.userId === person.id);
      if (row) row.displayName = store.profileOf(person).displayName;
    }
    for (const row of attendees) {
      const named = store.state.nameEdits[row.userId];
      if (named !== undefined) row.displayName = named;
    }
    // Someone who played tonight and is no longer checked in has left after their last round.
    const lastRoundOf = new Map<string, number>();
    for (const round of state.rounds) {
      for (const board of round.boards) {
        for (const id of board.black === null ? [board.white] : [board.white, board.black]) lastRoundOf.set(id, round.number);
      }
    }
    // At a meetup that keeps finding games the round holds only the games on now. Whether the viewer,
    // not checked in, played one that has ended is asked on its own, as the Supabase store asks it.
    const viewer = store.viewerId();
    const away = viewer !== null && !attendees.some((row) => row.userId === viewer && row.checkedIn);
    for (const game of away ? (roomNow()?.games ?? []) : []) {
      if (game.endedAt === null || (game.white !== viewer && game.black !== viewer)) continue;
      for (const id of [game.white, game.black]) if (!lastRoundOf.has(id)) lastRoundOf.set(id, 1);
    }
    for (const row of attendees) row.leftAfterRound = row.checkedIn ? null : (lastRoundOf.get(row.userId) ?? null);
    for (const [userId, round] of lastRoundOf) {
      if (attendees.some((row) => row.userId === userId)) continue;
      attendees.push({ userId, displayName: nameOf(userId), rating: null, signedUp: false, checkedIn: false, leftAfterRound: round });
    }
    // Everyone's club rating as it stands, as the viewer may read it, and whether
    // they gave one of their own.
    const ratings = clubRatings(store, new Date());
    for (const row of attendees) {
      Object.assign(row, ratingShown(store, ratings, row.userId));
      row.ratingGiven = store.ratingGivenOf(row.userId);
    }
    return attendees
      .filter((person) => person.signedUp || person.checkedIn || person.leftAfterRound != null)
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  const checkedInIds = () => attendeesNow().filter((person) => person.checkedIn).map((person) => person.userId);

  /** Tonight is a casual meetup. */
  const isCasual = () => store.state.nightEdits.format === "casual";

  /** A casual board as the demo keeps it: nothing on it to report. */
  const casualBoard = (board: { board: number; white: string; black: string }): DemoBoard => ({
    ...board,
    result: null,
    status: "pending",
    reportedBy: null,
    claim: null,
    disputedAs: null,
    rematch: false,
  });

  /** Tonight is a social meetup that keeps finding games: the demo bar gave it a board count. */
  const findsGamesNow = () => isCasual() && typeof store.state.nightEdits.boards === "number";

  /** Its room once it has started and while it is open; null for any other night. */
  const roomNow = (): CasualRoom | null => (findsGamesNow() && store.state.rounds.length > 0 && !store.state.closedResults ? store.state.room : null);

  /** The room's games as the one round the screens read: by board, then in the order made, as the store reads them. */
  const roomRound = (games: CasualRoom["games"]): DemoRound => ({
    number: 1,
    pairing: "casual",
    boards: [...games].sort((a, b) => a.board - b.board).map((game) => ({ ...casualBoard({ board: game.board, white: game.white, black: game.black }), roomGame: game.id })),
  });

  /** Keeps the room, and the games that are on as the one round the screens and the organizer's page read. */
  function setRoom(room: CasualRoom) {
    store.change({ room, rounds: [roomRound(room.games.filter((game) => game.endedAt === null))] }, false);
  }

  /** Applies one of the room rule's moves. False when the meetup has no room, or the move changed nothing. */
  function inRoom(move: (room: CasualRoom, now: string) => CasualRoom): boolean {
    const room = roomNow();
    const next = room && move(room, new Date().toISOString());
    if (!room || !next || next === room) return false;
    setRoom(next);
    return true;
  }

  /**
   * Pairs a casual night's one round for whoever is checked in, as pair_casual_night() does, with
   * the same rules code. Does nothing once it is paired. The demo keeps no check-in times: the
   * list's order stands in for them, the last the latest. With a board count the room starts
   *: no more games than boards, and whoever is left over next in line.
   */
  function pairCasualStart() {
    if (store.state.rounds.length > 0) return;
    const here = checkedInIds().map((id, index) => ({ id, rating: demoRating(id), checkedInAt: new Date(index * 60_000).toISOString() }));
    const { boards } = store.state.nightEdits;
    if (findsGamesNow() && typeof boards === "number") return setRoom(startRoom(here, boards, new Date().toISOString()));
    store.change({ rounds: [{ number: 1, pairing: "casual", boards: pairCasualNight(here).boards.map(casualBoard) }] }, false);
  }

  /** The viewer's taps, for "Undo": the room before each and as it left it. Not kept across a reload. */
  const taps = new Map<string, { by: string; at: number; before: CasualRoom; after: CasualRoom; takenBack: boolean }>();

  /**
   * A player's tap at a meetup that keeps finding games, as find_me_a_game(), stop_looking() and
   * say_what_i_see() answer it: the tap's id, or null when nothing changed.
   */
  function roomTap(userId: string, tap: RoomTap, now: Date): string | null {
    const room = roomNow();
    if (!room) throw new RoomTapRefusedError("FSK03", "this night is not finding games");
    if (!checkedInIds().includes(userId)) throw new RoomTapRefusedError("FSK04", "you are not checked in");
    const at = now.toISOString();
    let next = room;
    if (tap.kind === "stop") next = stopLooking(room, userId, at);
    else if (tap.kind === "find") {
      // The tap names the game it ends. Sent twice, or late, it finds another game on by then, and leaves it alone.
      const where = whereIs(room, userId, at);
      if (where.kind !== "playing" || roomGameId(where.game) === tap.endingGameId) next = findMeAGame(room, userId, at);
    } else {
      next = tap.seen === "nobody" ? sayNobody(room, userId, at) : sayGameOnHere(room, userId, at);
      if (next === room) throw new RoomTapRefusedError("FSK06", "there is nothing to say that about");
    }
    return keepTap(userId, room, next, now);
  }

  /** A tap that moved the room, kept for "Undo": its id. Null when it changed nothing. */
  function keepTap(by: string, before: CasualRoom, after: CasualRoom, now: Date): string | null {
    if (after === before) return null;
    setRoom(after);
    const id = crypto.randomUUID();
    taps.set(id, { by, at: now.getTime(), before, after, takenBack: false });
    return id;
  }

  /**
   * An organizer's tap, as casual_organizer_tap_as() answers it: the tap's id, or null
   * when nothing changed. One that does not fit the room is the database's FSK07, and a player who
   * is not checked in its FSK04: the organizer's screens read either as StaleError.
   */
  function organizerTap(userId: string, tap: OrganizerTap, now: Date): string | null {
    const room = roomNow();
    if (!room || ("playerId" in tap && !checkedInIds().includes(tap.playerId))) throw new StaleError();
    const at = now.toISOString();
    const fits = (next: CasualRoom) => {
      if (next === room) throw new StaleError();
      return next;
    };
    const next = ((): CasualRoom => {
      switch (tap.kind) {
        case "find_for":
          return whereIs(room, tap.playerId, at).kind === "playing" ? fits(room) : findMeAGame(room, tap.playerId, at);
        case "drop":
          return stopLooking(room, tap.playerId, at);
        case "end": {
          const game = room.games.find((one) => one.endedAt === null && roomGameId(one.id) === tap.gameId);
          return game ? endGame(room, game.id, at) : fits(room);
        }
        case "seat":
          return fits(seatWith(room, tap.board, tap.playerId, tap.withId, at));
        case "mark":
          return fits(markInUse(room, tap.board));
        case "free":
          return fits(freeBoard(room, tap.board, at));
      }
    })();
    return keepTap(userId, room, next, now);
  }

  /** "Undo", as take_back_my_tap() answers it: for 30 seconds, while the room is as the tap left it. */
  function takeBackTap(userId: string, tapId: string, now: Date) {
    const tap = taps.get(tapId);
    if (!tap || tap.by !== userId) throw new RoomTapRefusedError("42501", "that tap is not yours to take back");
    if (tap.takenBack) return;
    if (!roomNow()) throw new RoomTapRefusedError("FSK03", "this night is not finding games");
    if (now.getTime() - tap.at > 30_000) throw new RoomTapRefusedError("FSK05", "that was more than 30 seconds ago");
    // shortcut: any change to the room since refuses the Undo; the database refuses only when someone the tap moved has tapped or left. Upgrade if the demo should show an Undo that still lands after another board's tap.
    if (store.state.room !== tap.after) throw new RoomTapRefusedError("FSK05", "the room has moved on since");
    setRoom(tap.before);
    tap.takenBack = true;
  }

  /** Someone leaves such a meetup, or an organizer marks them as left. False for any other night. */
  function leaveRoomNow(userId: string, byOrganizer: boolean): boolean {
    if (!roomNow()) return false;
    inRoom((room, now) => leaveRoom(room, userId, now, byOrganizer));
    return true;
  }

  /**
   * Closing ends every game and every wait (rule 10). Every game of the evening stays, for who played
   * whom, as the database reads a closed meetup.
   */
  function closeRoomNow() {
    const room = roomNow();
    if (!room) return;
    const closed = closeRoom(room, new Date().toISOString());
    store.change({ room: closed, rounds: [roomRound(closed.games)] }, false);
  }

  /**
   * Who the demo strip has ask for a game: someone checked in who is not the viewer and not looking
   * already, one in no game before one whose game it would end. Null when there is nobody.
   */
  function nextToWantAGame(): string | null {
    const room = roomNow();
    if (!room) return null;
    const now = new Date().toISOString();
    const others = checkedInIds().filter((id) => id !== store.viewerId() && whereIs(room, id, now).kind !== "waiting");
    return others.find((id) => whereIs(room, id, now).kind === "idle") ?? others[0] ?? null;
  }

  /** The game the demo strip ends: the oldest one that is on and not the viewer's. Null when there is none. */
  function gameToEnd(): number | null {
    const viewer = store.viewerId();
    return roomNow()?.games.find((game) => game.endedAt === null && game.white !== viewer && game.black !== viewer)?.id ?? null;
  }

  /** "Someone wants a game", from the demo strip: they tap "Find me a game". */
  function someoneWantsAGame() {
    const who = nextToWantAGame();
    if (who !== null) inRoom((room, now) => findMeAGame(room, who, now));
  }

  /** "A game ends", from the demo strip: neither player is in a game, and the board goes to the line. */
  function aGameEnds() {
    const game = gameToEnd();
    if (game !== null) inRoom((room, now) => endGame(room, game, now));
  }

  /**
   * After the start, a check-in pairs whoever is in and on no board, as
   * seat_late_arrivals() does, with the same rules code. The demo keeps no check-in times: the
   * list's order stands in for them, with `latest`, who has just checked in, the last.
   */
  function seatLateArrival(latest?: string) {
    // At a meetup that keeps finding games a late arrival is in line the moment they check in.
    if (roomNow()) return void (latest !== undefined && inRoom((room, now) => findMeAGame(room, latest, now)));
    const [round] = store.state.rounds;
    if (round?.pairing !== "casual") return;
    const seated = new Set(round.boards.flatMap((board) => [board.white, board.black]));
    const here = checkedInIds();
    const unseated = [...here.filter((id) => id !== latest), ...here.filter((id) => id === latest)].filter((id) => !seated.has(id));
    const boards = seatLateArrivals(round.boards, unseated).map(casualBoard);
    if (boards.length > 0) store.change({ rounds: [{ ...round, boards: [...round.boards, ...boards].sort((a, b) => a.board - b.board) }] }, false);
  }

  /**
   * An organizer marks a player with a board as left on a casual night: the board is taken back and
   * their opponent is paired again, with whoever is waiting or the next arrival. The
   * database does it within 15 minutes of the pairing; the demo keeps no times, so always.
   */
  function freeNoShowsOpponent(userId: string) {
    const [round] = store.state.rounds;
    const onIt = (board: DemoBoard) => board.white === userId || board.black === userId;
    if (round?.pairing !== "casual" || !round.boards.some(onIt)) return;
    store.change({ rounds: [{ ...round, boards: round.boards.filter((board) => !onIt(board)) }] }, false);
    seatLateArrival();
  }

  /** Writes one board's new state: by the round's number, and on a night in sections its section. */
  function setBoard(round: number | Pick<DemoRound, "number" | "section">, board: number, next: Partial<DemoBoard>) {
    const at = typeof round === "number" ? { number: round, section: undefined } : round;
    const rounds = store.state.rounds.map((candidate) =>
      candidate.number !== at.number || candidate.section !== at.section
        ? candidate
        : { ...candidate, boards: candidate.boards.map((b) => (b.board === board ? { ...b, ...next } : b)) },
    );
    store.change({ rounds }, false);
  }

  /**
   * The rounds the player's section plays, on a night whose sections pair their own;
   * every round otherwise, and for someone in no section yet.
   */
  function roundsFor(userId: string): DemoRound[] {
    const { rounds } = store.state;
    const section = rounds
      .flatMap((round) => round.boards)
      .find((board) => board.white === userId || board.black === userId)?.section;
    if (section === undefined || !rounds.some((round) => round.section !== undefined)) return rounds;
    return rounds.filter((round) => round.section === section);
  }

  /**
   * The game a player writes about. Refused, as the database refuses it, when the game has moved on
   * from under the screen: the night is over, the round was taken back, or the game isn't theirs.
   */
  function playersGame(gameId: string, userId: string) {
    const { state } = store;
    if (state.closedResults || state.night === "none" || state.night === "cancelled") {
      throw new GameChangedError("The night is not open.");
    }
    for (const round of state.rounds) {
      const board = round.boards.find((candidate) => demoGameId(round.number, candidate.board, round.section) === gameId);
      const game = board ? playedBoard(round, board, userId) : null;
      if (game) return game;
    }
    throw new GameChangedError("No such game for this player.");
  }

  /** The viewer's own game in the latest round, if they have one; on a Ladder night, their first with no result. */
  function viewersGame() {
    const viewer = store.viewerId();
    const latest = viewer ? roundsFor(viewer).at(-1) : undefined;
    if (!viewer || !latest) return null;
    if (isLadder()) {
      const games = store.state.rounds.flatMap((round) => round.boards.flatMap((board) => playedBoard(round, board, viewer) ?? []));
      return games.find((game) => game.board.result === null) ?? games.at(-1) ?? null;
    }
    for (const board of latest.boards) {
      const game = playedBoard(latest, board, viewer);
      if (game) return game;
    }
    return null;
  }

  /** A board of tonight's rounds by its game id, with its round. */
  function tonightsBoard(gameId: string) {
    for (const round of store.state.rounds) {
      const board = round.boards.find((candidate) => demoGameId(round.number, candidate.board, round.section) === gameId);
      if (board) return { round, board };
    }
    throw new Error("No such game today.");
  }

  /** The demo's own night, with whatever an organizer has changed about it. */
  function demoNightNow(now: Date): Night | null {
    const night = demoNight(store.state.night, now);
    if (!night) return null;
    const edits = store.state.nightEdits;
    const edited: Night = { autoRounds: true, nextRoundHeld: false, ...night, ...edits };
    // The database counts each change the calendar entry shows; the demo, one for
    // any of them, which is enough for a re-added entry to replace the first.
    const shown = (["name", "location", "address", "rounds", "timeControl", "format"] as const).some(
      (key) => edits[key] !== undefined && JSON.stringify(edits[key]) !== JSON.stringify(night[key]),
    );
    return { ...edited, sequence: shown ? 1 : 0 };
  }

  /**
   * The demo night's spaces as night_spaces() counts them: until the release,
   * everyone with a space and everyone checked in; from it, those checked in. The release is the
   * start plus the night's grace, as spaces_release_at() has it. Null with no limit.
   */
  function spacesNow(now: Date): Spaces | null {
    const night = demoNightNow(now);
    if (!night || night.spaces == null) return null;
    const releasesAt = spacesReleaseAt(night.startsAt, night.spacesGraceMinutes ?? DEFAULT_SPACES_GRACE_MINUTES);
    const released = now.getTime() >= Date.parse(releasesAt);
    const taken = attendeesNow().filter((person) => person.checkedIn || (!released && person.signedUp)).length;
    const ratings = clubRatings(store, now);
    return {
      limit: night.spaces,
      taken,
      releasesAt,
      released,
      waiting: store.state.waitlist.map((id) => ({ userId: id, displayName: nameOf(id), rating: ratingShown(store, ratings, id).rating })),
    };
  }

  /** A waiting player gets a space: off the waitlist, and marked as having waited for it. */
  function moveIn(userId: string) {
    store.change({ waitlist: store.state.waitlist.filter((id) => id !== userId) }, false);
    attend(userId, { signedUp: true, movedIn: true });
  }

  /**
   * As fill_spaces() does: until the release, the first in line take any free space; on a night with
   * no limit, everyone waiting has one. After the release nothing moves by itself.
   */
  function fillSpaces(now: Date) {
    const spaces = spacesNow(now);
    if (!spaces) {
      for (const id of store.state.waitlist) moveIn(id);
      return;
    }
    if (spaces.released) return;
    for (const person of spaces.waiting.slice(0, spacesFree(spaces))) moveIn(person.userId);
  }

  /**
   * What a ban takes from tonight, as the database's does when it starts: the player's
   * sign-up or place on the waitlist, their check-in and the requested byes that go with it.
   * Then the line moves into a space they held.
   */
  function banned(userId: string, now: Date) {
    const { attendance, waitlist, byeRequests } = store.state;
    store.change(
      {
        attendance: { ...attendance, [userId]: { ...attendance[userId], signedUp: false, checkedIn: false, movedIn: false } },
        waitlist: waitlist.filter((id) => id !== userId),
        byeRequests: byeRequests.filter((request) => request.userId !== userId),
      },
      false,
    );
    fillSpaces(now);
  }

  /** The demo's own season, with whatever an organizer has changed about it. */
  const seasonNow = (now: Date): Season => ({ ...demoSeason(now), ...store.state.seasonEdits });
  /** The kids' league's season, with whatever an organizer has changed about it. */
  const kidsSeasonNow = (now: Date): Season => ({ ...demoKidsSeason(now), ...store.state.kidsSeasonEdits });

  /**
   * The demo's rounds as the screens read them, with names and club ratings: tonight's, or the
   * past night's. As the policies have it, the viewer sees who reported, and any claim, for their
   * own games only, or for every game when they are staff; and only in the latest round, as the
   * Supabase store reads them.
   */
  function roundsNow(rounds: readonly DemoRound[] = store.state.rounds, pastNightId: string | null = null): Round[] {
    const ratings = clubRatings(store, new Date());
    const player = (id: string) => ({ userId: id, displayName: nameOf(id), ...boardRating(store, ratings, id) });
    const viewer = store.viewer();
    const staff = store.viewerCanOrganize();
    // The latest round of the night, or on a night in sections of each section.
    const latestOf = new Map<number | undefined, number>();
    for (const round of rounds) latestOf.set(round.section, Math.max(latestOf.get(round.section) ?? 0, round.number));
    // On a Ladder night every round is played at once: each is read as the latest is.
    const everyRound = pastNightId === null && isLadder();
    const gameIdOf = (round: number, board: number, section?: number) =>
      pastNightId === null ? demoGameId(round, board, section) : pastGameId(pastNightId, round, board);
    // A round of each section with the same number is one round to the screens, as the Supabase
    // store reads them: each board names its section.
    const numbers = [...new Set(rounds.map((round) => round.number))].sort((a, b) => a - b);
    return numbers.map((number) => {
      const parts = rounds.filter((round) => round.number === number).sort((a, b) => (a.section ?? 0) - (b.section ?? 0));
      return {
      number,
      pairing: parts[0]!.pairing,
      boards: parts.flatMap((round) => round.boards.map((board) => {
        const latest = latestOf.get(round.section);
        const yours = staff || board.white === viewer?.id || board.black === viewer?.id;
        // Claims as the Supabase store reads them, for the latest round; who reported and who says
        // it's wrong for every round of an open night.
        const seen = (everyRound || round.number === latest) && yours;
        const open = pastNightId === null && !store.state.closedResults;
        // A game the room found: its own id and time, and who was already at the board.
        const found = pastNightId === null && board.roomGame !== undefined ? store.state.room?.games.find((game) => game.id === board.roomGame) : undefined;
        const gameId = found ? roomGameId(found.id) : gameIdOf(round.number, board.board, round.section);
        // As the Supabase store reads them: for tonight's latest round, once the game is counted.
        const counted = pastNightId === null && (everyRound || round.number === latest) ? ratings.changes.get(gameId) : undefined;
        return {
          board: board.board,
          gameId,
          ...(board.quad !== undefined ? { quad: board.quad } : {}),
          white: player(board.white),
          black: board.black === null ? null : player(board.black),
          result: board.result,
          status: board.status,
          // When its round was paired: a player's no-show claim opens five minutes on.
          ...(found ? { pairedAt: found.createdAt } : pastNightId === null && round.pairedAt ? { pairedAt: round.pairedAt } : {}),
          ...(found && open ? { heldBy: found.from.find((wait) => wait.board === found.board)?.player ?? null } : {}),
          // As the database has it for everyone: when the report was made.
          ...(board.status === "submitted" && board.reportedAt ? { reportedAt: board.reportedAt } : {}),
          reportedBy: open && yours ? board.reportedBy : null,
          noShowClaim: seen ? board.claim : null,
          disputedAs: open && yours ? board.disputedAs : null,
          disputedBy: open && yours ? (board.disputedBy ?? null) : null,
          ratingChange: counted && board.black !== null ? changeShown(store, counted, board.white, board.black) : null,
          ...(board.section !== undefined ? { section: board.section } : {}),
          // As the Supabase store reads it: for the viewer's own games, in every round.
          ...(board.white === viewer?.id || board.black === viewer?.id
            ? { organizerChange: organizerChange(board.staffMoves ?? [], { result: board.result, status: board.status }) }
            : {}),
        };
      })),
      };
    });
  }

  /** Tonight's night as the screens see it: closed, with its table, once an organizer has closed it. */
  function tonightNow(now: Date): Tonight | null {
    const night = demoNightNow(now);
    if (!night) return null;
    // A closed Ladder night's results say each player's quad, as event_results does.
    const quadOf = new Map((isLadder() ? (store.state.ladderNight?.closed?.results ?? []) : []).map((result) => [result.userId, result.section]));
    const final: FinalResult[] | null =
      store.state.closedResults?.map(({ userId, section: own, place, gamePoints, seasonPoints }) => {
        const section = own ?? quadOf.get(userId);
        return { userId, place, ...(section !== undefined ? { section } : {}), gamePoints, seasonPoints };
      }) ?? null;
    // A night in sections: its two sections, once round 1 has written them.
    // Each with its own next round once each pairs its own.
    const seen = store.asSeen(night);
    const sections =
      night.splitRating !== undefined && store.state.rounds.length > 0
        ? {
            sections: nightSections(night.splitRating).map((section) => ({
              ...section,
              nextRoundHeld: (seen.heldSections ?? []).includes(section.number),
            })),
          }
        : {};
    const spaces = spacesNow(now);
    // The viewer's own "can't make it", as the policies let them read it, on a night still open.
    const viewer = store.viewerId();
    const notComing = night.status === "open" && viewer !== null && store.state.notComing.includes(viewer);
    const attendees = attendeesNow();
    // The night's numbers, as night_counts() gives them to any signed-in account.
    const counts = {
      coming: attendees.filter((person) => person.signedUp).length,
      here: attendees.filter((person) => person.checkedIn).length,
      waiting: spaces?.waiting.length ?? 0,
    };
    // Who is looking for a game, the longest wait first, at a meetup that keeps finding them.
    const room = roomNow();
    const looking = room
      ? {
          looking: [...room.waits].sort((a, b) => Date.parse(a.since) - Date.parse(b.since) || a.seq - b.seq).map((wait) => ({ userId: wait.player, board: wait.board, since: wait.since })),
          inUse: [...room.inUse].sort((a, b) => a - b),
        }
      : {};
    return {
      night: seen,
      attendees,
      rounds: roundsNow(),
      final,
      ...looking,
      byeRequests: store.state.byeRequests,
      ...(night.status === "open" && viewer !== null ? { counts } : {}),
      ...(spaces ? { spaces } : {}),
      ...(notComing ? { notComing } : {}),
      ...(isLadder() && ladder ? { quads: ladder.quadsNow() } : {}),
      ...sections,
    };
  }

  /** The past nights as their pages read them, oldest first: everyone's games, and the table each closed with. */
  function pastNightsNow(now: Date): Tonight[] {
    return demoPastNights(now).map(({ night, rounds, results }) => ({
      night,
      attendees: [],
      rounds: roundsNow(rounds, night.id),
      final: finalOf(results),
    }));
  }

  /**
   * The Ladder season's first night as its page reads it, once the demo bar has made tonight
   * a Ladder night and so the season is the club's: every quad's games, the quads, and the results
   * quad by quad. Null before.
   */
  function ladderPastNightNow(now: Date): Tonight | null {
    if (!isLadder()) return null;
    const past = demoLadderPast(now);
    return {
      night: past.night,
      attendees: [],
      rounds: roundsNow(demoLadderPastRounds(now), past.night.id),
      final: past.closed.results.map((result) => ({
        userId: result.id,
        place: result.place,
        gamePoints: result.points,
        seasonPoints: result.seasonPoints,
        section: result.quad,
      })),
      quads: demoLadderPastQuads(now),
    };
  }

  return {
    useLadder,
    isLadder,
    isCasual,
    pairCasualStart,
    seatLateArrival,
    freeNoShowsOpponent,
    roomTap,
    takeBackTap,
    organizerTap,
    leaveRoomNow,
    closeRoomNow,
    nextToWantAGame,
    gameToEnd,
    someoneWantsAGame,
    aGameEnds,
    ladderPastNightNow,
    attend,
    attendeesNow,
    checkedInIds,
    setBoard,
    playersGame,
    viewersGame,
    tonightsBoard,
    demoNightNow,
    spacesNow,
    moveIn,
    fillSpaces,
    banned,
    seasonNow,
    kidsSeasonNow,
    roundsNow,
    tonightNow,
    pastNightsNow,
  };
}
