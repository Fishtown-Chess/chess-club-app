import { createContext, useContext } from "react";
import type { Role } from "./roles";

export interface Session {
  user: { id: string; email: string };
  /**
   * Null until the profile row exists. `confirmed` is whether the player has saved their own
   * profile at least once; until then every page sends them to /me. `termsVersion` is the
   * version of the rules and terms they last agreed to: null for none yet, and left out
   * when it could not be read, which asks nothing (terms/terms.ts).
   */
  profile: { displayName: string; confirmed: boolean; termsVersion?: number | null } | null;
  roles: Role[];
  /**
   * Set only while an admin's ban is in force on the player: until when, null for until it
   * is lifted. Left out when there is none, or it could not be read. The app shows a suspended
   * player one plain page; the database refuses what a ban stops, whatever the browser does.
   */
  suspended?: { until: string | null };
  /**
   * Set while the account has never checked in to a meetup: the database
   * shows it the meetups and its own rows, and no other member's name, rating or result until its
   * first check-in. The app says so where a list would be. Left out for a member, for an organizer
   * or admin, and where it could not be read; the database decides either way (`sees_members()`).
   */
  newHere?: true;
  /**
   * Set while the account is marked for removal: the player tapped "Delete my account", and it
   * goes at `removeAfter` unless they keep it. Left out when it is not marked, or that could not be
   * read. The app shows a marked account one page, with the date and "Keep my account"; the
   * database refuses its sign-ups and check-ins, whatever the browser does.
   */
  leaving?: { removeAfter: string };
}

/** Where sessions come from. Supabase Auth implements it in supabase-auth.ts; tests pass a fake. */
export interface SessionSource {
  load(): Promise<Session | null>;
  /**
   * Calls back on sign-in and sign-out. Returns an unsubscribe function. With no session, `ended`
   * says the session stopped without `signOut()` being called here: it expired and could not be
   * renewed, or was ended somewhere else. A source that cannot tell leaves it out.
   */
  subscribe(onChange: (session: Session | null, ended?: boolean) => void): () => void;
  /**
   * Reads the signed-in player's name and role again. The session keeps a copy of both, so call
   * this after changing either, and when the player comes back to the app.
   */
  refresh(): Promise<Session | null>;
  signOut(): Promise<void>;
}

/** For a build with no Supabase settings: always signed out. */
export const noBackendSource: SessionSource = {
  load: () => Promise.resolve(null),
  subscribe: () => () => {},
  refresh: () => Promise.resolve(null),
  signOut: () => Promise.resolve(),
};

/**
 * Why a sign-in attempt stopped. The sign-in screen turns each one into a sentence.
 * `wrong-code` is the Auth server turning a code down: it gives the same answer for a code that
 * doesn't match and one that has expired. `too-many-tries` is its limit on checking codes.
 * `bot-check` is the check that a person is asking: it could not be made, or was turned down.
 */
export type SignInProblem = "invalid-email" | "rate-limited" | "wrong-code" | "too-many-tries" | "bot-check" | "failed";

export class SignInError extends Error {
  constructor(
    readonly problem: SignInProblem,
    options?: ErrorOptions,
  ) {
    super(`Sign-in stopped: ${problem}`, options);
    this.name = "SignInError";
  }
}

/** The two ways in. Each rejects with a SignInError. Tests pass a fake. */
export interface SignInMethods {
  /** Emails a one-time link, with a code in the same email. Resolves once the email is on its way. */
  sendMagicLink(email: string): Promise<void>;
  /**
   * Checks the code from that email and signs in this browser, whichever browser the link would
   * open in. Resolves once signed in; the session source then reports the new session.
   */
  verifyEmailCode(email: string, code: string): Promise<void>;
  /**
   * Whether the Auth server has Google switched on. The screen offers Google only when it does.
   * Never rejects: if it cannot tell, the answer is no and the email link is still there.
   */
  googleAvailable(): Promise<boolean>;
  /** Sends the browser to Google. Resolves as the page is leaving. */
  signInWithGoogle(): Promise<void>;
  /**
   * The screen's place for the bot check's widget, as a ref for an empty element. Left out
   * when the check is off, which is the usual case: then the screen draws no place for it. With
   * it, a sign-in email and a code check each carry a fresh token, and reject with `bot-check`
   * when the check could not be made.
   */
  botCheckSlot?: (element: HTMLElement | null) => void;
}

export type AuthState =
  | { status: "loading" }
  /**
   * `why` says how someone who had a session came to be signed out. "left": they were signed in
   * on this page and signed out, so the next sign-in starts at the front door, not where they
   * were. "ended": the session stopped without their asking (it expired, or was ended somewhere
   * else), so the sign-in screen says so, and signing in again takes them back to where they
   * were. Left out for a visitor who arrived signed out.
   */
  | { status: "signed-out"; why?: "left" | "ended" }
  | { status: "signed-in"; session: Session };

export interface AuthValue {
  state: AuthState;
  /** Reads the player's name and role again and updates the session. Rejects if that fails. */
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
