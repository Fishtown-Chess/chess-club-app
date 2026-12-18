// The organizer's night page says what a refused tap came to in a strip fixed to the foot of the
// screen (.night-said), over the page, so nothing moves when it comes or goes. But a control tapped
// near the foot of the screen ended up under it: half of "Pair round 2" was covered by the message
// about that very tap. So when a message comes up, the place the organizer last
// tapped is scrolled up just clear of the strip, if the strip covers it. Nothing else moves.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** The room left between the control and the strip, as between blocks on a screen (space-3). */
const CLEAR = 16;

/** The control last tapped, and where it was on the page then, from the page's top. */
interface Tapped {
  control: Element;
  top: number;
  bottom: number;
}

/**
 * Use once on the page. `said` changes each time a new message comes up (the time it was said),
 * and is null while there is none.
 */
export function useClearOfStrip(page: RefObject<HTMLElement | null>, strip: RefObject<HTMLElement | null>, said: number | null) {
  const tapped = useRef<Tapped | null>(null);
  useEffect(() => {
    const element = page.current;
    if (!element) return;
    const note = (event: Event) => {
      const control = event.target instanceof Element ? event.target.closest("button, a, input, select, summary") : null;
      if (!control || strip.current?.contains(control)) return;
      const { top, bottom } = control.getBoundingClientRect();
      tapped.current = { control, top: top + window.scrollY, bottom: bottom + window.scrollY };
    };
    element.addEventListener("click", note, true);
    return () => element.removeEventListener("click", note, true);
  });
  useLayoutEffect(() => {
    const last = tapped.current;
    if (said === null || !strip.current || !last) return;
    const area = strip.current.getBoundingClientRect();
    // A strip with no height has not been laid out: there is no screen to keep anything clear on.
    if (area.bottom <= area.top) return;
    // The control itself if it is still there; else the place it was, as a result's buttons give
    // way to "Correct it" in the same row. Only while that place is on the screen: when the page
    // has moved away from it, there is nothing under the strip to bring back.
    const now = last.control.isConnected
      ? last.control.getBoundingClientRect()
      : { top: last.top - window.scrollY, bottom: last.bottom - window.scrollY };
    if (now.top >= window.innerHeight || now.bottom <= 0) return;
    const covered = now.bottom + CLEAR - area.top;
    if (covered > 0) window.scrollBy({ top: covered });
  }, [said, strip]);
}
