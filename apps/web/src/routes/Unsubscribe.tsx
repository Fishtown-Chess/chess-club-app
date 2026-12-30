import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { isCalendarToken, type CalendarStore } from "../calendar/calendar";

// Copy follows design/design-system/README.md: say where things stand, then what to do.
const FAILED = "That didn't go through. Check your connection and try again.";

type Step = "asking" | "sending" | "off" | "bad-link" | "failed";

/**
 * "Stop calendar emails", where the link at the foot of every calendar email lands.
 * Readable signed in or out, like /rules: the link's secret says whose emails. Opening it
 * changes nothing, since mail scanners open every link in an email; the one button does, by POSTing
 * to the `unsubscribe` function. A mail app's own "Unsubscribe" goes to the function directly.
 */
export function Unsubscribe({ calendar }: { calendar: CalendarStore | null }) {
  const [params] = useSearchParams();
  const token = params.get("token");
  const [step, setStep] = useState<Step>(isCalendarToken(token) ? "asking" : "bad-link");
  // After the tap, the keyboard goes to what it made: the line that says how it went.
  const told = useRef<HTMLParagraphElement>(null);
  const [tapped, setTapped] = useState(false);
  useEffect(() => {
    if (tapped && step !== "sending") told.current?.focus();
  }, [tapped, step]);

  async function stop() {
    if (!isCalendarToken(token) || step === "sending") return;
    setTapped(true);
    setStep("sending");
    try {
      if (!calendar) throw new Error("No backend to turn the emails off with");
      setStep(await calendar.unsubscribe(token));
    } catch (error) {
      console.error("Could not turn the calendar emails off", error);
      setStep("failed");
    }
  }

  if (step === "bad-link") {
    return (
      <section className="panel">
        <h1>This link doesn&apos;t work</h1>
        <p {...(tapped ? { role: "alert", tabIndex: -1, ref: told } : {})}>
          It may have been copied only in part. You can turn calendar emails off on your profile instead.
        </p>
        <p>
          <Link to="/me">Your profile</Link>
        </p>
      </section>
    );
  }

  if (step === "off") {
    return (
      <section className="panel">
        <h1>Stop calendar emails</h1>
        <p role="status" tabIndex={-1} ref={told}>
          Done. We won&apos;t email you about meetups any more.
        </p>
        <p className="muted">
          Sign-in emails still come when you ask for one. To get calendar emails again, turn on &quot;Send me calendar
          emails&quot; on your profile.
        </p>
        <p>
          <Link to="/me">Your profile</Link>
        </p>
      </section>
    );
  }

  return (
    <section className="panel">
      <h1>Stop calendar emails</h1>
      <p>
        We&apos;ll stop emailing you when you sign up for a meetup or the season, when a space opens up for you, when a
        meetup you signed up for moves or is cancelled, and to remind you of a meetup. Sign-in emails still come when you ask for one.
      </p>
      <button type="button" className="button button-primary" disabled={step === "sending"} onClick={() => void stop()}>
        {step === "sending" ? "Stopping" : "Stop calendar emails"}
      </button>
      {step === "failed" && (
        <p className="problem" role="alert" tabIndex={-1} ref={told}>
          {FAILED}
        </p>
      )}
      <p className="muted">Changed your mind? Close this page and nothing changes.</p>
    </section>
  );
}
