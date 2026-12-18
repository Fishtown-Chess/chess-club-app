// A chip: a state or a short fact as a mark, in the mono label style, where a
// screen used to spend a sentence. "Round 1 of 5", "Open", "10+0". The live chip carries the red dot
// and a red edge: red is for what is live or waiting on the person looking (rule 2).
import type { ReactNode } from "react";

export function Chip({ children, look = "plain" }: { children: ReactNode; look?: "plain" | "live" | "filled" }) {
  return <span className={look === "plain" ? "chip" : `chip chip-${look}`}>{children}</span>;
}

/** Chips in a row that wraps. */
export function Chips({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <p className="chips" {...(label ? { "aria-label": label } : {})}>
      {children}
    </p>
  );
}
