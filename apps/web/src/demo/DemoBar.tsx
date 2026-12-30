import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { DemoControls, DemoPerson } from "./demo";
import { DEMO_SPACES, type DemoNight } from "./demo-night";
import { DEMO_LAST_SEASON_ID } from "./last-season";

const VIEWS: readonly { value: DemoPerson | "out"; label: string }[] = [
  { value: "out", label: "Signed out" },
  { value: "new", label: "New player, no name yet" },
  { value: "google", label: "New player, signed up with Google" },
  { value: "player", label: "Player" },
  { value: "organizer", label: "Organizer" },
  { value: "admin", label: "Admin" },
];

const NIGHTS: readonly { value: DemoNight; label: string }[] = [
  { value: "none", label: "No meetup planned" },
  { value: "before", label: "Check-in not open yet" },
  { value: "open", label: "Check-in open" },
  { value: "closed", label: "Check-in closed" },
  { value: "cancelled", label: "Meetup cancelled" },
];

/**
 * The night's limit, as an organizer could set it: full, with three waiting; room for more;
 * or none. So the card before check-in can be seen in each of its states.
 */
const SPACES: readonly { value: number | null; label: string }[] = [
  { value: DEMO_SPACES, label: `${DEMO_SPACES} spaces, full` },
  { value: 30, label: "30 spaces, room for more" },
  { value: null, label: "No limit" },
];
const spacesValue = (spaces: number | null) => (spaces === null ? "none" : String(spaces));

/**
 * What the demo bar offers for a casual meetup's board count: none, which pairs once
 * and steps back; fewer boards than the room needs, so someone is next in line; and plenty.
 */
const BOARDS: readonly { value: number | null; label: string }[] = [
  { value: null, label: "Pairs once" },
  { value: 2, label: "2 boards, a full room" },
  { value: 12, label: "12 boards, room to spare" },
];

interface Props {
  demo: DemoControls;
  /**
   * Loads the page afresh: at a new address, or where it is. Two things are only read when the
   * page loads: whether Google is on, and an error carried in the address.
   */
  reload?: (address?: string) => void;
}

function hardReload(address?: string) {
  if (address) window.location.assign(address);
  else window.location.reload();
}

/** What Supabase Auth adds to the address when a sign-in link has been used or has expired. */
export const EXPIRED_LINK = "#error=access_denied&error_code=otp_expired";

/**
 * The strip at the bottom of a demo build (see backend.ts). It says plainly that nothing is real,
 * and stands in for the things a demo has no way to do: open an email or read its code, be a different person,
 * switch Google on.
 */
