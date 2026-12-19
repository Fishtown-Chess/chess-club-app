// The demo's nights, seasons and games as the players' screens read and write them (see demo.ts).
import { byeRefusal, nightSections } from "@fscc/rules";
import {
  ByeRefusedError,
  CheckInKeptError,
  ClaimTooSoonError,
  disputeReason,
  GameChangedError,
  NO_SHOW_CLAIM_WAIT_MINUTES,
  pickTonight,
  type EventStore,
  type Night,
  type UpcomingNight,
} from "../events/events";
import { SeasonOverError, SuspendedError, takesSignUps, type SeasonNight, type SeasonStanding } from "../events/season";
import { NightFullError, holdsSpaceInGrace, spacesFree, waitsOnceReleased } from "../events/spaces";
import { FunctionError, type NightResult } from "../functions/functions";
import { DEMO_KIDS_SEASON_ID, DEMO_SEASON_ID, demoNight, demoPastNights, finalOf } from "./demo-night";
import { DEMO_NEXT_NIGHT_ID, demoEndOfNight, demoNextTonight } from "./end-of-night";
import { DEMO_LAST_SEASON_ID, demoLastSeason, demoLastSeasonNights } from "./last-season";
import { madeUp, type DemoPairing } from "./pairing";
import { clubRatings, ratingShown } from "./ratings";
import { DEMO_LADDER_SEASON_ID, demoLadderSeason, type DemoLadder } from "./ladder";
import type { DemoStore } from "./store";
import type { DemoTonight } from "./tonight";

/** What a write that can finish a round does after it: pairing.ts's readyNow() and pairWhatIsReady(). */
export type NextRoundByItself = Pick<DemoPairing, "readyNow" | "pairWhatIsReady">;

