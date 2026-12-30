import { useMemo } from "react";
import { useLoaded } from "../lib/useLoaded";
import { leavingLine, type AccountStore } from "./account";

interface Props {
  /** Null in a build with no backend. */
  account: AccountStore | null;
  /** Anything that changes when the screen has read its lists again: the list is read again with them. */
  readAgain?: unknown;
  now: Date;
}

/**
 * On People, for admins: the accounts whose own player asked for them to be deleted, and when each
 * goes. Nothing while there are none, and nothing if the list could not be read: the rest of the
 * screen stands without it. An account the daily job could not remove says why in red, since it is
 * waiting on an admin (rule 2); it is tried again every day, and the runbook says what to look at.
 *
 * It is here because a ban, or making someone an organizer, cancels their removal: the admin about
 * to do either sees who is on the way out.
 */
export function LeavingList({ account, readAgain, now }: Props) {
  const load = useMemo(
    () => (account ? () => account.loadLeaving() : null),
    // Read again with the screen's own lists.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, readAgain],
  );
  const loaded = useLoaded(load, "the accounts that asked to be deleted");
  if (loaded.name !== "ready" || loaded.value.length === 0) return null;
  return (
    <section className="organize-checkin leaving-list" aria-labelledby="people-leaving">
      <h2 className="label" id="people-leaving">
        Deleting their account · {loaded.value.length}
      </h2>
      <ol className="past-nights leaving-accounts">
        {loaded.value.map((leaving) => (
          <li key={leaving.userId}>
            <span>{leaving.displayName}</span>
            <span className={leaving.heldUp ? "small problem" : "small muted"}>{leavingLine(leaving, now)}</span>
          </li>
        ))}
      </ol>
      <p className="small muted">They asked on their profile. A ban, or making them an organizer, cancels it.</p>
    </section>
  );
}
