// What every page needs when the address changes, kept in one place so no screen has to think
// about it: the browser's title, and where the keyboard and a screen reader are. The app's layout
// uses it once, around whatever screen is showing.
//
// Nothing here knows the screens. It reads the page's own heading (its first h1) from the page,
// and watches the page for the moment a screen that was loading gets one.
import { useEffect, useRef, type MouseEvent, type RefObject } from "react";
import { useLocation } from "react-router";
import { useClub } from "../club/useClub";

/**
 * "Tonight · Rookwood Chess Club": the page's heading, then the club's name. The club alone
 * for a page with no heading yet, and for the homepage, whose heading is the club's name.
 */
export function titleFor(heading: string | null | undefined, club: string): string {
  const words = heading?.replace(/\s+/g, " ").trim();
  return words && words !== club ? `${words} · ${club}` : club;
}

/** A field someone may be typing in. Focus is never taken out of one. */
const FIELD = "input, textarea, select, [contenteditable]";

/**
 * Use once, with the element that holds the page (the `main`).
 *
 * The title follows the page's heading: "Season 1 · Rookwood Chess Club", and the club's
 * name alone while a screen is still loading and has no heading.
 *
 * After someone follows a link inside the app, focus moves to the new page's heading, so a screen
 * reader says where they are now and the keyboard starts from there. It moves once per address,
 * when that page first has a heading. It does not move on the first page of a visit, wherever the
 * guards send it while it loads; nor when a screen refreshes itself; nor out of a field.
 *
 * Returns the click handler for a "skip to the main content" link: it puts focus on the page.
 */
export function usePage(main: RefObject<HTMLElement | null>): (event: MouseEvent) => void {
  const { pathname } = useLocation();
  const club = useClub().name;

  // Has anyone tapped or pressed a key since the page loaded? Until they have, a change of address
  // is the app finding its feet (a guard sending a signed-out visitor to sign in), not a link followed.
  const acted = useRef(false);
  useEffect(() => {
    const note = () => {
      acted.current = true;
    };
    document.addEventListener("click", note, true);
    document.addEventListener("keydown", note, true);
    return () => {
      document.removeEventListener("click", note, true);
      document.removeEventListener("keydown", note, true);
    };
  }, []);

  /** The address this last ran for: null before the first page. */
  const last = useRef<string | null>(null);
  /** The page now showing is owed the focus, once it has a heading. */
  const owed = useRef(false);

  useEffect(() => {
    const page = main.current;
    if (!page) return;
    if (last.current !== null && last.current !== pathname && acted.current) owed.current = true;
    last.current = pathname;

    const look = () => {
      const heading = page.querySelector("h1");
      const title = titleFor(heading?.textContent, club);
      if (document.title !== title) document.title = title;
      if (!heading || !owed.current) return;
      owed.current = false;
      if (document.activeElement?.matches(FIELD)) return;
      // A heading takes focus only when it is told to; it is not a stop for the Tab key.
      if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
      // The page stays where it is scrolled: only the focus moves.
      heading.focus({ preventScroll: true });
    };
    look();
    // A screen that loads first shows its loading line ("Loading tonight…") and gets its heading later.
    const watcher = new MutationObserver(look);
    watcher.observe(page, { childList: true, subtree: true, characterData: true });
    return () => watcher.disconnect();
  }, [main, pathname, club]);

  return (event: MouseEvent) => {
    // Not by the address: "#main" there would only be in the way.
    event.preventDefault();
    main.current?.focus();
  };
}
