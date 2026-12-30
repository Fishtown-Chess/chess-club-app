// What the account function does, apart from reading the request: asking for the caller's own
// account to be deleted, and keeping it. Each piece of the outside world is handed in, so the order
// and what happens when one of them fails can be tested without a stack.
import type { AccountAnswer } from "../../../packages/rules/src/index.ts";

/** What asking needs from outside: the database's write, the emails it queued, and Auth. */
export interface Asking {
  /** ask_to_remove_account_as(): marks the account, or throws the database's refusal. */
  ask(userId: string, name: string): Promise<AccountAnswer>;
  /** Sends what the write queued: whoever got a space the player gave up is told. */
  sendDue(): Promise<void>;
  /** Ends every session of the account the token belongs to, on every device. */
  signOutEverywhere(token: string): Promise<void>;
}

/**
 * The caller asks for their own account to be deleted. Once the database has marked it, the
 * request has done what was asked, so nothing after that fails it: an email that could not be
 * sent goes with the next send, and a sign-out that Auth refused leaves a session that sees one
 * page and can write no sign-up (the database refuses a marked account's). Both are logged.
 * Asking again for an account that is marked already answers the date there was and does nothing more.
 */
export async function askToRemove(doing: Asking, userId: string, token: string, name: string): Promise<AccountAnswer> {
  const answer = await doing.ask(userId, name);
  // Marked already, by an earlier tap or another phone: that request did the rest, and the player
  // who has signed in again since is not signed out a second time.
  if (!answer.changed) return answer;
  try {
    await doing.sendDue();
  } catch (error) {
    console.error(`Account ${userId} is marked for removal, but the emails its sign-ups freed were not sent:`, error);
  }
  try {
    await doing.signOutEverywhere(token);
  } catch (error) {
    console.error(`Account ${userId} is marked for removal, but its sessions were not ended:`, error);
  }
  return answer;
}
