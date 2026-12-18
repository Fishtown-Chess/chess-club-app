import { useEffect, useRef, useState } from "react";
import { SeasonOverError, SuspendedError, type Season } from "../events/season";
import type { EventStore } from "../events/events";
import { Confirm } from "../lib/Confirm";

// Copy follows design/design-system/README.md: say where things stand, then what to do.
const FAILED = "That didn't go through. Check your connection and try again.";
const SUSPENDED = "An admin has suspended your account, so you can't sign up for the season.";
const OVER = "This season is over, so its sign-ups can't change now.";

type Said = "joined" | "left" | "failed" | "suspended" | "over" | null;

interface Props {
  events: Required<Pick<EventStore, "signUpForSeason" | "leaveSeason">>;
  season: Season;
  userId: string;
  /** Whether the player is signed up for the season, as the table was read. */
  signedUp: boolean;
}

/**
 * "Sign me up for the season", above the season's table while the season is
 * not over. Signing up is a real sign-up for each night still to come and each one opened later; a
 * single night can still be dropped on its own. Leaving asks first, since it takes the player off
 * every night still to come. The database decides both: a refusal says why and frees the button.
 */
export function SeasonSignUp({ events, season, userId, signedUp: read }: Props) {
  const [signedUp, setSignedUp] = useState(read);
  // The table is read again while a night is under way: what it says then is how things stand.
  const [readBefore, setReadBefore] = useState(read);
  if (read !== readBefore) {
    setReadBefore(read);
    setSignedUp(read);
  }
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState<Said>(null);
  // After a tap the keyboard goes to what it made (the line that says so); "Go back" to the button.
  const told = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (said) told.current?.focus();
  }, [said]);

  async function go(join: boolean) {
    setBusy(true);
    setSaid(null);
    try {
      await (join ? events.signUpForSeason(season.id, userId) : events.leaveSeason(season.id, userId));
      setSignedUp(join);
      setAsking(false);
      setSaid(join ? "joined" : "left");
    } catch (error) {
      setAsking(false);
      if (error instanceof SuspendedError) setSaid("suspended");
      else if (error instanceof SeasonOverError) setSaid("over");
      else {
        console.error(join ? "Could not sign up for the season" : "Could not leave the season", error);
        setSaid("failed");
      }
    } finally {
      setBusy(false);
    }
  }

  const problem = said === "failed" || said === "suspended" || said === "over";
  return (
    <section className="season-signup" aria-label="The whole season">
      {signedUp ? (
        <>
          <p {...(said === "joined" ? { role: "status", tabIndex: -1, ref: told } : {})}>
            You&apos;re signed up for every meetup of {season.name}, and for each one we open later. Can&apos;t make one?
            Say so on that meetup, and you stay signed up for the rest.
          </p>
          {asking ? (
            <Confirm
              yes="Yes, take me off"
              working="Taking you off"
              busy={busy}
              disabled={busy}
              holdBack
              primary={false}
              onYes={() => void go(false)}
              onBack={() => setAsking(false)}
              returnTo={opener}
            >
              <p>
                Take you off the season? That takes you off every meetup of it still to come, a space or the waitlist. The
                meetups you&apos;ve played stay.
              </p>
            </Confirm>
          ) : (
            <button
              ref={opener}
              type="button"
              className="button button-quiet"
              disabled={busy}
              onClick={() => {
                setSaid(null);
                setAsking(true);
              }}
            >
              Take me off the season
            </button>
          )}
        </>
      ) : (
        <>
          {said === "left" ? (
            <p role="status" tabIndex={-1} ref={told}>
              You&apos;re off the season, and off its meetups still to come. You can still sign up for a meetup on its own.
            </p>
          ) : (
            <p>
              One tap for every meetup of {season.name}: the ones open now and each one we open later. A full meetup puts
              you on its waitlist.
            </p>
          )}
          <button type="button" className="button button-primary" disabled={busy} onClick={() => void go(true)}>
            {busy ? "Signing you up" : "Sign me up for the season"}
          </button>
        </>
      )}
      {problem && (
        <p className="problem" role="alert" tabIndex={-1} ref={told}>
          {said === "suspended" ? SUSPENDED : said === "over" ? OVER : FAILED}
        </p>
      )}
    </section>
  );
}
