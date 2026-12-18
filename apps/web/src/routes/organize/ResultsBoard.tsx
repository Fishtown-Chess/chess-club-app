// The results board on the organizer's night screen: every played game of a round in board
// order, with which boards need the organizer said at the top, each with the organizer's hand on it
// (GameRow). On a night in rating sections the round goes section by section, each
// under its name with what needs the organizer in it.
import type { NightSection } from "@fscc/rules";
import { roundParts, type Round, type Tonight } from "../../events/events";
import type { Act, OrganizerStore, Undoing } from "../../organize/organize";
import type { Settled } from "../../organize/settled";
import { isDisputed, unsettledAs, type PlayedBoard } from "./game-row";
import { GameRow } from "./GameRow";

/** "board 3", "boards 3 and 7", "boards 3, 7 and 9"; "every board" when it is all of several. */
function boardsNamed(boards: readonly PlayedBoard[], all: number, roundOf?: ReadonlyMap<string, number>): string {
  if (boards.length === all && all > 1) return roundOf ? "every game" : "every board";
  // A quad's games are in several rounds: each is named by both.
  if (roundOf) {
    const named = boards.map((board) => `round ${roundOf.get(board.gameId) ?? "?"} board ${board.board}`);
    return named.length === 1 ? named[0]! : `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`;
  }
  const numbers = boards.map((board) => board.board);
  return numbers.length === 1 ? `board ${numbers[0]}` : `boards ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`;
}

interface RowsProps {
  busy: string | null;
  act: Act;
  organize: OrganizerStore;
  closed?: { recompute: () => Promise<unknown> } | undefined;
  /**
   * A round before the latest one of an open night. Players' screens show only the latest round,
   * so nobody could report one of its games again: its results are set here, never sent back.
   */
  earlier?: boolean;
  settled: ReadonlyMap<string, Settled>;
  undoing: Undoing;
  /** The players who have left the night, by id: their unsettled games say so. */
  left?: ReadonlySet<string> | undefined;
  now: Date;
  /** The board's own heading in place of "Results, round N": a Ladder night's quad. */
  heading?: { id: string; text: string } | undefined;
  /**
   * A quad's games, which are in several rounds, by game id: the rows go round by round and say
   * which round each is in. Left out, every row is in `round`.
   */
  roundOf?: ReadonlyMap<string, number> | undefined;
}

/**
 * Every played board of a round on the results board, in board order for the whole round. The
 * rows never change places: when they were sorted with what needs the organizer first, a row slid
 * away as its result went in and a second tap on the same spot wrote a result for the board that
 * slid up under it. What needs the organizer is said at the top, by board number.
 */
export function ResultsBoard({
  round,
  night,
  ...rows
}: RowsProps & {
  round: Round;
  /** The night, for its rating sections: given, a round in sections goes section by section. */
  night?: Pick<Tonight, "night" | "sections">;
}) {
  const headingId = rows.heading?.id ?? `results-${round.number}`;
  const parts = night && !rows.roundOf ? roundParts(night, round) : [{ section: null, round }];
  return (
    <section className="results-board" aria-labelledby={headingId}>
      {/* A round just paired puts the keyboard here: the page now leads with its results. */}
      <h2 className="label" id={headingId} tabIndex={-1}>
        {rows.heading?.text ?? `Results, round ${round.number}`}
      </h2>
      {parts.map(({ section, round: part }) =>
        section === null ? (
          <BoardRows key="all" round={part} {...rows} />
        ) : (
          <section key={section.number} className="section-results" aria-labelledby={`${headingId}-section-${section.number}`}>
            <h3 className="label section-name" id={`${headingId}-section-${section.number}`}>
              {section.label}
            </h3>
            <BoardRows round={part} section={section} {...rows} />
          </section>
        ),
      )}
    </section>
  );
}

/** One round's played boards, or one section's of them, with what needs the organizer said first. */
function BoardRows({
  round,
  section,
  busy,
  act,
  organize,
  closed,
  earlier = false,
  settled,
  undoing,
  left,
  now,
  heading,
  roundOf,
}: RowsProps & { round: Round; section?: NightSection }) {
  const roundNumber = (board: PlayedBoard) => roundOf?.get(board.gameId) ?? round.number;
  const played = round.boards
    .filter((board): board is PlayedBoard => board.black !== null)
    .sort((a, b) => roundNumber(a) - roundNumber(b) || a.board - b.board);
  // A write that fails says which game it was: the message is not beside the row.
  const about = (board: PlayedBoard) =>
    heading && roundOf
      ? `${heading.text}, round ${roundNumber(board)}, board ${board.board}`
      : `Round ${round.number}, ${section ? `${section.label}, ` : ""}board ${board.board}`;
  const disputes = played.filter((board) => isDisputed(board) && !board.noShowClaim);
  const claims = played.filter((board) => board.noShowClaim);
  const unreported = played.filter((board) => board.status === "pending" && !board.noShowClaim);
  const named = (boards: readonly PlayedBoard[]) => boardsNamed(boards, played.length, roundOf);
  const needs = [
    disputes.length ? `${disputes.length} disputed (${named(disputes)})` : null,
    claims.length ? `${claims.length} no-show ${claims.length === 1 ? "claim" : "claims"} (${named(claims)})` : null,
    unreported.length ? `${unreported.length} with no result yet (${named(unreported)})` : null,
  ].filter(Boolean);
  // A section whose only board this round is its bye has nothing to settle.
  if (section && played.length === 0) return <p className="muted">Only a bye this round.</p>;
  return (
    <>
      <p role="status">{needs.length > 0 ? `Needs you: ${needs.join(", ")}.` : "Every game has a result."}</p>
      {/* What a dimmed score is, while the board has one, as the phones say it under their boards list. */}
      {played.some((board) => unsettledAs(board) !== null) && (
        <p className="small muted">A dimmed score is disputed: it counts as it is until you settle it.</p>
      )}
      <ol>
        {played.map((board) => (
          <GameRow
            key={board.gameId}
            board={board}
            busy={busy}
            act={act}
            organize={organize}
            closed={closed}
            settled={settled.get(board.gameId)}
            undoing={undoing}
            about={about(board)}
            canSendBack={!closed && !earlier}
            gone={[board.white.userId, board.black.userId].filter((userId) => left?.has(userId))}
            now={now}
            {...(roundOf ? { round: roundNumber(board) } : {})}
          />
        ))}
      </ol>
    </>
  );
}
