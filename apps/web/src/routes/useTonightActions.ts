// What the player's taps on the Tonight screen do: one write at a time, what it came
// to when it didn't go through, and where the keyboard goes once the screen shows what it made.
import { useEffect, useRef, useState } from "react";
import {
  CheckInKeptError,
  ClaimTooSoonError,
  GameChangedError,
  noShowClaimOpensAt,
  noShowClaimWaitLine,
  gameStep,
  resultFor,
  yourEarlierGames,
  yourRound,
  type EventStore,
  type Tonight as TonightData,
  type YourGame as YourGameData, roundsPairedFor } from "../events/events";
import { NightFullError } from "../events/spaces";
import { yourLadderGames } from "../ladder/ladder";
import { closedFirstNote, movedOnNote, pairedFirstNote, roundTakenBack, type Note, type Settle, type TakenBack } from "./your-game";

/** A tap on the player's own card or block, or on what they say about their game. */
export type Action = "sign-up" | "withdraw" | "off-waitlist" | "check-in" | "undo-check-in" | "leave" | Settle["kind"];

/**
 * The screen's taps for `tonight` as shown, through `events`, for `userId`. `load` looks at the night
 * again after each write; `recheckList` tells the strip and the dot that the player's place on the
 * list may have changed. Put `page` on the screen's section: the keyboard goes there after a tap.
 */
