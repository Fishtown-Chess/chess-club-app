import { useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  ACCOUNT_REMOVAL_DAYS,
  DELETE_FAILED,
  DeleteRefusedError,
  GOODBYE_PATH,
  REFUSALS,
  deleteOffer,
  nameMatches,
  type AccountStore,
  type GoodbyeState,
} from "../account/account";
import { useAuth } from "../auth/auth";
import { Sheet } from "../lib/Sheet";
import { tidyName } from "../profile/profile";
import { theWording } from "../wording/wording";
import { Words } from "../wording/Words";

const realNow = () => new Date();

interface Props {
  /** Null in a build with no backend, where nobody can be signed in. */
  account: AccountStore | null;
  /** The name on the account, which the player types to confirm. */
  displayName: string;
  /** The time, for the tests. */
  now?: () => Date;
}

/**
 * "Delete my account", at the foot of the profile, apart from everything else and in red:
 * the one red button in the app, since it is the one thing here that cannot be taken back once its
 * 30 days are up. It asks first, in the sheet (rule 5), saying what goes and what stays in the
 * words the privacy page uses, and the player types their name to go ahead.
 *
 * An organizer or an admin, and a suspended player, are not offered the button: a line says who to
 * ask. The database refuses them too, and a player in a meetup that is still open.
 *
 * Going ahead marks the account, which signs the player out everywhere, and lands on the goodbye
 * page, which signs this device out.
 * Nothing is deleted for 30 days; signing in again shows the date and "Keep my account".
 *
 * Copy follows design/design-system/README.md: say what happens, plainly.
 */
export function DeleteAccount({ account, displayName, now = realNow }: Props) {
  const { state } = useAuth();
  const navigate = useNavigate();
  const id = useId();
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const said = useRef<HTMLParagraphElement>(null);
  if (state.status !== "signed-in" || !account) return null;
  const offer = deleteOffer(state.session, now());
  const wording = theWording().leaving;

  if (offer !== "button") {
    return (
      <section className="delete-account" aria-label="Delete my account">
        <p className="small muted">
          <Words>{offer === "staff" ? wording.staff : wording.suspended}</Words>
        </p>
      </section>
    );
  }

  const back = () => {
    setAsking(false);
    setTyped("");
    setProblem(null);
  };

  async function goAhead() {
    if (busy || !account || !nameMatches(typed, displayName)) return;
    setBusy(true);
    setProblem(null);
    try {
      const { removeAfter } = await account.askToDelete(tidyName(typed));
      // To the goodbye page, which anyone can read, and which signs this device out once it is
      // up: signed out here on the profile, the guard would send the tab to sign in instead.
      await navigate(GOODBYE_PATH, { replace: true, state: { removeAfter } satisfies GoodbyeState });
    } catch (error) {
      if (!(error instanceof DeleteRefusedError)) console.error("Could not ask for the account to be deleted", error);
      setBusy(false);
      setProblem(error instanceof DeleteRefusedError ? REFUSALS[error.why] : DELETE_FAILED);
      // The keyboard goes to what the tap made: why it did not go through.
      requestAnimationFrame(() => said.current?.focus());
    }
  }

  return (
    <section className="delete-account" aria-label="Delete my account">
      <button type="button" className="button button-danger" onClick={() => setAsking(true)}>
        Delete my account
      </button>
      <p className="small muted">It asks first. You get {ACCOUNT_REMOVAL_DAYS} days to change your mind.</p>
      {asking && (
        <Sheet
          question="Delete your account?"
          yes="Delete my account"
          working="Deleting"
          busy={busy}
          disabled={!nameMatches(typed, displayName)}
          onYes={() => void goAhead()}
          onBack={back}
          fields={
            <div className="rename-form delete-fields">
              <p className="label" id={`${id}-goes`}>
                What goes
              </p>
              <ul aria-labelledby={`${id}-goes`}>
                {wording.goes.map((line) => (
                  <li key={line}>
                    <Words>{line}</Words>
                  </li>
                ))}
              </ul>
              <p className="label" id={`${id}-stays`}>
                What stays
              </p>
              <ul aria-labelledby={`${id}-stays`}>
                {wording.stays.map((line) => (
                  <li key={line}>
                    <Words>{line}</Words>
                  </li>
                ))}
              </ul>
              <label htmlFor={`${id}-name`}>Type your name to confirm</label>
              <input
                id={`${id}-name`}
                name="confirm-name"
                type="text"
                autoComplete="off"
                autoCapitalize="words"
                spellCheck={false}
                value={typed}
                disabled={busy}
                onChange={(event) => setTyped(event.target.value)}
                aria-describedby={`${id}-name-hint`}
              />
              <p className="small muted" id={`${id}-name-hint`}>
                As it is on your profile: {displayName}
              </p>
              {problem && (
                <p className="problem" role="alert" tabIndex={-1} ref={said}>
                  {problem}
                </p>
              )}
            </div>
          }
        >
          <p>
            You&apos;ll be signed out, and your sign-ups for meetups to come are taken back. Your account is deleted{" "}
            {ACCOUNT_REMOVAL_DAYS} days from now. Until then you can sign in and keep it; after that it can&apos;t be
            brought back.
          </p>
        </Sheet>
      )}
    </section>
  );
}
