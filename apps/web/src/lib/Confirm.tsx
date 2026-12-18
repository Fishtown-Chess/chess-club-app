// The second tap: a question, then "Yes, ..." to go ahead or "Go back" to leave it.
import { isValidElement, useEffect, useRef, type ReactNode, type RefObject } from "react";

interface Props {
  /** The question, as the screen words it: usually one paragraph. */
  children: ReactNode;
  /** The button that goes ahead: "Yes, cancel it". */
  yes: string;
  /** What that button says while its write is in flight, if it says anything different. */
  working?: string | undefined;
  /** Its write is in flight. */
  busy?: boolean;
  /** Some write is in flight, so nothing more can be started. */
  disabled: boolean;
  /** The go-ahead button is the screen's main one. */
  primary?: boolean;
  /** "Go back" waits too while a write is in flight. */
  holdBack?: boolean;
  onYes: () => void;
  onBack: () => void;
  /** The button that asked, which "Go back" gives the keyboard back to once it is on the screen again. */
  returnTo?: RefObject<HTMLElement | null>;
}

/**
 * The question and its two buttons, with no wrapper: each screen lays them out its own way.
 *
 * The keyboard: when the question is one plain element, such as a <p>,
 * it takes the keyboard and a screen reader as it appears, so focus doesn't fall to the page when
 * the button that asked is replaced. Not "Yes": a second Enter would go ahead. A question that
 * sets its own tabIndex looks after its own focus, as Leaving and YourGame do.
 */
export function Confirm({ children, yes, working, busy = false, disabled, primary = true, holdBack = false, onYes, onBack, returnTo }: Props) {
  const yesButton = useRef<HTMLButtonElement>(null);
  const takesFocus =
    isValidElement<{ tabIndex?: number }>(children) && typeof children.type === "string" && children.props.tabIndex === undefined;
  useEffect(() => {
    // The question is rendered just before "Yes".
    const question = yesButton.current?.previousElementSibling;
    if (!takesFocus || !(question instanceof HTMLElement)) return;
    question.tabIndex = -1;
    question.focus();
    // Once, as the question appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const back = () => {
    onBack();
    // The button comes back on the next render; it takes the keyboard then.
    if (returnTo) requestAnimationFrame(() => returnTo.current?.focus());
  };
  return (
    <>
      {children}
      <button ref={yesButton} type="button" className={primary ? "button button-primary" : "button"} disabled={disabled} onClick={onYes}>
        {busy && working ? working : yes}
      </button>
      <button type="button" className="button button-quiet" disabled={holdBack && disabled} onClick={back}>
        Go back
      </button>
    </>
  );
}
