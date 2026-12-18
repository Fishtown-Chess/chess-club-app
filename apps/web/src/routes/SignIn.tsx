import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { SignInError, useAuth, type SignInMethods, type SignInProblem } from "../auth/auth";
import type { ReturnError } from "../auth/return-error";
import { forgetSentEmail, rememberSentEmail, sentEmail } from "../auth/this-tab";
import { ClubPages } from "../terms/ClubPages";
import { theWording } from "../wording/wording";
import { Words } from "../wording/Words";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const PROBLEMS: Record<SignInProblem, string> = {
  "invalid-email": "That doesn't look like an email address.",
  "rate-limited": "That's a lot of emails. Wait a minute, then try again.",
  "wrong-code": "That code doesn't match. Check it's from the newest email, then try again.",
  "too-many-tries": "That's a lot of tries. Wait a few minutes, then try again.",
  "bot-check": "We couldn't check that a person is asking. Reload the page and try again.",
  failed: "That didn't work. Check your connection and try again.",
};

/** What can stop a code, as the screen tells it: the server's answers, and two it works out itself. */
type CodeProblem = SignInProblem | "not-a-code" | "code-expired";

const CODE_PROBLEMS: Record<CodeProblem, string> = {
  ...PROBLEMS,
  "not-a-code": "The code is the six numbers in the email.",
  "code-expired": "That code has expired. Send a new one.",
};

// Said on "Check your email" before anything is typed, once the email is older than its code lasts.
const EMAIL_TOO_OLD = "That email is more than 15 minutes old, so its code has expired. Send a new one.";

const RETURN_ERRORS: Record<ReturnError, string> = {
  "link-expired": "That link has expired or was already used. Ask for a new one.",
  failed: "Sign-in didn't finish. Try again.",
};

// For someone whose session stopped without their asking: it expired, or was ended somewhere else.
const SESSION_ENDED = "You were signed out. Sign in again.";

/** As `otp_length` in supabase/config.toml, and the hosted project's Email OTP length. */
export const CODE_LENGTH = 6;
/**
 * As `otp_expiry` in supabase/config.toml, and the hosted project's Email OTP expiration: 15
 * minutes. The Auth server turns down a wrong code and an expired one with
 * the same answer, so the screen tells them apart by how long ago it asked for the email.
 */
export const CODE_LIFETIME_MS = 15 * 60 * 1000;

type Way = "google" | "email";

type Step =
  | { name: "form"; busy: Way | null; problem: { way: Way; kind: SignInProblem } | null }
  | { name: "sent"; email: string; sentAt: number };

const idle: Step = { name: "form", busy: null, problem: null };

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** Digits only, at most a code's length, so a pasted "123 456" or "Code: 123456" still fits. */
const digitsOf = (value: string) => value.replace(/\D/g, "").slice(0, CODE_LENGTH);

/** Whether this build has the bot check on sign-in: only then is there a place to draw. */
const hasBotCheck = (signIn: SignInMethods | null): signIn is SignInMethods => signIn !== null && "botCheckSlot" in signIn;

/** The empty element the bot check draws its widget in, handed over while it is on the screen. */
function BotCheckPlace({ signIn }: { signIn: SignInMethods }) {
  const place = useCallback((element: HTMLDivElement | null) => signIn.botCheckSlot?.(element), [signIn]);
  return <div ref={place} className="bot-check" />;
}

function problemFrom(error: unknown): SignInProblem {
  if (error instanceof SignInError) return error.problem;
  console.error("Sign-in failed", error);
  return "failed";
}

interface Props {
  /** Null in a build with no Supabase settings: there is nowhere to sign in to yet. */
  signIn: SignInMethods | null;
  /** Set when this page load is a sign-in link or Google coming back with an error. */
  returnError?: ReturnError | null;
  /** The clock, for telling an expired code from a wrong one. Tests pass their own. */
  now?: () => number;
}

