// The check-in list on the organizer's night screen: who is here, who has left, who said
// they are coming, who is waiting for a space, and checking in anyone with an account.
import { useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_INITIAL_RATING } from "@fscc/rules";
import { clockTime, findsGames, isolateName, type Attendee, type EventStore, type Tonight } from "../../events/events";
import { spacesFree } from "../../events/spaces";
import { Tray } from "../../lib/Tray";
import { StaleError, unansweredLine, type Act, type JustDone, type Member, type OrganizerNight, type OrganizerStore, type Undoing } from "../../organize/organize";
import { rowOf, withLines, type ListName } from "./checkin-lists";
import { CheckInWaitlist } from "./CheckInWaitlist";
import { BannedNote, HiddenNote, Name, Person, type Named } from "./CheckInNames";
import { RenamePlayer } from "./RenamePlayer";
import { placeOf } from "./room-map";
import { UndoLine } from "./UndoLine";
import { useBanned, useFirstNights, useUnanswered } from "./useCheckInAnswers";
import { useMemberSearch } from "./useMemberSearch";

/** What a search came to, which takes the keyboard: the first member found, that nobody was, or that it couldn't look. */
const FOUND = "organize-found";

/** Who is here and who said they are coming, with the organizer's check-in for anyone. */
export function CheckIn({
  night,
  details,
  busy,
  act,
  organize,
  events,
  undoing,
  reload,
  now,
}: {
  night: OrganizerNight;
  details: Tonight;
  busy: string | null;
  act: Act;
  organize: OrganizerStore;
  events: EventStore;
  undoing: Undoing;
  /** Looks at the night again: after a name is changed, every board and table shows the new one. */
  reload?: () => Promise<unknown>;
  /** The time as the page was drawn: at a meetup that keeps finding games, a check-in's line says where the player went. */
  now?: Date;
}) {
  /** Who the search found, or that it could not look: an empty list would say nobody has that name. */
  const { query, setQuery, found, setFound, searching, find } = useMemberSearch<Member>((typed) => organize.findMembers(typed));
  // "Find" is switched off while it looks, and the keyboard fell to the top of the page with it:
  // it goes to the first member found instead, or to what is said when there is none.
  // Not from the field, where Enter leaves it for the next name to be typed.
  const toFound = useRef(false);
  const findButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (searching || !toFound.current) return;
    toFound.current = false;
    const at = document.activeElement;
    if (at === null || at === document.body || at === findButton.current) document.getElementById(FOUND)?.focus({ preventScroll: true });
  });
  /** The waiting player "Move up" is asking about, in the sheet. */
  const [askingUp, setAskingUp] = useState<string | null>(null);
  /** A player in a game at a meetup that keeps finding games, whom "Mark as left" is asking about. */
  const [leaving, setLeaving] = useState<Attendee | null>(null);
  /** The player whose name the sheet is changing. */
  const [renaming, setRenaming] = useState<Named | null>(null);
  const onName = organize.renamePlayer ? (who: Named) => setRenaming(who) : undefined;
  const here = details.attendees.filter((person) => person.checkedIn);
  // Played tonight and no longer checked in: gone, with their games standing.
  const left = details.attendees.filter((person) => !person.checkedIn && person.leftAfterRound != null);
  const coming = details.attendees.filter((person) => person.signedUp && !person.checkedIn && person.leftAfterRound == null);
  const underWay = details.rounds.length > 0;
  // A social meetup with a board count, once it has started: the app finds games all evening.
  const room = underWay && findsGames(details.night);
  const isHere = (userId: string) => here.some((person) => person.userId === userId);
  const unrated = here.filter((person) => person.ratingGiven === false).length;
  const firstNights = useFirstNights(organize, night, [...here, ...left].map((person) => person.userId));
  const newHere = here.filter((person) => firstNights.has(person.userId)).length;
  const banned = useBanned(organize, [
    ...details.attendees.map((person) => person.userId),
    ...(found && found !== "failed" ? found.map((member) => member.userId) : []),
  ]);
  // Before the night, beside who's coming: how many members haven't said either way.
  const unanswered = useUnanswered(organize, night.id, night.status === "open" && !underWay, details);
  const notSaid = unanswered === null ? null : unansweredLine(unanswered);
  const notSaidLine = notSaid && <p className="small unanswered">{notSaid}</p>;

  // A night with a limit: how it stands, as the database counted it, and who waits for a space.
  const spaces = details.spaces ?? null;
  const waitlist = spaces?.waiting ?? [];
  const full = spaces !== null && spacesFree(spaces) === 0;
  /** Whether checking this player in takes the night over its limit: no space of their own, and none free. */
  const overTheLimit = (userId: string) =>
    full && !(spaces.released === false && details.attendees.some((person) => person.userId === userId && person.signedUp));
  // A check-in that fails says whose it was: the list is long, and the message is not beside the row.
  // One that goes through is said where the tap was, with "Undo".
  const checkIn = (who: { userId: string; displayName: string }, from: ListName) =>
    act(`in-${who.userId}`, () => events.checkIn(night.id, who.userId), who.displayName, {
      key: `person-${who.userId}`,
      text: overTheLimit(who.userId) ? `${who.displayName} checked in, over the limit.` : `${who.displayName} checked in.`,
      detail: `in:${from}`,
      name: who.displayName,
    });
  const boardOf = (userId: string) =>
    details.rounds.at(-1)?.boards.find((board) => board.black !== null && (board.white.userId === userId || board.black?.userId === userId));
  /** The board a player has in the latest round while nobody has given it a result, if any. A social game takes none. */
  const openBoardOf = (userId: string) => (night.format === "casual" ? undefined : [boardOf(userId)].find((board) => board?.status === "pending"));
  const checkOut = (who: Attendee) => {
    // Someone who leaves in the middle of a game leaves it for the organizer to settle: say so.
    const open = underWay ? openBoardOf(who.userId) : undefined;
    // At a meetup that keeps finding games the store reads only the games on now, and leaving ends theirs.
    const on = room ? boardOf(who.userId) : undefined;
    const gone = open
      ? `${who.displayName} marked as left. Board ${open.board} still has no result.`
      : on
        ? `${who.displayName} marked as left. Board ${on.board}'s game is over.`
        : `${who.displayName} marked as left.`;
    act(`out-${who.userId}`, () => events.undoCheckIn(night.id, who.userId), who.displayName, {
      key: `person-${who.userId}`,
      text: underWay ? gone : `${who.displayName}'s check-in taken back.`,
      detail: "out:here",
      name: who.displayName,
    });
  };
  // Those who have left with their game in the latest round still without a result.
  const leavingPlace = leaving && now ? placeOf(details, leaving.userId, now) : null;
  const leftMidGame = left.flatMap((person) => {
    const open = openBoardOf(person.userId);
    return open ? [{ person, board: open.board }] : [];
  });
  /**
   * The line for a tap just made, with the write that takes it back. Check-ins have no guarded
   * write to refuse a stale one, so it looks first: if the list no longer shows what the tap left
   * (another phone has changed it since), nothing is written and the screen says so.
   */
  const line = (item: JustDone) => {
    const userId = item.key.slice("person-".length);
    const wentIn = item.detail.startsWith("in:");
    const takeBack = async () => {
      if (isHere(userId) !== wentIn) throw new StaleError();
      await (wentIn ? events.undoCheckIn(night.id, userId) : events.checkIn(night.id, userId));
    };
    // A late arrival at a meetup that keeps finding games is in line at once: once the page has looked
    // again, the line says where, so it can be said out loud.
    const place = room && wentIn && now ? placeOf(details, userId, now) : null;
    const said = place ? { ...item, text: item.text.replace(/\.$/, `, and ${place}.`) } : item;
    return <UndoLine key={item.key} item={said} undoing={undoing} busy={busy} run={takeBack} about={item.name ?? ""} listItem />;
  };
  const waitingDone = undoing.done.filter((item) => item.detail === "in:waiting" && !waitlist.some((person) => `person-${person.userId}` === item.key));
  const hereRows = withLines("here", here, undoing.done);
  const leftRows = withLines("left", left, undoing.done);
  const comingRows = withLines("coming", coming, undoing.done);

  const comingList = (
    <ul className="roster">
      {comingRows.map((person) =>
        "userId" in person ? (
          <li key={person.userId} {...rowOf(person.userId, "coming")}>
            <Person person={person} banned={banned.has(person.userId)} onName={onName} />
            {!banned.has(person.userId) && (
              <button type="button" className="button" disabled={busy !== null} onClick={() => checkIn(person, "coming")}>
                Check in
              </button>
            )}
          </li>
        ) : (
          line(person)
        ),
      )}
    </ul>
  );

  return (
    <section className="organize-checkin" aria-labelledby="organize-here">
      <h2 className="label" id="organize-here">
        Here · {here.length}
      </h2>
      {unrated > 0 && details.rounds.length === 0 && (
        <p className="notice">
          {unrated === 1 ? "1 player here gave" : `${unrated} players here gave`} no rating of their own, so{" "}
          {unrated === 1 ? "starts" : "start"} at {DEFAULT_INITIAL_RATING}. Ask before round 1: a rating added on the profile counts
          until the first rated game.
        </p>
      )}
      {newHere > 0 && (
        <p className="small">
          {newHere === 1 ? "1 person here is" : `${newHere} people here are`} on their first meetup. Say hello.
        </p>
      )}
      {hereRows.length === 0 ? (
        <p className="muted">Nobody yet.</p>
      ) : (
        <ul className="roster">
          {hereRows.map((person) =>
            "userId" in person ? (
              <li key={person.userId} {...rowOf(person.userId, "here")}>
                <Person person={person} first={firstNights.has(person.userId)} banned={banned.has(person.userId)} onName={onName} />
                {/* Says what the tap does, not news: "Bo Li has left, button" sounded like something that
                    had happened. Each name starts with the words shown, so "tap Mark as
                    left" finds it by voice (axe's label-content-name-mismatch). */}
                <button
                  type="button"
                  className="button button-quiet"
                  disabled={busy !== null}
                  aria-label={underWay ? `Mark as left: ${person.displayName}` : `Undo: ${person.displayName}'s check-in`}
                  // At a meetup that keeps finding games, leaving ends a game Undo can't bring back:
                  // the page asks first, as it does before any tap that one more can't take back.
                  onClick={() => (room && boardOf(person.userId) ? setLeaving(person) : checkOut(person))}
                >
                  {underWay ? "Mark as left" : "Undo"}
                </button>
              </li>
            ) : (
              line(person)
            ),
          )}
        </ul>
      )}
      {/* What the buttons do, said once there is a row to do it to: under "Nobody yet." it said
          "Undo takes a check-in back." of no check-in at all. */}
      {hereRows.length > 0 && (
        <p className="small muted">
          {room
            ? "\"Mark as left\" for anyone who has gone: the app stops finding them games, and any game they're in ends. Players can say so from their own phones too."
            : underWay
              ? "\"Mark as left\" for anyone who has gone: they aren't paired again, and their games stand. Players can say so from their own phones too."
              : "Undo takes a check-in back."}
          {onName && " Tap a name to change it."}
        </p>
      )}
      {leaving && (
        <Tray
          title="Mark as left"
          detail={leavingPlace && `${isolateName(leaving.displayName)} ${leavingPlace}.`}
          onClose={() => setLeaving(null)}
        >
          <p>Their game is over once they are marked as left, even if they come back.</p>
          <button
            type="button"
            className="button button-primary"
            disabled={busy !== null}
            onClick={() => {
              setLeaving(null);
              checkOut(leaving);
            }}
          >
            Mark {isolateName(leaving.displayName)} as left
          </button>
        </Tray>
      )}
      {leftRows.length > 0 && (
        <>
          <h2 className="label">Left · {left.length}</h2>
          {leftMidGame.map(({ person, board }) => (
            <p className="notice" role="note" key={person.userId}>
              {person.displayName} left before board {board} had a result. Set it under Results, round {details.rounds.length}: a forfeit
              if the game wasn&apos;t played.
            </p>
          ))}
          <ul className="roster">
            {leftRows.map((person) =>
              "userId" in person ? (
                <li key={person.userId} {...rowOf(person.userId, "left")}>
                  <Person person={person} first={firstNights.has(person.userId)} banned={banned.has(person.userId)} onName={onName} />
                  {!banned.has(person.userId) && (
                    <button
                      type="button"
                      className="button"
                      disabled={busy !== null}
                      aria-label={`Back in: ${person.displayName}`}
                      onClick={() => checkIn(person, "left")}
                    >
                      Back in
                    </button>
                  )}
                </li>
              ) : (
                line(person)
              ),
            )}
          </ul>
        </>
      )}
      {comingRows.length > 0 &&
        (underWay ? (
          // Once round 1 is paired most of the room is in: the list folds away, so the results and
          // "Close the night" aren't a long scroll apart. A late arrival is one tap further.
          <details className="earlier">
            <summary className="label">
              Said they&apos;re coming, not here · {coming.length}
            </summary>
            {comingList}
          </details>
        ) : (
          <>
            <h2 className="label">Said they&apos;re coming · {coming.length}</h2>
            {notSaidLine}
            {comingList}
          </>
        ))}
      {/* Nobody has said they're coming yet: the count of those who haven't said stands on its own. */}
      {comingRows.length === 0 && notSaidLine}
      {(waitlist.length > 0 || waitingDone.length > 0) && spaces && (
        <CheckInWaitlist
          night={night}
          spaces={spaces}
          full={full}
          busy={busy}
          act={act}
          organize={organize}
          onName={onName}
          checkIn={checkIn}
          line={line}
          waitingDone={waitingDone}
          askingUp={askingUp}
          setAskingUp={setAskingUp}
        />
      )}
      <form className="member-search" role="search" onSubmit={(event) =>
          void find(event, () => {
            toFound.current = !(document.activeElement instanceof HTMLInputElement);
          })
        }>
        <label htmlFor="organize-find">Check in someone else</label>
        <input id="organize-find" type="search" value={query} onChange={(event) => setQuery(event.target.value)} autoComplete="off" />
        <button type="submit" className="button" ref={findButton} disabled={searching || query.trim().length < 2}>
          {searching ? "Looking" : "Find"}
        </button>
      </form>
      {full && (
        <p className="small muted">
          The meetup is full: checking someone in from here lets them in over the limit.
          {/* Before the release, said where the organizer taps: from then (the start plus the
              night's grace) the room is what counts, so someone let
              in now holds a space then that a player who doesn't come leaves, ahead of the first
              who waited for it. */}
          {/* The name, twice, and no "them": "Check Theo in too, once here, to keep them in" could be
              read as keeping the one let in now. */}
          {!spaces.released && waitlist[0] && (
            <>
              {" "}
              From {clockTime(spaces.releasesAt)} only the room counts, so they will hold a space then, ahead of {waitlist[0].displayName}, 1st on
              the waitlist. Once {waitlist[0].displayName} is here, check {waitlist[0].displayName} in too.
            </>
          )}
        </p>
      )}
      {found === "failed" && (
        <p className="problem" role="alert" id={FOUND} tabIndex={-1}>
          We couldn&apos;t look that up. Check your connection and try again.
        </p>
      )}
      {found && found !== "failed" && (
        <ul className="roster" aria-label="Members found">
          {found.length === 0 && (
            <li className="muted" id={FOUND} tabIndex={-1}>
              Nobody by that name has an account.
            </li>
          )}
          {found.map((member, index) => {
            // Checked in from this list a moment ago: the line stands in for the row here too.
            const justIn = undoing.done.find((item) => item.key === `person-${member.userId}` && item.detail === "in:found");
            return justIn ? (
              line(justIn)
            ) : (
              <li key={member.userId} {...rowOf(member.userId, "found")} {...(index === 0 ? { id: FOUND } : {})}>
                <span>
                  <Name who={member} onName={onName} />
                  <HiddenNote person={member} />
                  <BannedNote banned={banned.has(member.userId)} />
                </span>
                {isHere(member.userId) ? (
                  <span className="muted">Here</span>
                ) : banned.has(member.userId) ? null : (
                  <button type="button" className="button" disabled={busy !== null} onClick={() => checkIn(member, "found")}>
                    Check in
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="small muted">Someone new signs in on their own phone and saves their name first.</p>
      {/* The player's sheet: their name, to change it, asked in the app's sheet (rule 5). */}
      {renaming && (
        <RenamePlayer
          key={renaming.userId}
          organize={organize}
          who={renaming}
          onRenamed={(userId, name) => {
            setFound((before) => (Array.isArray(before) ? before.map((member) => (member.userId === userId ? { ...member, displayName: name } : member)) : before));
            setRenaming(null);
          }}
          onClose={() => setRenaming(null)}
          reload={reload}
        />
      )}
    </section>
  );
}
