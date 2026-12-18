import { useState, useSyncExternalStore } from "react";
import {
  answered,
  demoShowsSteps,
  installedThisVisit,
  installPrompt,
  isIosSafari,
  offerFor,
  remember,
  runningInstalled,
  subscribe,
  usedPrompt,
  type Answer,
} from "./install";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const WHY = "Put the club on your home screen, and next week it's one tap away.";

/** Apple's Share button, as the player will see it at the foot of Safari: a box with an arrow out of its top. */
function ShareMark() {
  return (
    <svg className="install-mark" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d="M8 9H6.5v11h11V9H16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M12 14V3M8.5 6.5 12 3l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The plus in a rounded square that sits beside "Add to Home Screen" in the Share sheet. */
function AddMark() {
  return (
    <svg className="install-mark" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 8.5v7M8.5 12h7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

interface Props {
  /** Whether this is the moment to offer: the player has checked in and has no game under way. */
  show: boolean;
  /** For the tests: the browser's own description of itself. */
  userAgent?: string;
  maxTouchPoints?: number;
}

/**
 * The offer to put the app on the home screen, on the home screen after the player has
 * checked in, never at the door. Chrome on Android gets one button, which opens Chrome's own
 * install prompt; Safari on an iPhone gets the two steps, with a picture of each. Anything else
 * gets nothing, and so does the app once it is running from the home screen. "No thanks" is kept
 * on this phone and never asked again (install.ts).
 */
export function InstallOffer({ show, userAgent = navigator.userAgent, maxTouchPoints = navigator.maxTouchPoints ?? 0 }: Props) {
  const prompt = useSyncExternalStore(subscribe, installPrompt);
  const installedNow = useSyncExternalStore(subscribe, installedThisVisit);
  const [answer, setAnswer] = useState<Answer | null>(answered);
  const [asking, setAsking] = useState(false);

  const path = offerFor({
    installed: installedNow || runningInstalled(window),
    answer,
    promptReady: prompt !== null,
    iosSafari: isIosSafari(userAgent, maxTouchPoints) || demoShowsSteps(),
  });
  if (!show || path === null) return null;

  const say = (given: Answer) => {
    remember(given);
    setAnswer(given);
  };

  async function install() {
    if (!prompt || asking) return;
    setAsking(true);
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      // Chrome's own "Cancel" is a no, as plainly as ours.
      say(outcome === "accepted" ? "done" : "declined");
    } catch (error) {
      console.error("Could not open the install prompt", error);
    }
    usedPrompt();
    setAsking(false);
  }

  const noThanks = (
    <button type="button" className="button button-quiet" onClick={() => say("declined")}>
      No thanks
    </button>
  );

  if (path === "prompt") {
    return (
      <section className="install-offer" aria-label="Put it on your home screen">
        <p>{WHY}</p>
        <button type="button" className="button" disabled={asking} onClick={() => void install()}>
          {asking ? "Adding" : "Add to home screen"}
        </button>
        {noThanks}
      </section>
    );
  }

  return (
    <section className="install-offer" aria-label="Put it on your home screen">
      <p>{WHY} In Safari:</p>
      <ol className="install-steps">
        <li>
          <span>
            Tap <strong>Share</strong>
          </span>
          <ShareMark />
        </li>
        <li>
          <span>
            Tap <strong>Add to Home Screen</strong>
          </span>
          <AddMark />
        </li>
      </ol>
      <p className="small muted">
        Open it from your home screen and sign in once more there, with the code from the email. The link in the email
        opens Safari, not the app.
      </p>
      <button type="button" className="button" onClick={() => say("done")}>
        Done
      </button>
      {noThanks}
    </section>
  );
}
