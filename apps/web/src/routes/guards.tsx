import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation, type Location } from "react-router";
import type { AccountStore } from "../account/account";
import { Leaving } from "../account/Leaving";
import { useAuth } from "../auth/auth";
import { isSuspended } from "../bans/bans";
import { Suspended } from "../bans/Suspended";
import { canOrganize, type Role } from "../auth/roles";
import { NOT_ORGANIZER_SENT_HOME } from "../organize/organize";
import { destination, forgetDestination, insideApp, rememberDestination } from "../auth/this-tab";
import { SettingUp } from "../lib/Waiting";
import { needsProfile, type ProfileStore } from "../profile/profile";
import { AgreeAgain } from "../terms/AgreeAgain";
import { needsAgreement } from "../terms/terms";

/**
 * Children render only for a signed-in player; anyone else goes to /sign-in.
 *
 * A visitor sent to sign in was on their way somewhere: a night's page from a shared link, the
 * season. That page is kept for the tab (auth/this-tab.ts), and signing in takes them on to it.
 *
 * A player who has not agreed to the rules and terms as they are now is asked to first, in place of
 * the page, which comes back once they have. `profiles` is where the agreement is kept.
 *
 * A player an admin has suspended sees one plain page in place of every other, and their own
 * profile and games at /me. The database refuses what a ban stops; this only says so.
 *
 * A player who asked for their account to be deleted, and signs in again before it goes, sees one
 * page in place of every other: the date, and "Keep my account". `account` is what keeps it.
 *
 * `front` is what a visitor who isn't signed in sees at "/" in place of sign-in: the club's
 * homepage. Every other page still sends them to sign in.
 */
export function RequireSession({
  profiles = null,
  account = null,
  front = null,
}: {
  profiles?: ProfileStore | null;
  account?: AccountStore | null;
  front?: ReactNode;
}) {
  const { state } = useAuth();
  const location = useLocation();
  // Not for a tab on its way somewhere: a refused sign-in link comes back to "/", and
  // goes on to sign in again, then to where it was going.
  // Nor for a session that ended by itself: the sign-in screen says so, and the homepage would not.
  const ended = state.status === "signed-out" && state.why === "ended";
  const atFront = front !== null && location.pathname === "/" && destination() === null && !ended;
  // Not after "Sign out": that is leaving, and signing in again starts at the front door. Nor from
  // the homepage, which is the front door.
  const going = state.status === "signed-out" && state.why !== "left" && !atFront ? `${location.pathname}${location.search}` : null;
  useEffect(() => {
    if (going !== null) rememberDestination(going);
  }, [going]);
  // Signed in and inside the app: the tab has arrived, wherever it was going.
  const arrived = state.status === "signed-in";
  useEffect(() => {
    if (arrived) forgetDestination();
  }, [arrived]);

  if (state.status === "loading") return <SettingUp />;
  if (state.status === "signed-out") {
    if (atFront) return front;
    // The router carries the page too, for a browser that refuses the tab its storage.
    return <Navigate to="/sign-in" replace state={going === null ? null : { from: going }} />;
  }
  // A sign-in link, and Google, come back to the front door. When this tab was on
  // its way somewhere before it was sent to sign in, go on there. Nothing rides in the link for
  // this: it is the tab's own note of a path inside the app.
  const onward = location.pathname === "/" ? destination() : null;
  if (onward !== null) return <Navigate to={onward} replace />;
  const { profile, user, suspended, leaving } = state.session;
  if (leaving) return <Leaving account={account} removeAfter={leaving.removeAfter} />;
  if (suspended && isSuspended(suspended, new Date()) && location.pathname !== "/me") return <Suspended until={suspended.until} />;
  if (profile && needsAgreement(profile, user.id)) return <AgreeAgain profiles={profiles} />;
  return <Outlet />;
}

/** What the guard hands the home screen when it sends away someone whose role was taken. */
interface SentHome {
  roleTaken: true;
}

/**
 * Use inside RequireSession. Players without the role are sent home.
 *
 * Someone the guard let in, and found no longer an organizer once the app read the role again (an
 * admin made them a player while their screen was open), is told why on the home screen
 * (RoleTakenLine), not sent there with no word. Someone who never had the role is just sent home,
 * and so is a different person signed in on the same screen, as the demo's persona switch does.
 */
export function RequireRole({ allow }: { allow: (roles: readonly Role[]) => boolean }) {
  const { state } = useAuth();
  const signedIn = state.status === "signed-in" ? state.session : null;
  const allowed = signedIn !== null && allow(signedIn.roles);
  // Whom the guard let in when it was first drawn. It is drawn again as the role is read again; once
  // it sends someone away it is gone, so this is only ever who was let in on the way here.
  const [letIn] = useState(allowed ? signedIn.user.id : null);
  if (signedIn === null) return null;
  if (allowed) return <Outlet />;
  const taken = letIn === signedIn.user.id && !canOrganize(signedIn.roles);
  return <Navigate to="/" replace state={taken ? ({ roleTaken: true } satisfies SentHome) : null} />;
}

/** On the home screen: one line, for someone RequireRole sent there because their role was taken away. */
export function RoleTakenLine() {
  const sent = useLocation().state as Partial<SentHome> | null;
  if (sent?.roleTaken !== true) return null;
  return (
    <p className="notice role-taken" role="status">
      {NOT_ORGANIZER_SENT_HOME}
    </p>
  );
}

/**
 * Use inside RequireSession. A new account goes to /me before anything else, once: to choose a
 * name if it signed in by email, or to check the name Google gave it, and either way to be asked
 * for a rating. After the player's first save this never fires.
 */
export function RequireName() {
  const { state } = useAuth();
  if (state.status !== "signed-in") return null;
  const { profile, user } = state.session;
  return profile && needsProfile(profile, user.id) ? <Navigate to="/me" replace /> : <Outlet />;
}

/** What the screens say where a new account would see other members. */
export const AFTER_FIRST_MEETUP = "Names, ratings, tables and results are for players who've been to a meetup. Check in at your first one and they're all here.";

/**
 * The screens that are about other members: the roster, a season's table, a past meetup, a player's
 * card. An account that has never checked in is told why they are not there
 * yet, in place of a screen of empty lists: the database gives it nobody else's rows either way.
 */
export function RequireMember() {
  const { state } = useAuth();
  const newHere = state.status === "signed-in" && state.session.newHere === true;
  if (!newHere) return <Outlet />;
  return <NotYet />;
}

function NotYet() {
  return (
    <section className="tonight">
      <h1>After your first meetup</h1>
      <p>{AFTER_FIRST_MEETUP}</p>
      <p>
        <Link to="/">Meetup</Link>
      </p>
    </section>
  );
}

/**
 * Where someone who has just signed in on the sign-in screen goes: the page they were sent away
 * from, or the front door. The tab's own note comes first. In a browser that refuses storage the
 * router still carries the page across, as long as the screen is not reloaded. Either way it is
 * checked to be a path inside the app.
 */
function onwardFrom(location: Location): string {
  const carried: unknown = (location.state as { from?: unknown } | null)?.from;
  return destination() ?? insideApp(carried) ?? "/";
}

/** For /sign-in: a signed-in player has nothing to do there. */
export function RequireSignedOut() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === "loading") return <SettingUp />;
  if (state.status === "signed-in") return <Navigate to={onwardFrom(location)} replace />;
  return <Outlet />;
}
