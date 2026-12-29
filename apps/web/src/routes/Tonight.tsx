// The Tonight screen. Its taps are in useTonightActions.ts; the player's card before they have a
// board in YourCheckIn.tsx, the round's boards in TonightBoards.tsx, and the lists in TonightParts.tsx.
import { useContext, useEffect, useMemo, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { useAuth } from "../auth/auth";
import { canOrganize } from "../auth/roles";
import { clockTime, findsGames, forPlayers, phaseOf, roundIsOver, waitingByes, waitingOnTheRound, yourEarlierGames, yourRound, yourSectionLine, type EventStore, type Tonight as TonightData,
  yourPart,
} from "../events/events";
import { holdsSpaceInGrace, yourSpace } from "../events/spaces";
import { InstallOffer } from "../install/InstallOffer";
import { STALE, Updated } from "../lib/Updated";
import { usePolledLoad } from "../lib/usePolledLoad";
import { SettingUp, Waiting } from "../lib/Waiting";
import { AskForABye } from "./AskForABye";
import { NightOnScreen } from "./night-on-screen";
import { EndOfNightDue, endOfNightDue } from "../end-of-night/end-of-night";
import { offersCalendar } from "../events/calendar";
import { HowANightWorksRow } from "./HowItWorks";
import { NightHeading, RunThisNight } from "./NightHeading";
import { OtherMeetups } from "./OtherMeetups";
import { ClosedNight } from "./NightTables";
import { listAsk, notOnList, RecheckList, ShareTonight } from "../lib/useNotOnList";
import { FirstSteps } from "../first-run/FirstSteps";
import { changedLines, takenBackNote, takenBackShows } from "./your-game";
import { CASUAL_SOON } from "./casual-night";
import { CasualCard } from "./CasualNight";
import { FindAGame } from "./FindAGame";
import { BACK_IN_ROOM, FINDS_SOON, LEAVE_ROOM, LEFT_ROOM, seatOf } from "./find-a-game";
import { NextRound } from "./NextRound";
import { YourEarlierGames, YourGame } from "./YourGame";
import { LADDER_LATE, LADDER_SOON, quadOf, yourLadderGame, yourLadderGames } from "../ladder/ladder";
import { QuadCard } from "./QuadCard";
import { YourSpace } from "./YourSpace";
import { BACK_IN_LINE } from "./back-in";
import { CurrentRoundBoards, TonightBoards } from "./TonightBoards";
import { Leaving } from "./TonightParts";
import { ComingNumbers, WhosComing } from "./WhosComing";
import { OnTheList, YourCheckIn } from "./YourCheckIn";
import { useTonightActions, type Action } from "./useTonightActions";
import { leagueName, namesLeagues, type League, type LeagueStore } from "../leagues/leagues";
import { useAnswer } from "../lib/useAnswer";
import { Icon } from "../lib/Icon";
import { Row, RowGroup } from "../lib/Row";
import { ROSTER_PATH } from "../roster/roster";

/**
 * The leagues, when a night should name its league for this player: two or more leagues, and nights
 * in more than one of them. Null otherwise, and with one league no more is asked.
 */
async function leaguesToName(store: LeagueStore, userId: string, now: Date): Promise<League[] | null> {
  const leagues = await store.loadLeagues();
  if (leagues.length < 2) return null;
  return namesLeagues(leagues, await store.loadPlayerLeagues(userId, now)) ? leagues : null;
}


// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const LOAD_FAILED = "We couldn't fetch the meetup's details. Check your connection and reload.";
const ACTION_FAILED = "That didn't go through. Check your connection and try again.";
const PAIRINGS_SOON = "Pairings will show up here when round 1 starts.";
const NIGHT_FULL = "The meetup is full, so that space isn't yours yet. Find an organizer: they decide who gets in.";

const realNow = () => new Date();

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  events: EventStore | null;
  /**
   * What the club asks or tells the player on the home screen (HomeCards). It goes after
   * the player's next move, checking in or their board (rule 1), and leads only
   * when there is no move to make: on a closed night, or with no night at all.
   */
  cards?: ReactNode;
  /**
   * The leagues: the heading names the night's league for a player who has nights
   * in more than one. Left out, or with one league, it names none.
   */
  leagues?: LeagueStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/** The night tonight's screen shows, for its channel. */
const nightId = (tonight: TonightData | null) => tonight?.night.id;

/**
 * Use inside RequireSession. The home screen: the next night, whether the player is coming,
 * and checking in once they are in the room. Once a round is paired it leads with the
 * player's own board, then every board of the round, then the rounds before with their results.
 */

export function Tonight({ events, cards = null, leagues = null, now = realNow }: Props) {
  const { state, refresh } = useAuth();
  const userId = state.status === "signed-in" ? state.session.user.id : null;
  // An account that has never checked in sees the meetup's numbers, not its names.
  const newHere = state.status === "signed-in" && state.session.newHere === true;
  // Organizers and admins get a way straight to running the night from here.
  const organizer = state.status === "signed-in" && canOrganize(state.session.roles);

  const recheckList = useContext(RecheckList);
  // Straight from saving a first profile: the account is done, the night still isn't.
  const justSetUp = (useLocation().state as { justSetUp?: boolean } | null)?.justSetUp === true;

  const read = useMemo(() => (events ? () => events.loadTonight(now()) : null), [events, now]);
  // A failed look again keeps what the screen had: it should not blank a screen that was working.
  // It hears the night's channel, so a result reported on another phone shows here at once.
  const { loaded, reload: load, updatedAt, live } = usePolledLoad(read, "tonight", () => now().getTime(), {
    watcher: events,
    eventOf: nightId,
  });
  useEffect(() => events?.onChange?.(() => void load()), [events, load]);
  // Each look of its own goes to the strip and the dot, which then need none. A look
  // that failed is not passed on: what the screen keeps then may be out of date.
  const share = useContext(ShareTonight);
  useEffect(() => {
    if (loaded.name === "ready" && !loaded.stale) share(loaded.value);
  }, [loaded, share]);
  const { busy, failed, full, note, takenBack, closedFirst, pairedFirst, offWaitlist, act, settle, page } = useTonightActions(
    events,
    userId,
    loaded.name === "ready" ? loaded.value : null,
    load,
    recheckList,
  );

  // The first check-in opens the names, whoever makes it: the player here, or an
  // organizer at the door. Once this screen sees it, the session is read again and the lists appear.
  const nowCheckedIn =
    loaded.name === "ready" && userId !== null && (loaded.value?.attendees.some((person) => person.userId === userId && person.checkedIn) ?? false);
  useEffect(() => {
    if (newHere && nowCheckedIn) refresh().catch((error: unknown) => console.error("Could not read the session again after a first check-in", error));
  }, [newHere, nowCheckedIn, refresh]);

  // Asked on its own, so the night never waits for it.
  const askLeagues = useMemo(() => (leagues && userId ? () => leaguesToName(leagues, userId, now()) : null), [leagues, userId, now]);
  const named = useAnswer<League[] | null>(askLeagues, null, "Could not tell which leagues the player plays in");

  if (!events || !userId) return null;

  if (loaded.name === "loading") return <SettingUp what="the meetup" />;
  if (loaded.name === "failed") {
    return (
      <section className="tonight">
        <h1>Meetup</h1>
        <Waiting loaded={loaded} failed={LOAD_FAILED} />
        {cards}
      </section>
    );
  }
  const tonight = loaded.value && forPlayers(loaded.value);
  // How fresh the screen is, with a way to look again, sits at the foot of the screen.
  // When the last look failed, what is shown is what the screen had: the opponent may have
  // reported, or the next round been paired, since. So that sentence stays at the top, above the
  // player's own card, where it is seen without scrolling.
  const stale = loaded.stale && (
    <p className="small" role="status">
      {STALE}
    </p>
  );
  // How a night works stays a tap away once signed in: the last row, under the meetups.
  const foot = (
    <>
      {/* Where else to go, on the screen itself: a phone's destinations are behind the menu's button,
          and what is behind a button is found less. */}
      <RowGroup className="meetup-onward phone-only" label="More of the club">
        <Row to="/season" lead={<Icon name="season" />} title="Season" detail="The table, and the other seasons" chevron />
        <Row to={ROSTER_PATH} lead={<Icon name="roster" />} title="Roster" detail="Everyone in the club" chevron />
      </RowGroup>
      <HowANightWorksRow />
      <Updated updatedAt={updatedAt} stale={loaded.stale} now={now().getTime()} lookAgain={load} saysStale={false} live={live} />
    </>
  );
  const pastNights = (
    <>
      <p className="past-link">
        <Link to="/nights">Past meetups</Link>
      </p>
      {foot}
    </>
  );

  if (!tonight) {
    return (
      <section className="tonight">
        {cards}
        <h1>No meetup on the calendar</h1>
        <p className="muted">When an organizer opens the next one, it shows up here.</p>
        {stale}
        {organizer && (
          <Link className="button" to="/organize">
            Make or open a meetup
          </Link>
        )}
        {pastNights}
      </section>
    );
  }

  const { night, attendees, rounds } = tonight;
  // The cards know which night is on the screen: "How was tonight?" about another one names it.
  // And once the player's night is over, the end-of-night card is due.
  const nightCards = (
    <NightOnScreen.Provider value={night.id}>
      <EndOfNightDue.Provider value={endOfNightDue(tonight, userId) ? { events, tonight, nextBelow: night.status === "closed" } : null}>
        {cards}
      </EndOfNightDue.Provider>
    </NightOnScreen.Provider>
  );
  // Once a round is in play the heading folds to one small line, so the player's board leads.
  const compact = night.status === "open" && rounds.length > 0;
  // On a night whose sections pair their own rounds, the player's section's: its
  // latest round and its next round's clock are what the player is on.
  const ownPart = yourPart(tonight, userId);
  // A Ladder night: every round is seated at once, and the player's game is their
  // first with no result in their quad, round by round, not the latest round's.
  const ladder = night.format === "ladder";
  const myQuad = ladder ? quadOf(tonight, userId) : null;
  const ladderGame = ladder ? yourLadderGame(tonight, userId) : null;
  // A night still to come that the player has a place on goes in their calendar from here.
  const calendar = offersCalendar(night, attendees.some((person) => person.userId === userId && person.signedUp && !person.checkedIn), now());
  const nightHeading = (
    <>
      <NightHeading
        night={night}
        now={now()}
        organizer={organizer}
        round={compact ? (ladder ? (ladderGame?.round ?? null) : (ownPart.rounds.at(-1)?.number ?? null)) : null}
        calendar={calendar}
        league={named ? leagueName(named, night.leagueId) : null}
      />
      {stale}
    </>
  );
  // A closed night asks nothing more of the player, so what the club asks leads.
  const heading = (
    <>
      {nightCards}
      {nightHeading}
    </>
  );

  // The night is over: its final table stays up for the rest of the evening.
  if (night.status === "closed") {
    return (
      <section className="tonight">
        {/* Why what the player just said went nowhere, and what to do: first, above
            the club's cards, which lead a closed night otherwise. */}
        {closedFirst?.nightId === night.id && (
          <p className="notice" role="status">
            {closedFirst.text}
          </p>
        )}
        {heading}
        {/* What is coming up, and the way to the past nights, under the result. */}
        <ClosedNight tonight={tonight} me={userId} next={<OtherMeetups events={events} userId={userId} shown={night.id} over now={now()} />} />
        {foot}
      </section>
    );
  }

  const phase = phaseOf(night, now());
  // A casual night: one board each at the start, and no results, table or byes.
  const casual = night.format === "casual";
  // With a board count it keeps finding games after the start, where the store
  // can send a player's taps. Their seat, once it is paired: a game, a wait, or neither.
  const roomTap = events.roomTap?.bind(events);
  const takeBackTap = events.takeBackTap?.bind(events);
  const finds = findsGames(night) && roomTap !== undefined && takeBackTap !== undefined;
  const seat = finds ? seatOf(tonight, userId, now()) : null;
  // Once a Ladder night is seated, a player in no quad came in after it.
  const soon = casual ? (finds ? FINDS_SOON : CASUAL_SOON) : ladder ? (rounds.length > 0 ? LADDER_LATE : LADDER_SOON) : PAIRINGS_SOON;
  const current = ownPart.rounds.at(-1) ?? null;
  // On a Ladder night the player not in a quad has no board tonight: seated before they came in.
  const yours = ladder ? (ladderGame ?? (current ? { kind: "not-checked-in" as const, round: current.number } : null)) : yourRound(tonight, userId);
  const myLadderGames = ladder ? yourLadderGames(tonight, userId) : [];
  // On a Ladder night the player's part is over once every game of theirs has a result.
  const over = ladder ? myLadderGames.length > 0 && myLadderGames.every((game) => game.result !== null) : current !== null && roundIsOver(current);
  const lastRound = ladder
    ? ladderGame !== null && ladderGame.gameId === myLadderGames.at(-1)?.gameId
    : current !== null && night.rounds !== null && current.number >= night.rounds;
  // Once a round is paired, a player who is checked in sees their game in place of check-in.
  const playingTonight = yours !== null && yours.kind !== "not-checked-in";
  // A player can leave once their part of the round is done: a final result, a bye, or sitting out.
  // So can either player once a result is reported and waiting: it stands by itself, and if
  // the other player says it's wrong an organizer settles it, whether or not they are still in the
  // room. There is no confirm step, so the player the report waits on has
  // nothing to tap, and may go too. A claim that the opponent isn't here waits for an organizer.
  const partDone =
    yours !== null &&
    (casual || yours.kind !== "playing" || yours.status === "final" || (yours.status === "submitted" && !yours.noShowClaim));
  const mine = attendees.find((person) => person.userId === userId);
  const signedUp = mine?.signedUp ?? false;
  const checkedIn = mine?.checkedIn ?? false;
  // Waiting on the rest of the round: the round's boards go straight under the player's card. Not for one who has left: they are not waiting.
  const waitingOnRound = !ladder && !casual && current !== null && checkedIn && waitingOnTheRound(yours, over);
  // Said they can't make it, and nothing since: asked nothing more that night.
  const notComing = tonight.notComing === true && !signedUp && !checkedIn;
  // Requested byes, where the store has them.
  const requestBye = events.requestBye?.bind(events);
  const withdrawBye = events.withdrawBye?.bind(events);


  const button = (action: Action, label: string, working: string, primary = false) => (
    <button
      type="button"
      className={primary ? "button button-primary" : "button"}
      disabled={busy !== null}
      onClick={() => void act(action)}
    >
      {busy === action ? working : label}
    </button>
  );

  // Before check-in opens there is one list: an organizer may have checked someone in early, and
  // they are still just "coming" until the room exists.
  const here = phase === "before-checkin" ? [] : attendees.filter((person) => person.checkedIn);
  // Someone who has left is neither here nor coming.
  const coming = attendees.filter((person) => !here.includes(person) && person.leftAfterRound == null);
  // Requests still waiting for their rounds, for the lists of who is here.
  const sittingOut = new Map(waitingByes(tonight).map((request) => [request.userId, request.round]));
  const leftAfter = !checkedIn ? (mine?.leftAfterRound ?? null) : null;
  // At a meetup that keeps finding games there are no rounds to speak of, and nothing counts.
  const leftBase = leftAfter === null ? null : findsGames(night) ? LEFT_ROOM : `You left after round ${leftAfter}. Your games count.`;
  const leftLine = leftBase === null ? null : `${leftBase} ${findsGames(night) ? BACK_IN_ROOM : BACK_IN_LINE}`;
  // A player who left can come back by themselves while the night is open.
  const backIn = leftLine !== null && night.status === "open" && button("check-in", "I'm back in", "Checking you back in", true);
  const opens = clockTime(night.checkinOpensAt);
  const closes = clockTime(night.checkinClosesAt);
  // A night with a limit: until they are checked in, where the player stands decides the
  // block, a space, the waitlist or room to come, in place of the three below.
  const { spaces } = tonight;
  // The last round is paired and the player is not in it: no game is left for them tonight, so
  // there is nothing to check in, hold a space or say no for. It says so, as "How the night works"
  // does, in place of "Tap when you're in the room" and its button. One who left is
  // told that instead.
  const noGameLeft = !playingTonight && !checkedIn && leftLine === null && !ladder && lastRound && phase !== "cancelled";
  const spaced = !noGameLeft && !playingTonight && spaces != null && phase !== "cancelled" && yourSpace(tonight, userId).kind !== "none";
  // A second way in, from the list a player looks at to see the night is happening.
  const askFromList = notOnList(tonight, userId, now()) ? listAsk(tonight, userId) : null;
  // A new player's first visit, from "How the night works": the three steps, while the third
  // is there to do. They go once the player counts in. They say
  // the account is done, which a line in the card said too, and the card right under them asks, so
  // the Coming list's second way in waits for a later visit: four lines said one thing.
  const firstSteps = justSetUp && askFromList !== null && <FirstSteps ask={askFromList} />;
  // A night in sections: the player's section, or that pairing places them.
  const yourSection = !casual && phase !== "cancelled" ? yourSectionLine(tonight, userId) : null;

  return (
    <section className="tonight meetup" ref={page}>
      {nightHeading}

      {phase === "cancelled" && (
        <p className="notice" role="status">
          This meetup is cancelled.
        </p>
      )}

      {/* Above the card, which has just changed under the player's thumb: this says why. */}
      {takenBack && takenBackShows(takenBack, tonight) && (
        <p className="notice" role="status">
          {takenBackNote(takenBack)}
        </p>
      )}

      {/* The same for a write that met the next round, paired first, while it is the latest. */}
      {/* A round over and the next not paired: it waits for an organizer. */}
      {!casual && !ladder && <NextRound rounds={ownPart.rounds} plannedRounds={night.rounds} />}

      {pairedFirst?.nightId === night.id && current?.number === pairedFirst.round && (
        <p className="notice" role="status">
          {pairedFirst.text}
        </p>
      )}

      {seat && roomTap && takeBackTap && <FindAGame events={{ roomTap, takeBackTap }} eventId={night.id} seat={seat} reload={load} />}
      {!seat && playingTonight && casual && <CasualCard tonight={tonight} userId={userId} />}

      {playingTonight && !casual && (
        <YourGame
          yours={yours}
          over={over}
          lastRound={lastRound}
          userId={userId}
          busy={busy}
          note={note}
          gone={leftLine}
          timeControl={night.format === "casual" ? undefined : night.timeControl}
          changed={changedLines(tonight, userId, yours.kind === "playing" ? yours.gameId : null)}
          settle={(action) => {
            if (yours.kind === "playing") void settle(action, yours);
          }}
        />
      )}

      {/* A player whose own game has a result is waiting on the rest of the room: the round's boards
          sit straight under their card, open, with what the round is waiting on. Otherwise
          they are further down, with the earlier rounds. */}
      {waitingOnRound && current && (
        <CurrentRoundBoards tonight={tonight} current={current} yours={yours} over={over} casual={casual} userId={userId} />
      )}

      {/* Left, with this round's board still on the card: the way back is under it. */}
      {playingTonight && !checkedIn && backIn && <div className="tonight-you">{backIn}</div>}

      {/* A result in an earlier round can be said to be wrong too, until the night closes. */}
      {/* The player's quad: who is in it, every game with its board and colour, and the table as it stands. */}
      {myQuad && !casual && <QuadCard tonight={tonight} quad={myQuad} me={userId} mine />}

      {playingTonight && !casual && (
        <YourEarlierGames
          games={
            ladder
              ? myLadderGames.filter((game) => game.gameId !== ladderGame?.gameId && game.result !== null).reverse()
              : yourEarlierGames(tonight, userId)
          }
          userId={userId}
          busy={busy}
          note={note}
          settle={(game, action) => void settle(action, game)}
        />
      )}

      {firstSteps}

      {spaced && spaces && (
        <YourSpace
          tonight={{ ...tonight, spaces }}
          userId={userId}
          phase={phase}
          button={button}
          notComing={notComing}
          offWaitlist={offWaitlist === night.id}
          gone={leftBase}
          inGrace={holdsSpaceInGrace(tonight, userId, now())}
        />
      )}

      {/* The two states must not be mistaken at a glance: not on the list is the one red
          thing waiting on the player, with its label in words; on the list is quiet, with a tick.
          Said they can't make it is quiet too, and says so. A night with a limit
          draws the same cards in YourSpace. */}
      {!playingTonight && !spaced && phase === "before-checkin" && (
        <OnTheList signedUp={signedUp} notComing={notComing} opens={opens} busy={busy} act={(action) => void act(action)} button={button} />
      )}

      {playingTonight && checkedIn && current && night.status === "open" && partDone && (
        <Leaving round={current.number} busy={busy} leave={() => void act("leave")} {...(seat ? { question: LEAVE_ROOM } : {})} />
      )}

      {!playingTonight && !spaced && (
        <YourCheckIn
          phase={phase}
          noGameLeft={noGameLeft}
          checkedIn={checkedIn}
          signedUp={signedUp}
          leftLine={leftLine}
          backIn={backIn}
          soon={soon}
          closes={closes}
          button={button}
        />
      )}

      {failed && (
        <p className="problem" role="alert" tabIndex={-1}>
          {ACTION_FAILED}
        </p>
      )}
      {full && (
        <p className="problem" role="alert" tabIndex={-1}>
          {NIGHT_FULL}
        </p>
      )}

      {/* The organizer's way to the night sits under the player's own card, never above it: in play
          and before a round too. */}
      {organizer && <RunThisNight night={night} />}

      {/* A requested bye: under the player's own card, once they are checked in. */}
      {!casual && !ladder && checkedIn && night.status === "open" && requestBye && withdrawBye && (
        <AskForABye events={{ requestBye, withdrawBye }} tonight={tonight} userId={userId} reload={load} now={() => now().getTime()} />
      )}

      {/* Once they have checked in, and never during a game: put the app on the home screen. */}
      <InstallOffer show={checkedIn && !playingTonight && phase !== "cancelled"} />

      {/* A night in sections: which one the player is in, under their next move. */}
      {yourSection && <p className="muted">{yourSection}</p>}

      {current && phase !== "cancelled" && !ladder && (
        <TonightBoards tonight={tonight} current={current} yours={yours} over={over} casual={casual} room={finds} userId={userId} withoutCurrent={waitingOnRound} />
      )}
      {/* The other quads, top first, for anyone looking round the room. */}
      {ladder &&
        phase !== "cancelled" &&
        (tonight.quads ?? []).filter((quad) => quad !== myQuad).map((quad) => <QuadCard key={quad.number} tonight={tonight} quad={quad} me={userId} />)}

      {/* Who is here, coming and waiting: one row and a tray on a phone, a panel
          beside the night on a laptop. Once a round is paired only who is here is listed, and who
          waits for a space, first in line first, only before that. */}
      {phase !== "cancelled" && newHere && tonight.counts && (
        <ComingNumbers counts={tonight.counts} parts={[...(phase !== "before-checkin" ? (["here"] as const) : []), ...(!current ? (["coming", "waiting"] as const) : [])]} />
      )}
      {phase !== "cancelled" && !newHere && (
        <WhosComing
          me={userId}
          sittingOut={sittingOut}
          lists={[
            ...(phase !== "before-checkin" ? [{ title: "Here", people: here }] : []),
            ...(!current
              ? [
                  {
                    title: "Coming",
                    people: coming,
                    you:
                      askFromList && !firstSteps ? (
                        <p className="coming-you">
                          <span>You: not on the list yet</span>
                          <button
                            type="button"
                            className="button button-quiet"
                            disabled={busy !== null}
                            aria-label={`${askFromList} from the list`}
                            onClick={() => void act("sign-up")}
                          >
                            {askFromList}
                          </button>
                        </p>
                      ) : undefined,
                  },
                ]
              : []),
            ...(!current && spaces && spaces.waiting.length > 0 ? [{ title: "Waiting", people: spaces.waiting }] : []),
          ]}
        />
      )}
      {/* What the club asks or tells the player: after their next move, not above it,
          and after the night's boards and who is coming too, so the question about
          the last meetup never sits between a player and this one. */}
      {nightCards}

      {/* The other open meetups, and the way to the past nights: the screen's last section. */}
      <OtherMeetups events={events} userId={userId} shown={night.id} over={false} now={now()} />
      {foot}
    </section>
  );
}
