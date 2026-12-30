// What the demo keeps (see demo.ts): one state for the whole tab, saved to the tab's storage on
// every change, and the listeners told about it. The fake services all read and write this.
import type { Session } from "../auth/auth";
import type { CasualRoom } from "@fscc/rules";
import type { HeardSource } from "../came-back/heard";
import { canOrganize, isAdmin, type Role } from "../auth/roles";
import type { ByeRequest, Night } from "../events/events";
import type { Season } from "../events/season";
import type { League, LeagueFields } from "../leagues/leagues";
import type { NightResult } from "../functions/functions";
import type { OrganizerNight } from "../organize/organize";
import type { RoleChange } from "../people/people";
import type { Profile } from "../profile/profile";
import { TERMS_VERSION } from "../terms/terms";
import { demoBanOf, startingBans, startingConcerns, type DemoBan, type DemoConcern } from "./bans";
import { DEMO_WAITLIST, demoName, seedGaveRating, upgradeRound, type DemoNight, type DemoRound } from "./demo-night";
import type { DemoLadderNight } from "./ladder";
import { PEOPLE, personById, type DemoPerson, type Person } from "./personas";

/** What the demo keeps. The demo bar's round controls and the opponent are worked out from it, never stored. */
export interface Saved {
  signedInAs: DemoPerson | null;
  /** Whether the pretend Auth server has Google switched on. */
  googleOn: boolean;
  /** The address a sign-in link was last asked for, until someone "opens" it or types its code. */
  linkWaitingFor: string | null;
  /** The code in that pretend email. The demo bar shows it, as the email would. */
  codeWaiting: string | null;
  /** Where the made-up night is in its evening. */
  night: DemoNight;
  profiles: Partial<Record<string, Profile>>;
  emails: Partial<Record<string, string>>;
  /**
   * The version of the rules and terms each persona agreed to in the demo, or null when the
   * demo bar asked them again. A persona not in it has agreed to this one if it starts confirmed.
   */
  agreements: Partial<Record<string, number | null>>;
  /** What the people the demo has been looked at as have done about the night. */
  attendance: Partial<Record<string, { signedUp?: boolean; checkedIn?: boolean; movedIn?: boolean }>>;
  /** Who waits for a space on the demo's night, first in line first. */
  waitlist: string[];
  /** The personas who counted in for the next night from the end-of-night card. */
  nextNightIn: string[];
  /** Who signed up for a whole season, by season id, first to sign up first. */
  seasonSignUps: Partial<Record<string, string[]>>;
  /** A persona's calendar feed secret once they made a new address, by user id. */
  feedTokens: Partial<Record<string, string>>;
  /**
   * Who said they can't make it to the demo's night, as event_declines keeps it:
   * until they say they're coming, are checked in, or the night's place changes.
   */
  notComing: string[];
  /** The rounds an organizer has paired tonight. Moving the night with the demo bar starts it afresh. */
  /**
   * A social meetup that keeps finding games: its room, from the start on. The games
   * that are on are kept in `rounds` too, as its one round, which is what says the meetup has started:
   * a room left over from an earlier start counts for nothing.
   */
  room: CasualRoom | null;
  rounds: DemoRound[];
  /** Requested byes asked for tonight, kept as the database keeps them: after their round is paired too. */
  byeRequests: ByeRequest[];
  /** The night's table once an organizer has closed it; null while it is open. */
  closedResults: NightResult[] | null;
  /** Tonight as a Ladder night: its quads once seated, and what closing it answered. Null for none. */
  ladderNight: DemoLadderNight | null;
  /** Nights an organizer has made in the demo. */
  madeNights: OrganizerNight[];
  /** Seasons an organizer has made in the demo. */
  madeSeasons: Season[];
  /** What an organizer changed about the demo's own night: its name, place, rounds and time control. */
  nightEdits: Partial<Pick<Night, "name" | "location" | "address" | "rounds" | "timeControl" | "spaces" | "spacesGraceMinutes" | "format" | "autoRounds" | "accelerated" | "splitRating" | "nextRoundHeld" | "heldSections" | "boards">>;
  /** What an organizer changed about the demo's own season. */
  seasonEdits: Partial<Pick<Season, "name" | "startsOn" | "endsOn" | "leagueId">>;
  /** What an organizer changed about the kids' league's season. */
  kidsSeasonEdits: Partial<Pick<Season, "name" | "startsOn" | "endsOn" | "leagueId">>;
  /** Leagues an organizer has made in the demo, with who runs each. */
  madeLeagues: (League & { organizers: string[] })[];
  /** What an organizer changed about the demo's own two leagues, by id. */
  leagueEdits: Partial<Record<string, Partial<LeagueFields>>>;
  /** Roles an admin has changed in the demo, by user id. */
  roleEdits: Partial<Record<string, Role>>;
  /** Names an organizer gave at the table, by user id, until the player saves their own profile. */
  nameEdits: Partial<Record<string, string>>;
  /** What the admin screen's audit log shows: the demo's role changes, newest first. */
  roleChanges: RoleChange[];
  /** How the personas who signed up in the demo said they heard about the club, if they did. */
  heard: Partial<Record<string, HeardSource>>;
  /** Every ban the demo keeps, dated from when the demo started; newest first. */
  bans: DemoBan[];
  /** The concerns organizers have flagged for the admins. */
  concerns: DemoConcern[];
  /** The accounts whose own player asked for them to be deleted, by user id: when each would go. */
  removals: Partial<Record<string, string>>;
}

