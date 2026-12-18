import { useEffect, useMemo, useRef, useState } from "react";
import type { CalendarEmail } from "@fscc/rules";
import { sampleLines, type CalendarStore, type FeedAddresses } from "../calendar/calendar";
import { Confirm } from "../lib/Confirm";
import { useLoaded } from "../lib/useLoaded";
import { SettingUp } from "../lib/Waiting";

// Copy follows design/design-system/README.md: say where things stand, then what to do.
const LOAD_FAILED = "We couldn't fetch your calendar address. Check your connection and reload.";
const NEW_FAILED = "That didn't make a new address. Check your connection and try again. The old one still works.";

type Said = "copied" | "copy-failed" | "new" | "new-failed" | null;

/**
 * "Your calendar" on the profile: the player's own feed, every night they have
 * a space on, which their calendar keeps up to date. "Subscribe in your calendar" opens it as
 * webcal, which a phone's calendar subscribes to; the https form is there to copy for Google
 * Calendar's "From URL". The address is a secret, so it can be replaced, which turns the old one off.
 */
export function YourCalendar({ calendar }: { calendar: CalendarStore }) {
  const load = useMemo(() => () => calendar.loadFeed(), [calendar]);
  const loaded = useLoaded(load, "your calendar address");
  // A new address replaces the one that was read.
  const [made, setMade] = useState<FeedAddresses | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  const told = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (said) told.current?.focus();
  }, [said]);

  const heading = (
    <h2 className="label" id="your-calendar-title">
      Your calendar
    </h2>
  );
  if (loaded.name !== "ready") {
    return (
      <section className="your-calendar" aria-labelledby="your-calendar-title">
        {heading}
        {loaded.name === "loading" ? (
          <SettingUp what="your calendar address" />
        ) : (
          <p className="problem" role="alert">
            {LOAD_FAILED}
          </p>
        )}
      </section>
    );
  }
  const feed = made ?? loaded.value;

  async function copy() {
    try {
      await navigator.clipboard.writeText(feed.web);
      setSaid("copied");
    } catch (error) {
      console.error("Could not copy the calendar address", error);
      setSaid("copy-failed");
    }
  }

  async function makeNew() {
    setBusy(true);
    setSaid(null);
    try {
      setMade(await calendar.newFeed());
      setAsking(false);
      setSaid("new");
    } catch (error) {
      console.error("Could not make a new calendar address", error);
      setAsking(false);
      setSaid("new-failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="your-calendar" aria-labelledby="your-calendar-title">
      {heading}
      <p>Every meetup you have a space on, in your own calendar. It updates itself when a meetup moves or is cancelled.</p>
      <a className="button" href={feed.webcal}>
        Subscribe in your calendar
      </a>
      <p className="small muted" id="feed-address-hint">
        For Google Calendar, copy this address and add it under Other calendars, From URL. Google can take up to a day to
        show a change.
      </p>
      <p className="feed-address" aria-describedby="feed-address-hint">
        {feed.web}
      </p>
      <button type="button" className="button button-quiet" onClick={() => void copy()}>
        Copy the address
      </button>
      <p className="small muted">
        Anyone with this address can see which meetups you&apos;re coming to, so keep it to yourself.
      </p>
      {asking ? (
        <Confirm
          yes="Yes, make a new one"
          working="Making it"
          busy={busy}
          disabled={busy}
          holdBack
          primary={false}
          onYes={() => void makeNew()}
          onBack={() => setAsking(false)}
          returnTo={opener}
        >
          <p>Make a new address? The old one stops working, so a calendar using it stops updating until you subscribe again.</p>
        </Confirm>
      ) : (
        <button
          ref={opener}
          type="button"
          className="button button-quiet"
          onClick={() => {
            setSaid(null);
            setAsking(true);
          }}
        >
          Make a new address
        </button>
      )}
      {(said === "copied" || said === "new") && (
        <p className="muted after-tap" role="status" tabIndex={-1} ref={told}>
          {said === "copied" ? "Copied." : "Done. The old address has stopped working. Subscribe again with this one."}
        </p>
      )}
      {(said === "copy-failed" || said === "new-failed") && (
        <p className="problem" role="alert" tabIndex={-1} ref={told}>
          {said === "copy-failed" ? "That didn't copy. Press and hold the address to copy it." : NEW_FAILED}
        </p>
      )}
      {calendar.sampleEmail && <SampleEmail sample={calendar.sampleEmail.bind(calendar)} />}
    </section>
  );
}

/**
 * The demo's "See a sample email": what the club would send for a sign-up, its
 * links working as they would in an inbox, "Stop calendar emails" to this app's /unsubscribe.
 */
function SampleEmail({ sample }: { sample: (origin: string) => Promise<CalendarEmail> }) {
  const [email, setEmail] = useState<CalendarEmail | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || email) return;
    let live = true;
    sample(window.location.origin).then(
      (made) => {
        if (live) setEmail(made);
      },
      (error: unknown) => console.error("Could not make the sample email", error),
    );
    return () => {
      live = false;
    };
  }, [open, email, sample]);
  return (
    <>
      <button type="button" className="button button-quiet" aria-expanded={open} aria-controls="sample-email" onClick={() => setOpen(!open)}>
        See a sample email
      </button>
      <div className="sample-email" id="sample-email" hidden={!open}>
        {email && (
          <>
            <p>
              <strong>{email.subject}</strong>
            </p>
            {sampleLines(email.text).map((paragraph, index) => (
              <p key={index}>
                {paragraph.map((line, at) => (
                  <span key={at}>
                    {at > 0 && <br />}
                    {"text" in line ? (
                      line.text
                    ) : (
                      // The night's file is in the link itself in the demo, so it downloads.
                      <a href={line.href} {...(line.href.startsWith("data:") ? { download: "night.ics" } : {})}>
                        {line.label}
                      </a>
                    )}
                  </span>
                ))}
              </p>
            ))}
          </>
        )}
      </div>
    </>
  );
}
