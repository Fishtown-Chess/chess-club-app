// A casual night's card on the Tonight screen. Its words are casual-night.ts's.
import type { Tonight } from "../events/events";
import { isolateName } from "../events/events";
import { CASUAL_AFTER, CASUAL_NO_BOARD, casualBoardLine, casualPart } from "./casual-night";

/** The player's card on a paired casual night. */
export function CasualCard({ tonight, userId }: { tonight: Tonight; userId: string }) {
  const part = casualPart(tonight, userId);
  if (!part) return null;
  return (
    <div className="your-game">
      <div className="your-game-status after-tap" role="status" aria-label="Your game" tabIndex={-1}>
        {part.kind === "board" ? (
          <>
            <p className="your-board-line">
              <span className="label">Your board</span> <span className="your-board">{part.board}</span>
            </p>
            <p>{casualBoardLine(part)}</p>
            <p className="muted">{CASUAL_AFTER}</p>
          </>
        ) : (
          <>
            <p>{CASUAL_NO_BOARD}</p>
            {part.free.length > 0 && (
              <p className="muted">
                Also without a board: {part.free.map((name) => isolateName(name)).join(", ")}. Find each other and play.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
