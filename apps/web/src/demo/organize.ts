// What an organizer does under /organize, by the same rules as the policies.
import { RoomTapRefusedError, type Night } from "../events/events";
import type { Season } from "../events/season";
import { NameTakenError, sameName } from "../profile/profile";
import { StaleError, type Member, type NightCounts, type OrganizerNight, type OrganizerStore, type SeenGame } from "../organize/organize";
import type { Settled, SettledAction } from "../organize/settled";
import { DEMO_LADDER_SEASON_ID } from "./ladder";
import { DEMO_KIDS_LEAGUE_ID, DEMO_KIDS_SEASON_ID, DEMO_LEAGUE_ID, DEMO_NIGHT_ID, DEMO_SEASON_ID, demoGameId, demoPastNights, type DemoBoard, type DemoNight } from "./demo-night";
import { everyone } from "./people";
import { personById } from "./personas";
import { clubRatings, ratingShown } from "./ratings";
import { demoBoard } from "./came-back";
import type { DemoStore } from "./store";
import type { DemoTonight } from "./tonight";
import type { NextRoundByItself } from "./events";

/** A night's split into sections, as the demo keeps it among its edits: left out for one section. */
const demoSplit = (split: number | null): { splitRating?: number } => (split === null ? {} : { splitRating: split });

/** A night an organizer has made, as the list keeps it. */
function madeNight(id: string, fields: Parameters<OrganizerStore["createNight"]>[0], status: Night["status"], leagueId: string | null): OrganizerNight {
  return {
    id,
    name: fields.name,
    status,
    format: fields.format,
    autoRounds: fields.autoRounds,
    ...(fields.accelerated ? { accelerated: true } : {}),
    ...(fields.format === "swiss" && fields.splitRating != null ? { splitRating: fields.splitRating } : {}),
    startsAt: fields.startsAt,
    checkinOpensAt: fields.checkinOpensAt,
    checkinClosesAt: fields.checkinClosesAt,
    location: fields.location,
    address: fields.address,
    rounds: fields.format === "casual" ? null : fields.rounds,
    timeControl: { minutes: fields.minutes, increment: fields.increment },
    spaces: fields.spaces,
    spacesGraceMinutes: fields.spacesGraceMinutes,
    ...(fields.format === "casual" ? { boards: fields.boards } : {}),
    seasonId: fields.format === "casual" ? null : fields.seasonId,
    leagueId,
  };
}

/** Like the guarded updates: a write goes through only if the game is still as the screen saw it. */
function stillAsSeen(board: DemoBoard, seen: SeenGame) {
  if (board.status !== seen.status || board.result !== seen.result) throw new StaleError();
}

