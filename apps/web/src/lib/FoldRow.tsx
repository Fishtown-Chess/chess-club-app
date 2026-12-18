import { useState, type ReactNode } from "react";

/**
 * A row that opens in place: a link row's name and detail (lib/LinkRow.tsx), on the app's
 * fold, with the reading under it. For something short enough not to need a page of its own.
 *
 * The reading is on the page only while the row is open, so a shut row adds no headings or lists
 * to a screen that has its own, the Meetup screen above all.
 */
export function FoldRow({ name, detail, children }: { name: string; detail: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="earlier fold-row" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="link-row-words">
          <span>{name}</span> <span className="small muted">{detail}</span>
        </span>
      </summary>
      {/* A box of its own: what a fold holds is not laid out by the fold's own display in every browser. */}
      {open && <div className="fold-row-reading">{children}</div>}
    </details>
  );
}
