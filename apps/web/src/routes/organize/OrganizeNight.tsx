// The organizer's page for one night. What it reads is in useNightData.ts, its taps in
// useNightActions.ts, its words and rules in organize-night.ts, and each of its sections is a module
// beside it.
import type { LadderClosingBlocker } from "@fscc/rules";
import { Fragment, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link, useParams } from "react-router";
import { useAuth } from "../../auth/auth";
import { sectionsLine, type EventStore } from "../../events/events";
import { ladderFunctions, type ClosingBlocker, type ClubFunctions } from "../../functions/functions";
import { Updated } from "../../lib/Updated";
import { Waiting } from "../../lib/Waiting";
import { STATUS_WORDS, TableBehindError, acceleratedLine, tableIsBehind, timeControlNote, type OrganizerStore } from "../../organize/organize";
import { spacesLine } from "../../events/spaces";
import { NightStandingsSoFar } from "../NightTables";
import { NightFacts } from "../NightFacts";
import { Arranged } from "./Arranged";
import { CasualRun } from "./CasualRun";
import { CheckIn } from "./CheckIn";
import { ClosedNightTools } from "./ClosedNightTools";
import { CloseNight } from "./CloseNight";
import { LadderRun } from "./LadderRun";
import { NightActions } from "./NightActions";
import {
  CASUAL_CLOSED,
  closedAfter,
  describeHold,
  earlierDisputes,
  earlierRounds,
  ladderPhaseOf,
  latestRounds,
  OPEN_SECTIONS,
  phaseOf,
  SAID_FOR_MS,
  SECTION_ORDER,
  STATUS_LINES,
  type SwissPhase,
} from "./organize-night";
import { ResultsBoard } from "./ResultsBoard";
import { RoundsSection } from "./RoundsSection";
import { SaidStrip } from "./SaidStrip";
import { Chip } from "../../lib/Chip";
import { useClearOfStrip } from "./useClearOfStrip";
import { useNightActions } from "./useNightActions";
import { useNightData } from "./useNightData";
import { NOT_LISTED, runsLeague, type LeagueStore } from "../../leagues/leagues";
import { useWhatIRun } from "../../leagues/useWhatIRun";

const realNow = () => new Date();

