// The app's big confirmations ask in a sheet from the bottom of the screen (rule 5):
// changing someone's role, closing a night. Small actions that can be taken back keep their
// in-place question (Confirm) or offer Undo instead.
//
// While the sheet is up the page behind it is dimmed and out of reach: a tap there, Escape or "Not
// now" closes it, and Tab goes round the sheet's own buttons. When it closes, the keyboard goes back
// to whatever opened it. That much is SheetLayer, which the menu on a phone is built on too.
import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

interface Props {
  /** The question, which names the sheet: "Make Jo Kim an organizer?" */
  question: ReactNode;
  /** What going ahead does, and whether it can be taken back, in a paragraph or two. */
  children?: ReactNode;
  /**
   * What the question needs filled in before going ahead, under what it says: a ban's length and
   * reason. Kept out of the sheet's description, so a screen reader opens on the question
   * and what it means, not every label of the form.
   */
  fields?: ReactNode;
  /** The button that goes ahead, in the action's own words: "Make organizer", "Close the night". */
  yes: string;
  /** What that button says while its write is in flight: "Saving", "Closing". */
  working?: string | undefined;
  /** The write is in flight: the sheet stays up, and neither button can be tapped. */
  busy?: boolean;
  /** Going ahead can't be done just now; the sheet says why. "Not now" still works. */
  disabled?: boolean;
  onYes: () => void;
  /** "Not now", Escape, or a tap on the dimmed page. */
  onBack: () => void;
}

/** What Tab stops at inside the sheet. */
const STOPS = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Puts everything on the page but `layer` out of reach while it is up: no tap, no Tab, nothing a
 * screen reader reads. Gives each element back as it was.
 */
function holdPageBack(layer: HTMLElement): () => void {
  const held = Array.from(document.body.children).filter(
    (element): element is HTMLElement => element instanceof HTMLElement && element !== layer && !["SCRIPT", "STYLE", "TEMPLATE"].includes(element.tagName),
  );
  const before = held.map((element) => ({ element, inert: element.hasAttribute("inert"), hidden: element.getAttribute("aria-hidden") }));
  for (const element of held) {
    element.setAttribute("inert", "");
    element.setAttribute("aria-hidden", "true");
  }
  return () => {
    for (const { element, inert, hidden } of before) {
      element.toggleAttribute("inert", inert);
      if (hidden === null) element.removeAttribute("aria-hidden");
      else element.setAttribute("aria-hidden", hidden);
    }
  };
}

interface LayerProps {
  /** What the sheet is to a screen reader: a question that needs an answer, or a plain dialog. */
  role: "alertdialog" | "dialog";
  /** The id of the element that names the sheet, or `label` when nothing on it does. */
  labelledBy?: string | undefined;
  label?: string | undefined;
  describedBy?: string | undefined;
  /** A class for the sheet itself, beside `sheet`. */
  className?: string | undefined;
  /** What takes the keyboard when the sheet opens, so a screen reader reads it first. */
  first: RefObject<HTMLElement | null>;
  /** A write is in flight: Escape and a tap on the dimmed page do nothing. */
  busy?: boolean;
  /** Escape, or a tap on the dimmed page. */
  onBack: () => void;
  children: ReactNode;
}

/**
 * What every sheet is (the confirmations here, and the menu in src/menu): a layer over the page,
 * which is dimmed and out of reach behind it, and the sheet at the bottom of the screen. A tap on
 * the dimmed page or Escape is the way back, Tab goes round the sheet's own controls, and when it
 * goes, the keyboard goes back to whatever opened it. Render it while it is up, and not otherwise:
 * it opens when it is drawn and closes when it goes.
 */
export function SheetLayer({ role, labelledBy, label, describedBy, className, first, busy = false, onBack, children }: LayerProps) {
  const layer = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  // The latest of these, for the listeners set up once when the sheet opens.
  const back = useRef({ busy, onBack });
  useLayoutEffect(() => {
    back.current = { busy, onBack };
  });

  useEffect(() => {
    // What had the keyboard when the sheet opened: it gets it back when the sheet closes.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const giveBack = layer.current ? holdPageBack(layer.current) : () => undefined;
    first.current?.focus();

    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || back.current.busy) return;
      event.preventDefault();
      back.current.onBack();
    };
    // Should anything put the keyboard on the page behind, it comes back to the sheet.
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && !layer.current?.contains(event.target)) first.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
      giveBack();
      if (opener?.isConnected) opener.focus();
    };
  }, [first]);

  // Tab goes round the sheet's own controls and never out to the page or the browser's own bar.
  function keepTabInside(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || !sheet.current) return;
    const stops = Array.from(sheet.current.querySelectorAll<HTMLElement>(STOPS));
    const firstStop = stops[0];
    const last = stops.at(-1);
    if (!firstStop || !last) {
      event.preventDefault();
      return;
    }
    const at = document.activeElement;
    if (event.shiftKey && (at === firstStop || !stops.includes(at as HTMLElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (at === last || !stops.includes(at as HTMLElement))) {
      event.preventDefault();
      firstStop.focus();
    }
  }

  return createPortal(
    <div className="sheet-layer" ref={layer}>
      {/* The page, dimmed. A tap on it is the way back. */}
      <div className="sheet-dim" aria-hidden="true" onClick={() => !busy && onBack()} />
      <div
        className={className ? `sheet ${className}` : "sheet"}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={label}
        aria-describedby={describedBy}
        ref={sheet}
        onKeyDown={keepTabInside}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * A question from the bottom of the screen, with the button that goes ahead and "Not now". Render
 * it while the question is asked, and not otherwise: it opens when it is drawn and closes when it
 * goes.
 */
export function Sheet({ question, children, fields, yes, working, busy = false, disabled = false, onYes, onBack }: Props) {
  const id = useId();
  // The question takes the keyboard, so a screen reader reads it first.
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <SheetLayer
      role="alertdialog"
      labelledBy={`${id}-question`}
      describedBy={children ? `${id}-says` : undefined}
      first={heading}
      busy={busy}
      onBack={onBack}
    >
      <h2 className="sheet-question" id={`${id}-question`} tabIndex={-1} ref={heading}>
        {question}
      </h2>
      {children && (
        <div className="sheet-says" id={`${id}-says`}>
          {children}
        </div>
      )}
      {fields && <div className="sheet-fields">{fields}</div>}
      <button type="button" className="button button-primary" disabled={busy || disabled} onClick={onYes}>
        {busy && working ? working : yes}
      </button>
      <button type="button" className="button button-quiet" disabled={busy} onClick={onBack}>
        Not now
      </button>
    </SheetLayer>
  );
}