export function demoEvents(store: DemoStore, tonight: DemoTonight, ladder: DemoLadder, nextRound: NextRoundByItself): EventStore {
  const { pause, delayMs, nameOf } = store;
  const { attend, playersGame, setBoard, tonightNow, pastNightsNow, roundsNow, seasonNow, kidsSeasonNow, spacesNow, moveIn, fillSpaces } = tonight;

  /**
   * Like the database's rule on a night with a limit: a player checks themselves in with a
   * space of their own until the release (the start plus the night's grace), or
   * with a free one. An organizer checks anyone in, over the limit too. A waiting player who checks
   * in has a space.
   */
  function spaceToCheckIn(userId: string) {
    const spaces = spacesNow(new Date());
    if (!spaces) return;
    const waiting = spaces.waiting.some((person) => person.userId === userId);
    const own = !waiting && tonight.attendeesNow().some((person) => person.userId === userId && person.signedUp);
    if (!store.viewerCanOrganize() && !(own && !spaces.released) && spacesFree(spaces) === 0) {
      throw new NightFullError("The night is full: join the waitlist, or find an organizer.");
    }
    if (waiting) moveIn(userId);
  }

  /**
   * Like the database's rule: a player checks in, or undoes it, only while the window is open. An
   * organizer checks anyone in or out at any time.
   */
  /** A player on a board tonight, on a night still open: they leave and come back by themselves. */
  function playedTonightWhileOpen(userId: string): boolean {
    const nightOpen = !store.state.closedResults && store.state.night !== "none" && store.state.night !== "cancelled";
    return nightOpen && store.state.rounds.some((round) => round.boards.some((board) => board.white === userId || board.black === userId));
  }

  function windowMustBeOpen() {
    if (store.viewerCanOrganize()) return;
    if (store.state.night !== "open") throw new Error("Check-in is not open");
  }

  /**
   * As holds_a_space_in_the_grace() answers: the night has started and still holds
   * this player's space, so they check themselves in though the window has closed.
   */
  function inGrace(userId: string): boolean {
    const now = new Date();
    const night = tonightNow(now);
    return night !== null && !store.state.closedResults && holdsSpaceInGrace(night, userId, now);
  }

  /**
   * As waits_once_spaces_are_released() answers: the player is on the waitlist and
   * the night's spaces have been released, so they check themselves in though the window has
   * closed. Whether a space is free is spaceToCheckIn()'s to say, as it is the database trigger's.
   */
  function waitsAfterRelease(userId: string): boolean {
    const night = tonightNow(new Date());
    return night !== null && !store.state.closedResults && waitsOnceReleased(night, userId);
  }

  /**
   * Like the policies: a player checks in, and takes back, only their own check-in; an organizer
   * anyone's. The demo bar's "An admin makes me a player" makes the organizer one while their page
   * is open. The database refuses such a check-in with 42501, and keeps such a check-in when
   * asked to take it back, which the Supabase store says with CheckInKeptError.
   */
  function ownUnlessStaff(userId: string, refused: () => Error) {
    if (userId !== store.viewerId() && !store.viewerCanOrganize()) throw refused();
  }

  /** As a sign-up or a check-in does in the database: a "can't make it" is taken back. */
  function sayNoMore(userId: string) {
    if (store.state.notComing.includes(userId)) store.change({ notComing: store.state.notComing.filter((id) => id !== userId) }, false);
  }

  /** The demo plays one night, its own: a night an organizer made can be opened, changed and cancelled, and no more. */
  function ownNightOnly(eventId: string) {
    const made = store.state.madeNights.find((night) => night.id === eventId);
    if (made) {
      const own = demoNight(store.state.night, new Date())?.name ?? "that";
      throw new FunctionError("bad-request", `The demo runs its own meetup only. Try it on ${own}.`);
    }
  }

  /**
   * A sign-up for the demo's night, as the database decides it: a space while one is free
   * and nobody waits, the back of the line otherwise. Signed up already changes nothing.
   */
  function joinTonight(userId: string) {
    const spaces = spacesNow(new Date());
    const listed = tonight.attendeesNow().some((person) => person.userId === userId && person.signedUp);
    if (listed || store.state.waitlist.includes(userId)) return;
    if (spaces && (spacesFree(spaces) === 0 || spaces.waiting.length > 0)) {
      store.change({ waitlist: [...store.state.waitlist, userId] }, false);
    } else attend(userId, { signedUp: true });
  }

  /** The demo's night is open and has not started: a season sign-up, or leaving one, reaches it. */
  function tonightToCome(now: Date): boolean {
    const night = tonightNow(now)?.night;
    return night !== undefined && night.status === "open" && !store.state.closedResults && Date.parse(night.startsAt) > now.getTime();
  }

  /** As season_takes_signups(): the season is there and its last day is not over. */
  function seasonTakesSignUps(seasonId: string, now: Date): boolean {
    const season =
      seasonId === DEMO_SEASON_ID
        ? seasonNow(now)
        : seasonId === DEMO_KIDS_SEASON_ID
          ? kidsSeasonNow(now)
          : store.state.madeSeasons.find((made) => made.id === seasonId);
    return season !== undefined && takesSignUps(season, now);
  }

  return {
    async loadUpcoming() {
      await pause(delayMs / 2);
      // As upcoming_nights() answers: open nights that haven't long started,
      // soonest first, at most three, with a count of who's coming and never who.
      const now = new Date();
      const own = tonightNow(now);
      const spaces = spacesNow(now);
      const coming = own ? own.attendees.filter((person) => person.signedUp || person.checkedIn).length : 0;
      const next = demoNextTonight(store, now);
      const nights: UpcomingNight[] = [
        ...(own ? [{ night: own.night, coming, limit: spaces?.limit ?? null }] : []),
        // A night an organizer made: nobody in it yet, because the demo runs its own night only.
        ...store.state.madeNights.map((night) => ({ night, coming: 0, limit: night.spaces ?? null })),
        // The night after the demo's own, so a second meetup is there to see and count in for.
        // Not beside "No night planned" or a cancelled night, which show the list empty.
        ...(own && own.night.status !== "cancelled" ? [{ night: next.night, coming: next.attendees.length, limit: null }] : []),
      ]
        .filter(({ night }) => night.status === "open" && Date.parse(night.startsAt) > now.getTime() - 4 * 3_600_000)
        .sort((a, b) => Date.parse(a.night.startsAt) - Date.parse(b.night.startsAt))
        .slice(0, 3)
        .map(({ night, coming, limit }) => ({
          id: night.id,
          name: night.name,
          startsAt: night.startsAt,
          location: night.location,
          format: night.format,
          rounds: night.format === "swiss" ? (night.rounds ?? 5) : null,
          timeControl: night.timeControl,
          coming,
          spaces: limit,
          spacesLeft: limit === null ? null : Math.max(limit - coming, 0),
        }));
      return nights;
    },
    async loadTonight(now) {
      await pause(delayMs / 2);
      // The demo's own night, unless a night an organizer made and opened comes first.
      const own = tonightNow(now);
      const picked = pickTonight([...(own ? [own.night] : []), ...store.state.madeNights], now);
      if (!picked || picked.id === own?.night.id) return own;
      return { night: picked, attendees: [], rounds: [], final: null };
    },
    async loadPastNights() {
      await pause(delayMs / 2);
      const now = new Date();
      const tonightsNight = tonightNow(now);
      const past = pastNightsNow(now).map(({ night }) => night).reverse();
      // The Ladder season's first night, once tonight is a Ladder night, a week ago as Swiss night 3 was.
      const ladderNight = tonight.ladderPastNightNow(now)?.night;
      return [...(tonightsNight?.night.status === "closed" ? [tonightsNight.night] : []), ...(ladderNight ? [ladderNight] : []), ...past];
    },
    async loadNight(eventId) {
      await pause(delayMs / 2);
      const now = new Date();
      const past = pastNightsNow(now).find(({ night }) => night.id === eventId);
      if (past) return past;
      if (eventId === DEMO_NEXT_NIGHT_ID) return demoNextTonight(store, now);
      // The Ladder season's first night, shown quad by quad.
      const ladderPast = tonight.ladderPastNightNow(now);
      if (ladderPast?.night.id === eventId) return ladderPast;
      // A night of last season's, which a profile's game history links to.
      const earlier = demoLastSeasonNights(now).find(({ night }) => night.id === eventId);
      if (earlier) return { night: earlier.night, attendees: [], rounds: roundsNow(earlier.rounds, earlier.night.id), final: finalOf(earlier.results) };
      // A night an organizer made: nobody in it yet, because the demo runs its own night only.
      const made = store.state.madeNights.find((night) => night.id === eventId);
      if (made) return made.status === "draft" || made.status === "cancelled" ? null : { night: made, attendees: [], rounds: [], final: null };
      const own = tonightNow(now);
      return own?.night.id === eventId && own.night.status !== "cancelled" ? own : null;
    },
    // The end-of-night card: the player's nights before this one, and a made-up next night.
    async loadEndOfNight(night, userId) {
      await pause(delayMs / 2);
      return demoEndOfNight(store, night, userId, new Date());
    },
    async loadSeasons() {
      await pause(delayMs / 2);
      const now = new Date();
      // The Ladder season is the club's once the demo bar makes tonight a Ladder night.
      const ladderSeason = tonight.isLadder() ? [demoLadderSeason(now)] : [];
      return [seasonNow(now), kidsSeasonNow(now), ...ladderSeason, ...store.state.madeSeasons].sort((a, b) => b.startsOn.localeCompare(a.startsOn));
    },
    // The Ladder season's ladder: the first night's, then tonight's once seated and closed.
    async loadLadder(seasonId) {
      await pause(delayMs / 2);
      if (seasonId !== DEMO_LADDER_SEASON_ID || !tonight.isLadder()) return null;
      const now = new Date();
      const night = demoNight(store.state.night, now);
      return ladder.ladderTable(now, night ? store.asSeen({ ...night, ...store.state.nightEdits }) : null);
    },
    // The season's table as close-night would have rebuilt it: the sum of the closed nights, tonight's
    // too once it is closed. The demo is the server here, so it adds up what the server would.
    async loadSeason(seasonId) {
      await pause(delayMs / 2);
      const { state } = store;
      // The kids' league's season has no night yet: an empty table, and its sign-ups.
      const made = seasonId === DEMO_KIDS_SEASON_ID ? kidsSeasonNow(new Date()) : state.madeSeasons.find((season) => season.id === seasonId);
      if (made) {
        const open = state.madeNights.filter((night) => night.seasonId === made.id && night.status === "open");
        // The demo plays its own night only, so no round is ever paired on a night an organizer made.
        return {
          season: made,
          standings: [],
          openNights: open.map(({ id, name, startsAt }) => ({ id, name, startsAt, paired: false })),
          signUps: state.seasonSignUps[made.id] ?? [],
        };
      }
      // Last season is not in the list of seasons (see last-season.ts), but its table opens from a
      // player's card, as it would on a club with two seasons behind it.
      const lastSeason = seasonId === DEMO_LAST_SEASON_ID;
      // The Ladder season, once tonight is one of its nights.
      const ladderSeason = seasonId === DEMO_LADDER_SEASON_ID && tonight.isLadder();
      if (seasonId !== DEMO_SEASON_ID && !lastSeason && !ladderSeason) return null;
      const now = new Date();
      // What the season needs of each player's night, from the past nights and from tonight's.
      type Counted = Pick<NightResult, "userId" | "place" | "gamePoints" | "seasonPoints" | "wins" | "draws" | "losses" | "section">;
      const tonightEdited = (() => {
        const night = demoNight(state.night, now);
        return night ? store.asSeen({ ...night, ...state.nightEdits }) : null;
      })();
      // `sections` on a Swiss night in rating sections: the labels its results' sections have.
      const nights: { night: Night; results: Counted[]; sections?: { number: number; label: string }[] }[] = ladderSeason
        ? ladder.seasonNights(now, tonightEdited)
        : (lastSeason ? demoLastSeasonNights(now) : demoPastNights(now)).map(({ night, results }) => ({
        night,
        results: results.map((result) => ({
          userId: result.id,
          place: result.place,
          gamePoints: result.points,
          seasonPoints: result.seasonPoints,
          wins: result.wins,
          draws: result.draws,
          losses: result.losses,
        })),
      }));
      // Tonight belongs to the Ladder season while it is a Ladder night, and to Season 1 otherwise.
      const tonightsNight = lastSeason || ladderSeason !== tonight.isLadder() ? null : ladderSeason ? tonightEdited : demoNight(state.night, now);
      if (tonightsNight && state.closedResults && !ladderSeason) {
        const split = state.nightEdits.format !== "ladder" ? state.nightEdits.splitRating : undefined;
        nights.push({
          night: store.asSeen(tonightsNight),
          results: state.closedResults,
          ...(split === undefined ? {} : { sections: nightSections(split) }),
        });
      }
      const table = new Map<string, SeasonStanding>();
      // Each player's club rating as it stands, as the viewer may see it beside a name.
      const ratings = clubRatings(store, now);
      for (const { night, results, sections } of nights) {
        for (const result of results) {
          const section = sections?.find((candidate) => candidate.number === result.section)?.label;
          const row = table.get(result.userId) ?? {
            userId: result.userId,
            displayName: nameOf(result.userId),
            points: 0,
            nightsPlayed: 0,
            wins: 0,
            draws: 0,
            losses: 0,
            rating: ratingShown(store, ratings, result.userId).rating,
            nights: [] as SeasonNight[],
          };
          row.points += result.seasonPoints;
          row.nightsPlayed += 1;
          row.wins += result.wins;
          row.draws += result.draws;
          row.losses += result.losses;
          row.nights.unshift({
            eventId: night.id,
            name: night.name,
            startsAt: night.startsAt,
            place: result.place,
            gamePoints: result.gamePoints,
            seasonPoints: result.seasonPoints,
            ...(section === undefined ? {} : { section }),
          });
          table.set(result.userId, row);
        }
      }
      const open = tonightsNight && !state.closedResults && tonightsNight.status === "open" ? [tonightsNight] : [];
      return {
        season: ladderSeason ? demoLadderSeason(now) : lastSeason ? demoLastSeason(now) : seasonNow(now),
        standings: [...table.values()],
        openNights: open.map((night) => ({
          id: night.id,
          name: night.name,
          startsAt: night.startsAt,
          paired: state.rounds.length > 0,
        })),
        signUps: state.seasonSignUps[seasonId] ?? [],
      };
    },
    // As the database decides it: a space while one is free and nobody waits, the back of the
    // line otherwise. Saying so twice changes nothing.
    async signUp(eventId, userId) {
      await pause(delayMs);
      // As the database refuses it.
      if (store.banOf(userId)) throw new Error("A banned player cannot say they're coming.");
      // The next night, from the end-of-night card: no limit, so a place on its list.
      if (eventId === DEMO_NEXT_NIGHT_ID) {
        if (!store.state.nextNightIn.includes(userId)) store.change({ nextNightIn: [...store.state.nextNightIn, userId] }, false);
        return;
      }
      // Saying they're coming takes back a "can't make it".
      sayNoMore(userId);
      joinTonight(userId);
    },
    // As season_signups' triggers: the season sign-up, then a sign-up for the
    // demo's night if it is the season's, open and still to come, unless they said they can't make it.
    async signUpForSeason(seasonId, userId) {
      await pause(delayMs);
      if (store.banOf(userId)) throw new SuspendedError();
      const now = new Date();
      if (!seasonTakesSignUps(seasonId, now)) throw new SeasonOverError();
      const signedUp = store.state.seasonSignUps[seasonId] ?? [];
      if (signedUp.includes(userId)) return;
      store.change({ seasonSignUps: { ...store.state.seasonSignUps, [seasonId]: [...signedUp, userId] } }, false);
      if (seasonId === DEMO_SEASON_ID && tonightToCome(now) && !store.state.notComing.includes(userId)) joinTonight(userId);
    },
    // Leaving takes them off the demo's night if it is still to come, a space or the waitlist, and
    // the line moves on. A season that is over keeps them, as its policy does.
    async leaveSeason(seasonId, userId) {
      await pause(delayMs);
      const now = new Date();
      const signedUp = store.state.seasonSignUps[seasonId] ?? [];
      if (!signedUp.includes(userId)) return;
      if (!seasonTakesSignUps(seasonId, now)) throw new SeasonOverError();
      store.change({ seasonSignUps: { ...store.state.seasonSignUps, [seasonId]: signedUp.filter((id) => id !== userId) } }, false);
      if (seasonId !== DEMO_SEASON_ID || !tonightToCome(now)) return;
      if (store.state.waitlist.includes(userId)) {
        store.change({ waitlist: store.state.waitlist.filter((id) => id !== userId) }, false);
        return;
      }
      if (tonight.attendeesNow().some((person) => person.userId === userId && person.signedUp)) {
        attend(userId, { signedUp: false, movedIn: false });
        fillSpaces(now);
      }
    },
    // "Can't make it" is kept, as event_declines keeps it, and refused once
    // they are checked in, as its policy refuses it. Taking yourself off frees the space at once,
    // and the first in line has it; taking yourself off the waitlist moves nobody.
    async withdraw(eventId, userId) {
      await pause(delayMs);
      // The next night: off its list, and nothing else to keep.
      if (eventId === DEMO_NEXT_NIGHT_ID) {
        store.change({ nextNightIn: store.state.nextNightIn.filter((id) => id !== userId) }, false);
        return;
      }
      if (tonight.attendeesNow().some((person) => person.userId === userId && person.checkedIn)) {
        throw Object.assign(new Error("new row violates row-level security policy"), { code: "42501" });
      }
      if (!store.state.notComing.includes(userId)) store.change({ notComing: [...store.state.notComing, userId] }, false);
      if (store.state.waitlist.includes(userId)) {
        store.change({ waitlist: store.state.waitlist.filter((id) => id !== userId) }, false);
        return;
      }
      attend(userId, { signedUp: false, movedIn: false });
      fillSpaces(new Date());
    },
    async checkIn(eventId, userId) {
      await pause(delayMs);
      ownNightOnly(eventId);
      ownUnlessStaff(userId, () => Object.assign(new Error("new row violates row-level security policy"), { code: "42501" }));
      // A player who has played tonight comes back by themselves while the night is open, one
      // whose space is still held after the start checks in until it is released, and
      // one on the waitlist checks in once it is, while a space is free.
      if (!playedTonightWhileOpen(userId) && !inGrace(userId) && !waitsAfterRelease(userId)) windowMustBeOpen();
      if (store.banOf(userId)) throw new Error("A banned player cannot be checked in.");
      spaceToCheckIn(userId);
      sayNoMore(userId);
      attend(userId, { checkedIn: true });
      // A casual night that has been paired seats whoever is in and on no board.
      tonight.seatLateArrival(userId);
    },
    async undoCheckIn(eventId, userId) {
      await pause(delayMs);
      ownNightOnly(eventId);
      ownUnlessStaff(userId, () => new CheckInKeptError());
      // As the database lets a player leave while the night is open, once they have played.
      if (!playedTonightWhileOpen(userId)) windowMustBeOpen();
      attend(userId, { checkedIn: false });
      // An organizer marking someone else as left on a casual night frees their opponent.
      // The database also frees it when a player leaves within 5 minutes of their pairing;
      // the demo keeps no times, so a player's own leave keeps the board. At a meetup that
      // keeps finding games the room has the times, and applies both windows.
      const byOrganizer = userId !== store.viewerId();
      if (!tonight.leaveRoomNow(userId, byOrganizer) && byOrganizer) tonight.freeNoShowsOpponent(userId);
      fillSpaces(new Date());
    },
    // A player's taps at a social meetup that keeps finding games, by the room rule the database
    // applies.
    async roomTap(eventId, tap) {
      await pause(delayMs);
      ownNightOnly(eventId);
      const userId = store.viewerId();
      if (userId === null) throw Object.assign(new Error("sign in first"), { code: "42501" });
      const made = tonight.roomTap(userId, tap, new Date());
      store.nightChanged();
      return made;
    },
    async takeBackTap(tapId) {
      await pause(delayMs);
      tonight.takeBackTap(store.viewerId() ?? "", tapId, new Date());
      store.nightChanged();
    },
    // The three facts a player writes about their own game, by the database's rules.
    // A report is final the moment it is made.
    async reportResult(gameId, userId, result) {
      await pause(delayMs);
      const { round, board, black, opponent } = playersGame(gameId, userId);
      if (store.racing && userId === store.viewerId() && board.status === "pending") {
        // The opponent's report lands a moment before this one, which meets it: the first report
        // stands, and the second is refused, as when two phones report at once.
        store.racing = false;
        setBoard(round, board.board, {
          result: madeUp(board.board, board.white, black),
          status: "final",
          reportedBy: opponent,
          reportedAt: new Date().toISOString(),
        });
        throw new GameChangedError("The opponent reported first.");
      }
      if (board.status !== "pending") throw new GameChangedError("The game already has a result.");
      // The last result of the round pairs the next in the same request.
      const before = nextRound.readyNow();
      setBoard(round, board.board, { result, status: "final", reportedBy: userId, reportedAt: new Date().toISOString() });
      nextRound.pairWhatIsReady(before);
    },
    async disputeResult(gameId, userId, says) {
      await pause(delayMs);
      const { round, board } = playersGame(gameId, userId);
      // As the database takes it: either player, about a result that counts, while
      // the night is open, one live dispute a game. The result stays as it is.
      if (store.state.closedResults || board.result === null || board.status === "pending" || board.disputedBy) {
        throw new GameChangedError("There is no result to dispute, or it is disputed already.");
      }
      // By name, as the Supabase store writes it from the names the screen gives.
      const names = { white: nameOf(board.white), black: board.black === null ? "Black" : nameOf(board.black) };
      setBoard(round, board.board, { disputedBy: userId, disputedAs: disputeReason(says, names) });
    },
    async claimNoShow(gameId, userId, absentUserId) {
      await pause(delayMs);
      const { round, board, opponent } = playersGame(gameId, userId);
      if (absentUserId !== opponent || board.status === "final" || board.claim !== null) {
        throw new GameChangedError("The game is settled, or already has a claim.");
      }
      // A claim opens five minutes after the round is paired, as the database has it.
      const paired = round.pairedAt ? Date.parse(round.pairedAt) : Number.NaN;
      const opens = paired + NO_SHOW_CLAIM_WAIT_MINUTES * 60_000;
      if (!Number.isNaN(paired) && Date.now() < opens) throw new ClaimTooSoonError(new Date(opens).toISOString());
      setBoard(round, board.board, { claim: { id: `claim-${gameId}`, claimedBy: userId, absentUserId } });
    },
    // Requested byes, by the rules request_bye() and withdraw_bye() keep:
    // a player for themselves, an organizer for anyone checked in; once checked in, any round not
    // yet paired, as many as they like.
    async requestBye(eventId, userId, round) {
      await pause(delayMs);
      ownNightOnly(eventId);
      if (userId !== store.viewerId() && !store.viewerCanOrganize()) throw new Error("Only an organizer can ask for someone else.");
      const now = tonightNow(new Date());
      if (!now || now.night.id !== eventId) throw new ByeRefusedError("not-open", round);
      const { byeRequests } = store.state;
      if (byeRequests.some((request) => request.userId === userId && request.round === round)) return;
      const paired = now.rounds.at(-1)?.number ?? 0;
      const sat = now.rounds.filter((r) => r.boards.some((b) => b.black === null && b.result === "1/2-1/2" && b.white.userId === userId)).map((r) => r.number);
      const waitingFor = byeRequests.filter((request) => request.userId === userId && request.round > paired).map((request) => request.round);
      const refused = byeRefusal(
        {
          status: now.night.status,
          format: now.night.format,
          totalRounds: now.night.rounds ?? 0,
          roundsPaired: paired,
          checkedIn: now.attendees.some((person) => person.userId === userId && person.checkedIn),
          had: [...new Set([...sat, ...waitingFor])],
        },
        round,
      );
      if (refused) throw new ByeRefusedError(refused, round);
      store.change({ byeRequests: [...byeRequests, { userId, round }].sort((a, b) => a.round - b.round) }, false);
      store.nightChanged();
    },
    async withdrawBye(eventId, userId, round) {
      await pause(delayMs);
      ownNightOnly(eventId);
      if (userId !== store.viewerId() && !store.viewerCanOrganize()) throw new Error("Only an organizer can take back someone else's.");
      const { byeRequests, rounds } = store.state;
      if (!byeRequests.some((request) => request.userId === userId && request.round === round)) return;
      if (round <= (rounds.at(-1)?.number ?? 0)) throw new ByeRefusedError("round-paired", round);
      store.change({ byeRequests: byeRequests.filter((request) => !(request.userId === userId && request.round === round)) }, false);
      store.nightChanged();
    },
    onChange(listener) {
      store.nightListeners.add(listener);
      return () => store.nightListeners.delete(listener);
    },
  };
}
