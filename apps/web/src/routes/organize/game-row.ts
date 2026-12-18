// What one game on the organizer's results board says and offers, worked out from the board
// alone, and where the keyboard goes in its row after a tap.
import { useLayoutEffect, useRef } from "react";
import { resultLabel, resultNote, type Board, type BoardResult } from "../../events/events";
import { resultInNames } from "../../organize/organize";

/** A board with a game on it: both players, no bye. */
export type PlayedBoard = Board & { black: NonNullable<Board["black"]> };

/** The results of a game that was played, in board order: White's win, the draw, Black's win. */
export const RESULTS: readonly { result: BoardResult; score: string }[] = [
  { result: "1-0", score: "1-0" },
  { result: "1/2-1/2", score: "½-½" },
  { result: "0-1", score: "0-1" },
];

/**
 * The results of a game that was not played: a win for whoever was there, or nothing for either.
 * The database takes them as it takes a played result; they score, and they move no rating.
 */
export const FORFEITS: readonly BoardResult[] = ["+/-", "-/+", "-/-"];

/** A game's result as reported, even while it is disputed: "1-0", "½-½". */
export const scoreOf = (board: Board) => resultLabel({ ...board, status: "final" });

/** A player says the result is wrong and no organizer has settled it, or a dispute from before it. */
export const isDisputed = (board: Board) => board.result !== null && (board.status === "flagged" || (board.disputedBy ?? null) !== null);

/**
 * Whether the organizer's result here takes the place of a player's report that their Undo should
 * put back as it was: one still waiting from before reports were final at once, or one disputed,
 * whose dispute the result settles and the Undo brings back. A plain correction of a final result
 * is taken back by setting the result it had. A no-show claim is settled by its own buttons.
 */
export const reportOn = (board: Board) =>
  board.result !== null && !board.noShowClaim && board.reportedBy !== null && (board.status !== "final" || isDisputed(board));

/**
 * Why a game's result can still change, if it can (rule 3): "disputed" while a player says
 * it is wrong, "waiting" for a report from before that still inside its window.
 * Null for a settled result, a game with none, and a no-show claim, which says what it is in its own words.
 */
export function unsettledAs(board: Board): "waiting" | "disputed" | null {
  return board.noShowClaim ? null : resultNote(board);
}

/** A player's name on this board, from their id: "Someone" for anyone else. */
export function nameOn(board: PlayedBoard, userId: string | null): string {
  return userId === board.white.userId ? board.white.displayName : userId === board.black.userId ? board.black.displayName : "Someone";
}

/** The row's line under its title: where the game stands, and who said what about it. */
export function gameLine(board: PlayedBoard): string {
  const name = (userId: string | null) => nameOn(board, userId);
  const reported = board.result ? scoreOf(board) : "";
  const claim = board.noShowClaim;
  const disputed = !claim && isDisputed(board);
  if (claim) return `${name(claim.claimedBy)} says ${name(claim.absentUserId)} isn't here.`;
  if (disputed) {
    // Who says it's wrong: either player, the one who reported it included. A dispute
    // from before that was always the other player's.
    const disputer =
      board.disputedBy ?? (board.reportedBy === board.white.userId ? board.black.userId : board.reportedBy === board.black.userId ? board.white.userId : null);
    const says = board.disputedAs ?? "that's wrong.";
    const whoReported = board.reportedBy ? `${name(board.reportedBy)} reported ${reported}.` : `The result is ${reported}.`;
    const what =
      disputer !== null && disputer === board.reportedBy ? `${name(disputer)} says their own report is wrong: ${says}` : `${name(disputer)} says: ${says}`;
    return `${whoReported} ${what}${board.status === "final" ? " It counts as it is until you settle it." : ""}`;
  }
  if (board.status === "submitted") {
    // A report from before reports were final at once, still waiting: it is final in a few minutes, as before.
    return `Reported ${reported}${board.reportedBy ? ` by ${name(board.reportedBy)}` : ""}. It is final in a few minutes, or when the next round is paired.`;
  }
  if (board.status === "pending") return "No result yet.";
  // A final result names who won, not only the score.
  return `Final: ${board.result ? resultInNames(board.result, board.white.displayName, board.black.displayName) : resultLabel(board)}.`;
}

/**
 * Where the keyboard goes once what a tap changed in a row is drawn. The control tapped gives
 * way to another, or is switched off while its write is in flight, and the keyboard fell to the top of
 * a page several screens long. "line" is what a tap just set, with its Undo; "title" the row's own
 * first line, which says which board it is; the others are the row's controls and notes by name.
 */
export type FocusNext = "line" | "title" | "correct" | "note" | "forfeits" | "forfeit-toggle";

/**
 * The row's places for the keyboard, and `setFocusNext` to send it to one once the row is drawn
 * again with no write in flight.
 */
export function useRowFocus(busy: string | null) {
  // A ref, looked at after every drawing of the row: a tap changes other state, or starts a write,
  // and either draws the row again. It is looked at as each drawing goes on the screen (a layout
  // effect), not after: while a line is up the page is drawn again every second, and a tap that
  // landed after one of those drawings, before React had looked, was answered by that drawing,
  // which had no note or line yet, so the keyboard went to the board's first line instead.
  const focusNext = useRef<FocusNext | null>(null);
  const setFocusNext = (next: FocusNext) => {
    focusNext.current = next;
  };
  const rowRef = useRef<HTMLLIElement>(null);
  const titleRef = useRef<HTMLParagraphElement>(null);
  const correctRef = useRef<HTMLButtonElement>(null);
  const noteRef = useRef<HTMLParagraphElement>(null);
  const forfeitNoteRef = useRef<HTMLParagraphElement>(null);
  const forfeitToggleRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const next = focusNext.current;
    if (next === null || busy !== null) return;
    const targets: Record<FocusNext, HTMLElement | null | undefined> = {
      line: rowRef.current?.querySelector<HTMLElement>(".just-done [role='status']"),
      title: titleRef.current,
      correct: correctRef.current,
      note: noteRef.current,
      forfeits: forfeitNoteRef.current,
      "forfeit-toggle": forfeitToggleRef.current,
    };
    // A write that was refused leaves the row as it was: its first line says which board it is. The
    // page doesn't move for it: the place is where the tap was, and when the sections change places
    // the night page keeps what is in hand in view itself.
    (targets[next] ?? titleRef.current)?.focus({ preventScroll: true });
    focusNext.current = null;
  });
  return { setFocusNext, rowRef, titleRef, correctRef, noteRef, forfeitNoteRef, forfeitToggleRef };
}
