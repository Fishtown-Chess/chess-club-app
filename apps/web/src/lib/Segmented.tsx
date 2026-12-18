// A segmented control: two or three views of one screen, one shown at a time,
// where the screen used to stack them all. "Boards" and "Table" on a live night; "Table" and
// "Nights" in a season. It is a set of tabs to a screen reader and the keyboard: the arrows move
// between the parts, and each part names the panel it shows. `Segmented` is the control;
// `SegmentPanel` wraps what a part shows.
import { useRef, type KeyboardEvent, type ReactNode } from "react";

export interface Segment<T extends string> {
  value: T;
  /** The word on the part: "Table". */
  label: string;
  /** A count after the word: the 3 of "Nights 3". Read as "Nights, 3". */
  count?: number | undefined;
}

interface Props<T extends string> {
  /** What the parts are views of, for a screen reader: "Swiss night 4". */
  label: string;
  /** Stands before each part's and panel's id, so two controls on one page stay apart. */
  id: string;
  segments: readonly Segment<T>[];
  value: T;
  onChange: (value: T) => void;
}

const segmentTabId = (id: string, value: string) => `${id}-tab-${value}`;
const segmentPanelId = (id: string, value: string) => `${id}-panel-${value}`;

export function Segmented<T extends string>({ label, id, segments, value, onChange }: Props<T>) {
  const list = useRef<HTMLDivElement>(null);

  // Left and right move to the next part and show it, Home and End go to the ends: what tabs do.
  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const at = segments.findIndex((segment) => segment.value === value);
    const last = segments.length - 1;
    const next =
      event.key === "ArrowRight" ? (at === last ? 0 : at + 1)
      : event.key === "ArrowLeft" ? (at <= 0 ? last : at - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : -1;
    const to = segments[next];
    if (!to) return;
    event.preventDefault();
    onChange(to.value);
    list.current?.querySelector<HTMLElement>(`#${CSS.escape(segmentTabId(id, to.value))}`)?.focus();
  }

  return (
    <div className="segmented" role="tablist" aria-label={label} ref={list} onKeyDown={onKey}>
      {segments.map((segment) => {
        const on = segment.value === value;
        return (
          <button
            key={segment.value}
            type="button"
            role="tab"
            id={segmentTabId(id, segment.value)}
            aria-selected={on}
            aria-controls={segmentPanelId(id, segment.value)}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(segment.value)}
          >
            {segment.label}
            {segment.count !== undefined && (
              <>
                {" "}
                <span className="segmented-count">{segment.count}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** What one part shows. Draw it only for the part that is on. */
export function SegmentPanel({ id, value, children, className }: { id: string; value: string; children: ReactNode; className?: string }) {
  return (
    <div className={className} role="tabpanel" id={segmentPanelId(id, value)} aria-labelledby={segmentTabId(id, value)}>
      {children}
    </div>
  );
}

interface ChoiceProps<T extends string> {
  /** What is being chosen, for a screen reader: "Order by". */
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/**
 * The same look for a choice between two or three settings of one list, not views: "Name" or
 * "Rating" on the roster. Each part is a button that says whether it is the one pressed.
 */
export function SegmentedChoice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
