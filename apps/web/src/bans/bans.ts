// Bans and concerns. An admin bans a player from People, until a date or
// until lifted; the player sees one plain page saying so; organizers flag a concern for the admins
// and see a quiet mark at the door. The rules here have no React and no Supabase, so they can be
// tested on their own. Supabase implements BanStore in supabase-bans.ts; the demo has its own.
//
// The database is the real gate: only admins read or write a ban, it
// refuses a banned player's sign-ups, check-ins and games, and a ban ends by itself on its date.
// Nothing here decides anything the database does not also decide.
import { clubTimeZone } from "../club/club";
import { clubDate } from "../events/events";
import { clubTimeToIso } from "../organize/organize";
import { firstName } from "../people/people";
import type { RuleGroup } from "../wording/types";
import { theWording } from "../wording/wording";
import { plainWords } from "../wording/marks";

/** Someone, by name. */
export interface Named {
  userId: string;
  displayName: string;
}

/** A ban as an admin reads it. */
export interface Ban {
  id: string;
  player: Named;
  /** The admin who set it. Null once their account has gone. */
  by: Named | null;
  /** Why, in the admin's words. Only admins ever read it. */
  reason: string;
  /** The anchor id of the rule on /rules that was broken, if one was named. */
  rule: string | null;
  startsAt: string;
  /** When it ends by itself. Null: until lifted. */
  endsAt: string | null;
  liftedAt: string | null;
  liftedBy: Named | null;
}

/** A concern an organizer flagged about a member, as an admin reads it. */
export interface Concern {
  id: string;
  player: Named;
  /** Who flagged it. Null once their account has gone. */
  by: Named | null;
  note: string;
  at: string;
}

/** A ban as the admin sets it: the database adds who, and from when. */
export interface NewBan {
  userId: string;
  /** Null: until lifted. */
  endsAt: string | null;
  reason: string;
  rule: string | null;
}

/** Where bans and concerns are kept. The policies let only admins read either. */
export interface BanStore {
  /** Every ban the club keeps, newest first: those in force, and those that ended in the last year. */
  loadBans(): Promise<Ban[]>;
  /** Every concern organizers have flagged, newest first. Kept a year. */
  loadConcerns(): Promise<Concern[]>;
  /**
   * Bans a player. Throws BanChangedError when the database refuses because the list was out of
   * date: they are banned already, or are no longer a player.
   */
  ban(ban: NewBan): Promise<void>;
  /** Lifts a ban. Throws BanChangedError when it was lifted already, or has ended. */
  lift(banId: string): Promise<void>;
  /** Flags a concern about a member, for the admins. Organizers and admins only. */
  raiseConcern(userId: string, note: string): Promise<void>;
}

/** The list a ban was asked from is out of date: nothing was written. */
export class BanChangedError extends Error {
  constructor() {
    super("The ban changed on another phone before this got there");
    this.name = "BanChangedError";
  }
}

/** The longest reason and note the database keeps. */
export const REASON_MOST = 300;
export const NOTE_MOST = 500;

/** How long a ban runs when the admin does not change the date: the ticket's 30 days. */
export const DEFAULT_BAN_DAYS = 30;

/** Whether a ban is in force at `now`: begun, not lifted, and not past its end. */
export function inForce(ban: Pick<Ban, "startsAt" | "endsAt" | "liftedAt">, now: Date): boolean {
  const at = now.getTime();
  return ban.liftedAt === null && Date.parse(ban.startsAt) <= at && (ban.endsAt === null || Date.parse(ban.endsAt) > at);
}

/** What the player's own session says: suspended until when (null: until lifted), or not at all. */
export type Suspension = { until: string | null } | undefined;

/** Whether the player is suspended now. A ban past its date has ended, whatever the session still says. */
export function isSuspended(suspended: Suspension, now: Date): boolean {
  return suspended !== undefined && (suspended.until === null || Date.parse(suspended.until) > now.getTime());
}

const dayAndMonth = (iso: string, withYear: boolean) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: clubTimeZone(),
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
  }).format(new Date(iso));

/**
 * "12 March", the day on the club's clock, as the ticket writes it; "12 March 2027" in another
 * year. A ban until a date ends at the start of that day, so this is the day they can come back.
 */
export function banDay(iso: string, now: Date): string {
  return dayAndMonth(iso, clubDate(new Date(iso)).slice(0, 4) !== clubDate(now).slice(0, 4));
}

/** The suspended page's heading: "Your account is suspended until 12 March", or "from the club". */
export function suspendedHeading(until: string | null, now: Date): string {
  return until === null ? "Your account is suspended from the club" : `Your account is suspended until ${banDay(until, now)}`;
}

/** How long a ban has left, on People: "Until 12 March" or "Until lifted". */
export function untilWords(ban: Pick<Ban, "endsAt">, now: Date): string {
  return ban.endsAt === null ? "Until lifted" : `Until ${banDay(ban.endsAt, now)}`;
}

// The rules a ban can name ---------------------------------------------------------------------

