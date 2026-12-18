// One row of a list of links: the organizer's nights and seasons, past nights, other seasons,
// the admin's tools. Every list of links looks alike: the name, a detail under it, a status tag
// where there is one, and a chevron. The whole row is the link.
import { Fragment } from "react";
import { Link } from "react-router";

/**
 * One of a row's columns on a wide screen: its words, and what a screen
 * reader hears after them where the column's heading says what a bare figure is ("5", "rounds").
 */
export interface WideCell {
  key: string;
  text: string;
  /** Heard after the text, not shown: the column's heading says it. */
  said?: string;
  /** A figure: mono, with figures that line up, right-aligned (rule 4). */
  number?: boolean;
}

interface Props {
  to: string;
  name: string;
  /** Under the name, small and muted: a day, a date range, a line of description. */
  detail: string;
  /**
   * The detail in the mono label style, in capitals, as the organizer's nights have it:
   * "Sun Nov 22 · 4:00 PM". `said` is how a screen reader hears it, in full.
   */
  mono?: { said: string } | undefined;
  /** On the right, in the label style: "Open", "Draft". */
  tag?: string | undefined;
  /**
   * How the tag looks: a muted word (the default), outlined for a night still in the organizer's
   * hands, or filled for tonight's open night.
   */
  tagLook?: "muted" | "outlined" | "filled" | undefined;
  /** Tonight's open night: the one row drawn as a card with a red border, at the top. */
  card?: boolean;
  /**
   * The row's columns on a wide screen, for a list marked `.night-columns`:
   * the day first, in a column of its own in place of the detail, then the cells after the name.
   * Each is display: none below 900px, and the detail is display: none above it, so a screen reader
   * hears each once and a phone's row is as it was.
   */
  wide?: { when: { shown: string; said?: string | undefined }; cells: readonly WideCell[] } | undefined;
}

/** An `li` for a `ul.past-nights`. */
export function LinkRow({ to, name, detail, mono, tag, tagLook = "muted", card = false, wide }: Props) {
  // The detail gives way to the day's own column on a wide screen.
  const phoneOnly = wide ? " phone-only" : "";
  // The spaces between the parts are for a screen reader, so they don't run together: "Swiss night
  // 4 Saturday, November 14 Open". The row lays its parts out side by side and ignores them.
  return (
    <li className={card ? "link-row-card" : undefined}>
      <Link className="link-row" to={to}>
        <span className="link-row-words">
          <span>{name}</span>{" "}
          {mono ? (
            <>
              <span className={`link-row-when${phoneOnly}`} aria-hidden="true">
                {detail}
              </span>
              <span className={`visually-hidden${phoneOnly}`}>{mono.said}</span>
            </>
          ) : (
            <span className={`small muted${phoneOnly}`}>{detail}</span>
          )}
        </span>
        {wide && (
          <>
            {" "}
            <WideWhen when={wide.when} mono={Boolean(mono)} />
            {wide.cells.map((cell) => (
              <Fragment key={cell.key}>
                {" "}
                <span className={`wide-only link-row-cell${cell.number ? " link-row-number" : ""}`}>
                  {cell.text}
                  {cell.said && (
                    <>
                      {" "}
                      <span className="visually-hidden">{cell.said}</span>
                    </>
                  )}
                </span>
              </Fragment>
            ))}
          </>
        )}
        {tag && (
          <>
            {" "}
            <span className={`label link-row-tag link-row-tag-${tagLook}`}>{tag}</span>
          </>
        )}
        <span className="chevron" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** The day's column on a wide screen: in the mono label style where the detail was, as shown and as said. */
function WideWhen({ when, mono }: { when: { shown: string; said?: string | undefined }; mono: boolean }) {
  if (!when.said) return <span className="wide-only link-row-cell link-row-day">{when.shown}</span>;
  return (
    <span className={`wide-only link-row-cell link-row-day${mono ? " link-row-when" : ""}`}>
      <span aria-hidden="true">{when.shown}</span>
      <span className="visually-hidden">{when.said}</span>
    </span>
  );
}
