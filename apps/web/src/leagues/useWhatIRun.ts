// What the signed-in person may run, for the organizer's screens: an admin every
// league at once, an organizer the leagues they are listed for, read once when the screen opens.
import { useContext, useMemo } from "react";
import { AuthContext } from "../auth/auth";
import { isAdmin } from "../auth/roles";
import { useLoaded, type Loaded } from "../lib/useLoaded";
import { RUNS_EVERY_LEAGUE, whatIRun, type LeagueStore, type WhatIRun } from "./leagues";

/**
 * Who is signed in, as whatIRun() asks: null when nobody is, or outside a session at all (a screen
 * tested on its own), where the screens offer everything and the database decides.
 */
export function usePerson(): { userId: string; admin: boolean } | null {
  const state = useContext(AuthContext)?.state;
  const userId = state?.status === "signed-in" ? state.session.user.id : null;
  const admin = state?.status === "signed-in" && isAdmin(state.session.roles);
  return useMemo(() => (userId === null ? null : { userId, admin }), [userId, admin]);
}

/** What the signed-in person runs. Without a league store there is nothing to ask: every league. */
export function useWhatIRun(leagues: LeagueStore | null | undefined): Loaded<WhatIRun> {
  const person = usePerson();
  const load = useMemo(() => (leagues ? () => whatIRun(leagues, person) : null), [leagues, person]);
  const loaded = useLoaded(load, "the leagues you run");
  return leagues ? loaded : { name: "ready", value: RUNS_EVERY_LEAGUE };
}
