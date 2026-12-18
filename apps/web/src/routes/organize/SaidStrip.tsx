// What a tap on the night page came to when it did not go through, and that the page may be out of
// date, said at the bottom of the screen wherever the page is scrolled.
import type { RefObject } from "react";
import { STALE } from "../../lib/Updated";
import { WORK_TABLE_OUT, type Told } from "./organize-night";
import { firstSection } from "./useKeyboardAfterTap";

/**
 * The strip, while there is something to say: with thirty players the page is some 6,000 px tall,
 * and a message under its title was never seen from a tap near its end. It lies over the page, so
 * nothing moves when it comes or goes. "OK" takes it away (`onOk`).
 */
export function SaidStrip({
  stale,
  said,
  busy,
  stripRef,
  saidRef,
  tapped,
  onWorkTableOut,
  onOk,
}: {
  /** The last look at the night failed: what is shown may be out of date. */
  stale: boolean;
  said: Told | null;
  busy: string | null;
  stripRef: RefObject<HTMLDivElement | null>;
  saidRef: RefObject<HTMLDivElement | null>;
  /** The control the latest tap was made with. */
  tapped: RefObject<HTMLElement | null>;
  onWorkTableOut: () => void;
  onOk: () => void;
}) {
  if (!stale && !said) return null;
  return (
    <div className="night-said" ref={stripRef}>
      {stale && (
        <p className="problem" role="alert">
          {STALE}
        </p>
      )}
      {said && (
        <>
          {/* It takes the keyboard when a refused tap left it nowhere. */}
          <div className="problem" role="alert" tabIndex={-1} ref={saidRef}>
            {said.about && <p className="label">{said.about}</p>}
            {said.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          {said.tableBehind && (
            <button type="button" className="button" disabled={busy !== null} onClick={onWorkTableOut}>
              {WORK_TABLE_OUT}
            </button>
          )}
          <button
            type="button"
            className="button button-quiet"
            onClick={() => {
              // The strip goes, and the keyboard with it, if it was here: back to the control
              // tapped, if it is still there, or else to the page's first section.
              if (stripRef.current?.contains(document.activeElement)) {
                const back = tapped.current?.isConnected ? tapped.current : firstSection();
                back?.focus({ preventScroll: true });
              }
              onOk();
            }}
          >
            OK
          </button>
        </>
      )}
    </div>
  );
}