export function useTonightActions(
  events: EventStore | null,
  userId: string | null,
  tonight: TonightData | null,
  load: () => Promise<TonightData | null | undefined>,
  recheckList: () => void,
) {
  const night = tonight?.night;
  const [busy, setBusy] = useState<Action | null>(null);
  const [failed, setFailed] = useState(false);
  /** A check-in the database refused because the night is full: where they stand, not a lost connection. */
  const [full, setFull] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [takenBack, setTakenBack] = useState<TakenBack | null>(null);
  /** What the player said about their game got there after the night closed: said on the closed night. */
  const [closedFirst, setClosedFirst] = useState<{ nightId: string; text: string } | null>(null);
  /** What the player said about their game got there after the next round was paired: said above the new round's card. */
  const [pairedFirst, setPairedFirst] = useState<{ nightId: string; round: number; text: string } | null>(null);
  /** The night the player just took themselves off the waitlist for, on this screen: the quiet card says so. */
  const [offWaitlist, setOffWaitlist] = useState<string | null>(null);

  // A tap on "Count me in", "Check in", "Yes, I'm leaving" and the like takes its button away, or
  // holds it disabled while the write goes, and the keyboard dropped to the top of the page.
  // Once the screen shows what the database says now, it goes to what the tap made:
  // the message when it didn't go through, or else the player's own line, the card's or the
  // block's, which a screen reader then reads. YourGame does the same for results.
  const page = useRef<HTMLElement>(null);
  const tapped = useRef(false);
  useEffect(() => {
    if (!tapped.current || busy !== null) return;
    tapped.current = false;
    const shown = page.current;
    (shown?.querySelector<HTMLElement>(":scope > .problem[role=alert]") ?? shown?.querySelector<HTMLElement>(".after-tap"))?.focus();
  });

  async function act(action: Action) {
    if (busy || !events || !userId || !night) return;
    tapped.current = true;
    setBusy(action);
    setFailed(false);
    setFull(false);
    setTakenBack(null);
    setPairedFirst(null);
    try {
      if (action === "sign-up") await events.signUp(night.id, userId);
      else if (action === "withdraw" || action === "off-waitlist") await events.withdraw(night.id, userId);
      else if (action === "check-in") await events.checkIn(night.id, userId);
      // Leaving during the night is taking your own check-in back: you aren't paired again.
      else await events.undoCheckIn(night.id, userId);
    } catch (error) {
      if (error instanceof NightFullError) {
        setFull(true);
        await load();
        setBusy(null);
        return;
      }
      // Their own check-in, kept by the database: the night closed as they tapped. Nothing to say
      // but what the screen shows once it has looked again, as before the store could tell.
      if (error instanceof CheckInKeptError) {
        await load();
        setBusy(null);
        return;
      }
      console.error(`Could not ${action}`, error);
      failedTap();
      return;
    }
    // It worked: show what the database says now, and only then let the next tap in.
    await load();
    if (action === "sign-up" || action === "withdraw" || action === "off-waitlist") {
      setOffWaitlist(action === "off-waitlist" ? night.id : null);
      recheckList();
    }
    setBusy(null);
  }

  /**
   * A tap whose write failed. The error and the button must agree, so the button is free the
   * moment the error shows. The screen still looks at what the database says now, but nothing
   * waits for that: on a connection that has gone, the look takes several seconds to give up, and
   * the button would go on saying "Checking you in" beside "That didn't go through". A second tap
   * while the look is on its way does no harm: a repeat of any of these writes changes nothing, or
   * is refused and the game shown where it stands.
   */
  function failedTap() {
    setFailed(true);
    setBusy(null);
    void load();
  }

  /**
   * Writes what the player says about their game, then shows the game as the database has it. When
   * the game moved on first (the opponent reported at the same moment, the result went final) that
   * is not an error: the screen shows where the game is now, with a line saying what happened.
   */
  async function settle(action: Settle, game: YourGameData) {
    if (busy || !events || !userId || !night) return;
    const before = gameStep(game, userId).kind;
    setBusy(action.kind);
    setFailed(false);
    setNote(null);
    setTakenBack(null);
    setClosedFirst(null);
    setPairedFirst(null);
    let movedOn = false;
    try {
      if (action.kind === "report") await events.reportResult(game.gameId, userId, resultFor(action.say, game.colour));
      else if (action.kind === "dispute") {
        // The organizer reads who the player says won, by name.
        const [white, black] = game.colour === "white" ? [game.you, game.opponent] : [game.opponent, game.you];
        const names = { white: white.displayName, black: black.displayName };
        await events.disputeResult(game.gameId, userId, resultFor(action.say, game.colour), names);
      }
      else await events.claimNoShow(game.gameId, userId, game.opponent.userId);
    } catch (error) {
      if (error instanceof GameChangedError) movedOn = true;
      // Said too soon after pairing: when it opens, by the game, and nothing failed.
      else if (error instanceof ClaimTooSoonError) {
        const opens = error.opensAt ?? noShowClaimOpensAt(game);
        setNote({ gameId: game.gameId, step: before, text: opens ? noShowClaimWaitLine(game.opponent.displayName, opens) : error.message });
        setBusy(null);
        return;
      } else {
        console.error(`Could not ${action.kind}`, error);
        failedTap();
        return;
      }
    }
    const after = await load();
    if (movedOn) {
      // The game as it is now, in whichever round it is: a dispute can be about an earlier one.
      const latestNow = after ? yourRound(after, userId) : null;
      // On a Ladder night every round is played at once: any of the player's games.
      const gamesNow =
        after?.night.format === "ladder"
          ? yourLadderGames(after, userId)
          : [...(latestNow?.kind === "playing" ? [latestNow] : []), ...(after ? yourEarlierGames(after, userId) : [])];
      const gameNow = gamesNow.find((candidate) => candidate.gameId === game.gameId);
      const stepNow = gameNow ? gameStep(gameNow, userId) : null;
      // The game is gone because an organizer took its round back. The database refuses a write
      // about a game that isn't there as it refuses one about a game that moved on, and nothing
      // is wrong with the connection: say what happened.
      const taken = roundTakenBack(game, night.id, after);
      if (taken) setTakenBack(taken);
      // The night was closed first. Nothing is wrong with the connection either: say what happened.
      else if (after?.night.id === night.id && after.night.status === "closed") {
        const text = closedFirstNote(action);
        if (text) setClosedFirst({ nightId: night.id, text });
      }
      // The next round was paired first, which made this one's results final. The
      // game is still there, in an earlier round: say what happened, not to check the connection.
      // Never on a Ladder night, whose rounds are all there from the start and settle nothing.
      else if (
        action.kind !== "dispute" &&
        after?.night.id === night.id &&
        after.night.format !== "ladder" &&
        roundsPairedFor(after, userId) > game.round
      ) {
        // On a night in sections, the player's own section's next round.
        const next = roundsPairedFor(after, userId);
        setPairedFirst({ nightId: night.id, round: next, text: pairedFirstNote(action, game.round, next) });
      }
      // Refused, and yet nothing moved: that was no race, so say it didn't go through.
      else if (stepNow === null || stepNow.kind === before) setFailed(true);
      else {
        const text = movedOnNote(action, stepNow, game);
        if (text) setNote({ gameId: game.gameId, step: stepNow.kind, text });
      }
    }
    setBusy(null);
  }

  return { busy, failed, full, note, takenBack, closedFirst, pairedFirst, offWaitlist, act, settle, page };
}
