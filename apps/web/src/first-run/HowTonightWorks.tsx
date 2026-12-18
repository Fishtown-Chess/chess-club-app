import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import type { EventStore } from "../events/events";
import { FAQ_PATH } from "../terms/terms";
import { useLoaded } from "../lib/useLoaded";
import { SettingUp } from "../lib/Waiting";
import { HEADING, howItWorks, isFirstRun } from "./first-run";

const realNow = () => new Date();

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  events: EventStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/**
 * Use inside RequireName. "How tonight works": three lines for a new player, once, after
 * their first save of the profile (see first-run.ts). One tap goes on to the home screen.
 *
 * It shows only when the profile screen sent the player here. As soon as it shows, it takes that
 * note off the page's history entry, so a reload, or coming back to it with the back button, goes
 * to the home screen instead of showing it a second time. The button replaces the entry too.
 */
export function HowTonightWorks({ events, now = realNow }: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  // Read once, as the screen opens: the note is taken off straight after.
  const [showing] = useState(() => isFirstRun(location.state));
  const dropped = useRef(false);
  useEffect(() => {
    if (!showing || dropped.current) return;
    dropped.current = true;
    void navigate(location.pathname, { replace: true, state: null });
  }, [showing, navigate, location.pathname]);

  // The night the home screen will show, for its rounds and clock. The button never waits for it.
  const read = useMemo(() => (events && showing ? () => events.loadTonight(now()) : null), [events, showing, now]);
  const loaded = useLoaded(read, "tonight, for how it works");

  if (!showing) return <Navigate to="/" replace />;

  const night = loaded.name === "ready" ? (loaded.value?.night ?? null) : null;
  // A new account made while the night is under way plays from the next round.
  const paired = loaded.name === "ready" ? (loaded.value?.rounds.length ?? 0) : 0;
  const lines = howItWorks(night, now(), paired);
  return (
    <section className="tonight how-it-works">
      <h1>{HEADING}</h1>
      {loaded.name === "loading" ? (
        <SettingUp what="the meetup" />
      ) : (
        <ol>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      )}
      {/* The home screen then says the account is done and the night still needs a "Count me in". */}
      <button
        type="button"
        className="button button-primary"
        onClick={() => {
          // Replacing the entry takes the note off it, so the effect above has nothing left to do. A
          // tap the moment the screen shows can come before that effect has run, and it must not then
          // send the tab back here.
          dropped.current = true;
          void navigate("/", { replace: true, state: { justSetUp: true } });
        }}
      >
        Got it
      </button>
      {/* For the rest a first night raises: byes, being late, reporting, ratings. */}
      <p className="muted">
        More questions? <Link to={FAQ_PATH}>Questions people ask</Link>
      </p>
    </section>
  );
}
