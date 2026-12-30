import { useRef, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth/auth";
import { ClubPages } from "../terms/ClubPages";
import { KEEP_FAILED, leavingHeading, removalDay, type AccountStore } from "./account";

const realNow = () => new Date();

interface Props {
  /** Null in a build with no backend, where nobody can be signed in. */
  account: AccountStore | null;
  /** When the account goes. */
  removeAfter: string;
  /** The time, for the tests. */
  now?: () => Date;
}

/**
 * The one page a player sees when they sign in again after "Delete my account", in place of every
 * screen: the day the account goes, and "Keep my account". The database gives a marked account its
 * own rows and no other member's, and refuses its sign-ups; this only says so.
 *
 * Keeping it brings the app back as it was, without the sign-ups that were taken back.
 *
 * Copy follows design/design-system/README.md: say where things stand, plainly, then what they can do.
 */
export function Leaving({ account, removeAfter, now = realNow }: Props) {
  const { refresh, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const said = useRef<HTMLParagraphElement>(null);
  const day = removalDay(removeAfter, now());

  async function keep() {
    if (busy || !account) return;
    setBusy(true);
    setFailed(false);
    try {
      await account.keep();
      // The session says the account is marked; read it again and the app is back.
      await refresh();
    } catch (error) {
      console.error("Could not keep the account", error);
      setBusy(false);
      setFailed(true);
      requestAnimationFrame(() => said.current?.focus());
    }
  }

  return (
    <section className="panel leaving">
      <h1>{leavingHeading(removeAfter, now())}</h1>
      <p>You asked for it to be deleted. Until {day} nothing more is removed, and you can keep it.</p>
      <p>
        Keep it and your games, results and rating are as you left them. Your sign-ups for meetups were taken back, so
        say you&apos;re coming again.
      </p>
      <p>
        Leave it and it goes on {day}. After that, signing in again with the same email or Google account makes a new,
        empty account.
      </p>
      {account && (
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void keep()}>
          {busy ? "Keeping" : "Keep my account"}
        </button>
      )}
      {failed && (
        <p className="problem" role="alert" tabIndex={-1} ref={said}>
          {KEEP_FAILED}
        </p>
      )}
      <ul className="club-pages" aria-label="More">
        <li>
          <Link to="/privacy#privacy-leave">What goes and what stays</Link>
        </li>
      </ul>
      <ClubPages />
      <button type="button" className="button button-quiet" onClick={() => void signOut()}>
        Sign out
      </button>
    </section>
  );
}