/** Takes an account off the demo's list for removal: kept by its player, or cancelled by a ban or a role as in the database. */
export function withoutRemoval(removals: Saved["removals"], userId: string): Saved["removals"] {
  const kept = { ...removals };
  delete kept[userId];
  return kept;
}

const KEY = "fscc-demo";
const fresh = (): Saved => ({
  signedInAs: null,
  googleOn: true,
  linkWaitingFor: null,
  codeWaiting: null,
  night: "open",
  profiles: {},
  emails: {},
  agreements: {},
  attendance: {},
  waitlist: [...DEMO_WAITLIST],
  nextNightIn: [],
  seasonSignUps: {},
  feedTokens: {},
  notComing: [],
  rounds: [],
  room: null,
  byeRequests: [],
  closedResults: null,
  ladderNight: null,
  madeNights: [],
  madeSeasons: [],
  nightEdits: {},
  seasonEdits: {},
  kidsSeasonEdits: {},
  madeLeagues: [],
  leagueEdits: {},
  roleEdits: {},
  nameEdits: {},
  roleChanges: [],
  heard: {},
  bans: startingBans(new Date()),
  concerns: startingConcerns(new Date()),
  removals: {},
});

export type DemoStorage = Pick<globalThis.Storage, "getItem" | "setItem">;

export interface DemoStore {
  /** The state as it is. Replace it through change(), which saves it and tells the listeners. */
  state: Saved;
  /** Whether the opponent will beat the viewer's next report. A moment's setting: not kept. */
  racing: boolean;
  /** Goes up by one on every change(), so a reader can tell whether what it worked out is stale. */
  readonly version: number;
  /** Long enough to see "Sending" and "Saving" on the buttons, as on a real connection. */
  pause: (ms: number) => Promise<void>;
  readonly delayMs: number;
  change: (next: Partial<Saved>, tellSession: boolean) => void;
  readonly sessionListeners: Set<(session: Session | null) => void>;
  readonly stateListeners: Set<() => void>;
  /** The night, and who is coming, changed: the screens that show it read it again. */
  readonly nightListeners: Set<() => void>;
  nightChanged: () => void;
  session: () => Session | null;
  profileOf: (person: Person) => Profile;
  rolesOf: (person: Person) => Role[];
  confirmedOf: (person: Person) => boolean;
  /** The version of the rules and terms a persona agreed to, or null for none. */
  termsOf: (person: Person) => number | null;
  /** The ban in force on someone now, or null. */
  banOf: (userId: string) => DemoBan | null;
  /** The persona the demo is looked at as, or null when signed out. */
  viewer: () => Person | null;
  viewerId: () => string | null;
  /** Whether the person looking at the demo is an organizer or an admin. */
  viewerCanOrganize: () => boolean;
  viewerIsAdmin: () => boolean;
  /** Anyone's name: a persona's as their profile has it, or the seed's. */
  nameOf: (id: string) => string;
  /** Whether someone gave a rating of their own, as the seed and the personas' profiles have it. */
  ratingGivenOf: (id: string) => boolean;
  /** Whether someone hid their rating: a persona whose profile says so. Nobody in the seed does. */
  ratingHiddenOf: (id: string) => boolean;
  /** The night as the functions see it: closed once an organizer has closed it. */
  asSeen: (night: Night) => Night;
}

