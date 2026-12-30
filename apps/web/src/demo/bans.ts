// Bans and concerns in the demo, by the same rules as the database: only an
// admin reads or writes a ban, only a player can be banned, one at a time; a ban takes the player's
// places tonight away; organizers flag a concern that only admins read. Made up, like the rest.
import { BanChangedError, inForce, type Ban, type BanStore, type Concern } from "../bans/bans";
import { clubDate } from "../events/events";
import { clubTimeToIso } from "../organize/organize";
import { PEOPLE, personById } from "./personas";
import { withoutRemoval, type DemoStore } from "./store";

/** A ban as the demo keeps it, as the database does: by id. */
export interface DemoBan {
  id: string;
  playerId: string;
  byId: string;
  reason: string;
  rule: string | null;
  startsAt: string;
  endsAt: string | null;
  liftedAt: string | null;
  liftedById: string | null;
}

export interface DemoConcern {
  id: string;
  playerId: string;
  byId: string;
  note: string;
  at: string;
}

// Two of the season's earlier guests (demo-night.ts), who are not coming tonight.
/** Desmond Hale, banned a week ago for 30 days: what the Banned group on People shows. */
export const DEMO_BANNED = "a0000000-0000-4000-8000-000000000108";
/** Reuben Marsh, banned once before, with a concern flagged since: what the ban sheet shows. */
export const DEMO_FLAGGED = "a0000000-0000-4000-8000-000000000110";

const DAY = 86_400_000;

/** The start of the day `days` from `now`, on the club's clock: when a ban until then ends. */
function dayStart(now: Date, days: number): string {
  const [year = 0, month = 1, day = 1] = clubDate(now).split("-").map(Number);
  return clubTimeToIso(new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10), "00:00");
}

/** The demo's bans before anyone touches it, dated from when it starts. */
export function startingBans(now: Date): DemoBan[] {
  const at = now.getTime();
  return [
    {
      id: "d0000000-0000-4000-8000-0000000000b1",
      playerId: DEMO_BANNED,
      byId: PEOPLE.admin.id,
      reason: "Kept coaching the game on the next board after Priya asked him to stop, twice in one night.",
      rule: "no-coaching",
      startsAt: new Date(at - 6 * DAY).toISOString(),
      endsAt: dayStart(now, 24),
      liftedAt: null,
      liftedById: null,
    },
    {
      id: "d0000000-0000-4000-8000-0000000000b2",
      playerId: DEMO_FLAGGED,
      byId: PEOPLE.admin.id,
      reason: "Argued with the bar's staff about the music and wouldn't let it go.",
      rule: "venue-staff",
      startsAt: new Date(at - 75 * DAY).toISOString(),
      endsAt: dayStart(new Date(at - 75 * DAY), 14),
      liftedAt: null,
      liftedById: null,
    },
  ];
}

export function startingConcerns(now: Date): DemoConcern[] {
  return [
    {
      id: "d0000000-0000-4000-8000-0000000000c1",
      playerId: DEMO_FLAGGED,
      byId: PEOPLE.organizer.id,
      note: "Talked over his opponent's moves all night. I asked him once to keep it down and he laughed it off.",
      at: new Date(now.getTime() - 5 * DAY).toISOString(),
    },
  ];
}

/** The ban in force on someone now, if any. */
export function demoBanOf(bans: readonly DemoBan[], userId: string, now: Date): DemoBan | null {
  return bans.find((ban) => ban.playerId === userId && inForce(ban, now)) ?? null;
}

/** Bans and concerns, as an admin reads them and as an organizer flags one. */
export function demoBans(
  store: DemoStore,
  roleOf: (userId: string) => string,
  /** What a ban takes from tonight (the demo's night): sign-up, waitlist place, check-in, byes. */
  takeTonight: (userId: string, now: Date) => void = () => {},
): BanStore {
  const { pause, delayMs, nameOf } = store;
  const named = (userId: string) => ({ userId, displayName: nameOf(userId) });
  const adminsOnly = () => {
    if (!store.viewerIsAdmin()) throw new Error("Only an admin can see or change a ban.");
  };

  return {
    async loadBans() {
      await pause(delayMs / 2);
      adminsOnly();
      return [...store.state.bans]
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
        .map(
          (ban): Ban => ({
            id: ban.id,
            player: named(ban.playerId),
            by: named(ban.byId),
            reason: ban.reason,
            rule: ban.rule,
            startsAt: ban.startsAt,
            endsAt: ban.endsAt,
            liftedAt: ban.liftedAt,
            liftedBy: ban.liftedById ? named(ban.liftedById) : null,
          }),
        );
    },
    async loadConcerns() {
      await pause(delayMs / 2);
      adminsOnly();
      return [...store.state.concerns]
        .sort((a, b) => b.at.localeCompare(a.at))
        .map((concern): Concern => ({ id: concern.id, player: named(concern.playerId), by: named(concern.byId), note: concern.note, at: concern.at }));
    },
    async ban({ userId, endsAt, reason, rule }) {
      await pause(delayMs);
      adminsOnly();
      const now = new Date();
      if (roleOf(userId) !== "player" || demoBanOf(store.state.bans, userId, now)) throw new BanChangedError();
      const ban: DemoBan = {
        id: crypto.randomUUID(),
        playerId: userId,
        byId: store.viewerId() ?? PEOPLE.admin.id,
        reason: reason.trim(),
        rule,
        startsAt: now.toISOString(),
        endsAt,
        liftedAt: null,
        liftedById: null,
      };
      store.change(
        // As in the database: a ban cancels a removal the player had asked for.
        { bans: [ban, ...store.state.bans], removals: withoutRemoval(store.state.removals, userId) },
        // A persona's session says whether they are suspended.
        personById(userId) !== undefined,
      );
      // As in the database: their place tonight goes, so it can go to someone else.
      takeTonight(userId, now);
      store.nightChanged();
    },
    async lift(banId) {
      await pause(delayMs);
      adminsOnly();
      const now = new Date();
      const ban = store.state.bans.find((candidate) => candidate.id === banId);
      if (!ban || !inForce(ban, now)) throw new BanChangedError();
      store.change(
        {
          bans: store.state.bans.map((candidate) =>
            candidate.id === banId ? { ...candidate, liftedAt: now.toISOString(), liftedById: store.viewerId() } : candidate,
          ),
        },
        personById(ban.playerId) !== undefined,
      );
    },
    async raiseConcern(userId, note) {
      await pause(delayMs);
      if (!store.viewerCanOrganize()) throw new Error("Only an organizer or an admin can flag a concern.");
      const concern: DemoConcern = {
        id: crypto.randomUUID(),
        playerId: userId,
        byId: store.viewerId() ?? PEOPLE.organizer.id,
        note: note.trim(),
        at: new Date().toISOString(),
      };
      store.change({ concerns: [concern, ...store.state.concerns] }, false);
    },
  };
}
