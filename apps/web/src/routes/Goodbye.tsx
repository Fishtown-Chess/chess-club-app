import { useEffect, useRef } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { leavingHeading, type GoodbyeState } from "../account/account";
import { useAuth } from "../auth/auth";
import { ClubPages } from "../terms/ClubPages";

const realNow = () => new Date();

/** Where the privacy page says what goes and what stays. */
export const WHAT_GOES = "/privacy#privacy-leave";

/**
 * The last screen of "Delete my account". The account function has ended the player's sessions
 * everywhere; this page, once it is up, signs this device out too, and is readable signed out.
 * It says when the account goes, how to keep it until then, and that signing in again afterwards
 * makes a new, empty account, since nothing ties the old one to the same email or Google account.
 * The date comes from the profile, with the navigation; opened any other way, there is nothing to
 * say, and the page goes to sign in, as every page that is not for a visitor does (and from there
 * to the front door, for someone signed in).
 *
 * Copy follows design/design-system/README.md: say where things stand, plainly, then what they can do.
 */
export function Goodbye({ now = realNow }: { now?: () => Date }) {
  const handed = useLocation().state as Partial<GoodbyeState> | null;
  const removeAfter = typeof handed?.removeAfter === "string" ? handed.removeAfter : null;
  const { state, signOut } = useAuth();
  // Once, for the session the player arrived with. Someone who signs in again while this page is
  // still open, here or in another tab, is on their way to "Keep my account" and stays signed in.
  const settled = useRef(false);
  const status = state.status;
  useEffect(() => {
    if (removeAfter === null || settled.current || status === "loading") return;
    settled.current = true;
    if (status === "signed-in") void signOut();
  }, [removeAfter, status, signOut]);
  if (removeAfter === null) return <Navigate to="/sign-in" replace />;
  return (
    <section className="panel leaving">
      <h1>{leavingHeading(removeAfter, now())}</h1>
      <p>You&apos;re signed out, and your sign-ups for meetups to come have been taken back.</p>
      <p>Changed your mind? Sign in before then and choose &ldquo;Keep my account&rdquo;.</p>
      <p>After that, signing in again with the same email or Google account makes a new, empty account.</p>
      <ul className="club-pages" aria-label="More">
        <li>
          <Link to="/sign-in">Sign in</Link>
        </li>
        <li>
          <Link to={WHAT_GOES}>What goes and what stays</Link>
        </li>
      </ul>
      <ClubPages />
    </section>
  );
}
