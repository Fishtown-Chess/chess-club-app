// The line where a one-tap action was just done on the organizer's night screen: what the
// tap did, and "Undo". It takes the place of the row's own button for about ten seconds, so
// nothing on the page moves when it comes or goes.
import type { JustDone, Undoing } from "../../organize/organize";

export function UndoLine({
  item,
  undoing,
  busy,
  run,
  about,
  listItem = false,
}: {
  item: JustDone;
  undoing: Undoing;
  busy: string | null;
  /** The write that takes the action back. */
  run: () => Promise<unknown>;
  /** What a refusal names: "Round 2, board 9", a player's name. */
  about: string;
  /** In a list of people the line is a row of the list. */
  listItem?: boolean;
}) {
  const Row = listItem ? "li" : "div";
  return (
    // When it was done, so the night page can tell the latest tap's line from an earlier one's, and
    // which row it is, so the page can put the keyboard on it once the tap has gone through.
    <Row className="just-done" data-at={item.at} data-key={item.key}>
      {/* Read out once, when the line appears. A results row, or the night page for any other row, puts
          the keyboard here after the tap that made it. */}
      <span role="status" tabIndex={-1}>
        {item.text}
      </span>
      <button
        type="button"
        className="button button-quiet"
        disabled={busy !== null || !undoing.armed(item)}
        onClick={() => undoing.undo(item, run, about)}
      >
        Undo
      </button>
    </Row>
  );
}
