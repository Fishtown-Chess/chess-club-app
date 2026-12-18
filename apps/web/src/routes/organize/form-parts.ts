// What the organizer's forms (a night, a season) share that is not drawn: dropping a field's
// problem once it is changed, and putting the keyboard on what is wrong or on a save that failed.
import { useEffect, useRef } from "react";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
export const SAVE_FAILED = "That didn't save. Check your connection and try again.";

/**
 * The problems still standing once these fields have changed. A field's problem goes as soon as the
 * field is changed: left up until the next Save, it says that a name just typed
 * in is still missing.
 */
export function withoutProblems<T extends Partial<Record<string, unknown>>>(problems: T, changed: readonly string[]): T {
  const after: Partial<Record<string, unknown>> = { ...problems };
  for (const field of changed) delete after[field];
  return after as T;
}

/**
 * Puts the keyboard, and so the screen, on the first field with a problem, as the sign-in and
 * profile screens do. Save is at the foot of a long form and the problem is said under its field,
 * a screen or two above: without this a refused save looks as if nothing happened.
 */
export function showFirstProblem(form: HTMLFormElement, prefix: string, problems: object) {
  const ids = new Set(Object.keys(problems).map((field) => `${prefix}-${field}`));
  const first = Array.from(form.elements).find((control) => ids.has(control.id) && !control.matches(":disabled"));
  if (!(first instanceof HTMLElement)) return;
  first.focus();
  // Mid-screen, so its label above it and what is wrong below it are both in view. A browser
  // leaves a field where it is if it is already on the screen, even at the very top edge.
  first.scrollIntoView?.({ block: "center" });
}

/**
 * A save that failed says so under Save, which can be past the foot of the screen. This puts the
 * keyboard on the message, which brings it into view and has a screen reader read it.
 */
export function useShownFailure(failed: unknown) {
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (failed) message.current?.focus();
  }, [failed]);
  return message;
}
