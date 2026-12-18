// A tray: a short list or one small task that belongs to the screen under it,
// brought up from the bottom of the screen and put away again. Who is coming, the ways to add a
// night to a calendar, what to do when something is wrong at a board. It is the same layer as the
// app's confirmations and the menu (SheetLayer in lib/Sheet.tsx): the page behind is dimmed and
// out of reach, Tab stays inside, Escape and a tap on the dimmed page close it, and the keyboard
// goes back to whatever opened it.
//
// "Close" is a button at the top of the tray, not at its foot: in a browser the bottom edge of a
// phone is the browser's, and a tap there can go to its toolbar. There is no swipe
// to dismiss, for the same reason. Anything long, or with steps, is a page, not a tray.
import { useId, useRef, type ReactNode } from "react";
import { SheetLayer } from "./Sheet";

interface Props {
  /** The tray's name, at its top: "Who's coming". */
  title: string;
  /** One muted line under the name: "20 of 20 spaces". */
  detail?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** A class beside `sheet tray`. */
  className?: string;
}

export function Tray({ title, detail, onClose, children, className }: Props) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <SheetLayer role="dialog" labelledBy={`${id}-title`} className={className ? `tray ${className}` : "tray"} first={heading} onBack={onClose}>
      <div className="tray-head">
        <div className="tray-names">
          <h2 className="tray-title" id={`${id}-title`} tabIndex={-1} ref={heading}>
            {title}
          </h2>
          {detail && <p className="small muted">{detail}</p>}
        </div>
        <button type="button" className="button button-small" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="tray-body">{children}</div>
    </SheetLayer>
  );
}