export function SignIn({ signIn, returnError = null, now = Date.now }: Props) {
  // The email this tab was already waiting on, when the page has been loaded again since it was
  // asked for: a phone often discards the tab while the player is in their mail app. Read once.
  const [waitingOn] = useState(() => (signIn ? sentEmail(now()) : null));
  // A link that came back with an error has used that email up: the form says why, with the
  // address filled in. Otherwise the page comes back to "Check your email".
  const [step, setStep] = useState<Step>(waitingOn && !returnError ? { name: "sent", ...waitingOn } : idle);
  const [email, setEmail] = useState(waitingOn?.email ?? "");
  // Why the player is on this screen, when there is a reason to give: the link or Google came
  // back with an error, or their session ended without their asking. Said until they try again.
  const { state } = useAuth();
  const sessionEnded = state.status === "signed-out" && state.why === "ended";
  const whyHere = returnError ? RETURN_ERRORS[returnError] : sessionEnded ? SESSION_ENDED : null;
  const [showWhyHere, setShowWhyHere] = useState(true);
  // Google stays off the screen until the Auth server says it is switched on.
  const [googleOn, setGoogleOn] = useState(false);
  const emailField = useRef<HTMLInputElement>(null);
  const sentHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    void signIn?.googleAvailable().then((on) => live && setGoogleOn(on));
    return () => {
      live = false;
    };
  }, [signIn]);

  // The tab stops waiting on an email whose link was refused, so the next reload is the form too.
  useEffect(() => {
    if (returnError) forgetSentEmail();
  }, [returnError]);

  // Coming back from Google with the back button restores this page as it was left,
  // mid-redirect. Give the buttons back. "Check your email" stays as it was: the player may have
  // gone to their mail in this tab and come back with the code.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setStep((left) => (left.name === "sent" ? left : idle));
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  // Say the new screen out loud for screen readers, and put the keyboard where it is needed.
  const sent = step.name === "sent";
  useEffect(() => {
    if (sent) sentHeading.current?.focus();
  }, [sent]);

  if (!signIn) {
    return (
      <>
        <h1>Sign in</h1>
        <p className="muted">Sign-in opens soon.</p>
      </>
    );
  }

  /** "Check your email" for an email asked for at `sentAt`, kept for this tab so a reload comes back to it. */
  function waitFor(address: string, sentAt: number): Step {
    rememberSentEmail({ email: address, sentAt });
    return { name: "sent", email: address, sentAt };
  }

  if (step.name === "sent") {
    return (
      <CheckEmail
        signIn={signIn}
        email={step.email}
        sentAt={step.sentAt}
        now={now}
        headingRef={sentHeading}
        onSent={(sentAt) => setStep(waitFor(step.email, sentAt))}
        onBack={() => {
          forgetSentEmail();
          setStep(idle);
        }}
      />
    );
  }

  const { busy, problem } = step;

  async function attempt(way: Way, start: () => Promise<void>, done: (() => Step) | null) {
    setShowWhyHere(false);
    setStep({ name: "form", busy: way, problem: null });
    try {
      await start();
      // Google leaves the page; stay busy until it does.
      if (done) setStep(done());
    } catch (error) {
      setStep({ name: "form", busy: null, problem: { way, kind: problemFrom(error) } });
    }
  }

  function sendLink(event: FormEvent) {
    event.preventDefault();
    if (busy || !signIn) return;
    const address = email.trim();
    if (!looksLikeEmail(address)) {
      setShowWhyHere(false);
      setStep({ name: "form", busy: null, problem: { way: "email", kind: "invalid-email" } });
      emailField.current?.focus();
      return;
    }
    void attempt("email", () => signIn.sendMagicLink(address), () => waitFor(address, now()));
  }

  const problemText = (way: Way) =>
    problem?.way === way && (
      <p className="problem" role="alert" id={`${way}-problem`}>
        {PROBLEMS[problem.kind]}
      </p>
    );

  return (
    <section className="panel">
      <h1>Sign in</h1>
      {/* What the email holds, in the order the email has them and the next screen asks for them. */}
      <p>No password to remember. We'll email you a code and a link.</p>

      {whyHere && showWhyHere && (
        <p className="notice" role="status">
          {whyHere}
        </p>
      )}

      <form onSubmit={sendLink} noValidate>
        {/* The bot check's widget, only in a build that has one. It shows itself only when it needs the person. */}
        {hasBotCheck(signIn) && <BotCheckPlace signIn={signIn} />}
        <label htmlFor="sign-in-email">Email</label>
        <input
          ref={emailField}
          id="sign-in-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-invalid={problem?.way === "email" && problem.kind === "invalid-email"}
          aria-describedby={problem?.way === "email" ? "email-problem" : undefined}
        />
        {problemText("email")}
        <button type="submit" className="button button-primary" disabled={busy !== null}>
          {busy === "email" ? "Sending" : "Email me a code"}
        </button>
      </form>

      {/* Under the form, so that when it arrives it cannot push the field out from under a thumb. */}
      {googleOn && (
        <>
          <p className="divider">or</p>
          <button
            type="button"
            className="button"
            disabled={busy !== null}
            onClick={() => void attempt("google", () => signIn.signInWithGoogle(), null)}
          >
            {busy === "google" ? "Going to Google" : "Continue with Google"}
          </button>
          {problemText("google")}
        </>
      )}

      <p className="small muted">
        First time? Same steps. Signing in makes your account. Other players can't see your email.
      </p>
      {/* The club in one line, if it wrote one, for someone at the door deciding whether to sign up. */}
      {theWording().landing.signIn !== undefined && (
        <p className="small">
          <Words>{theWording().landing.signIn ?? ""}</Words>
        </p>
      )}
      <ClubPages helpOrHost />
    </section>
  );
}

