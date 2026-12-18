// The line a screen shows while it loads, or when it could not.

import { useEffect, useState } from "react";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
export const LOAD_FAILED = "We couldn't fetch that. Check your connection and reload.";

/** The second line, once a load has gone on for SLOW_AFTER. It is not the error: LOAD_FAILED is. */
export const TAKING_A_WHILE = "This is taking a while. Check your connection.";

/** Nothing shows before this, so a quick screen goes straight to its content. */
const SHOW_AFTER = 300;
/** When the line about the connection is added. */
const SLOW_AFTER = 8000;

/** How far a load has got: 0 before anything shows, 1 the line, 2 the line and the slow one. */
function useStage(): 0 | 1 | 2 {
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  useEffect(() => {
    const shown = setTimeout(() => setStage(1), SHOW_AFTER);
    const slow = setTimeout(() => setStage(2), SLOW_AFTER);
    return () => {
      clearTimeout(shown);
      clearTimeout(slow);
    };
  }, []);
  return stage;
}

/**
 * The club's red chess clock at 24px, running as a real one does: one side's hand ticks 6° a
 * second, then the sides swap. The motion is all in styles.css (.loading-clock), and is off under
 * reduced motion. Hidden from a screen reader: the words say it. It means "loading", nothing else.
 */
function LoadingClock() {
  // Each moving hand turns about the centre of its face: it is drawn from (0, 0), inside a group
  // moved there, so a CSS rotation needs no transform-origin.
  return (
    <svg className="loading-clock" viewBox="12 8 176 120" width="35" height="24" aria-hidden="true" focusable="false">
      <rect className="loading-clock-button loading-clock-left" x="66" y="10" width="20" height="12" rx="2" fill="#CC441D" />
      <rect className="loading-clock-button loading-clock-right" x="114" y="10" width="20" height="12" rx="2" fill="#CC441D" />
      <rect x="14" y="22" width="172" height="104" rx="10" fill="#CC441D" />
      <circle cx="62" cy="74" r="32" fill="#F2D4A6" />
      <circle cx="138" cy="74" r="32" fill="#F2D4A6" />
      <g stroke="#141210" strokeWidth="7" strokeLinecap="round">
        <line x1="62" y1="74" x2="78" y2="82" />
        <line x1="138" y1="74" x2="124" y2="86" />
        <g transform="translate(62 74)">
          <g className="loading-clock-turns loading-clock-left">
            <line className="loading-clock-hand loading-clock-left" x1="0" y1="0" x2="0" y2="-24" />
          </g>
        </g>
        <g transform="translate(138 74)">
          <g className="loading-clock-turns loading-clock-right">
            <line className="loading-clock-hand loading-clock-right" x1="0" y1="0" x2="0" y2="-24" />
          </g>
        </g>
      </g>
    </svg>
  );
}

/**
 * "Loading tonight…": the one line every screen shows while it loads, with the clock beside it.
 * `what` is what the screen is loading; without it the line is "Loading…".
 * The status region is there from the start and stays empty for SHOW_AFTER, so a fast load never
 * flashes it. A screen reader hears the words once, and the slow line if it comes.
 */
export function SettingUp({ what }: { what?: string | undefined }) {
  const stage = useStage();
  return (
    <div className="setting-up muted" role="status">
      {stage >= 1 && (
        <p className="setting-up-line">
          <LoadingClock />
          {what ? `Loading ${what}…` : "Loading…"}
        </p>
      )}
      {stage >= 2 && <p>{TAKING_A_WHILE}</p>}
    </div>
  );
}

/** The loading line while it loads, or that it could not be fetched. */
export function Waiting({
  loaded,
  what,
  failed = LOAD_FAILED,
}: {
  loaded: { name: "loading" } | { name: "failed" };
  what?: string;
  failed?: string;
}) {
  return loaded.name === "loading" ? (
    <SettingUp what={what} />
  ) : (
    <p className="problem" role="alert">
      {failed}
    </p>
  );
}
