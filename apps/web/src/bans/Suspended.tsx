import { Link } from "react-router";
import { useAuth } from "../auth/auth";
import { ClubPages } from "../terms/ClubPages";
import { ClubEmail } from "../club/ClubEmail";
import { suspendedHeading } from "./bans";

const realNow = () => new Date();

/** Where the privacy page says how to leave the club, which a suspended player may still do. */
export const HOW_TO_LEAVE = "/privacy#privacy-leave";

/**
 * The one page a player sees while an admin's ban is in force on them, in
 * place of every screen but their own profile and games. It says until when and how to write to
 * the club; never why, which stays the admins'. What it stops, the database refuses anyway.
 *
 * Copy follows design/design-system/README.md: say where things stand, plainly, then what they can do.
 */
export function Suspended({ until, now = realNow }: { until: string | null; now?: () => Date }) {
  const { signOut } = useAuth();
  return (
    <section className="panel suspended">
      <h1>{suspendedHeading(until, now())}</h1>
      <p>
        {until === null
          ? "An admin has suspended your account, so you can't say you're coming to a meetup, check in or play until it is lifted."
          : "An admin has suspended your account, so until then you can't say you're coming to a meetup, check in or play."}
      </p>
      <p>Your games, results and rating stay as they are.</p>
      <p>To talk to the club about it, write to us at</p>
      <p className="club-email">
        {/* On its own line, and broken after the @ if it has to be: it is wider than a small phone.
            The label is the address as it reads, since the break could be read out as a space. */}
        <ClubEmail breaks />
      </p>
      <ul className="club-pages" aria-label="Still yours">
        <li>
          <Link to="/me">Your profile and games</Link>
        </li>
        <li>
          <Link to={HOW_TO_LEAVE}>How to remove your account</Link>
        </li>
      </ul>
      <ClubPages />
      <button type="button" className="button button-quiet" onClick={() => void signOut()}>
        Sign out
      </button>
    </section>
  );
}
