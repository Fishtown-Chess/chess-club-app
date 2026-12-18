// One game on the organizer's results board: where it stands, what each player said, and the
// organizer's hand on it. What it says, and where the keyboard goes in it, are in game-row.ts.
import { useState } from "react";
import type { BoardResult } from "../../events/events";
import { boardNames, resultInNames, type Act, type OrganizerStore, type Undoing } from "../../organize/organize";
import { SET_TO, settledLine, type Settled } from "../../organize/settled";
import { FORFEITS, gameLine, isDisputed, nameOn, reportOn, RESULTS, scoreOf, unsettledAs, useRowFocus, type PlayedBoard } from "./game-row";
import { UndoLine } from "./UndoLine";

/**
 * One game on the results board: where it stands, what each player said, and the organizer's
 * hand on it. A table with no phone gets its result here; a dispute is settled by setting the
 * result; a no-show claim is upheld or rejected; a final result can be corrected or sent back.
 *
 * Entering a result asks nothing first: with fifteen boards a question on every tap is slow.
 * Instead the row stays where it is and, for about ten seconds, says what was set with "Undo" in
 * place of its button, so a wrong tap is seen at once and is one tap to take back.
 */
export function GameRow({
  board,
  busy,
  act,
  organize,
  closed,
  settled,
  undoing,
  about,
  canSendBack,
  gone,
  now,
  round,
}: {
  board: PlayedBoard;
  busy: string | null;
  /** Each write names `about`, so a refusal says which game it was. */
  act: Act;
  organize: OrganizerStore;
  /** For a closed night: after a correction, the table and season are worked out again. */
  closed?: { recompute: () => Promise<unknown> } | undefined;
  /** What an organizer last did to this game, from the audit log: who settled what. */
  settled: Settled | undefined;
  undoing: Undoing;
  /** What a refusal about this game names: "Round 2, board 9". */
  about: string;
  /** Whether a final result can be sent back to no result, for its players to report again. */
  canSendBack: boolean;
  /** Which of the two players has left the night, if either has: their game may be a forfeit. */
  gone: readonly string[];
  now: Date;
  /** The round, said before the board, on a results board with games of several rounds (a Ladder quad). */
  round?: number;
}) {
  // A write names the game as this screen saw it, so a game settled meanwhile on another phone is
  // refused rather than overwritten.
  const seen = { status: board.status, result: board.result };
  // "Correct it" opens the row on the game as it stands. Once the game changes, by the correction
  // or on another phone, the row closes by itself on the new "Final:" line: it
  // stayed open with every button up under the corrected result.
  const standing = `${board.status}:${board.result ?? ""}`;
  const [correctingFrom, setCorrectingFrom] = useState<string | null>(null);
  const correcting = correctingFrom === standing;
  const setCorrecting = (open: boolean) => setCorrectingFrom(open ? standing : null);
  /** The choices for a game that wasn't played are a tap away, apart from the played results. */
  const [forfeiting, setForfeiting] = useState(false);
  // Once the row is drawn again, and no write is in flight, the keyboard goes where the tap left off.
  const { setFocusNext, rowRef, titleRef, correctRef, noteRef, forfeitNoteRef, forfeitToggleRef } = useRowFocus(busy);
  const name = (userId: string | null) => nameOn(board, userId);
  const reported = board.result ? scoreOf(board) : "";
  const claim = board.noShowClaim;
  const disputed = !claim && isDisputed(board);
  const line = gameLine(board);

  /** The result the game stands at, once it is final: its button is shown as chosen. */
  const stands = board.status === "final" ? board.result : null;
  // Each choice says who won, by first name, in the order the board names them, with the score
  // under it: nobody has to remember which name is White.
  const called = boardNames(board.white.displayName, board.black.displayName);
  const choice = (result: BoardResult) => (result === "1-0" ? `${called.white} won` : result === "0-1" ? `${called.black} won` : "Draw");
  /** Sets the result, played or forfeit, through the one guarded write. */
  const enter = (result: BoardResult) => {
    // Tapping the result the game already has changes nothing: a second tap on the same spot,
    // from an organizer not sure the first one took, writes nothing. While correcting, the row
    // closes on the result it has, as there is nothing to change.
    if (stands === result) {
      if (correcting) {
        setCorrecting(false);
        setFocusNext("correct");
      }
      return;
    }
    setFocusNext("line");
    act(
      `result-${board.gameId}`,
      async () => {
        await organize.setResult(board.gameId, result, seen);
        await closed?.recompute();
      },
      about,
      // Either can be taken back at once: a first result goes back to where it was, a
      // player's report waiting or disputed or no result, and a correction to the result it had.
      stands === null
        ? {
            key: `game-${board.gameId}`,
            text: `Board ${board.board} set to ${SET_TO[result]}.`,
            detail: result,
            ...(reportOn(board) ? { fromReport: true as const } : {}),
          }
        : {
            key: `game-${board.gameId}`,
            text: `Board ${board.board} changed to ${SET_TO[result]}.`,
            detail: result,
            was: stands,
            // A disputed report the change settled: its Undo puts the report and its dispute back.
            ...(reportOn(board) ? { fromReport: true as const } : {}),
          },
    );
  };
  const resultButtons = (
    <div className="choices choices-results">
      {RESULTS.map(({ result, score }) => (
        <button
          key={result}
          type="button"
          className="button"
          aria-pressed={stands === null ? undefined : stands === result}
          disabled={busy !== null}
          onClick={() => enter(result)}
        >
          {choice(result)} <span className="score">{score}</span>
        </button>
      ))}
    </div>
  );
  // A forfeit is entered apart from the played results and in a whole sentence, so it can't be
  // taken for one: "Ana wins by forfeit: Ben did not play".
  const forfeits = forfeiting ? (
    <>
      <p className="small muted" tabIndex={-1} ref={forfeitNoteRef}>
        A game that wasn&apos;t played gives its point without moving anyone&apos;s rating.
      </p>
      <div className="choices">
        {FORFEITS.map((result) => (
          <button
            key={result}
            type="button"
            className="button"
            aria-pressed={stands === null ? undefined : stands === result}
            disabled={busy !== null}
            onClick={() => enter(result)}
          >
            {result === "-/-" ? "Neither played: nobody scores" : resultInNames(result, called.white, called.black)}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="button button-quiet"
        onClick={() => {
          setForfeiting(false);
          setFocusNext("forfeit-toggle");
        }}
      >
        It was played after all
      </button>
    </>
  ) : (
    <button
      type="button"
      className="button button-quiet"
      ref={forfeitToggleRef}
      onClick={() => {
        setForfeiting(true);
        setFocusNext("forfeits");
      }}
    >
      Someone didn&apos;t play
    </button>
  );
  const whoLeft = gone.map(name);
  const sendBack = (
    <button
      type="button"
      className="button button-quiet"
      disabled={busy !== null}
      onClick={() => {
        setFocusNext("title");
        act(`reopen-${board.gameId}`, () => organize.reopenGame(board.gameId, seen), about);
      }}
    >
      Send back to no result, so they report again
    </button>
  );
  const needsSettling = claim !== null || disputed;
  // A result that can still change never looks final (rule 3): its score is dimmed, with a
  // dashed tag whose word says why, as the phones' boards list marks a waiting one. The line
  // under it says the same in words, the countdown with it, so the mark is for the eye only.
  const unsettled = unsettledAs(board);
  // The result just set from this screen, while the game still stands at it. A first result
  // is taken back by sending the game back, which an earlier round's game no longer can once the
  // next round is paired on it: there the row offers "Correct it" instead.
  const justSet = undoing.done.find(
    (item) => item.key === `game-${board.gameId}` && stands !== null && stands === item.detail && (item.was !== undefined || canSendBack),
  );

  return (
    <li className={`game-row game-${claim ? "claimed" : board.status}`} ref={rowRef}>
      <p tabIndex={-1} ref={titleRef}>
        {/* The colours are marked as the boards list marks them. */}
        <span className="label">{round === undefined ? `Board ${board.board}` : `Round ${round} · Board ${board.board}`}</span>{" "}
        <span className="label">W</span> {board.white.displayName} v{" "}
        <span className="label">B</span> {board.black.displayName}
        {needsSettling && <span className="label needs-you"> · Needs you</span>}
      </p>
      {unsettled && (
        <p className="game-mark" aria-hidden="true">
          <span className="game-mark-score">{reported}</span> <span className="game-mark-tag">{unsettled}</span>
        </p>
      )}
      <p className={board.status === "final" && !claim ? "muted" : undefined}>{line}</p>
      {/* A player marked as left with the game unsettled: the board says so, where it is settled. */}
      {whoLeft.length > 0 && board.status !== "final" && (
        <p className="notice" role="note">
          {whoLeft.join(" and ")} {whoLeft.length === 1 ? "has" : "have"} left. If this game wasn&apos;t played, it&apos;s a forfeit: &quot;Someone
          didn&apos;t play&quot;, below.
        </p>
      )}
      {settled && <p className="small muted">{settledLine(settled, now)}</p>}
      {claim ? (
        <div className="choices">
          <button
            type="button"
            className="button"
            disabled={busy !== null}
            onClick={() => {
              setFocusNext("title");
              act(`claim-${claim.id}`, () => organize.settleClaim(claim.id, true), about);
            }}
          >
            Uphold: {name(claim.claimedBy)} wins by forfeit
          </button>
          <button
            type="button"
            className="button"
            disabled={busy !== null}
            onClick={() => {
              setFocusNext("title");
              act(`claim-${claim.id}`, () => organize.settleClaim(claim.id, false), about);
            }}
          >
            Reject the claim
          </button>
        </div>
      ) : board.status !== "final" ? (
        <>
          {resultButtons}
          {forfeits}
          {disputed && (
            <button
              type="button"
              className="button button-quiet"
              disabled={busy !== null}
              onClick={() => {
                setFocusNext("title");
                act(`dispute-${board.gameId}`, () => organize.settleDispute(board.gameId), about);
              }}
            >
              It stands as reported
            </button>
          )}
        </>
      ) : justSet ? (
        // "Board 3 set to 1-0. Undo", where "Correct it" will be: undoing puts back the player's
        // report the result took the place of, or sends the game back to no result, or a correction
        // back to the result it had, guarded by the result this screen set, so another phone's change
        // is kept.
        <UndoLine
          item={justSet}
          undoing={undoing}
          busy={busy}
          run={async () => {
            const was = justSet.was;
            // A disputed report's dispute comes back only with restore_report(): setting the result
            // it had would leave the dispute settled.
            if (justSet.fromReport && was !== undefined && stands !== null) {
              setFocusNext("title");
              setCorrectingFrom(null);
              await organize.restoreReport(board.gameId, stands);
              return;
            }
            if (was !== undefined) {
              // The result it had, as a correction is made, with the night's table after it once closed.
              // The row stays closed on it: it was open on that same result before the correction.
              setFocusNext("correct");
              setCorrectingFrom(null);
              await organize.setResult(board.gameId, was, { status: "final", result: stands });
              await closed?.recompute();
              return;
            }
            // Back to where it was: the player's report, as the database still has it, or no result.
            // The keyboard goes to the row's first line, with what the row says and offers after it.
            setFocusNext("title");
            if (justSet.fromReport && stands !== null) await organize.restoreReport(board.gameId, stands);
            else await organize.reopenGame(board.gameId, { status: "final", result: stands });
          }}
          about={about}
        />
      ) : disputed && !correcting ? (
        // "It stands" keeps the result and retires the dispute; "Change it" opens the result buttons,
        // and the result set there settles it.
        <div className="choices">
          <button
            type="button"
            className="button"
            disabled={busy !== null}
            onClick={() => {
              setFocusNext("title");
              act(`dispute-${board.gameId}`, () => organize.settleDispute(board.gameId), about);
            }}
          >
            It stands
          </button>
          <button
            type="button"
            className="button"
            ref={correctRef}
            onClick={() => {
              setCorrecting(true);
              setForfeiting(false);
              setFocusNext("note");
            }}
          >
            Change it
          </button>
        </div>
      ) : correcting ? (
        <>
          <p className="small muted" tabIndex={-1} ref={noteRef}>
            {closed
              ? "A changed result works everyone's ratings out again, then the meetup's table and the season."
              : "A changed result works everyone's ratings out again."}
          </p>
          {resultButtons}
          {forfeits}
          {canSendBack && sendBack}
          <button
            type="button"
            className="button button-quiet"
            onClick={() => {
              setCorrecting(false);
              setFocusNext("correct");
            }}
          >
            Go back
          </button>
        </>
      ) : (
        <button
          type="button"
          className="button button-quiet"
          ref={correctRef}
          onClick={() => {
            setCorrecting(true);
            setForfeiting(false);
            setFocusNext("note");
          }}
        >
          Correct it
        </button>
      )}
    </li>
  );
}
