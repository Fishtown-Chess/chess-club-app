// The organizer's taps on the night page: one write at a time through act(), what a
// refusal came to, the lines with "Undo" a tap leaves, the question being asked, and where the
// keyboard goes after. A moment after the sections change places no tap is taken.
import { useCallback, useEffect, useRef, useState } from "react";
import { NOT_ORGANIZER, roleTakenAway, stillUp, TableBehindError, UNDO_ARMS_MS, type JustDone, type OrganizerStore, type Undoing } from "../../organize/organize";
import { noAnswer, refusal, SETTLE_MS, type Phase, type Told } from "./organize-night";
import { inHand, inView, lineFor, rowAfterUndo, useKeyboardAfterTap, type KeyboardTo, type Placed } from "./useKeyboardAfterTap";

/** What the night page asks before a tap that can't be taken back in one more tap. */
// "unpair-1" and "unpair-2" are a section's own, on a night in rating sections.
export type Asking = "cancel" | "close" | "unpair" | "unpair-1" | "unpair-2" | "swap" | "unseat" | "delete" | null;

/**
 * The page's state for taps, for `phase`, the phase of the evening it is in, and `load`, which looks
 * at the night again after each write.
 */
export function useNightActions(organize: OrganizerStore | null, load: () => Promise<unknown>, now: () => Date, phase: Phase | null) {
  const [busy, setBusy] = useState<string | null>(null);
  const [told, setTold] = useState<Told | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  /** One-tap actions just done, each said where its tap was with "Undo", for about ten seconds. */
  const [justDone, setJustDone] = useState<readonly JustDone[]>([]);
  const [, setTick] = useState(0);
  // While such a line is up the screen is drawn again every second, so "Undo" can be tapped once it
  // has waited, and the line goes when its time is up.
  const linesUp = justDone.length > 0;
  useEffect(() => {
    if (!linesUp) return;
    const timer = window.setInterval(() => {
      setTick((n) => n + 1);
      setJustDone((before) => (stillUp(before, now().getTime()).length === before.length ? before : stillUp(before, now().getTime())));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [linesUp, now]);

  // When the phase changes the sections change places. The page goes back to its top, where the
  // next thing to do now is, and for a moment no tap is taken: a finger on its way to a button
  // must not land on whatever has moved under it. But a look again can bring the change while the
  // organizer is typing, and their own tap on a round's last result brings it with that result's
  // "Undo". What they have in hand stays on the screen instead.
  const phaseBefore = useRef<Phase | null>(null);
  // Where the keyboard goes once a tap's write is done, and where it was last put.
  const keyboardTo = useRef<KeyboardTo | null>(null);
  const placed = useRef<Placed | null>(null);
  const quietUntil = useRef(0);
  useEffect(() => {
    if (phase === null) return;
    if (phaseBefore.current !== null && phaseBefore.current !== phase) {
      quietUntil.current = now().getTime() + SETTLE_MS;
      const held = inHand(placed.current, now().getTime());
      if (!held) (document.scrollingElement ?? document.documentElement).scrollTop = 0;
      else if (!inView(held)) held.scrollIntoView?.({ block: "center" });
    }
    phaseBefore.current = phase;
  }, [phase, now]);

  useKeyboardAfterTap(keyboardTo, placed, busy, now);
  /** The control the latest tap was made with: the keyboard goes back to it from the message's OK. */
  const tapped = useRef<HTMLElement | null>(null);
  const saidRef = useRef<HTMLDivElement>(null);

  /**
   * `then` is where the keyboard goes once the write has gone through: what the tap made, where the
   * control tapped has gone. Without it, the line with "Undo" the tap left, or else the control
   * itself if it is still there. A refusal puts it on what is said about it. A results row puts it
   * where its own tap left off, before this looks. False when the tap was not taken.
   */
  const act = useCallback(
    (name: string, run: () => Promise<unknown>, about?: string, done?: Omit<JustDone, "at">, then?: KeyboardTo): boolean => {
      if (busy || now().getTime() < quietUntil.current) return false;
      const control = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      tapped.current = control;
      setBusy(name);
      setTold(null);
      setAsking(null);
      void (async () => {
        let went = false;
        try {
          await run();
          went = true;
          if (done) {
            const at = now().getTime();
            setJustDone((before) => [...stillUp(before, at).filter((item) => item.key !== done.key), { ...done, at }]);
          }
        } catch (error) {
          console.error(`Could not ${name}`, error);
          // An admin may have taken the organizer's role away while this screen was open: then that
          // is what is said, not that the night changed on another phone.
          const taken = organize ? await roleTakenAway(organize, error) : false;
          setTold({
            about: about ?? null,
            lines: taken ? [NOT_ORGANIZER] : refusal(error),
            at: now().getTime(),
            goesWhenBack: !taken && noAnswer(error),
            tableBehind: !taken && error instanceof TableBehindError,
          });
        }
        await load();
        keyboardTo.current = went ? () => then?.() ?? (done ? lineFor(done.key) : null) ?? (control?.isConnected ? control : null) : () => saidRef.current;
        setBusy(null);
      })();
      return true;
    },
    [busy, load, now, organize],
  );

  // What the rows need for "Undo". It waits a moment before it can be tapped: it appears
  // where the organizer's finger just was. Taking an action back is an ordinary write through act().
  const armed = (item: JustDone) => now().getTime() - item.at >= UNDO_ARMS_MS;
  const undoing: Undoing = {
    done: stillUp(justDone, now().getTime()),
    armed,
    undo: (item, run, about) => {
      if (busy || !armed(item)) return;
      // The line goes only once the write is under way: act() can still turn the tap away (while the
      // page settles after its sections moved), and then "Undo" must stay to be tapped again.
      if (act(`undo-${item.key}`, run, about, undefined, () => rowAfterUndo(item))) {
        setJustDone((before) => before.filter((other) => other.key !== item.key));
      }
    },
  };

  return { busy, told, setTold, asking, setAsking, act, undoing, tapped, saidRef };
}
