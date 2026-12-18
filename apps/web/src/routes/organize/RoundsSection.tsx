// The night page's "Rounds" section: who is in and who sits out, what holds the next
// round up, pairing it (or a round robin), the next round's count and hold,
// requested byes, and the latest round's boards, with swapping two players
// and taking its pairing back. On a night in rating sections, once round 1 is
// paired, each section has all of that for its own rounds.
import { useRef } from "react";
import type { PairingBlocker } from "@fscc/rules";
import { describeBlocker, describeRoundRobin, describeRoundRobinOffer, type ClubFunctions, type NightStatus } from "../../functions/functions";
import { nightInSection, pairsBySection, sectionsOf, type EventStore, type Night, type Round, type Tonight } from "../../events/events";
import { Confirm } from "../../lib/Confirm";
import type { Act, OrganizerNight, OrganizerStore, Undoing } from "../../organize/organize";
import { RoundBoards } from "../NightTables";
import { roomLine, sectionRoomLine } from "./organize-night";
import { SittingOut } from "./SittingOut";
import { SwapBoards } from "./SwapBoards";
import type { KeyboardTo } from "./useKeyboardAfterTap";
import type { Asking } from "./useNightActions";

/**
 * What a round robin would be, for the organizer choosing: the first line on the page, and the rest
 * (who sits out each round, and that it needs the same players for the whole meetup) folded under it.
 */
