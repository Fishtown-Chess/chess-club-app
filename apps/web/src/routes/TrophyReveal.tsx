// A season's trophies: the reveal, and the three standing together once it is over.
//
// Bronze rises in, then silver, then gold, each with its player's name and season points; then the
// three stand together, gold in the middle and highest. About six seconds, once, nothing looping.
// A tap or "Skip" goes straight to the end, and "Watch again" plays it any time after. Under
// reduced motion nothing moves: the trophies are shown standing, with the same words. The end is
// one sentence a screen reader reads once; the drawing itself is hidden from it.
import { useCallback, useEffect, useRef, useState } from "react";
import { Trophy } from "./Trophy";
import { metalOf, onStage, ptsOf, resultInWords, REVEAL_AT, standingTogether, type RevealStep, type Trophy as TrophyRow } from "../trophies/trophies";

interface Props {
  trophies: readonly TrophyRow[];
  /** Play the reveal as the trophies appear: the first visit after the award. */
  play: boolean;
  /** Whether anything may move. Under reduced motion the trophies are shown standing. */
  motion: boolean;
  /** The reveal has reached its end, played through or skipped: this device has watched it. */
  onWatched: () => void;
}

export function TrophyReveal({ trophies, play, motion, onWatched }: Props) {
  // "together" is the end, and where a visit that plays nothing starts.
  const [step, setStep] = useState<RevealStep>(play && motion ? "start" : "together");
  // Whether a reveal has ended on this screen: its result is then said once, as a status.
  const [justEnded, setJustEnded] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const watched = useRef(onWatched);
  useEffect(() => {
    watched.current = onWatched;
  });

  const stop = useCallback(() => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
  }, []);

  const end = useCallback(() => {
    stop();
    setStep("together");
    setJustEnded(true);
    watched.current();
  }, [stop]);

  /** Sets the steps going from the start. */
  const run = useCallback(() => {
    stop();
    // Onto the screen first: after "Award the trophies" the page is still down at the button.
    stage.current?.scrollIntoView?.({ block: "center" });
    timers.current = REVEAL_AT.map(({ step: next, at }) => setTimeout(() => (next === "together" ? end() : setStep(next)), at));
  }, [stop, end]);

  const start = useCallback(() => {
    setJustEnded(false);
    setStep("start");
    run();
  }, [run]);

  // Once, as the trophies appear. With nothing to play, standing still counts as watched: there is
  // no reveal left for the card on Home to point to.
  useEffect(() => {
    if (!play) return stop;
    if (motion) run();
    else watched.current();
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playing = step !== "together";
  const words = resultInWords(trophies);
  return (
    <div className="trophy-reveal" ref={stage}>
      {/* A tap anywhere on the stage skips to the end. The button under it does the same for a keyboard. */}
      <ol className={playing ? "podium playing" : "podium"} aria-hidden="true" onClick={playing ? end : undefined}>
        {standingTogether(trophies).map((trophy) => {
          const metal = metalOf(trophy.place);
          const shown = !playing || onStage(metal, step);
          return (
            <li key={trophy.userId} className={`podium-place podium-${metal}${shown ? "" : " waiting"}${playing && step === metal ? " rising" : ""}`}>
              <Trophy metal={metal} size={metal === "gold" ? 72 : 56} />
              <span className="podium-name">{trophy.displayName}</span>
              <span className="podium-points">{ptsOf(trophy.points)}</span>
            </li>
          );
        })}
      </ol>
      {/* Read once when a reveal ends; plain words for a visit that plays nothing. */}
      {playing ? null : justEnded ? (
        <p className="visually-hidden" role="status">
          {words}
        </p>
      ) : (
        <p className="visually-hidden">{words}</p>
      )}
      {/* One button, so the keyboard stays on it as its words change. Nothing to watch where nothing moves. */}
      {motion && (
        <p className="reveal-actions screen-only">
          <button type="button" className="button button-quiet" onClick={playing ? end : start}>
            {playing ? "Skip" : "Watch again"}
          </button>
        </p>
      )}
    </div>
  );
}
