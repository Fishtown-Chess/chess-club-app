// The player's own game on the Tonight screen: their board, where its result is, and
// what they can do about it, each with a second tap to make sure.
import { useEffect, useId, useRef, useState } from "react";
import {
  gameStep,
  noShowClaimOpensAt,
  timeToBoardLine,
  noShowClaimWaitLine,
  type BoardPlayer,
  type GameStep,
  type YourGame as YourGameData,
  type YourRound,
  type YourSay,
} from "../events/events";
import { Confirm } from "../lib/Confirm";
import { useEachMinuteUntil } from "../lib/useEachMinuteUntil";
import { changedLine, colourLine, COUNTS_AT_ONCE, nextUp, rematchLine, reportQuestion, SAYS, stepText, timeOddsLine, WHAT_WAS_IT, type Note, type Settle } from "./your-game";

type Asking = { kind: "report"; say: YourSay } | { kind: "dispute" } | { kind: "claim" } | null;

/**
 * What the player can do about their game at this step: report it, say the result is wrong (theirs
 * or the opponent's report), or say the opponent isn't here, each with a second tap
 * to make sure. Keyed by the step, so a question half asked is put away when the game moves on.
 */
function GameActions({
  game,
  step,
  busy,
  settle,
}: {
  game: YourGameData;
  step: GameStep;
  /** The write in flight, if any. */
  busy: string | null;
  settle: (action: Settle) => void;
}) {
  const [asking, setAsking] = useState<Asking>(null);
  // After a tap changes the question, put the keyboard and the screen reader on the new one: the
  // question when there is one, or else the first button.
  const actions = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    actions.current?.querySelector<HTMLElement>(".game-question, button")?.focus();
  }, [asking]);
  const ask = (next: Asking) => {
    moved.current = true;
    setAsking(next);
  };
  // Which button started the write in flight, so only that one says it is working.
  const [tapped, setTapped] = useState<string | null>(null);
  const whenItEnds = useId();
  // A no-show claim opens five minutes after the round is paired: until then the
  // card says when, and the button comes when it does.
  const claimOpens = noShowClaimOpensAt(game);
  const opensAt = claimOpens?.getTime() ?? null;
  const claimWait = opensAt === null ? 0 : opensAt - Date.now();
  const [, setOpened] = useState(0);
  useEffect(() => {
    const wait = opensAt === null ? 0 : opensAt - Date.now();
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setOpened((n) => n + 1), wait + 250);
    return () => window.clearTimeout(timer);
  }, [opensAt]);

  const name = game.opponent.displayName;
  const working = busy !== null;
  /** A button; `writes` names the write it starts, so it can say it is working on it. */
  const button = (
    label: string,
    onClick: () => void,
    { primary = false, quiet = false, writes = null as Settle["kind"] | null, workingLabel = "" } = {},
  ) => (
    <button
      key={label}
      type="button"
      className={primary ? "button button-primary" : quiet ? "button button-quiet" : "button"}
      disabled={working}
      onClick={() => {
        setTapped(label);
        onClick();
      }}
    >
      {writes !== null && busy === writes && tapped === label ? workingLabel : label}
    </button>
  );
  const goBack = button("Go back", () => ask(null), { quiet: true });
  const prompt = (text: string, more?: string) => (
    <>
      <p tabIndex={-1} className="game-question">
        {text}
      </p>
      {more && <p className="muted">{more}</p>}
    </>
  );

  if (step.kind === "to-report") {
    if (asking?.kind === "report") {
      const { say } = asking;
      return (
        <div className="game-actions" ref={actions}>
          <Confirm
            yes="Report it"
            working="Reporting"
            busy={busy === "report"}
            disabled={working}
            holdBack
            onYes={() => settle({ kind: "report", say })}
            onBack={() => ask(null)}
          >
            {prompt(reportQuestion(say, name), COUNTS_AT_ONCE)}
          </Confirm>
        </div>
      );
    }
    if (asking?.kind === "claim") {
      return (
        <div className="game-actions" ref={actions}>
          <Confirm
            yes="Yes, say so"
            working="Sending"
            busy={busy === "claim"}
            disabled={working}
            holdBack
            onYes={() => settle({ kind: "claim" })}
            onBack={() => ask(null)}
          >
            {prompt(`Say ${name} isn't here?`, `An organizer checks, and if ${name} hasn't come, the point is yours.`)}
          </Confirm>
        </div>
      );
    }
    // "When it ends", then the three answers side by side, all the same weight: a
    // highlighted "I won" would invite mis-taps and wrong reports. The words name the group.
    return (
      <div className="game-actions" ref={actions}>
        <p tabIndex={-1} className="label game-question" id={whenItEnds}>
          When it ends
        </p>
        <div className="choices" role="group" aria-labelledby={whenItEnds}>
          {SAYS.map(({ say, label }) => button(label, () => ask({ kind: "report", say })))}
        </div>
        {claimOpens !== null && claimWait > 0 ? (
          <p className="muted">{noShowClaimWaitLine(name, claimOpens)}</p>
        ) : (
          button("My opponent isn't here", () => ask({ kind: "claim" }), { quiet: true })
        )}
      </div>
    );
  }

  // A result that counts, played over the board: either player can say it's wrong while the night is
  // open, the one who reported it included. A forfeit is an organizer's to change.
  if (step.kind === "final" && step.say !== null) {
    if (asking?.kind === "dispute") {
      return (
        <div className="game-actions" ref={actions}>
          {prompt(WHAT_WAS_IT)}
          <div className="choices">
            {SAYS.filter(({ say }) => say !== step.say).map(({ say, label }) =>
              button(label, () => settle({ kind: "dispute", say }), { writes: "dispute", workingLabel: "Sending" }),
            )}
          </div>
          {goBack}
        </div>
      );
    }
    // Quiet: the result stands, and most of the time there is nothing to do about it.
    return (
      <div className="game-actions" ref={actions}>
        {button("That's wrong", () => ask({ kind: "dispute" }), { quiet: true })}
      </div>
    );
  }
  return null;
}