/** A rule of /rules, as the ban form offers it: its heading, and its first sentence. */
export interface RuleChoice {
  id: string;
  group: string;
  label: string;
}

/** The first sentence of a rule's words, which is short enough for a list to choose from. */
const firstSentence = (words: string) => /^.*?[.!?](?=\s|$)/.exec(words)?.[0] ?? words;

/** Every rule a player can break, from the club's words on /rules, in its order. */
export function ruleChoices(groups: readonly RuleGroup[] = theWording().rules.groups): RuleChoice[] {
  return groups.flatMap((group) =>
    group.rules.flatMap((rule) =>
      typeof rule.says === "string" && !rule.explains
        ? [{ id: rule.id, group: group.heading, label: firstSentence(plainWords(rule.says)) }]
        : [],
    ),
  );
}

/** A rule's words for a ban that names it, or null for an id the page no longer has. */
export function ruleLabel(id: string): string | null {
  return ruleChoices().find((choice) => choice.id === id)?.label ?? null;
}

// The ban form -----------------------------------------------------------------------------------

/** What the admin fills in on the sheet. `until` is a day on the club's clock, YYYY-MM-DD. */
export interface BanDraft {
  length: "date" | "lifted";
  until: string;
  reason: string;
  /** "" for no rule. */
  rule: string;
}

/** The day `days` after `now`, on the club's clock. */
function dayAfter(now: Date, days: number): string {
  const [year = 0, month = 1, day = 1] = clubDate(now).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** The form as it opens: until 30 days from today, no reason yet, no rule. */
export function newBanDraft(now: Date): BanDraft {
  return { length: "date", until: dayAfter(now, DEFAULT_BAN_DAYS), reason: "", rule: "" };
}

export type BanProblem = "until-missing" | "until-past" | "reason-missing" | "reason-long";

export type BanChecked = { ban: NewBan } | { problems: Partial<Record<"until" | "reason", BanProblem>> };

/** The ban the form says, or what is wrong with it. A date must be after today. */
export function checkBan(userId: string, draft: BanDraft, now: Date): BanChecked {
  const problems: Partial<Record<"until" | "reason", BanProblem>> = {};
  if (draft.length === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.until)) problems.until = "until-missing";
    else if (draft.until <= clubDate(now)) problems.until = "until-past";
  }
  const reason = draft.reason.trim();
  if (reason === "") problems.reason = "reason-missing";
  else if (reason.length > REASON_MOST) problems.reason = "reason-long";
  if (problems.until || problems.reason) return { problems };
  return {
    ban: {
      userId,
      endsAt: draft.length === "date" ? clubTimeToIso(draft.until, "00:00") : null,
      reason,
      rule: draft.rule === "" ? null : draft.rule,
    },
  };
}

/** What the sheet asks, what it says going ahead does, and its button. */
export interface BanQuestion {
  ask: string;
  says: string;
  yes: string;
}

/** "Ban Jo Kim from the club?", what that does, and that they are told when but not why. */
export function banQuestion(person: Named): BanQuestion {
  const first = firstName(person.displayName);
  return {
    ask: `Ban ${person.displayName} from the club?`,
    says: `${first} won't be able to say they're coming, check in or play until the ban ends, and their places on meetups to come are given up. They'll see that their account is suspended and until when, and how to write to the club. They won't see why.`,
    yes: "Ban from the club",
  };
}

/** "Lift the ban on Jo Kim?", and what that does. */
export function liftQuestion(ban: Pick<Ban, "player">): BanQuestion {
  const first = firstName(ban.player.displayName);
  return {
    ask: `Lift the ban on ${ban.player.displayName}?`,
    says: `${first} will be able to say they're coming, check in and play again straight away. Places the ban gave up don't come back.`,
    yes: "Lift the ban",
  };
}

// Concerns -------------------------------------------------------------------------------------------

export type ConcernProblem = "note-missing" | "note-long";

/** What is wrong with a concern's note, if anything. */
export function checkConcern(note: string): ConcernProblem | null {
  const trimmed = note.trim();
  if (trimmed === "") return "note-missing";
  return trimmed.length > NOTE_MOST ? "note-long" : null;
}

/** The bans in force now, by the player's id. A player has one at most. */
export function bansInForce(bans: readonly Ban[], now: Date): Map<string, Ban> {
  return new Map(bans.filter((ban) => inForce(ban, now)).map((ban) => [ban.player.userId, ban]));
}

/** A player's bans that have ended, newest first, for the admin deciding the next one. */
export function earlierBans(bans: readonly Ban[], userId: string, now: Date): Ban[] {
  return bans
    .filter((ban) => ban.player.userId === userId && !inForce(ban, now))
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
}

/** The id of a banned player's "Lift the ban" on People, so the keyboard can be put back on it. */
export const liftBanId = (userId: string) => `lift-ban-${userId}`;

/** When a ban that ended stopped: when it was lifted, or its date. */
export function endedAt(ban: Pick<Ban, "endsAt" | "liftedAt">): string | null {
  return ban.liftedAt ?? ban.endsAt;
}