export function demoStore(storage: DemoStorage, delayMs: number): DemoStore {
  let state: Saved = fresh();
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? "{}") as Partial<Saved>;
    state = { ...fresh(), ...saved, rounds: (saved.rounds ?? []).map(upgradeRound) };
  } catch {
    // Unreadable leftovers from an older demo: start again.
  }
  let version = 0;

  // A profile saved by an older demo has no switch yet: it keeps the persona's. A name an
  // organizer gave at the table is on top, until the player saves their own profile again.
  const profileOf = (person: Person): Profile => {
    const saved = store.state.profiles[person.id];
    const profile = saved ? { ...person.profile, ...saved } : person.profile;
    const named = store.state.nameEdits[person.id];
    return named === undefined ? profile : { ...profile, displayName: named };
  };
  // A persona's role is the one an admin last gave it in the demo, or the one it starts with.
  const rolesOf = (person: Person): Role[] => {
    const edited = store.state.roleEdits[person.id];
    return edited ? [edited] : person.roles;
  };
  // As in the database: a profile is confirmed by the player's own first save.
  const confirmedOf = (person: Person) => person.confirmed || store.state.profiles[person.id] !== undefined;
  // As in the database: agreed in the first save, or, for the people the seed has, already.
  const termsOf = (person: Person): number | null => {
    const agreed = store.state.agreements[person.id];
    if (agreed !== undefined) return agreed;
    return person.confirmed ? TERMS_VERSION : null;
  };
  const viewer = () => (store.state.signedInAs ? PEOPLE[store.state.signedInAs] : null);
  const viewerRoles = (): Role[] => {
    const person = viewer();
    return person ? rolesOf(person) : [];
  };

  const store: DemoStore = {
    get state() {
      return state;
    },
    set state(next) {
      state = next;
    },
    racing: false,
    get version() {
      return version;
    },
    pause: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    delayMs,
    change(next, tellSession) {
      state = { ...state, ...next };
      storage.setItem(KEY, JSON.stringify(state));
      version += 1;
      if (tellSession) for (const listener of store.sessionListeners) listener(store.session());
      for (const listener of store.stateListeners) listener();
    },
    sessionListeners: new Set(),
    stateListeners: new Set(),
    nightListeners: new Set(),
    nightChanged() {
      for (const listener of store.nightListeners) listener();
    },
    session() {
      const person = viewer();
      if (!person) return null;
      const ban = store.banOf(person.id);
      const removeAfter = state.removals[person.id];
      return {
        user: { id: person.id, email: state.emails[person.id] ?? person.email },
        profile: { displayName: profileOf(person).displayName, confirmed: confirmedOf(person), termsVersion: termsOf(person) },
        roles: rolesOf(person),
        // As my_ban() says it: until when, only while a ban is in force.
        ...(ban ? { suspended: { until: ban.endsAt } } : {}),
        // As sees_members() says it: the two newcomers see no other member until
        // they check in. The database keeps a first check-in for good; the demo, which keeps
        // nothing, goes by tonight's.
        ...(!ban && !removeAfter && (person.id === PEOPLE.new.id || person.id === PEOPLE.google.id) && !state.attendance[person.id]?.checkedIn
          ? { newHere: true as const }
          : {}),
        // As account_removals says it: marked for removal, and when, until the player keeps the account.
        ...(removeAfter ? { leaving: { removeAfter } } : {}),
      };
    },
    profileOf,
    rolesOf,
    confirmedOf,
    termsOf,
    banOf: (userId) => demoBanOf(state.bans, userId, new Date()),
    viewer,
    viewerId: () => viewer()?.id ?? null,
    viewerCanOrganize: () => canOrganize(viewerRoles()),
    viewerIsAdmin: () => isAdmin(viewerRoles()),
    nameOf(id) {
      const person = personById(id);
      return person ? profileOf(person).displayName : (state.nameEdits[id] ?? demoName(id) ?? "A player");
    },
    ratingGivenOf(id) {
      const person = personById(id);
      if (person) return profileOf(person).rating !== null;
      return seedGaveRating(id);
    },
    ratingHiddenOf(id) {
      const person = personById(id);
      return person ? profileOf(person).ratingHidden : false;
    },
    asSeen: (night) => (state.closedResults ? { ...night, status: "closed" } : night),
  };
  return store;
}
