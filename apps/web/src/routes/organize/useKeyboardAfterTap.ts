// Where the keyboard goes on the organizer's night page after a tap: the control
// tapped gives way to what it did, or is switched off while its write is in flight, and without this
// the keyboard fell to the top of a page several screens long.
import { useEffect, useLayoutEffect, type RefObject } from "react";
import { UNDO_FOR_MS, type JustDone } from "../../organize/organize";

/** Where the keyboard was put after a tap, and when, in milliseconds. */
export interface Placed {
  element: HTMLElement;
  at: number;
}

/**
 * What the organizer has in hand on the night page: the field they are typing in, or what their
 * latest tap came to while it still has the keyboard and for as long as a tap's line with "Undo"
 * stays up (`placed`), or else that line. Null when there is none of those. A heading the
 * keyboard was put on and left on is not in hand later: the page goes to its top then, as it did.
 */
export function inHand(placed: Placed | null, now: number): HTMLElement | null {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused.matches("input, textarea, select") && focused.closest(".organize-night")) return focused;
  if (placed && focused === placed.element && now - placed.at < UNDO_FOR_MS) return placed.element;
  const lines = [...document.querySelectorAll<HTMLElement>(".organize-night .just-done")];
  return lines.sort((a, b) => Number(b.dataset.at) - Number(a.dataset.at))[0] ?? null;
}

/**
 * Where the keyboard goes once a tap's write is done and the page is drawn again.
 * The control tapped gives way to what it did, or is switched off while its write is in flight, and
 * the keyboard fell to the top of a page several screens long. Null leaves it where it is.
 */
export type KeyboardTo = () => HTMLElement | null | undefined;

/** The heading of the first of the page's sections that can take the keyboard: the one the page leads with. */
export const firstSection = () => document.querySelector<HTMLElement>(".organize-night > :is(section, details) > :is(h2[tabindex], summary)");

/** The keyboard is nowhere on the page: the control that had it has gone, or was switched off. */
export const fellToPage = () => document.activeElement === null || document.activeElement === document.body;

/** The line with "Undo" a one-tap action left, by its key: what the line says takes the keyboard. */
export const lineFor = (key: string) => document.querySelector<HTMLElement>(`.organize-night .just-done[data-key="${key}"] [role="status"]`);

/**
 * Puts the keyboard where a tap's write left it to go (`to`), once no write is in flight, if it has
 * fallen to the page, and notes where it put it (`placed`). Called as each drawing goes on the screen.
 */
export function placeKeyboard(to: RefObject<KeyboardTo | null>, placed: RefObject<Placed | null>, busy: string | null, now: number) {
  const find = to.current;
  if (!find || busy !== null) return;
  const target = find();
  if (target?.closest("[inert]")) return;
  to.current = null;
  if (!target || !fellToPage()) return;
  target.focus({ preventScroll: true });
  if (!inView(target)) target.scrollIntoView?.({ block: "center" });
  placed.current = { element: target, at: now };
}

/**
 * The row an Undo puts back, where its line was: a player in the list they were tapped out of, or a
 * bye asked for again. A bye taken back leaves no row: the keyboard goes to giving one again.
 */
export function rowAfterUndo(item: JustDone): HTMLElement | null {
  const list = item.key.startsWith("person-") ? `:${item.detail.split(":")[1] ?? ""}` : "";
  const row = document.querySelector<HTMLElement>(`.organize-night [data-row="${item.key}${list}"]`);
  return row ?? (item.key.startsWith("bye-") ? document.getElementById("give-bye-who") : null);
}

/** Whether it is on the screen. */
export function inView(element: HTMLElement): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  return top >= 0 && bottom <= window.innerHeight;
}

/**
 * Puts the keyboard where a tap's write sent it (`to`, set by the page's act()), and notes where it
 * was last put (`placed`). The keyboard goes there as the page is drawn with the write done, before
 * anything else can be tapped (a layout effect, as a results row does it), and only if it has fallen
 * to the page. Under a sheet that goes in that same drawing the page is still out of reach: then it
 * goes once the sheet has given the page back, which the sheet does after the drawing (the plain
 * effect).
 */
export function useKeyboardAfterTap(to: RefObject<KeyboardTo | null>, placed: RefObject<Placed | null>, busy: string | null, now: () => Date) {
  useLayoutEffect(() => placeKeyboard(to, placed, busy, now().getTime()));
  useEffect(() => placeKeyboard(to, placed, busy, now().getTime()));
}
