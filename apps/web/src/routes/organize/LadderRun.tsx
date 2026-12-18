// An open Ladder night on the organizer's page: seating the quads, each quad's table
// and results board, taking the seating back for a late arrival, the armageddon pick for a quad tied
// for first, and closing. Its sections come in the order of the evening's phase, as a Swiss night's
// do (`SECTION_ORDER`). The server seats and closes; the page only asks.
import { useRef, useState, type ReactElement } from "react";
import type { LadderClosingBlocker, LadderNightStatus } from "@fscc/rules";
import type { NightQuad, Tonight } from "../../events/events";
import type { LadderFunctions } from "../../functions/functions";
import {
  describeLadderHold,
  describeSeatBlocker,
  nightNameOf,
  quadBoards,
  quadTable,
  seatingLine,
  seatingPreview,
  UNSEAT_STARTED,
} from "../../ladder/ladder";
import { Confirm } from "../../lib/Confirm";
import { Sheet } from "../../lib/Sheet";
import type { Act, OrganizerNight, OrganizerStore, Undoing } from "../../organize/organize";
import type { Settled } from "../../organize/settled";
import { QuadTable } from "../QuadCard";
import { Arranged } from "./Arranged";
import { describeHold, ladderClosingQuestion, OPEN_SECTIONS, SECTION_ORDER, stillWaiting, type LadderPhase } from "./organize-night";
import { ResultsBoard } from "./ResultsBoard";
import type { Asking } from "./useNightActions";
import type { KeyboardTo } from "./useKeyboardAfterTap";

/** What the armageddon winner is called in the question before closing: "Quad 2's armageddon to Ada Quill." */
const pickLine = (quad: number, name: string) => `Quad ${quad}'s armageddon goes to ${name}.`;

/**
 * "Seat the quads" before the night is seated: who would sit where, from the server's own seating
 * (`ifSeatedNow`), or what holds it up in words. Once seated, how many quads, and "Take the seating
 * back" while nobody has played, which asks first.
 */