interface CheckEmailProps {
  signIn: SignInMethods;
  email: string;
  /** When the newest email was asked for. Its code replaces every earlier one. */
  sentAt: number;
  now: () => number;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onSent: (sentAt: number) => void;
  onBack: () => void;
}

type Busy = "code" | "resend" | null;

/**
 * "Check your email", with a field for the code in it. A mail app often opens the link in a
 * browser of its own, which signs in that browser; typing the code signs in this one.
 */
function CheckEmail({ signIn, email, sentAt, now, headingRef, onSent, onBack }: CheckEmailProps) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [problem, setProblem] = useState<CodeProblem | null>(null);
  const [resent, setResent] = useState(false);
  const codeField = useRef<HTMLInputElement>(null);
  // Known before the code is tried, when the player comes back to this screen late. Once the
  // server has turned the code down, the line under the field says so instead.
  const tooOld = now() - sentAt >= CODE_LIFETIME_MS && problem !== "code-expired";

  function checkCode(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setResent(false);
    if (code.length !== CODE_LENGTH) {
      setProblem("not-a-code");
      codeField.current?.focus();
      return;
    }
    setBusy("code");
    setProblem(null);
    signIn.verifyEmailCode(email, code).then(
      // Signed in: the session source reports it and the app leaves this page. Stay busy until then.
      () => {},
      (error: unknown) => {
        const kind = problemFrom(error);
        setProblem(kind === "wrong-code" && now() - sentAt >= CODE_LIFETIME_MS ? "code-expired" : kind);
        setBusy(null);
        codeField.current?.focus();
      },
    );
  }

  function sendAgain() {
    if (busy) return;
    setBusy("resend");
    setProblem(null);
    setResent(false);
    signIn.sendMagicLink(email).then(
      () => {
        onSent(now());
        setCode("");
        setResent(true);
        setBusy(null);
      },
      (error: unknown) => {
        setProblem(problemFrom(error));
        setBusy(null);
      },
    );
  }

  return (
    <section className="panel">
      <h1 ref={headingRef} tabIndex={-1}>
        Check your email
      </h1>
      <p>
        We sent an email to <strong className="address">{email}</strong>. Type the code from it here, or open its link
        on this device.
      </p>
      {/* The club's sending domain is new, so mail services (Outlook most of all) often file it as junk. */}
      <p>
        <strong>Not in your inbox? Check your junk or spam folder.</strong> Our emails often land there for now.
      </p>

      {resent && (
        <p className="notice" role="status">
          We sent a new email. Use the code in that one.
        </p>
      )}
      {tooOld && (
        <p className="notice" role="status">
          {EMAIL_TOO_OLD}
        </p>
      )}

      <form onSubmit={checkCode} noValidate>
        {hasBotCheck(signIn) && <BotCheckPlace signIn={signIn} />}
        <label htmlFor="sign-in-code">Code from the email</label>
        <input
          ref={codeField}
          id="sign-in-code"
          name="code"
          className="code"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={code}
          onChange={(event) => setCode(digitsOf(event.target.value))}
          aria-invalid={problem === "not-a-code" || problem === "wrong-code" || problem === "code-expired"}
          aria-describedby={problem ? "code-problem" : undefined}
        />
        {problem && (
          <p className="problem" role="alert" id="code-problem">
            {CODE_PROBLEMS[problem]}
          </p>
        )}
        <button type="submit" className="button button-primary" disabled={busy !== null}>
          {busy === "code" ? "Signing in" : "Sign in"}
        </button>
      </form>

      <p className="muted">It can take a minute.</p>
      {/* "Sign in" is the one boxed button: the two ways out sit under it and don't shout. */}
      <button type="button" className="button button-quiet" disabled={busy !== null} onClick={sendAgain}>
        {busy === "resend" ? "Sending" : "Send a new code"}
      </button>
      <button type="button" className="button button-quiet" disabled={busy !== null} onClick={onBack}>
        Use a different email
      </button>
    </section>
  );
}
