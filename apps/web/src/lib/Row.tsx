// The app's row: something at the start (a person's initials, an icon, a
// place in a table), a name, at most one muted line under it, and something at the end (a figure, a
// chip, a button, a chevron). Where the row goes somewhere the whole of it is the link or the
// button, 52px tall, and it has no underline: an underline is for a link inside a sentence.
import type { ReactNode } from "react";
import { Link } from "react-router";

interface Props {
  /** Where the row goes. With it the whole row is a link. */
  to?: string | undefined;
  /** What a tap does. With it the whole row is a button. */
  onClick?: (() => void) | undefined;
  /** At the start: an Avatar, an Icon, a place. */
  lead?: ReactNode;
  /** The row's name: a person, a place in the app, a setting. */
  title: ReactNode;
  /** One muted line under the name. */
  detail?: ReactNode;
  /** At the end: a figure, a chip, a small button. */
  trail?: ReactNode;
  /** A chevron at the end, on a row that goes somewhere. */
  chevron?: boolean;
  /** The page this row leads to is the one the person is on. */
  current?: boolean;
  /** A class beside `row`. */
  className?: string;
}

export function Row({ to, onClick, lead, title, detail, trail, chevron = false, current = false, className }: Props) {
  const look = className ? `row ${className}` : "row";
  const inside = (
    <>
      {lead}
      <span className="row-main">
        <span className="row-title">{title}</span>
        {detail && (
          <>
            {" "}
            <span className="row-detail">{detail}</span>
          </>
        )}
      </span>
      {trail && (
        <>
          {" "}
          {trail}
        </>
      )}
      {chevron && <span className="chevron" aria-hidden="true" />}
    </>
  );
  if (to !== undefined) {
    return (
      <Link className={look} to={to} onClick={onClick} {...(current ? { "aria-current": "page" as const } : {})}>
        {inside}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={look} onClick={onClick}>
        {inside}
      </button>
    );
  }
  return <div className={look}>{inside}</div>;
}

/** Rows that belong together, on a raised card with a rule between them. */
export function RowGroup({ children, label, className }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <div className={className ? `row-group ${className}` : "row-group"} {...(label ? { role: "group", "aria-label": label } : {})}>
      {children}
    </div>
  );
}