/**
 * The two players on the card, White first: a filled square for White and an outlined one
 * for Black, the name, and the club rating at the right in mono. The colour is said in words to a
 * screen reader; the name is isolated, so one written right to left keeps to its side.
 */
function Players({ game, userId }: { game: YourGameData; userId: string }) {
  const [white, black] = game.colour === "white" ? [game.you, game.opponent] : [game.opponent, game.you];
  const row = (player: BoardPlayer, colour: "White" | "Black") => (
    <li key={colour}>
      <span className={colour === "White" ? "colour-mark colour-white" : "colour-mark colour-black"} aria-hidden="true" />
      <span className="your-player-name">
        <span className="visually-hidden">{colour}: </span>
        <bdi>{player.displayName}</bdi>
        {player.userId === userId && <span className="muted"> (you)</span>}
      </span>
      {player.rating !== null && (
        <>
          {" "}
          <span className="your-player-rating">{player.rating}</span>
        </>
      )}
    </li>
  );
  return (
    <ul className="your-players">
      {row(white, "White")}
      {row(black, "Black")}
    </ul>
  );
}

/**
 * The player's games in the rounds before this one: each result, and while the night
 * is open, "That's wrong" on one that counts, as on the card. Folded: most nights nothing is wrong.
 */
export function YourEarlierGames({
  games,
  userId,
  busy,
  note,
  settle,
}: {
  games: readonly YourGameData[];
  userId: string;
  busy: string | null;
  note: Note | null;
  settle: (game: YourGameData, action: Settle) => void;
}) {
  // What is in the fold is drawn once it is opened: folded, nothing in it is there to tap.
  const [open, setOpen] = useState(false);
  if (games.length === 0) return null;
  return (
    <details className="earlier your-earlier-games" open={open || undefined} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="label">Your earlier games today</summary>
      {open && <ul className="plain-list">
        {games.map((game) => {
          const step = gameStep(game, userId);
          const where = stepText(step, game);
          const noted = note !== null && note.gameId === game.gameId && note.step === step.kind ? note.text : null;
          return (
            <li key={game.gameId}>
              <p>
                <span className="label">Round {game.round}</span> Board {game.board}, against <bdi>{game.opponent.displayName}</bdi>
              </p>
              <div role="status">
                {where && <p>{where.text}</p>}
                {where?.more && step.kind !== "final" && <p className="muted">{where.more}</p>}
                {noted && <p className="muted">{noted}</p>}
              </div>
              <GameActions key={`${game.gameId}:${step.kind}`} game={game} step={step} busy={busy} settle={(action) => settle(game, action)} />
            </li>
          );
        })}
      </ul>}
    </details>
  );
}