function RoundRobinSays({ lines }: { lines: readonly string[] }) {
  const [first, ...rest] = lines;
  return (
    <>
      {first && <p>{first}</p>}
      {rest.length > 0 && (
        <details className="more-help">
          <summary>What that means for the meetup</summary>
          {rest.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </details>
      )}
    </>
  );
}

export function RoundsSection({
  night,
  details,
  status,
  pairingUnknown,
  me,
  busy,
  act,
  organize,
  events,
  functions,
  undoing,
  asking,
  setAsking,
  toRounds,
  toResults,
  now,
}: {
  night: OrganizerNight;
  details: Tonight;
  status: NightStatus | null;
  /** The pairing server didn't answer: what to say about it. */
  pairingUnknown: string | null;
  me: string;
  busy: string | null;
  act: Act;
  organize: OrganizerStore;
  events: EventStore;
  functions: ClubFunctions;
  undoing: Undoing;
  asking: Asking;
  setAsking: (asking: Asking) => void;
  /** Where the keyboard goes after asking again or taking a pairing back: the button that pairs, or the heading. */
  toRounds: KeyboardTo;
  /** A round just paired: its results, which the page now leads with. On a night in sections, a section's. */
  toResults: (round: number, section?: number) => KeyboardTo;
  now: () => Date;
}) {
  const latest = details.rounds.at(-1) ?? null;
  // A round robin for a small room. The server says when one is on offer and
  // where a night that began as one stands; this only puts names and words to it.
  const nameOf = (userId: string) => details.attendees.find((person) => person.userId === userId)?.displayName ?? "one player";
  const robinOffer = status?.canPair && status.nextRound === 1 && status.roundRobin?.state === "offered" ? status.roundRobin : null;
  const robinNow = status ? describeRoundRobin(status.roundRobin, status.nextRound, nameOf) : null;
  // Once round 1 of a night in sections is paired, each section pairs its own rounds.
  const apart = pairsBySection(details);
  const shared = { night, busy, act, organize, functions, asking, setAsking, toRounds, toResults, now, me };
  return (
    <section className="organize-rounds" aria-labelledby="organize-rounds">
      <h2 className="label" id="organize-rounds" tabIndex={-1}>
        Rounds
      </h2>
      {pairingUnknown && (
        <div className="problem" role="alert">
          <p>{pairingUnknown}</p>
          <button
            type="button"
            className="button"
            disabled={busy !== null}
            onClick={() => act("ask-again", () => Promise.resolve(), undefined, undefined, toRounds)}
          >
            {busy === "ask-again" ? "Asking" : "Ask again"}
          </button>
        </div>
      )}
      {status && !apart && (
        <>
          {/* With too few to pair, what holds it up says how many are in, so this line would say
              it twice: "0 checked in." over "Nobody is checked in yet.". */}
          {!status.blockers.some((blocker) => blocker.kind === "too-few-players") && <p className="muted">{roomLine(status, details)}</p>}
          {/* A night in sections: who is in each, and each one's bye if paired now. */}
          {status.sections?.map((section) => (
            <p key={section.number} className="muted">
              {sectionRoomLine(section, details)}
            </p>
          ))}
          {/* On a night that began as a round robin: whether the next round still comes from the
              schedule. A change in the room is marked, as it is to be read before the tap. */}
          {robinNow &&
            (robinNow.warns ? (
              <p className="notice" role="note" aria-label="The round robin">
                {robinNow.line}
              </p>
            ) : (
              <p className="muted">{robinNow.line}</p>
            ))}
          <NextRoundControls
            {...shared}
            clock={night}
            roundsPaired={details.rounds.length}
            nextRound={status.nextRound}
            canPair={status.canPair}
            blockers={status.blockers}
          />
          {/* Offered only when the room fits one, before round 1. The organizer chooses by which
              button pairs round 1; nothing is switched without that tap. */}
          {robinOffer && (
            <>
              <h3 className="label">Or a round robin</h3>
              {/* What it is, in one line; who sits out and what it needs are behind a tap. */}
              <RoundRobinSays lines={describeRoundRobinOffer(robinOffer, status.rounds, nameOf)} />
              <button
                type="button"
                className="button"
                disabled={busy !== null}
                onClick={() => act("pair-robin", () => functions.pairRound(night.id, 1, { roundRobin: true }), undefined, undefined, toResults(1))}
              >
                {busy === "pair-robin" ? "Pairing" : "Pair a round robin"}
              </button>
              <p className="small muted">The choice is made when round 1 is paired.</p>
            </>
          )}
        </>
      )}
      {/* Requested byes: who is sitting a round out, and giving one. */}
      {events.requestBye && events.withdrawBye && (
        <SittingOut
          night={night}
          details={details}
          busy={busy}
          act={act}
          events={{ requestBye: events.requestBye.bind(events), withdrawBye: events.withdrawBye.bind(events) }}
          undoing={undoing}
        />
      )}
      {!apart && latest && <LatestRound {...shared} details={details} part={details} round={latest} />}
      {/* Each section on its own: its room, its next round and its clock, its latest boards. */}
      {apart &&
        (sectionsOf(details) ?? []).map((section) => {
          const part = nightInSection(details, section.number);
          const own = status?.sections?.find((candidate) => candidate.number === section.number) ?? null;
          const round = part.rounds.at(-1) ?? null;
          return (
            <section key={section.number} className="organize-section" aria-labelledby={`organize-section-${section.number}`}>
              <h3 className="label" id={`organize-section-${section.number}`}>
                {section.label}
              </h3>
              {own && <p className="muted">{sectionRoomLine(own, details)}</p>}
              {own && (
                <NextRoundControls
                  {...shared}
                  section={section.number}
                  label={section.label}
                  clock={part.night}
                  roundsPaired={part.rounds.length}
                  nextRound={own.nextRound}
                  canPair={own.canPair}
                  blockers={own.blockers}
                />
              )}
              {round && <LatestRound {...shared} details={details} part={part} round={round} section={section.number} label={section.label} />}
            </section>
          );
        })}
    </section>
  );
}

interface Shared {
  night: OrganizerNight;
  me: string;
  busy: string | null;
  act: Act;
  organize: OrganizerStore;
  functions: ClubFunctions;
  asking: Asking;
  setAsking: (asking: Asking) => void;
  toRounds: KeyboardTo;
  toResults: (round: number, section?: number) => KeyboardTo;
  now: () => Date;
}

/**
 * The next round: its hold, and the button that pairs it or what holds it
 * up. On a night in sections from round 2, one `section`'s own. A round that pairs by itself is
 * paired by the write that makes the last result of the round before count, so while that round is
 * being played the organizer can hold the next one, and pair it themselves when they are ready.
 */
function NextRoundControls({
  night,
  busy,
  act,
  organize,
  functions,
  toResults,
  section,
  label,
  clock,
  roundsPaired,
  nextRound,
  canPair,
  blockers,
}: Shared & {
  section?: number;
  label?: string;
  clock: Pick<Night, "autoRounds" | "nextRoundHeld">;
  roundsPaired: number;
  nextRound: number | null;
  canPair: boolean;
  blockers: PairingBlocker[];
}) {
  const key = section === undefined ? "" : `-${section}`;
  const hold = (held: boolean) => organize.holdNextRound!(night.id, held, ...(section === undefined ? [] : [section]));
  // While a round is being played and another is planned, on a night that starts its rounds by itself.
  const playing = roundsPaired > 0 && nextRound !== null && !canPair && clock.autoRounds !== false;
  return (
    <>
      {/* The next round pairs by itself when the last result is in: "Hold", and letting it go. */}
      {organize.holdNextRound && playing && !clock.nextRoundHeld && (
        <>
          <p className="muted">Round {nextRound} is paired as soon as the last result is in.</p>
          <button type="button" className="button button-quiet" disabled={busy !== null} onClick={() => act(`hold${key}`, () => hold(true))}>
            {busy === `hold${key}` ? "Holding" : label ? `Hold ${label} round ${nextRound}` : `Hold round ${nextRound}`}
          </button>
        </>
      )}
      {organize.holdNextRound && clock.nextRoundHeld && nextRound !== null && roundsPaired > 0 && (
        <>
          <p>Held: round {nextRound} waits for you to pair it.</p>
          {!canPair && (
            <button type="button" className="button button-quiet" disabled={busy !== null} onClick={() => act(`unhold${key}`, () => hold(false))}>
              {busy === `unhold${key}` ? "Letting it go" : "Pair it by itself"}
            </button>
          )}
        </>
      )}
      {canPair && nextRound !== null ? (
        <button
          type="button"
          id={`pair-next${key}`}
          className="button button-primary"
          disabled={busy !== null}
          onClick={() => act(`pair${key}`, () => (section === undefined ? functions.pairRound(night.id, nextRound) : functions.pairRound(night.id, nextRound, { section })), undefined, undefined, toResults(nextRound, section))}
        >
          {busy === `pair${key}` ? "Pairing" : label ? `Pair ${label} round ${nextRound}` : `Pair round ${nextRound}`}
        </button>
      ) : (
        <ul className="blockers">
          {blockers.map(describeBlocker).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * The latest round's boards, with swapping two players and taking its pairing back
 * while nobody has played on it. On a night in sections from round 2, one `section`'s latest round;
 * its round 1 is both sections', and is taken back only while neither has paired round 2.
 */
function LatestRound({
  night,
  me,
  busy,
  act,
  organize,
  functions,
  asking,
  setAsking,
  toRounds,
  details,
  part,
  round,
  section,
  label,
}: Shared & { details: Tonight; part: Tonight; round: Round; section?: number; label?: string }) {
  const unpairOpener = useRef<HTMLButtonElement>(null);
  const key = section === undefined ? "" : `-${section}`;
  // Round 1 of a night in sections is both sections': it goes with both, while neither is further on.
  const both = section !== undefined && round.number === 1;
  const whole = both ? (details.rounds.find((candidate) => candidate.number === 1) ?? round) : round;
  const canTakeBack = !both || details.rounds.length === 1;
  // A round can be taken back while nobody has played on it: no result, no report, no claim.
  const untouched = canTakeBack && whole.boards.every((board) => board.black === null || (board.status === "pending" && !board.noShowClaim));
  const heading = label ? `${label}, round ${round.number}, all boards` : `Round ${round.number}, all boards`;
  const asked: Asking = section === undefined ? "unpair" : section === 1 ? "unpair-1" : "unpair-2";
  return (
    <>
      <h3 className="label" id={`organize-boards${key}`} tabIndex={-1}>
        {heading}
      </h3>
      <RoundBoards tonight={part} round={round} me={me} title={`Round ${round.number}`} timeOddsOf={details.night} />
      {/* Before its games are played, two players can swap boards, or one board its colours. */}
      {organize.swapPlayers && night.format === "swiss" && (
        <SwapBoards
          round={round}
          busy={busy}
          act={act}
          swap={organize.swapPlayers.bind(organize)}
          asking={asking}
          setAsking={setAsking}
          toBoards={() => document.getElementById(`organize-boards${key}`)}
        />
      )}
      {untouched &&
        (asking === asked ? (
          <Confirm
            yes="Yes, undo the pairing"
            primary={false}
            disabled={busy !== null}
            onYes={() =>
              act(asked, () => (both || section === undefined ? functions.unpairRound(night.id, round.number) : functions.unpairRound(night.id, round.number, section)), undefined, undefined, toRounds)
            }
            onBack={() => setAsking(null)}
            returnTo={unpairOpener}
          >
            <p>
              {both
                ? "Undo the pairing of round 1, for both sections? Its boards go, and so do the sections, and you can pair it again with whoever is here."
                : `Undo the pairing of ${label ? `${label}'s ` : ""}round ${round.number}? Its boards go, and you can pair it again with whoever is here.`}
            </p>
          </Confirm>
        ) : (
          <button ref={unpairOpener} type="button" className="button button-quiet" onClick={() => setAsking(asked)}>
            Undo the pairing, for a late arrival
          </button>
        ))}
    </>
  );
}