export function DemoBar({ demo, reload = hardReload }: Props) {
  // get() hands back the same object until the demo changes, so it can be the snapshot itself.
  const subscribe = useCallback((listener: () => void) => demo.subscribe(listener), [demo]);
  const snapshot = useCallback(() => demo.get(), [demo]);
  const { signedInAs, googleOn, linkWaitingFor, codeWaiting, night, nextRound, roundToPlay, roomCanReport, canClose, opponent, canAskAboutTerms, suspension, spaces, casual, casualCanStart, lateArrival, boards, boardsCanChange, canWantAGame, canEndAGame, canTakeMyRole, ladder } =
    useSyncExternalStore(subscribe, snapshot);
  // A limit an organizer set in the night form is one of the choices too.
  const spacesChoices = SPACES.some((choice) => choice.value === spaces) ? SPACES : [{ value: spaces, label: `${spaces} spaces` }, ...SPACES];

  // The strip is fixed to the bottom of the screen, so the page needs that much room under its
  // last line or the strip covers it. How tall the strip is depends on the phone: its rows wrap on
  // a narrow one. Measure it and keep the page's padding in step.
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = strip.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      document.body.style.paddingBottom = `${element.offsetHeight}px`;
      // Anything else fixed to the bottom of the screen sits on top of the strip, not under it.
      document.documentElement.style.setProperty("--demo-bar-height", `${element.offsetHeight}px`);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    fit();
    return () => {
      observer.disconnect();
      document.body.style.paddingBottom = "";
      document.documentElement.style.removeProperty("--demo-bar-height");
    };
  }, []);

  return (
    <aside className="demo-bar" aria-label="Demo controls" ref={strip}>
      <p>
        <strong>Demo.</strong> Made-up people. Nothing is sent or saved.
      </p>
      <div className="demo-row">
        <label htmlFor="demo-view">View as</label>
        <select
          id="demo-view"
          value={signedInAs ?? "out"}
          onChange={(event) => {
            const value = event.target.value as DemoPerson | "out";
            demo.signInAs(value === "out" ? null : value);
          }}
        >
          {VIEWS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="demo-row">
        <label htmlFor="demo-night">Meetup</label>
        <select id="demo-night" value={night} onChange={(event) => demo.setNight(event.target.value as DemoNight)}>
          {NIGHTS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <label htmlFor="demo-spaces">Spaces</label>
        <select
          id="demo-spaces"
          value={spacesValue(spaces)}
          onChange={(event) => demo.setSpaces(event.target.value === "none" ? null : Number(event.target.value))}
        >
          {spacesChoices.map(({ value, label }) => (
            <option key={spacesValue(value)} value={spacesValue(value)}>
              {label}
            </option>
          ))}
        </select>
        {/* A Ladder night of the Ladder season, seated, or back to a Swiss night. */}
        {!casual && (
          <button type="button" onClick={() => demo.setLadder(!ladder)}>
            {ladder ? "Make it a Swiss meetup" : "Make it a Ladder meetup"}
          </button>
        )}
        {/* A casual meetup: nothing is paired until it starts, and whoever arrives after that is paired. */}
        {!ladder && (
          <button type="button" onClick={() => demo.setCasual(!casual)}>
            {casual ? "Make it a Swiss meetup" : "Make it a social meetup"}
          </button>
        )}
        {/* With a board count the app keeps finding games after the start. Set before it starts. */}
        {casual && (
          <>
            <label htmlFor="demo-boards">Boards</label>
            <select
              id="demo-boards"
              value={spacesValue(boards)}
              disabled={!boardsCanChange}
              onChange={(event) => demo.setBoards(event.target.value === "none" ? null : Number(event.target.value))}
            >
              {BOARDS.map(({ value, label }) => (
                <option key={spacesValue(value)} value={spacesValue(value)}>
                  {label}
                </option>
              ))}
            </select>
          </>
        )}
        {casualCanStart && (
          <button type="button" onClick={() => demo.startCasual()}>
            Start the meetup
          </button>
        )}
        {/* What the rest of the room does at a meetup that keeps finding games, so a player's card can be seen in each state. */}
        {canWantAGame && (
          <button type="button" onClick={() => demo.someoneWantsAGame()}>
            Someone wants a game
          </button>
        )}
        {canEndAGame && (
          <button type="button" onClick={() => demo.aGameEnds()}>
            A game ends
          </button>
        )}
        {lateArrival !== null && (
          <button type="button" onClick={() => demo.someoneArrives()}>
            {lateArrival} arrives late
          </button>
        )}
        {/* What an organizer and the room would do, so a night in progress can be looked at. */}
        {/* The other boards report and wait out their window, as phones around the room do. */}
        {roomCanReport && (
          <button type="button" onClick={() => demo.roomReports()}>
            The room reports
          </button>
        )}
        {roundToPlay !== null && (
          <button type="button" onClick={() => demo.playRoundOut()}>
            Play round {roundToPlay} out
          </button>
        )}
        {roundToPlay === null && nextRound !== null && (
          <button type="button" onClick={() => demo.pairNextRound()}>
            Pair round {nextRound}
          </button>
        )}
        {canClose && (
          <button type="button" onClick={() => demo.closeNight()}>
            Close the meetup
          </button>
        )}
      </div>
      {/* The viewer's made-up opponent plays their side of the result. */}
      {opponent && (
        <div className="demo-row" role="group" aria-label={`Your opponent, ${opponent.name}`}>
          <span>{opponent.name}</span>
          {opponent.moves.includes("report") && (
            <button type="button" onClick={() => demo.opponentMoves("report")}>
              Reports first
            </button>
          )}
          {opponent.moves.includes("race") && (
            <button type="button" aria-pressed={opponent.racing} onClick={() => demo.opponentMoves("race")}>
              Reports when you do
            </button>
          )}
          {opponent.moves.includes("dispute") && (
            <button type="button" onClick={() => demo.opponentMoves("dispute")}>
              Disputes
            </button>
          )}
        </div>
      )}
      <div className="demo-row">
        {linkWaitingFor && (
          <button type="button" onClick={() => demo.openEmailLink()}>
            Open the email link
          </button>
        )}
        {/* What the email says, for typing on the sign-in screen as a player would. */}
        {codeWaiting && (
          <span>
            Code in the email: <strong className="demo-code">{codeWaiting}</strong>
          </span>
        )}
        {/* Last season is over and in no list: its page is where an organizer awards its trophies,
            and where everyone then sees who won. */}
        {signedInAs && (
          <button type="button" onClick={() => reload(`/season/${DEMO_LAST_SEASON_ID}`)}>
            Open last season
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            demo.setGoogle(!googleOn);
            reload();
          }}
        >
          {googleOn ? "Switch Google off" : "Switch Google on"}
        </button>
        <button
          type="button"
          onClick={() => {
            demo.signInAs(null);
            // The query makes this a new address every time, so the browser really loads it.
            reload(`/?demo=${Date.now()}${EXPIRED_LINK}`);
          }}
        >
          Try an expired link
        </button>
        {/* What the club raising the version of the rules and terms does to a player. */}
        {canAskAboutTerms && (
          <button type="button" onClick={() => demo.askAboutTermsAgain()}>
            Ask me to agree again
          </button>
        )}
        {/* What an admin's ban does to a player: the suspended page, and lifting it. */}
        {suspension === "can-suspend" && (
          <button type="button" onClick={() => demo.suspendMe()}>
            Suspend me for 30 days
          </button>
        )}
        {suspension === "suspended" && (
          <button type="button" onClick={() => demo.liftMySuspension()}>
            Lift my suspension
          </button>
        )}
        {/* An admin takes the organizer's role away while their screen is open: the next tap says so. */}
        {canTakeMyRole && (
          <button type="button" onClick={() => demo.takeMyRole()}>
            An admin makes me a player
          </button>
        )}
      </div>
    </aside>
  );
}