/** `setNight` moves the demo's own night as the demo bar does. */
export function demoOrganize(
  store: DemoStore,
  tonight: DemoTonight,
  setNight: (night: DemoNight) => void,
  nextRound: NextRoundByItself,
): OrganizerStore {
  const { pause, delayMs, nameOf } = store;
  const { setBoard, tonightsBoard } = tonight;

  /**
   * Like the policies: only an organizer or an admin changes a night, a season or a result. The
   * refusal carries the database's code for one, so the screen can ask why.
   */
  function staffOnly() {
    if (!store.viewerCanOrganize()) throw Object.assign(new Error("Only an organizer or an admin can do this."), { code: "42501" });
  }

  /** An organizer's action on a game, as the audit log would record it: by the viewer, now. */
  const byViewer = (action: SettledAction) => ({ action, by: store.viewerId() ?? "", at: new Date().toISOString() });

  /** The board's changes with one more: its result from what it was to `after`, now, as the audit log keeps it. */
  const movedTo = (board: DemoBoard, after: { result: DemoBoard["result"]; status: DemoBoard["status"] }) => [
    ...(board.staffMoves ?? []),
    { at: new Date().toISOString(), before: { result: board.result, status: board.status }, after },
  ];

  /** A season's league, as the database keeps it: the demo's two, and the ones made here. */
  function leagueOfSeason(seasonId: string): string | null {
    if (seasonId === DEMO_SEASON_ID) return store.state.seasonEdits.leagueId ?? DEMO_LEAGUE_ID;
    if (seasonId === DEMO_KIDS_SEASON_ID) return store.state.kidsSeasonEdits.leagueId ?? DEMO_KIDS_LEAGUE_ID;
    return store.state.madeSeasons.find((season) => season.id === seasonId)?.leagueId ?? null;
  }

  /**
   * A night's league as the database puts it: its season's, else the one given,
   * else the only league while there is only one.
   */
  function leagueOfNight(fields: Parameters<OrganizerStore["createNight"]>[0]): string | null {
    const seasonId = fields.format === "casual" ? null : fields.seasonId;
    if (seasonId) return leagueOfSeason(seasonId);
    return fields.leagueId;
  }

  /** The refusal the database gives a season with nights moved to another league. */
  function keepsItsLeague(seasonId: string, name: string, leagueId: string) {
    const before = leagueOfSeason(seasonId);
    const hasNights = seasonId === DEMO_SEASON_ID || store.state.madeNights.some((night) => night.seasonId === seasonId);
    if (before !== null && before !== leagueId && hasNights) {
      throw Object.assign(new Error(`${name} has nights already, so it stays in its league. Make a new season in the other league instead.`), { code: "FSN01" });
    }
  }

  /** Every night the organizer can see: tonight's, the ones made here, and the season's past nights. */
  function organizerNights(): OrganizerNight[] {
    const now = new Date();
    const own = tonight.demoNightNow(now);
    const nights: OrganizerNight[] = [
      // Tonight is a night of the Ladder season once the demo bar makes it a Ladder night.
      ...(own ? [{ ...store.asSeen(own), seasonId: tonight.isLadder() ? DEMO_LADDER_SEASON_ID : DEMO_SEASON_ID }] : []),
      ...store.state.madeNights,
      ...demoPastNights(now).map(({ night }) => ({ ...night, seasonId: DEMO_SEASON_ID, leagueId: DEMO_LEAGUE_ID })),
    ];
    return nights.sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  }

  /**
   * How many came to each night, as the database's computed fields count them: tonight's
   * from its room as the strip has it, a past night's from its final table. Nobody can come to a
   * night made here: the demo runs only its own.
   */
  function countsOf(night: OrganizerNight): NightCounts {
    if (night.id === DEMO_NIGHT_ID) {
      const room = tonight.attendeesNow();
      return {
        coming: room.filter((person) => person.signedUp || person.checkedIn).length,
        here: room.filter((person) => person.checkedIn).length,
        played: store.state.closedResults?.length ?? 0,
      };
    }
    const past = demoPastNights(new Date()).find((candidate) => candidate.night.id === night.id);
    const played = past?.results.length ?? 0;
    return { coming: played, here: played, played };
  }

  return {
    async loadNights() {
      await pause(delayMs / 2);
      // In the same answer as the nights, as the real store has them.
      return organizerNights().map((night) => ({ ...night, counts: countsOf(night) }));
    },
    async loadNight(id) {
      await pause(delayMs / 2);
      return organizerNights().find((night) => night.id === id) ?? null;
    },
    async createNight(fields) {
      await pause(delayMs);
      staffOnly();
      const { madeNights } = store.state;
      const id = `demo-made-night-${madeNights.length + 1}`;
      store.change({ madeNights: [...madeNights, madeNight(id, fields, "draft", leagueOfNight(fields))] }, false);
      return id;
    },
    async updateNight(id, fields) {
      await pause(delayMs);
      staffOnly();
      // As the guarded update does: a closed or cancelled night is not changed.
      const status = organizerNights().find((night) => night.id === id)?.status;
      if (status === "closed" || status === "cancelled") throw new StaleError();
      if (id === DEMO_NIGHT_ID) {
        // The demo bar moves the demo's own night through its evening, so its times stay the bar's.
        // A new place asks again whoever said they can't make it, as the database does.
        // A new address is a new place; a new venue name is one only with no address.
        const before = tonight.demoNightNow(new Date());
        const addressBefore = before?.address ?? null;
        const askAgain =
          addressBefore !== (fields.address ?? null) ||
          (addressBefore === null && fields.address === null && (before?.location ?? null) !== (fields.location ?? null));
        store.change(
          {
            ...(askAgain ? { notComing: [] } : {}),
            nightEdits: {
              name: fields.name,
              location: fields.location,
              address: fields.address,
              // A night's kind is fixed once a round is paired, as the database holds it.
              ...(store.state.rounds.length === 0 ? { format: fields.format } : {}),
              rounds: fields.format === "casual" ? null : fields.rounds,
              timeControl: { minutes: fields.minutes, increment: fields.increment },
              spaces: fields.spaces,
              // How long the night holds its spaces after the start.
              spacesGraceMinutes: fields.spacesGraceMinutes,
              autoRounds: fields.autoRounds,
              // Accelerated pairings, which the demo pairs its night with.
              accelerated: fields.accelerated,
              // shortcut: the demo takes a board count only before the start, as its bar does; the database
              // takes one at any time and settles the room. Upgrade if the demo is to show that.
              ...(store.state.rounds.length === 0 ? { boards: fields.format === "casual" ? fields.boards : null } : {}),
              // Rating sections, fixed once round 1 is paired, as the database holds them.
              ...demoSplit(store.state.rounds.length === 0 ? (fields.format === "swiss" ? (fields.splitRating ?? null) : null) : (store.state.nightEdits.splitRating ?? null)),
            },
          },
          false,
        );
        // A limit raised or cleared moves the waitlist into the room it made.
        tonight.fillSpaces(new Date());
      } else {
        const { madeNights } = store.state;
        const night = madeNights.find((candidate) => candidate.id === id);
        if (!night) throw new Error("No such meetup.");
        store.change({ madeNights: madeNights.map((n) => (n === night ? madeNight(id, fields, night.status, leagueOfNight(fields)) : n)) }, false);
      }
      store.nightChanged();
    },
    async deleteDraft(id) {
      await pause(delayMs);
      staffOnly();
      // Only a night made here can be a draft: the demo's own night is always open or further on.
      const made = store.state.madeNights.find((night) => night.id === id);
      if (!made || made.status !== "draft") throw new StaleError();
      store.change({ madeNights: store.state.madeNights.filter((night) => night.id !== id) }, false);
      store.nightChanged();
    },
    async setNightStatus(id, status) {
      await pause(delayMs);
      staffOnly();
      if (id === DEMO_NIGHT_ID) {
        // The demo's own night: cancelling and reopening it are the demo bar's "Night cancelled" and "Open".
        if (status === "cancelled" && store.state.night !== "cancelled") setNight("cancelled");
        else if (status === "open" && store.state.night === "cancelled") setNight("open");
        else throw new StaleError();
        return;
      }
      const { madeNights } = store.state;
      const made = madeNights.find((night) => night.id === id);
      if (!made) throw new Error("No such meetup.");
      // As the guarded update does: open a draft or a cancelled night; cancel an open one.
      const from = status === "open" ? ["draft", "cancelled"] : ["open"];
      if (!from.includes(made.status)) throw new StaleError();
      store.change({ madeNights: madeNights.map((night) => (night.id === id ? { ...night, status } : night)) }, false);
      store.nightChanged();
    },
    async createSeason(fields) {
      await pause(delayMs);
      staffOnly();
      const { madeSeasons } = store.state;
      const id = `demo-made-season-${madeSeasons.length + 1}`;
      // The demo has two leagues, so none named is the club's, which the form offers first.
      const season: Season = { id, ...fields, format: fields.format ?? "swiss", leagueId: fields.leagueId ?? DEMO_LEAGUE_ID, scoringRule: "per_game" };
      store.change({ madeSeasons: [...madeSeasons, season] }, false);
      return id;
    },
    async updateSeason(id, fields) {
      await pause(delayMs);
      staffOnly();
      const { madeSeasons } = store.state;
      // None named keeps the season's league, as the database does.
      const { leagueId, ...rest } = fields;
      const change = leagueId ? { ...rest, leagueId } : rest;
      if (leagueId) keepsItsLeague(id, madeSeasons.find((season) => season.id === id)?.name ?? store.state.seasonEdits.name ?? "Season 1", leagueId);
      if (id === DEMO_SEASON_ID) store.change({ seasonEdits: change }, false);
      else if (id === DEMO_KIDS_SEASON_ID) store.change({ kidsSeasonEdits: change }, false);
      else if (madeSeasons.some((season) => season.id === id)) {
        store.change({ madeSeasons: madeSeasons.map((season) => (season.id === id ? { ...season, ...change } : season)) }, false);
      } else throw new Error("No such season.");
    },
    async bannedAmong(userIds) {
      await pause(delayMs / 4);
      staffOnly();
      return new Set(userIds.filter((userId) => store.banOf(userId) !== null));
    },
    // As night_unanswered() counts them: members with a saved profile, not
    // banned, who have neither said they're coming (a space or the waitlist), nor checked in, nor
    // said they can't make it. Nobody has said anything about a night made here.
    async unanswered(eventId) {
      await pause(delayMs / 4);
      staffOnly();
      const own = eventId === DEMO_NIGHT_ID;
      const said = new Set(
        own
          ? [
              ...tonight
                .attendeesNow()
                .filter((person) => person.signedUp || person.checkedIn)
                .map((person) => person.userId),
              ...store.state.waitlist,
              ...store.state.notComing,
            ]
          : [],
      );
      return everyone(store).filter((person) => !said.has(person.userId) && store.banOf(person.userId) === null).length;
    },
    async findMembers(query) {
      await pause(delayMs / 2);
      const wanted = query.trim().toLowerCase();
      const ratings = clubRatings(store, new Date());
      return everyone(store)
        .filter((person) => person.displayName.toLowerCase().includes(wanted))
        .sort((a, b) => a.displayName.localeCompare(b.displayName))
        .slice(0, 20)
        .map((person): Member => ({ ...person, ...ratingShown(store, ratings, person.userId) }));
    },
    async setResult(gameId, result, seen) {
      await pause(delayMs);
      staffOnly();
      const { round, board } = tonightsBoard(gameId);
      stillAsSeen(board, seen);
      // As the database does: a result set over another, or made final, settles any
      // dispute on it. It is kept for the Undo, which puts it back.
      const settles = board.status !== "final" || board.result !== result;
      // The result that finishes a round pairs the next in the same request.
      const before = nextRound.readyNow();
      setBoard(round, board.board, {
        result,
        status: "final",
        // And a no-show claim still open on it is rejected.
        ...(settles ? { claim: null } : {}),
        settled: byViewer({ kind: "result", result }),
        staffMoves: movedTo(board, { result, status: "final" }),
        ...(settles
          ? {
              disputedBy: null,
              disputedAs: null,
              settledDispute: board.disputedBy ? { by: board.disputedBy, as: board.disputedAs } : null,
            }
          : {}),
      });
      nextRound.pairWhatIsReady(before);
      store.nightChanged();
    },
    // A casual night, as pair_casual_night() pairs it, with the same rules code.
    async pairCasualNight(eventId) {
      await pause(delayMs);
      staffOnly();
      const night = tonight.demoNightNow(new Date());
      if (eventId !== DEMO_NIGHT_ID || night?.format !== "casual" || store.state.closedResults) throw new StaleError();
      tonight.pairCasualStart();
      store.nightChanged();
    },
    async closeCasualNight(eventId) {
      await pause(delayMs);
      staffOnly();
      if (eventId !== DEMO_NIGHT_ID || store.state.closedResults) return;
      // Every game and every wait ends at a meetup that keeps finding games.
      tonight.closeRoomNow();
      // No table: closed with no results, as close_casual_night() writes none.
      store.change({ closedResults: [] }, false);
      store.nightChanged();
    },
    // An organizer's taps at a meetup that keeps finding games, with the same rules code.
    async roomTap(eventId, tap) {
      await pause(delayMs);
      staffOnly();
      if (eventId !== DEMO_NIGHT_ID) throw new StaleError();
      const made = tonight.organizerTap(store.viewerId() ?? "", tap, new Date());
      store.nightChanged();
      return made;
    },
    async takeBackRoomTap(eventId, tapId) {
      await pause(delayMs);
      staffOnly();
      if (eventId !== DEMO_NIGHT_ID) throw new StaleError();
      try {
        tonight.takeBackTap(store.viewerId() ?? "", tapId, new Date());
      } catch (error) {
        // Too late, or the room moved on: as the database refuses it (FSK03, FSK05).
        throw error instanceof RoomTapRefusedError && error.code !== "42501" ? new StaleError() : error;
      }
      store.nightChanged();
    },
    // "Hold": the next round waits for the organizer.
    async holdNextRound(eventId, held, section) {
      await pause(delayMs);
      staffOnly();
      if (eventId !== DEMO_NIGHT_ID) throw new StaleError();
      // A section's own hold, on a night in sections, as hold_section_round() keeps it.
      if (section !== undefined) {
        const others = (store.state.nightEdits.heldSections ?? []).filter((number) => number !== section);
        store.change({ nightEdits: { ...store.state.nightEdits, heldSections: held ? [...others, section].sort() : others } }, false);
      } else {
        store.change({ nightEdits: { ...store.state.nightEdits, nextRoundHeld: held } }, false);
      }
      store.nightChanged();
    },
    async settleDispute(gameId) {
      await pause(delayMs);
      staffOnly();
      const { round, board } = tonightsBoard(gameId);
      // As settle_dispute() does: the result stays as it is, and the dispute is retired. Settled on
      // another phone already is nothing to do.
      if (!board.disputedBy && board.status !== "flagged") return;
      const before = nextRound.readyNow();
      setBoard(round, board.board, {
        disputedBy: null,
        disputedAs: null,
        settledDispute: null,
        ...(board.status === "flagged" ? { status: "final" as const } : {}),
        ...(board.result !== null ? { settled: byViewer({ kind: "result", result: board.result }) } : {}),
      });
      nextRound.pairWhatIsReady(before);
      store.nightChanged();
    },
    async reopenGame(gameId, seen) {
      await pause(delayMs);
      staffOnly();
      const { round, board } = tonightsBoard(gameId);
      stillAsSeen(board, seen);
      // As the database does: the report, confirmation and dispute are retired, so they can report again.
      setBoard(round, board.board, {
        result: null,
        status: "pending",
        reportedBy: null,
        disputedAs: null,
        disputedBy: null,
        settledDispute: null,
        settled: byViewer({ kind: "reopened" }),
        staffMoves: movedTo(board, { result: null, status: "pending" }),
      });
      store.nightChanged();
    },
    async restoreReport(gameId, result) {
      await pause(delayMs);
      staffOnly();
      const { round, board } = tonightsBoard(gameId);
      // As restore_report() does: only the viewer's own result of
      // less than a minute ago, still standing, on an open night, on a report that is still there.
      // Who reported and when stay on the board under a result, so the report's result comes back,
      // from the move the result made, final, and disputed again if it was.
      const last = board.staffMoves?.at(-1);
      const before = last?.before;
      const putBack =
        !store.state.closedResults &&
        board.status === "final" &&
        board.result === result &&
        board.reportedBy !== null &&
        board.settled?.action.kind === "result" &&
        board.settled.by === store.viewerId() &&
        last !== undefined &&
        last.after.status === "final" &&
        last.after.result === result &&
        Date.now() - Date.parse(last.at) < 60_000 &&
        before !== undefined &&
        before.result !== null;
      if (!putBack) throw new StaleError();
      const dispute = board.settledDispute ?? null;
      const ready = nextRound.readyNow();
      setBoard(round, board.board, {
        result: before.result,
        status: "final",
        settled: byViewer({ kind: "restored" }),
        staffMoves: movedTo(board, { result: before.result, status: "final" }),
        settledDispute: null,
        ...(dispute ? { disputedBy: dispute.by, disputedAs: dispute.as } : {}),
      });
      nextRound.pairWhatIsReady(ready);
      store.nightChanged();
    },
    async settleClaim(claimId, upheld) {
      await pause(delayMs);
      staffOnly();
      for (const round of store.state.rounds) {
        const board = round.boards.find((candidate) => candidate.claim?.id === claimId);
        if (!board?.claim) continue;
        const absentIsWhite = board.claim.absentUserId === board.white;
        const forfeit = absentIsWhite ? ("-/+" as const) : ("+/-" as const);
        const before = nextRound.readyNow();
        setBoard(round, board.board, {
          ...(upheld ? { result: forfeit, status: "final" as const, staffMoves: movedTo(board, { result: forfeit, status: "final" }) } : {}),
          claim: null,
          settled: byViewer({ kind: "claim", upheld }),
        });
        // As the database does: an upheld no-show checks the absent player out.
        if (upheld) tonight.attend(board.claim.absentUserId, { checkedIn: false });
        nextRound.pairWhatIsReady(before);
        store.nightChanged();
        return;
      }
      // Settled on another phone already, as the guarded update would find.
      throw new StaleError();
    },
    // As swap_players() does: the latest round of the open night, paired as a Swiss,
    // two boards nobody has played on and no bye, each player still where the screen saw them. Each
    // takes the other's seat; the two players of one board swap colours.
    async swapPlayers(first, second) {
      await pause(delayMs);
      staffOnly();
      if (first.userId === second.userId) throw new StaleError();
      const a = tonightsBoard(first.gameId);
      const b = tonightsBoard(second.gameId);
      const latest = store.state.rounds.at(-1);
      const untouched = (board: DemoBoard) =>
        board.black !== null && board.status === "pending" && board.result === null && board.claim === null && board.reportedBy === null;
      const seated = (board: DemoBoard, userId: string) => board.white === userId || board.black === userId;
      if (
        store.state.closedResults ||
        a.round !== latest ||
        b.round !== latest ||
        latest.pairing !== "swiss" ||
        !untouched(a.board) ||
        !untouched(b.board) ||
        !seated(a.board, first.userId) ||
        !seated(b.board, second.userId)
      ) {
        throw new StaleError();
      }
      if (a.board.board === b.board.board) {
        setBoard(latest.number, a.board.board, { white: a.board.black!, black: a.board.white });
      } else {
        const swap = (id: string) => (id === first.userId ? second.userId : id === second.userId ? first.userId : id);
        setBoard(latest.number, a.board.board, { white: swap(a.board.white), black: swap(a.board.black!) });
        setBoard(latest.number, b.board.board, { white: swap(b.board.white), black: swap(b.board.black!) });
      }
      store.nightChanged();
    },
    // As move_up() does: a waiting player gets a space now, before the release, ahead of the
    // line and over the limit if need be. Someone no longer waiting is a change from another phone.
    async moveUp(eventId, userId) {
      await pause(delayMs);
      staffOnly();
      const spaces = eventId === DEMO_NIGHT_ID ? tonight.spacesNow(new Date()) : null;
      const at = spaces?.waiting.findIndex((person) => person.userId === userId) ?? -1;
      if (!spaces || at === -1) throw new StaleError();
      if (spaces.released) throw new Error("The night has started: check them in instead.");
      tonight.moveIn(userId);
      store.nightChanged();
      return { overTheLimit: spaces.taken >= spaces.limit, waitingAhead: at };
    },
    // As the policies and the name rule do: an organizer or an admin renames
    // anyone but onto a member's name, and the player's own next save takes its place.
    async renamePlayer(userId, name) {
      await pause(delayMs);
      staffOnly();
      if (everyone(store).some((person) => person.userId !== userId && sameName(person.displayName, name))) throw new NameTakenError();
      store.change({ nameEdits: { ...store.state.nameEdits, [userId]: name } }, personById(userId) !== undefined);
      store.nightChanged();
    },
    // The role as the demo has it now, which the demo bar can take away while a screen is open.
    async stillOrganizer() {
      await pause(delayMs / 4);
      return store.viewerCanOrganize();
    },
    // By the came-back board's rules, from the same nights the demo's board reads.
    async firstNights(night) {
      await pause(delayMs / 2);
      staffOnly();
      const board = demoBoard(store, tonight, new Date());
      return new Set(board.firstTimers.filter((player) => player.eventId === night.id).map((player) => player.userId));
    },
    async loadSettled(gameIds) {
      await pause(delayMs / 2);
      staffOnly();
      const wanted = new Set(gameIds);
      const found = new Map<string, Settled>();
      for (const round of store.state.rounds) {
        for (const board of round.boards) {
          const gameId = demoGameId(round.number, board.board, round.section);
          if (board.settled && wanted.has(gameId)) found.set(gameId, { gameId, ...board.settled, by: nameOf(board.settled.by) });
        }
      }
      return found;
    },
  };
}