function SeatSection({
  night,
  details,
  ladder,
  pairingUnknown,
  busy,
  act,
  functions,
  asking,
  setAsking,
  nameOf,
}: {
  night: OrganizerNight;
  details: Tonight;
  ladder: LadderNightStatus | null;
  pairingUnknown: string | null;
  busy: string | null;
  act: Act;
  functions: LadderFunctions;
  asking: Asking;
  setAsking: (asking: Asking) => void;
  nameOf: (userId: string) => string;
}) {
  const unseatOpener = useRef<HTMLButtonElement>(null);
  const seated = details.rounds.length > 0;
  const toQuads = () => document.getElementById("organize-quads");
  const toSeat = () => document.getElementById("seat-quads") ?? document.getElementById("organize-seat");
  if (!seated) {
    const here = details.attendees.filter((person) => person.checkedIn).length;
    return (
      <section className="organize-rounds" aria-labelledby="organize-seat">
        <h2 className="label" id="organize-seat" tabIndex={-1}>
          Seat the quads
        </h2>
        {pairingUnknown && <p className="notice">{pairingUnknown}</p>}
        {ladder?.canSeat && ladder.ifSeatedNow ? (
          <>
            <p>{seatingLine(here, ladder.ifSeatedNow.length)}</p>
            <ul className="seating-preview" aria-label="If seated now">
              {seatingPreview(ladder.ifSeatedNow, nameOf).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <button
              type="button"
              id="seat-quads"
              className="button button-primary"
              disabled={busy !== null}
              onClick={() => act("seat", () => functions.seatQuads(night.id), undefined, undefined, toQuads)}
            >
              {busy === "seat" ? "Seating" : "Seat the quads"}
            </button>
          </>
        ) : (
          ladder && (
            <ul className="blockers" aria-label="Before the quads can be seated">
              {ladder.seatBlockers.map((blocker) => (
                <li key={describeSeatBlocker(blocker)}>{describeSeatBlocker(blocker)}</li>
              ))}
            </ul>
          )
        )}
      </section>
    );
  }
  const quads = details.quads?.length ?? 0;
  const rounds = details.rounds.length;
  // While nobody has played: the server says so, and the page's own boards agree.
  const canUnseat = ladder ? ladder.canUnseat : details.rounds.every((round) => round.boards.every((board) => board.status === "pending" && !board.noShowClaim && !board.reportedBy));
  return (
    <section className="organize-rounds" aria-labelledby="organize-seat">
      <h2 className="label" id="organize-seat" tabIndex={-1}>
        Seating
      </h2>
      <p className="muted">
        Seated: {quads === 1 ? "1 quad" : `${quads} quads`}, {rounds === 1 ? "1 round" : `${rounds} rounds`}. Each quad keeps its boards for the whole meetup and
        plays at its own pace.
      </p>
      {canUnseat ? (
        asking === "unseat" || busy === "unseat" ? (
          <Confirm
            yes="Yes, take it back"
            working="Taking it back"
            busy={busy === "unseat"}
            disabled={busy !== null}
            onYes={() => act("unseat", () => functions.unseatQuads(night.id), undefined, undefined, toSeat)}
            onBack={() => setAsking(null)}
            returnTo={unseatOpener}
          >
            <p>Take the seating back? Every game of the meetup goes, and the quads are seated again from whoever is checked in then.</p>
          </Confirm>
        ) : (
          <button ref={unseatOpener} type="button" className="button" disabled={busy !== null} onClick={() => setAsking("unseat")}>
            Take the seating back, for a late arrival
          </button>
        )
      ) : (
        <p className="small muted">{UNSEAT_STARTED}</p>
      )}
    </section>
  );
}

/** Who won the armageddon game for first, for a quad tied for it: one tap on a name, sent with the close. */
function ArmageddonPick({
  quad,
  tied,
  pick,
  onPick,
  nameOf,
  busy,
}: {
  quad: NightQuad;
  tied: readonly string[];
  pick: string | null;
  onPick: (userId: string) => void;
  nameOf: (userId: string) => string;
  busy: string | null;
}) {
  const id = `armageddon-${quad.number}`;
  return (
    <div className="armageddon" role="group" aria-labelledby={id}>
      <p className="label" id={id}>
        Armageddon for first{pick === null && <span className="needs-you"> · Needs you</span>}
      </p>
      <p className="small muted">10+0, and a draw counts as a win for Black. Colours by coin toss. Who won?</p>
      <div className="choices">
        {tied.map((userId) => (
          <button
            key={userId}
            type="button"
            className="button"
            aria-pressed={pick === userId}
            disabled={busy !== null}
            onClick={() => onPick(userId)}
          >
            {nameOf(userId)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function LadderRun({
  night,
  details,
  phase,
  ladder,
  pairingUnknown,
  closeBlockers,
  busy,
  act,
  organize,
  functions,
  settled,
  undoing,
  left,
  asking,
  setAsking,
  toStatus,
  checkIn,
  now,
}: {
  night: OrganizerNight;
  details: Tonight;
  phase: LadderPhase;
  /** Where the night stands, from `night-status`. Null when the server didn't answer. */
  ladder: LadderNightStatus | null;
  pairingUnknown: string | null;
  /** What holds closing up, worked out from the page's own data with the server's rule. */
  closeBlockers: readonly LadderClosingBlocker[];
  busy: string | null;
  act: Act;
  organize: OrganizerStore;
  functions: LadderFunctions | null;
  settled: ReadonlyMap<string, Settled>;
  undoing: Undoing;
  left: ReadonlySet<string>;
  asking: Asking;
  setAsking: (asking: Asking) => void;
  toStatus: KeyboardTo;
  /** The check-in list, keyed "checkin". */
  checkIn: ReactElement;
  now: Date;
}) {
  /** The armageddon winners picked here, by quad, until the night closes with them. */
  const [picks, setPicks] = useState<Record<number, string>>({});
  const nameOf = nightNameOf(details);
  if (!functions) {
    return (
      <>
        <p className="notice">This app can&apos;t seat a Ladder meetup yet. Check-in still works.</p>
        {checkIn}
      </>
    );
  }
  const quads = details.quads ?? [];
  const tables = quads.map((quad) => quadTable(details, quad));
  // A pick only counts for a quad still tied for first, among those tied.
  const chosen = quads.flatMap((quad, index) => {
    const pick = picks[quad.number];
    const table = tables[index]!;
    return pick && table.needsPick && table.tied.includes(pick) ? [{ quad: quad.number, winner: pick }] : [];
  });
  const holds = closeBlockers
    .filter((blocker) => blocker.kind !== "armageddon" || !chosen.some((pick) => pick.quad === blocker.quad))
    .map((blocker) => describeLadderHold(blocker, nameOf) ?? describeHold(blocker as Exclude<LadderClosingBlocker, { kind: "armageddon" | "not-seated" | "not-ladder" }>));
  const waiting = stillWaiting(details.rounds);
  const question = ladderClosingQuestion(
    night.name,
    chosen.map((pick) => pickLine(pick.quad, nameOf(pick.winner))),
  );

  return (
    <Arranged order={SECTION_ORDER[phase]} open={OPEN_SECTIONS[phase]}>
      <SeatSection
        key="seat"
        night={night}
        details={details}
        ladder={ladder}
        pairingUnknown={pairingUnknown}
        busy={busy}
        act={act}
        functions={functions}
        asking={asking}
        setAsking={setAsking}
        nameOf={nameOf}
      />

      {quads.length > 0 ? (
        <section key="quads" className="organize-quads" aria-labelledby="organize-quads">
          <h2 className="visually-hidden" id="organize-quads" tabIndex={-1}>
            The quads
          </h2>
          {quads.map((quad, index) => {
            const games = quadBoards(details, quad.number);
            const roundOf = new Map(games.map((game) => [game.board.gameId, game.round]));
            const table = tables[index]!;
            return (
              <div key={quad.number} className="organize-quad">
                <ResultsBoard
                  round={{ number: games[0]?.round ?? 1, boards: games.map((game) => game.board) }}
                  heading={{ id: `results-quad-${quad.number}`, text: quad.label }}
                  roundOf={roundOf}
                  busy={busy}
                  act={act}
                  organize={organize}
                  settled={settled}
                  undoing={undoing}
                  left={left}
                  now={now}
                />
                <QuadTable tonight={details} quad={quad} me="" />
                {table.needsPick && (
                  <ArmageddonPick
                    quad={quad}
                    tied={table.tied}
                    pick={picks[quad.number] ?? null}
                    onPick={(userId) => setPicks((before) => ({ ...before, [quad.number]: userId }))}
                    nameOf={nameOf}
                    busy={busy}
                  />
                )}
              </div>
            );
          })}
        </section>
      ) : null}

      {checkIn}

      {quads.length > 0 ? (
        <section key="close" className="organize-close" aria-labelledby="organize-close">
          <h2 className="label" id="organize-close">
            Close the meetup
          </h2>
          <p className="muted">
            Closing writes each quad&apos;s places and the season points, and moves the ladder: winners up a quad, last places down,
            and anyone who has missed weeks in a row down for it. Every game has to be settled first.
          </p>
          <button
            type="button"
            className="button"
            disabled={holds.length > 0}
            aria-describedby={holds.length > 0 ? "close-holds" : undefined}
            onClick={() => setAsking("close")}
          >
            Close the meetup
          </button>
          {holds.length > 0 && (
            <ul className="blockers" id="close-holds" aria-label="Before the meetup can close">
              {holds.map((hold) => (
                <li key={hold}>{hold}</li>
              ))}
            </ul>
          )}
          {(asking === "close" || busy === "close") && (
            <Sheet
              question={question}
              yes="Close the meetup"
              working="Closing"
              busy={busy === "close"}
              disabled={busy !== null || holds.length > 0}
              onYes={() => act("close", () => functions.closeLadderNight(night.id, chosen), undefined, undefined, toStatus)}
              onBack={() => setAsking(null)}
            >
              {waiting && <p>{waiting}</p>}
              <p>Closing writes each quad&apos;s places, the season points and the new ladder.</p>
              {holds.length > 0 && (
                <ul className="blockers" aria-label="Before the meetup can close">
                  {holds.map((hold) => (
                    <li key={hold}>{hold}</li>
                  ))}
                </ul>
              )}
            </Sheet>
          )}
        </section>
      ) : null}
    </Arranged>
  );
}