/** What an organizer changed on the player's games in other rounds, a line each. */
function Changed({ lines }: { lines: readonly string[] }) {
  return lines.map((line) => <p key={line}>{line}</p>);
}

/**
 * The player's own part in the latest round, big enough to read from across the table:
 * their board and colour and who they play, the bye, or that they are sitting this one out. On a
 * board, where its result is and what they can do about it.
 */
export function YourGame({
  yours,
  over,
  lastRound,
  userId,
  busy,
  note,
  settle,
  gone = null,
  timeControl,
  changed = [],
}: {
  yours: Exclude<YourRound, { kind: "not-checked-in" }>;
  over: boolean;
  lastRound: boolean;
  userId: string;
  /** The write in flight, if any. */
  busy: string | null;
  note: Note | null;
  settle: (action: Settle) => void;
  /** Set once the player has left: said in place of what comes next. */
  gone?: string | null;
  /** The night's time control, said on the card while the game is on. */
  timeControl?: { minutes: number; increment: number } | undefined;
  /**
   * What an organizer changed on the player's games in earlier rounds, while it stands, a line each
   * (changedLines()). The game on the card says its own.
   */
  changed?: readonly string[];
}) {
  // What the player taps on the card is put away when the game moves on: "Report it" goes once the
  // report is in. Focus would drop to the top of the page, so when it was on the card
  // and has nowhere left to be, it goes to what the card says now, which a screen reader then reads.
  const card = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  const moment = yours.kind === "playing" ? `${yours.gameId}:${gameStep(yours, userId).kind}` : yours.kind;
  useEffect(() => {
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (hadFocus.current && lost) card.current?.querySelector<HTMLElement>(".your-game-status")?.focus();
  }, [moment, busy]);

  // From the moment the round is paired until a no-show can be claimed, the card says how long the
  // player has to get to their board: the break between rounds is those
  // minutes. Only while the game is still to play and report, the same line for
  // both players, and drawn again as each minute passes.
  const toBoardBy = !over && yours.kind === "playing" && gameStep(yours, userId).kind === "to-report" ? noShowClaimOpensAt(yours) : null;
  useEachMinuteUntil(toBoardBy?.getTime() ?? null);

  const label = `Round ${yours.round}${over ? ", done" : ""}`;
  if (yours.kind === "sitting-out") {
    return (
      <div className="your-game after-tap" role="status" aria-label="Your game" tabIndex={-1}>
        <p className="label">{label}</p>
        {/* Said first: someone who has just walked in and checked in has only "I'm leaving" under this card. */}
        <p>You&apos;re checked in.</p>
        <p>
          {over
            ? lastRound
              ? "You weren't in the last round: it was paired before you checked in."
              : `You weren't in this round: it was paired before you checked in. You'll be on a board in round ${yours.round + 1}.`
            : lastRound
              ? "You're not in the last round: it was paired before you checked in."
              : "You're not in this round: it was paired before you checked in. You'll be on a board in the next one."}
        </p>
        <Changed lines={changed} />
      </div>
    );
  }
  if (yours.kind === "bye") {
    return (
      <div className="your-game after-tap" role="status" aria-label="Your game" tabIndex={-1}>
        <p className="label">{label}</p>
        <p className="your-board">Bye</p>
        {/* Only the first bye of a night scores: a second says so, not "counts as a win". */}
        {yours.second ? (
          <p>
            There's an odd number in the room, so each round one person sits out.
            {over ? " Round " + yours.round + " was yours again." : " This round it's you again."} A second bye at the same meetup
            scores nothing.
          </p>
        ) : (
          <p>
            There's an odd number in the room, so each round one person sits out. Your first bye of the meetup counts as a win.
            {over ? " Round " + yours.round + " was yours." : " This round it's you."}
          </p>
        )}
        <Changed lines={changed} />
        {gone ? <p className="muted">{gone}</p> : over && <p className="muted">{nextUp(yours.round, lastRound)}</p>}
      </div>
    );
  }
  // A round the player asked to sit out: no points, and nothing to do.
  if (yours.kind === "requested-bye") {
    return (
      <div className="your-game after-tap" role="status" aria-label="Your game" tabIndex={-1}>
        <p className="label">{label}</p>
        <p className="your-board">Bye</p>
        <p>You asked to sit this round out, so there are no points for it.</p>
        <Changed lines={changed} />
        {gone ? <p className="muted">{gone}</p> : over && <p className="muted">{nextUp(yours.round, lastRound)}</p>}
      </div>
    );
  }
  const step = gameStep(yours, userId);
  const where = stepText(step, yours);
  const noted = note !== null && note.gameId === yours.gameId && note.step === step.kind ? note.text : null;
  // An organizer changed the result the player had, or sent it back: said before
  // where the game is now, so the card never changes under them without a word.
  const change = yours.organizerChange;
  const changedHere = change
    ? changedLine({ round: yours.round, colour: yours.colour, opponent: yours.opponent.displayName, result: yours.result, change }, true)
    : null;
  // While the player has a result to report, that is all the card asks of them.
  const asking = step.kind === "to-report";
  const toBoard = timeToBoardLine(toBoardBy, new Date());
  return (
    <div
      className="your-game"
      ref={card}
      onFocus={() => {
        hadFocus.current = true;
      }}
      onBlur={(event) => {
        // Gone somewhere else on the page; a button taken away leaves for nowhere, and that is kept.
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) hadFocus.current = false;
      }}
    >
      {/* What the game is, read out when it changes. The buttons sit outside it. The board's number
          is what the player looks for in the room, so it is large, at the right. */}
      <div className="your-game-status after-tap" role="status" aria-label="Your game" tabIndex={-1}>
        <p className="your-board-line">
          <span className="label">Your board</span> <span className="your-board">{yours.board}</span>
        </p>
        <Players game={yours} userId={userId} />
        {/* Past once the game is over for the player: a result reported either way, a dispute, a claim, or
            final. A dispute once put the round, and so the card, back in the present. */}
        <p>{colourLine(yours.colour, timeControl, over || step.kind !== "to-report")}</p>
        {/* Time odds, suggested and never asked of anyone: one quiet line while the game is still to play. */}
        {yours.timeOdds && !over && step.kind === "to-report" && <p className="muted">{timeOddsLine(yours.timeOdds, yours.opponent.displayName)}</p>}
        {yours.rematch && <p>{rematchLine(yours.opponent.displayName)}</p>}
        {noted && <p className="muted">{noted}</p>}
        {changedHere && <p>{changedHere}</p>}
        {where && <p>{where.text}</p>}
        {where?.more && <p className="muted">{where.more}</p>}
        <Changed lines={changed} />
        {gone ? <p className="muted">{gone}</p> : over && !asking && <p className="muted">{nextUp(yours.round, lastRound)}</p>}
      </div>
      {/* Outside the card's status, which is read out when it changes: a clock in it would be read
          out every minute. It says the same as the board line above, for the eye. */}
      {toBoard && <p className="time-to-board">{toBoard}</p>}
      <GameActions
        key={`${yours.gameId}:${step.kind}`}
        game={yours}
        step={step}
        busy={busy}
        settle={settle}
      />
    </div>
  );
}

