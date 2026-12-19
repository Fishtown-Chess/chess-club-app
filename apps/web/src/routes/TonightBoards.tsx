// The round's boards on the Tonight screen: every board of the latest round, folded
// behind one row while the player's own game is on, the rounds before, and the table so far.
import { roundWaitsOnLine, stillToPlay, waitingOnTheRound, type Round, type Tonight, type YourRound } from "../events/events";
import { ON_THE_BOARDS } from "./find-a-game";
import { NightStandingsSoFar, RoundBoards } from "./NightTables";

/**
 * The row the round's boards fold behind: "All 4 boards", and the byes said apart, which are no
 * boards ("All 4 boards and the bye", "All 4 boards and 2 byes", "1 board and the bye").
 */
function allBoards(round: { boards: readonly { black: unknown }[] }): string {
  const games = round.boards.filter((board) => board.black !== null).length;
  const byes = round.boards.length - games;
  const boards = games === 1 ? "1 board" : `All ${games} boards`;
  return byes === 0 ? boards : `${boards} and ${byes === 1 ? "the bye" : `${byes} byes`}`;
}

interface BoardsProps {
  tonight: Tonight;
  /** The latest round. */
  current: Round;
  /** The player's part in it. */
  yours: YourRound | null;
  /** Every game of the round has its result. */
  over: boolean;
  casual: boolean;
  /** A social meetup that keeps finding games: the list is the games on now, not a round. */
  room?: boolean;
  userId: string;
}

/**
 * The latest round's boards. While the player's own game is still to play or report, they fold
 * behind one row, and so they do for a bye, the odd-room one or one they asked for:
 * the card says their round. Once their game has a result they are waiting on the rest of
 * the room, so the boards are open, under a line that says which ones the round is waiting on.
 * Between rounds, for someone with no board, and when theirs is the only one, they are open
 * too, with no line: nobody there is waiting on a board.
 */
export function CurrentRoundBoards({ tonight, current, yours, over, casual, room = false, userId }: BoardsProps) {
  // Nobody is playing: a heading over an empty list would say nothing.
  if (room && current.boards.length === 0) return null;
  const title = room ? ON_THE_BOARDS : `Round ${current.number}`;
  // The player's own section on a night in sections: the board they are on says it.
  const mine = current.boards.find((board) => board.white.userId === userId || board.black?.userId === userId);
  const waitsOn = waitingOnTheRound(yours, over) && !casual ? roundWaitsOnLine(current, mine?.section) : null;
  if (!over && (stillToPlay(yours) || yours?.kind === "bye" || yours?.kind === "requested-bye") && current.boards.length > 1) {
    return (
      <details className="earlier all-boards">
        <summary className="label">{allBoards(current)}</summary>
        <RoundBoards tonight={tonight} round={current} me={userId} title={title} />
      </details>
    );
  }
  return (
    <>
      {waitsOn && (
        <p className="notice next-round" role="status">
          {waitsOn}
        </p>
      )}
      <h2 className="label">{room ? ON_THE_BOARDS : casual ? "Where everyone starts" : `Round ${current.number}, all boards`}</h2>
      <RoundBoards tonight={tonight} round={current} me={userId} title={title} />
    </>
  );
}

/**
 * The night's boards under the player's part of the screen: the latest round's, the rounds before
 * behind a row each, and the table so far. `withoutCurrent` leaves the latest round's out, for a
 * player waiting on the round: the screen has put them straight under their card.
 */
export function TonightBoards({ withoutCurrent = false, ...props }: BoardsProps & { withoutCurrent?: boolean }) {
  const { tonight, casual, userId } = props;
  const { rounds } = tonight;
  return (
    <>
    <>
      {!withoutCurrent && <CurrentRoundBoards {...props} />}
      {rounds
        .slice(0, -1)
        .reverse()
        .map((round) => (
          <details key={round.number} className="earlier">
            <summary className="label">Round {round.number}</summary>
            <RoundBoards tonight={tonight} round={round} me={userId} title={`Round ${round.number}`} over />
          </details>
        ))}
      {!casual && <NightStandingsSoFar tonight={tonight} me={userId} />}
    </>
    </>
  );
}
