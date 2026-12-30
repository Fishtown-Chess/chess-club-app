// A player deletes their own account: "Delete my account" at the foot of the profile, the 30 days
// to think again, and "Keep my account". The rules here have no React and no Supabase, so they can
// be tested on their own. Supabase implements AccountStore in supabase-account.ts; the demo has its own.
//
// The database is the real gate: the `account` function acts only on the caller's own account, the
// database refuses an organizer, an admin, a suspended player and a player in a meetup that is still
// open, and a daily job there does the removing. Nothing here decides anything it does not also decide.
import type { Session } from "../auth/auth";
import { canOrganize } from "../auth/roles";
import { banDay, isSuspended } from "../bans/bans";
import { tidyName } from "../profile/profile";

/**
 * How long an account waits between "Delete my account" and its removal. The database counts the
 * days itself (account_removals.remove_after) and the screens show the date it answers; this is
 * for the sentences that say how long before anyone has asked.
 */
export const ACCOUNT_REMOVAL_DAYS = 30;

/** Where a player lands after "Delete my account": signed out, told the date and how to keep the account. */
export const GOODBYE_PATH = "/goodbye";

/** What the goodbye page is handed by the profile: when the account goes. */
export interface GoodbyeState {
  removeAfter: string;
}

/** Why the database would not mark the account. */
export type DeleteRefusal =
  /** The name typed is not the name on the account: it changed on another phone. */
  | "name"
  /** An organizer or an admin, who is made a player first. */
  | "staff"
  /** A ban is in force: deleting an account is not a way round one. */
  | "suspended"
  /** Checked in to, or paired in, a meetup that is still open. */
  | "in-meetup";

/** "Delete my account" was refused, and nothing changed. */
export class DeleteRefusedError extends Error {
  constructor(readonly why: DeleteRefusal) {
    super(`The account was not marked for removal: ${why}`);
    this.name = "DeleteRefusedError";
  }
}

/** An account that has asked to go, as an admin reads it on People. */
export interface LeavingAccount {
  userId: string;
  displayName: string;
  /** When the daily job removes it. */
  removeAfter: string;
  /** Set once the job tried and was refused: how often, and the database's code for why. */
  heldUp: { tries: number; code: string } | null;
}

/** Where the player's own request is kept. */
export interface AccountStore {
  /**
   * Marks the signed-in player's own account for removal, with their name typed to confirm, and
   * signs them out everywhere. Answers when the account goes. Throws DeleteRefusedError, changing
   * nothing, when the database refuses. The caller signs this device out afterwards.
   */
  askToDelete(name: string): Promise<{ removeAfter: string }>;
  /** Keeps the signed-in player's account. Already kept, on another phone, is not an error. */
  keep(): Promise<void>;
  /** Every account waiting out its 30 days, soonest first. Admins only: anyone else reads none. */
  loadLeaving(): Promise<LeavingAccount[]>;
}

/** What the foot of the profile shows: the button, or who to ask in its place. */
export type DeleteOffer = "button" | "staff" | "suspended";

/** Whether the button is offered. An organizer or an admin, and a suspended player, are told who to ask. */
export function deleteOffer(session: Pick<Session, "roles" | "suspended">, now: Date): DeleteOffer {
  if (canOrganize(session.roles)) return "staff";
  return isSuspended(session.suspended, now) ? "suspended" : "button";
}

/** Whether what was typed is the player's name, tidied as a saved name is: the sheet's button waits for it. */
export function nameMatches(typed: string, displayName: string): boolean {
  return tidyName(typed) === displayName;
}

/** "28 January", the day the account goes, on the club's clock; with its year in another one. */
export function removalDay(removeAfter: string, now: Date): string {
  return banDay(removeAfter, now);
}

/** The heading of the one page a marked account sees, and of the goodbye page. */
export function leavingHeading(removeAfter: string, now: Date): string {
  return `Your account will be deleted on ${removalDay(removeAfter, now)}`;
}

/** What each refusal says in the sheet. Copy follows design/design-system/README.md. */
export const REFUSALS: Record<DeleteRefusal, string> = {
  name: "That isn't the name on your account. Reload the page and try again.",
  staff: "An organizer or an admin can't delete their own account. Ask an admin to make you a player first.",
  suspended: "Your account is suspended, so it can't be deleted here. Write to the club to leave.",
  "in-meetup": "You're in a meetup that is still open. Leave it, or wait until it closes, then delete your account.",
};

export const DELETE_FAILED = "That didn't go through. Check your connection and try again.";
export const KEEP_FAILED = "We couldn't keep your account just now. Check your connection and try again.";

/**
 * Why the daily job could not remove an account, in an admin's words, from the database's code.
 * FSC05 is the one that happens: an organizer paired the player into a meetup that is still open.
 */
export function heldUpWords(code: string): string {
  if (code === "FSC05") return "in a meetup that is still open";
  if (code === "FSC06" || code === "FSA01") return "an organizer or an admin now";
  if (code === "FSA02") return "suspended";
  return `refused by the database (${code})`;
}

/** One line for an admin about an account on its way out: "Goes on 28 January", or why it has not gone. */
export function leavingLine(account: Pick<LeavingAccount, "removeAfter" | "heldUp">, now: Date): string {
  const day = removalDay(account.removeAfter, now);
  if (account.heldUp === null) return `Goes on ${day}`;
  const tries = account.heldUp.tries === 1 ? "once" : `${account.heldUp.tries} times`;
  return `Was due on ${day}. Tried ${tries} and held up: ${heldUpWords(account.heldUp.code)}. It is tried again every day.`;
}