interface Props {
  /** Null only in a build with no backend, where nobody can be signed in. */
  organize: OrganizerStore | null;
  events: EventStore | null;
  functions: ClubFunctions | null;
  /** Who runs which league. Left out, the screen offers everything and the server decides. */
  leagues?: LeagueStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/**
 * Use inside RequireRole(canOrganize). One night, run from a phone: open or
 * cancel it, check people in, pair each round with the server's rule, settle what needs settling,
 * and close it. It looks again every twenty seconds, as players report from their phones.
 */
function OrganizeNight({ organize, events, functions, leagues = null, id, now = realNow }: Props & { id: string }) {
  const { state } = useAuth();
  const runs = useWhatIRun(leagues);
  const me = state.status === "signed-in" ? state.session.user.id : "";
  /** A correction to this closed night was saved here and its table was not worked out again. */
  const [behindHere, setBehindHere] = useState(false);
  /** What working the table out again by hand came to: whether anything in it changed. */
  const [workedOut, setWorkedOut] = useState<"changed" | "same" | null>(null);
  /**
   * Works a closed night's table and the season out again after a correction (recompute-standings).
   * When that fails the correction itself is saved all the same, which is what the screen must say:
   * the failure is passed on as a TableBehindError, not as a write that didn't go through.
   */
  const recompute = useMemo(() => {
    if (!functions) return undefined;
    return {
      recompute: async () => {
        setWorkedOut(null);
        try {
          await functions.recomputeStandings(id);
          setBehindHere(false);
        } catch (error) {
          console.error("Could not work the table out again", error);
          setBehindHere(true);
          throw new TableBehindError(error);
        }
      },
    };
  }, [functions, id]);

  const { loaded, load, updatedAt, live, closing } = useNightData(organize, events, functions, id, now);
  const phase =
    loaded.name === "ready" && loaded.value.night?.status === "open" && loaded.value.details && closing
      ? phaseOf(loaded.value.night, loaded.value.details, closing.canClose)
      : null;
  const { busy, told, setTold, asking, setAsking, act, undoing, tapped, saidRef } = useNightActions(organize, load, now, phase);
  /** The night's line, which says it is open, cancelled or closed: where opening or closing it leaves the keyboard. */
  const statusRef = useRef<HTMLParagraphElement>(null);
  const workedOutRef = useRef<HTMLParagraphElement>(null);

  // A message about a tap comes up over the foot of the screen: the control tapped is kept clear of it.
  const pageRef = useRef<HTMLElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  useClearOfStrip(pageRef, stripRef, told?.at ?? null);

  if (!organize || !events || !functions) return null;
  if (loaded.name !== "ready" || runs.name !== "ready") {
    return (
      <section className="tonight">
        <Waiting loaded={loaded.name !== "ready" ? loaded : runs.name === "failed" ? runs : { name: "loading" }} what="the meetup" />
      </section>
    );
  }
  const { night, details, status, settled, pairingUnknown, lookedAt } = loaded.value;
  if (!night) {
    return (
      <section className="tonight">
        <h1>No such meetup</h1>
        <p className="muted">
          <Link to="/organize">All meetups</Link>
        </p>
      </section>
    );
  }
  // A night of a league the viewer doesn't run: nothing here to tap, and the
  // night as players see it a link away.
  if (!runsLeague(runs.value, night.leagueId)) {
    return (
      <section className="tonight">
        <p className="label">{STATUS_WORDS[night.status]}</p>
        <h1>{night.name}</h1>
        <p className="muted">{NOT_LISTED}</p>
        <p className="muted">
          <Link to={`/nights/${night.id}`}>See the meetup</Link> or go back to <Link to="/organize">all meetups</Link>.
        </p>
      </section>
    );
  }

  const latest =details?.rounds.at(-1) ?? null;
  const underWay = (details?.rounds.length ?? 0) > 0;
  const note = night.format === "casual" ? null : timeControlNote(night.timeControl.minutes, night.timeControl.increment);
  const accelerated = acceleratedLine(night, details?.rounds.length ?? 0);
  // Rating sections: the split, said under the night's rounds.
  const sections = sectionsLine(night);
  const open = night.status === "open";
  // Who has left the night: a game of theirs that has no result says so on its board.
  const left = new Set(details?.attendees.filter((person) => !person.checkedIn && person.leftAfterRound != null).map((person) => person.userId));
  // "Check your connection" goes once the connection is back: the night shown was fetched by a
  // look that started a while after it was said. Anything else stays until OK or the next tap.
  const said = told && !(told.goesWhenBack && lookedAt >= told.at + SAID_FOR_MS) ? told : null;
  // A closed night whose table was not worked out again after a correction: this screen saw that
  // step fail, or the table simply doesn't add up to the games, whoever's phone it failed on.
  const tableBehind = night.status === "closed" && (behindHere || (details !== null && tableIsBehind(details)));
  // What keeps the night from closing, in the words a refusal to close uses.
  // On a night in sections a round and a board are a section's, so they are named with it.
  const closeHolds = (closing?.blockers ?? []).map((blocker) => describeHold(blocker as ClosingBlocker, false, details?.sections ?? []));
  // The latest round, or each section's once each pairs its own, and the rounds before them.
  const latestOnes = details ? latestRounds(details) : [];
  const earlier = details ? earlierRounds(details) : [];
  /** Works the closed night's table and the season out again, by hand. Doing it twice is harmless. */
  const workTableOut = () =>
    act(
      "recompute",
      async () => {
        setWorkedOut(null);
        const answer = await functions.recomputeStandings(night.id);
        setBehindHere(false);
        setWorkedOut(answer.changed ? "changed" : "same");
      },
      undefined,
      undefined,
      () => workedOutRef.current,
    );
  /** Opening, cancelling and closing the night are said in its line at the top: the keyboard goes there. */
  const toStatus = () => statusRef.current;
  /** A round just paired: its results, which the page now leads with. On a night in sections, a section's. */
  const toResults = (round: number, section?: number) => () =>
    document.getElementById(section === undefined ? `results-${round}` : `results-${section}-${round}`) ?? document.getElementById(`results-${round}`);
  const toRounds = () => document.getElementById("pair-next") ?? document.getElementById("organize-rounds");
  /** The way from the top of the page to "Pair round 1", with the keyboard. */
  const goToPairing = (event: MouseEvent<HTMLAnchorElement>) => {
    const pair = document.getElementById("pair-next");
    if (!pair) return;
    event.preventDefault();
    pair.focus({ preventScroll: true });
    // In the middle of the screen, with who is checked in and who sits out over it.
    pair.scrollIntoView?.({ block: "center" });
  };

  return (
    <section className={`tonight organize-night${loaded.stale || said ? " has-said" : ""}`} ref={pageRef}>
      {/* The way back at the top as well as the foot: a night under way is a long page. */}
      <p className="back-link">
        <Link to="/organize">All meetups</Link>
      </p>
      {/* The night's state as a chip: live while it is open, as red means (rule 2). */}
      <p className="chips">
        <Chip look={open ? "live" : "plain"}>{STATUS_WORDS[night.status]}</Chip>
      </p>
      <h1>{night.name}</h1>
      <NightFacts night={night} now={now()} checkIn />
      {note && <p className="small muted">{note}</p>}
      {/* Accelerated pairings: said under the night's rounds, while they last and after. */}
      {accelerated && <p className="small muted">{accelerated}</p>}
      {sections && <p className="small muted">{sections}</p>}
      {/* A night with a limit: how many hold a space and how many wait, as the database counts them.
          Not once it is closed: nobody takes a space or waits for one then. */}
      {details?.spaces && night.status !== "closed" && <p className="spaces-line">{spacesLine(details.spaces)}</p>}
      {/* Red is for what is live or waiting on someone (rule 2): a closed night's edge is paper,
          and so is a cancelled one's, which nobody plays and nothing waits on. A draft waits on the
          organizer to open it, and an open night is live: theirs stay red. */}
      <p
        className={night.status === "closed" || night.status === "cancelled" ? "notice notice-over" : "notice"}
        role="status"
        tabIndex={-1}
        ref={statusRef}
      >
        {night.status === "closed" && night.format === "casual" ? (
          CASUAL_CLOSED
        ) : (
          <>
            {night.status === "closed" && `${closedAfter(details?.rounds.length ?? 0, night.rounds)} `}
            {STATUS_LINES[night.status]}
          </>
        )}
      </p>
      {/* How fresh the page is, and a way to look again. When a look fails the strip at the
          bottom of the screen says so, where it is always in view, so this line leaves that out. */}
      <Updated updatedAt={updatedAt} stale={loaded.stale} now={now().getTime()} lookAgain={load} saysStale={false} live={live} />

      <NightActions
        night={night}
        underWay={underWay}
        busy={busy}
        act={act}
        organize={organize}
        asking={asking}
        setAsking={setAsking}
        toStatus={toStatus}
      />

      {/* Said at the bottom of the screen, wherever the page is scrolled: with thirty players the
          page is some 6,000 px tall, and a message under its title was never seen from a tap near
          its end. It lies over the page, so nothing moves when it comes or goes. */}
      <SaidStrip
        stale={loaded.stale}
        said={said}
        busy={busy}
        stripRef={stripRef}
        saidRef={saidRef}
        tapped={tapped}
        onWorkTableOut={workTableOut}
        onOk={() => setTold(null)}
      />

      {/* Before round 1 the check-in list leads (rule 1), and with a room checked in "Pair round
          1" is some 2,000px down the page under it. So once round 1 can be paired,
          one line here says how many are in, and goes there, to the room line and the button. */}
      {phase === "before-round-1" && status?.canPair && status.nextRound === 1 && (
        <p className="pair-ready sticky-strip">
          <span className="sticky-strip-says">
            {status.checkedIn} checked in. Round 1 can be paired.
          </span>{" "}
          <a href="#pair-next" onClick={goToPairing}>
            Go to pairing
          </a>
        </p>
      )}

      {/* A casual night: check-in, one pairing, the boards, and closing. No results. */}
      {open && details && night.format === "casual" && (
        <CasualRun
          night={night}
          details={details}
          me={me}
          now={now()}
          busy={busy}
          act={act}
          undoing={undoing}
          organize={organize}
          asking={asking}
          setAsking={setAsking}
        >
          <CheckIn
            key="checkin"
            night={night}
            details={details}
            busy={busy}
            act={act}
            organize={organize}
            events={events}
            undoing={undoing}
            reload={load}
            now={now()}
          />
        </CasualRun>
      )}

      {/* A Ladder night: seating, the quads, and closing by them. */}
      {open && details && night.format === "ladder" && (
        <LadderRun
          night={night}
          details={details}
          phase={ladderPhaseOf(details)}
          ladder={status?.ladder ?? null}
          pairingUnknown={pairingUnknown}
          closeBlockers={(closing?.blockers ?? []) as LadderClosingBlocker[]}
          busy={busy}
          act={act}
          organize={organize}
          functions={ladderFunctions(functions)}
          settled={settled}
          undoing={undoing}
          left={left}
          asking={asking}
          setAsking={setAsking}
          toStatus={toStatus}
          now={now()}
          checkIn={
            <CheckIn
              key="checkin"
              night={night}
              details={details}
              busy={busy}
              act={act}
              organize={organize}
              events={events}
              undoing={undoing}
              reload={load}
            />
          }
        />
      )}

      {open && details && night.format !== "casual" && night.format !== "ladder" && (
        <Arranged order={SECTION_ORDER[(phase as SwissPhase | null) ?? "round-in-play"]} open={OPEN_SECTIONS[(phase as SwissPhase | null) ?? "round-in-play"]}>
          <RoundsSection
            key="rounds"
            night={night}
            details={details}
            status={status}
            pairingUnknown={pairingUnknown}
            me={me}
            busy={busy}
            act={act}
            organize={organize}
            events={events}
            functions={functions}
            undoing={undoing}
            asking={asking}
            setAsking={setAsking}
            toRounds={toRounds}
            toResults={toResults}
            now={now}
          />

          {latestOnes.length > 0 && (
            // Each section's latest round on a night whose sections pair their own.
            <Fragment key="results">
              {latestOnes.map(({ section, round }) => (
                <ResultsBoard
                  key={section ?? 0}
                  round={round}
                  night={details}
                  busy={busy}
                  act={act}
                  organize={organize}
                  settled={settled}
                  undoing={undoing}
                  left={left}
                  now={now()}
                  {...(section === null ? {} : { heading: { id: `results-${section}-${round.number}`, text: `Results, round ${round.number}` } })}
                />
              ))}
            </Fragment>
          )}
          {earlier.length > 0 && (
            // Open, and saying so, while a result in an earlier round is disputed: a
            // dispute can be about any round, and closing waits for it.
            <details key="earlier" className="earlier" open={earlierDisputes(earlier) > 0 || undefined}>
              <summary className="label">
                {earlierDisputes(earlier) > 0
                  ? `Earlier rounds: ${earlierDisputes(earlier)} disputed, needs you`
                  : "Earlier rounds, to correct"}
              </summary>
              {[...earlier]
                .reverse()
                .map((round) => (
                  <ResultsBoard
                    key={round.number}
                    round={round}
                    night={details}
                    busy={busy}
                    act={act}
                    organize={organize}
                    settled={settled}
                    undoing={undoing}
                    left={left}
                    earlier
                    now={now()}
                  />
                ))}
            </details>
          )}

          {latest && (
            <NightStandingsSoFar key="standings" tonight={details} me={me} folded titleShown={false} />
          )}

          <CheckIn
            key="checkin"
            night={night}
            details={details}
            busy={busy}
            act={act}
            organize={organize}
            events={events}
            undoing={undoing}
            reload={load}
          />

          {latest && (
            <CloseNight
              key="close"
              night={night}
              details={details}
              closeHolds={closeHolds}
              busy={busy}
              act={act}
              functions={functions}
              asking={asking}
              setAsking={setAsking}
              toStatus={toStatus}
            />
          )}
        </Arranged>
      )}

      {night.status === "closed" && (
        <ClosedNightTools
          night={night}
          details={details}
          tableBehind={tableBehind}
          workedOut={workedOut}
          workedOutRef={workedOutRef}
          workTableOut={workTableOut}
          busy={busy}
          act={act}
          organize={organize}
          recompute={recompute}
          settled={settled}
          undoing={undoing}
          now={now()}
        />
      )}
      <p className="past-link">
        <Link to="/organize">All meetups</Link>
      </p>
    </section>
  );
}

/** The night in the address. Keyed by it, so another night's page starts afresh. */
export function OrganizeNightRoute(props: Props) {
  const { id = "" } = useParams();
  return <OrganizeNight key={id} {...props} id={id} />;
}
