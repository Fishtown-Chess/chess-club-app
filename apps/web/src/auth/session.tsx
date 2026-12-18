import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AuthContext, type AuthState, type Session, type SessionSource } from "./auth";
import { forgetSentEmail } from "./this-tab";

function toState(session: Session | null): AuthState {
  return session ? { status: "signed-in", session } : { status: "signed-out" };
}

/**
 * Signed out, as the source reports it while the app is open, with how it came about. A session
 * that ended by itself is "ended", whether the player was looking at the app or it was found
 * gone as the page loaded. Otherwise someone who was signed in has left: signing in again then
 * starts at the front door. A second report of the same sign-out changes nothing.
 */
function signedOut(before: AuthState, ended: boolean): AuthState {
  if (before.status === "signed-out") return before;
  if (ended) return { status: "signed-out", why: "ended" };
  return before.status === "signed-in" ? { status: "signed-out", why: "left" } : { status: "signed-out" };
}

/** How long the app trusts its copy of the name and role before it will ask again on waking. */
export const REFRESH_AFTER_MS = 30_000;

export function AuthProvider({ source, children }: { source: SessionSource; children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const lastRead = useRef(0);

  useEffect(() => {
    let live = true;
    // A sign-in or sign-out reported while the first read is still on its way is newer than
    // whatever that read comes back with, so the read must not overwrite it.
    let heard = false;
    source.load().then(
      (session) => {
        lastRead.current = Date.now();
        if (live && !heard) setState(toState(session));
      },
      (error: unknown) => {
        console.error("Could not load the session", error);
        if (live && !heard) setState({ status: "signed-out" });
      },
    );
    const unsubscribe = source.subscribe((session, ended = false) => {
      heard = true;
      if (live) setState((before) => (session ? toState(session) : signedOut(before, ended)));
    });
    return () => {
      live = false;
      unsubscribe();
    };
  }, [source]);

  const refresh = useCallback(async () => {
    lastRead.current = Date.now();
    const session = await source.refresh();
    // Asked for the player again and found nobody: the session went without their asking.
    setState((before) => (session ? toState(session) : signedOut(before, true)));
  }, [source]);

  // An admin can change a player's role while the player's phone is in their pocket. When
  // they look at the app again, read the name and role again, so the right links are there without
  // a reload. Postgres applies the change at once either way; this only catches the screen up.
  const signedIn = state.status === "signed-in";
  useEffect(() => {
    if (!signedIn) return;
    const woke = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastRead.current < REFRESH_AFTER_MS) return;
      refresh().catch((error: unknown) => console.error("Could not refresh the session", error));
    };
    document.addEventListener("visibilitychange", woke);
    return () => document.removeEventListener("visibilitychange", woke);
  }, [signedIn, refresh]);

  // Signed in, by the code, the link or Google: the email this tab was waiting on has done its
  // job. Left alone, "Check your email" would come back when the player next signs out.
  useEffect(() => {
    if (signedIn) forgetSentEmail();
  }, [signedIn]);

  return (
    <AuthContext.Provider value={{ state, refresh, signOut: () => source.signOut() }}>{children}</AuthContext.Provider>
  );
}
