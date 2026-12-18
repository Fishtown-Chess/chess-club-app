// The night page's sections in the order of the evening's phase, the rest folded into one
// "More for today" row at the foot.
import { Children, isValidElement, type ReactNode } from "react";

/**
 * Its children in the order given, by key; one whose key isn't named comes after them. The
 * sections are written once, in one place, and this puts them in the phase's order. Those
 * not named in `open` fold, in that order, into one row at the foot.
 */
export function Arranged({ order, open, children }: { order: readonly string[]; open: readonly string[]; children: ReactNode }) {
  // Children.toArray marks the keys it was given with ".$".
  const keyOf = (key: string | null) => (key ?? "").replace(/^\.\$/, "");
  const place = (key: string | null) => {
    const at = order.indexOf(keyOf(key));
    return at === -1 ? order.length : at;
  };
  const sorted = Children.toArray(children)
    .filter(isValidElement)
    .sort((a, b) => place(a.key) - place(b.key));
  const shown = sorted.filter((child) => open.includes(keyOf(child.key)));
  const folded = sorted.filter((child) => !open.includes(keyOf(child.key)));
  return (
    <>
      {shown}
      {folded.length > 0 && (
        <details key="more" className="earlier organize-more">
          <summary className="label">More for today</summary>
          {folded}
        </details>
      )}
    </>
  );
}
