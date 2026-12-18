import { useRef, useState, type FormEvent } from "react";
import { useAuth } from "../auth/auth";
import type { ProfileStore } from "../profile/profile";
import { Agreement } from "./Agreement";
import { ClubPages } from "./ClubPages";
import { TERMS_VERSION, TermsChangedError } from "./terms";

// Copy follows design/design-system/README.md: say where things stand, then what to do.
const SAVE_FAILED = "That didn't save. Check your connection and try again.";
const CHANGED = "The rules and terms changed while this page was open. Reload the page to read them, then tick the box.";

type Step = { busy: boolean; problem: "agree" | "failed" | "changed" | null };

/**
 * The one thing on screen for a player who has not agreed to the rules and terms as they are now:
 * they signed up before there were any, or the version has gone up since. It stands in for
 * whichever player screen they opened, and that screen comes back once they tick the box. The way
 * out, and the three pages anyone can read, are under it.
 */
export function AgreeAgain({ profiles }: { profiles: ProfileStore | null }) {
  const { state, refresh, signOut } = useAuth();
  const [agreed, setAgreed] = useState(false);
  const [step, setStep] = useState<Step>({ busy: false, problem: null });
  const box = useRef<HTMLInputElement>(null);
  const session = state.status === "signed-in" ? state.session : null;
  if (!session) return null;
  // Agreed to nothing yet: they were here before there was anything to agree to.
  const first = session.profile?.termsVersion === null;

  async function carryOn(event: FormEvent) {
    event.preventDefault();
    if (step.busy || !profiles || !session) return;
    if (!agreed) {
      setStep({ busy: false, problem: "agree" });
      box.current?.focus();
      return;
    }
    setStep({ busy: true, problem: null });
    try {
      await profiles.agree(session.user.id, TERMS_VERSION);
      // The session says what they agreed to; once it knows, the screen they opened comes back.
      await refresh();
    } catch (error) {
      if (error instanceof TermsChangedError) {
        setStep({ busy: false, problem: "changed" });
        return;
      }
      console.error("Could not save the agreement to the rules and terms", error);
      setStep({ busy: false, problem: "failed" });
    }
  }

  return (
    <section className="panel">
      <h1>{first ? "Before your next game" : "The rules or terms have changed"}</h1>
      <p>
        {first
          ? "The club has written down how we play, and its terms of use. Read them, then tick the box to carry on."
          : "Read them again, then tick the box to carry on."}
      </p>
      <form onSubmit={(event) => void carryOn(event)} noValidate>
        <Agreement
          checked={agreed}
          onChange={(checked) => {
            setAgreed(checked);
            if (step.problem === "agree") setStep({ busy: false, problem: null });
          }}
          problem={step.problem === "agree"}
          inputRef={box}
        />
        <button type="submit" className="button button-primary" disabled={step.busy}>
          {step.busy ? "Saving" : "Carry on"}
        </button>
        {(step.problem === "failed" || step.problem === "changed") && (
          <p className="problem" role="alert">
            {step.problem === "failed" ? SAVE_FAILED : CHANGED}
          </p>
        )}
      </form>
      <ClubPages />
      <button type="button" className="button button-quiet" onClick={() => void signOut()}>
        Sign out
      </button>
    </section>
  );
}
