// The headings over a list's columns on a wide screen. The organizer's history
// lists (past nights, the organizer's nights, who came back, what players said, people) stay lists
// of rows on a laptop, each row a link or a few buttons, and gain columns there. These headings are
// for the eye: each cell says what it is to a screen reader in its own words, so the row reads as a
// whole, and the headings are hidden from it. Below 900px they are display: none.

export interface HeadCell {
  text: string;
  /** Over a column of figures: right-aligned, as they are (rule 4). */
  number?: boolean;
}

/** A `div.wide-head`, with the class that gives the list's columns, before the list. */
export function WideHead({ className, cells }: { className: string; cells: readonly (string | HeadCell)[] }) {
  return (
    <div className={`wide-head ${className}`} aria-hidden="true">
      {cells.map((cell, index) => {
        const { text, number = false } = typeof cell === "string" ? { text: cell } : cell;
        return (
          <span key={`${index}-${text}`} className={`label${number ? " wide-head-number" : ""}`}>
            {text}
          </span>
        );
      })}
    </div>
  );
}
